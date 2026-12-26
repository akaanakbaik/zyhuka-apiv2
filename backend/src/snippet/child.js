// Runs a single community snippet in an isolated child process.
// Payload arrives as JSON on stdin, result leaves as JSON on stdout.
// The snippet gets a curated require() shim: no fs, no child_process, no
// net access to private addresses, hard timeout enforced by the parent.
import { createContext, Script } from "node:vm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import dns from "node:dns";
import net from "node:net";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { Readable, pipeline } from "node:stream";
import { promisify } from "node:util";

const realRequire = createRequire(import.meta.url);
const payload = JSON.parse(readFileSync(0, "utf8"));

/** Refuse anything that resolves to loopback, link-local, private or CGNAT. */
export function isPrivateAddress(address) {
  if (!address) return true;
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  const value = address.toLowerCase();
  if (value === "::1" || value === "::") return true;
  if (value.startsWith("fe80") || value.startsWith("fc") || value.startsWith("fd")) return true;
  if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
  return false;
}

function guardHostname(hostname, callback) {
  dns.lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return callback(error);
    if (addresses.some((item) => isPrivateAddress(item.address)))
      return callback(new Error("Host tujuan tidak diizinkan (alamat internal)."));
    callback(null, addresses[0].address, addresses[0].family);
  });
}

const safeLookup = (hostname, options, callback) => {
  const opts = typeof options === "function" ? {} : options || {};
  const done = typeof options === "function" ? options : callback;
  dns.lookup(hostname, { all: true }, (error, addresses) => {
    if (error) return done(error);
    if (!addresses.length) return done(new Error(`Host ${hostname} tidak dapat di-resolve.`));
    if (addresses.some((item) => isPrivateAddress(item.address)))
      return done(new Error("Host tujuan tidak diizinkan (alamat internal)."));
    if (opts.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });
};

const httpAgent = new http.Agent({ lookup: safeLookup, keepAlive: true, maxSockets: 8 });
const httpsAgent = new https.Agent({ lookup: safeLookup, keepAlive: true, maxSockets: 8 });

const axios = realRequire("axios");
const axiosInstance = axios.create({
  timeout: 20000,
  httpAgent,
  httpsAgent,
  maxContentLength: 25 * 1024 * 1024,
  maxBodyLength: 25 * 1024 * 1024,
  maxRedirects: 5,
  headers: {
    "user-agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  },
});
axiosInstance.create = (config = {}) => {
  // axios-cookiejar-support refuses to run together with a custom agent, so a
  // snippet that creates its own cookie-jar client gets a plain instance.
  const { jar: _jar, ...rest } = config;
  const base = {
    timeout: 20000,
    maxContentLength: 25 * 1024 * 1024,
    maxRedirects: 5,
    ...rest,
  };
  if (!_jar) Object.assign(base, { httpAgent, httpsAgent });
  return axios.create(base);
};

// Per-run scratch directory: snippets may write files (downloaders do), but
// nothing outside it is reachable and the parent deletes it afterwards.
const path = realRequire("node:path");
const fsReal = realRequire("node:fs");
const baseDir = fsReal.realpathSync(payload.scratch || process.cwd());
const scope = (target) => {
  const resolved = path.resolve(baseDir, String(target));
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep))
    throw new Error("Path di luar direktori kerja snippet.");
  return resolved;
};
const fsShim = {
  writeFileSync: (file, data, options) => fsReal.writeFileSync(scope(file), data, options),
  appendFileSync: (file, data, options) => fsReal.appendFileSync(scope(file), data, options),
  readFileSync: (file, options) => fsReal.readFileSync(scope(file), options),
  existsSync: (file) => { try { return fsReal.existsSync(scope(file)); } catch { return false; } },
  mkdirSync: (dir, options) => fsReal.mkdirSync(scope(dir), { recursive: true, ...options }),
  unlinkSync: (file) => fsReal.unlinkSync(scope(file)),
  rmSync: (file, options) => fsReal.rmSync(scope(file), options),
  statSync: (file, options) => fsReal.statSync(scope(file), options),
  createWriteStream: (file, options) => fsReal.createWriteStream(scope(file), options),
  createReadStream: (file, options) => fsReal.createReadStream(scope(file), options),
  openSync: (file, flags, mode) => fsReal.openSync(scope(file), flags, mode),
  constants: fsReal.constants,
};
fsShim.promises = {
  writeFile: (file, data, options) => fsReal.promises.writeFile(scope(file), data, options),
  readFile: (file, options) => fsReal.promises.readFile(scope(file), options),
  mkdir: (dir, options) => fsReal.promises.mkdir(scope(dir), { recursive: true, ...options }),
  stat: (file, options) => fsReal.promises.stat(scope(file), options),
  unlink: (file) => fsReal.promises.unlink(scope(file)),
  rm: (file, options) => fsReal.promises.rm(scope(file), options),
};

const ALLOWED = {
  axios: axiosInstance,
  cheerio: realRequire("cheerio"),
  "form-data": realRequire("form-data"),
  ws: realRequire("ws"),
  uuid: realRequire("uuid"),
  "user-agents": realRequire("user-agents"),
  "file-type": realRequire("file-type"),
  "tough-cookie": realRequire("tough-cookie"),
  "axios-cookiejar-support": realRequire("axios-cookiejar-support"),
  "mime-types": realRequire("mime-types"),
  "unique-names-generator": realRequire("unique-names-generator"),
  crypto,
  zlib,
  http,
  https,
  url: realRequire("node:url"),
  querystring: realRequire("node:querystring"),
  util: realRequire("node:util"),
  stream: { Readable, pipeline },
  events: { EventEmitter },
  buffer: { Buffer },
  "node:crypto": crypto,
  "node:zlib": zlib,
  "node:url": realRequire("node:url"),
  "node:buffer": { Buffer },
  "node:util": realRequire("node:util"),
  "node:stream": { Readable, pipeline },
  "node:querystring": realRequire("node:querystring"),
  fs: fsShim,
  "node:fs": fsShim,
  "fs/promises": fsShim.promises,
  "node:fs/promises": fsShim.promises,
  path,
  "node:path": path,
  "timers/promises": { setTimeout: promisify(setTimeout), scheduler: realRequire("node:timers/promises").scheduler },
  undici: { fetch: safeFetch, request: (...args) => safeFetch(...args) },
  os: { platform: () => process.platform, tmpdir: () => baseDir, cpus: () => [{ model: "sandbox" }], EOL: "\n" },
  "node:os": { platform: () => process.platform, tmpdir: () => baseDir, cpus: () => [{ model: "sandbox" }], EOL: "\n" },
};
// Optional packages stay lazy so a run only loads what the snippet needs.
for (const name of [
  "jsdom",
  "crypto-js",
  "moment-timezone",
  "jimp",
  "qrcode-reader",
  "mqtt",
  "acrcloud",
  "cloudscraper",
  "bycf-lite",
]) {
  if (Object.hasOwn(ALLOWED, name)) continue;
  let loaded;
  Object.defineProperty(ALLOWED, name, {
    enumerable: true,
    get() {
      if (loaded === undefined) {
        loaded = realRequire(name);
        // Older snippets use `const { Jimp } = require('jimp')`.
        if (name === "jimp" && loaded && !loaded.Jimp) loaded.Jimp = loaded;
      }
      return loaded;
    },
  });
}

const BLOCKED = new Set([
  "child_process",
  "node:child_process",
  "net",
  "node:net",
  "dgram",
  "node:dgram",
  "cluster",
  "node:cluster",
  "worker_threads",
  "node:worker_threads",
  "vm",
  "node:vm",
  "module",
  "node:module",
  "process",
  "node:process",
  "v8",
  "node:v8",
  "inspector",
  "node:inspector",
  "repl",
  "node:repl",
  "tls",
  "node:tls",
  "http2",
  "node:http2",
  "perf_hooks",
  "node:perf_hooks",
]);

function makeRequire() {
  return function safeRequire(name) {
    const key = String(name);
    if (BLOCKED.has(key)) throw new Error(`Modul "${key}" tidak diizinkan di sandbox.`);
    if (Object.hasOwn(ALLOWED, key)) return ALLOWED[key];
    throw new Error(`Modul "${key}" belum tersedia di runtime snippet.`);
  };
}

const logs = [];
function capture(level) {
  return (...args) => {
    if (logs.length >= 100) return;
    logs.push(
      args
        .map((value) => {
          if (typeof value === "string") return value;
          try {
            return JSON.stringify(value);
          } catch {
            return String(value);
          }
        })
        .join(" "),
    );
  };
}
const consoleShim = {
  log: capture("log"),
  info: capture("info"),
  warn: capture("warn"),
  error: capture("error"),
  debug: capture("debug"),
  trace: capture("trace"),
};

const processShim = {
  env: {},
  platform: process.platform,
  version: process.version,
  versions: { node: process.version },
  argv: [],
  cwd: () => "/",
  nextTick: (fn, ...args) => queueMicrotask(() => fn(...args)),
  exit: () => {
    throw new Error("process.exit() tidak diizinkan di sandbox.");
  },
  on: () => {},
  once: () => {},
  emit: () => false,
  hrtime: process.hrtime,
  memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: 0 }),
};

/** fetch with the same private-address guard, following redirects manually. */
async function safeFetch(input, init = {}) {
  let target = new URL(typeof input === "string" ? input : input.url);
  for (let hop = 0; hop < 5; hop += 1) {
    await new Promise((resolve, reject) =>
      guardHostname(target.hostname, (error, address) => (error ? reject(error) : resolve(address))),
    );
    const response = await fetch(target, { ...init, redirect: "manual" });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) {
        target = new URL(location, target);
        continue;
      }
    }
    return response;
  }
  throw new Error("Terlalu banyak redirect.");
}

/** Pick the function the snippet is meant to expose, if any. */
function declaredFunctions(code) {
  const names = new Set();
  const classes = new Set();
  for (const match of code.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) classes.add(match[1]);
  for (const pattern of [
    /\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\()/g,
  ]) {
    for (const match of code.matchAll(pattern)) names.add(match[1]);
  }
  for (const name of classes) names.delete(name);
  return names;
}

function matchingParen(code, openIndex) {
  let depth = 0;
  let quote = null;
  for (let index = openIndex; index < code.length; index += 1) {
    const char = code[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

/**
 * Replace the literal first argument of the last call to one of the snippet's
 * own functions, so the endpoint receives the caller's input instead of the
 * author's demo value. Returns {code, injected}.
 */
function injectInput(code, hasArgs, structured = false) {
  const names = declaredFunctions(code);
  if (!names.size) return { code, injected: false };
  const callPattern = new RegExp(`\\b(${[...names].map((n) => n.replace(/\$/g, "\\$")).join("|")})\\s*\\(`, "g");
  let candidate = null;
  for (const match of code.matchAll(callPattern)) {
    const open = match.index + match[0].length - 1;
    const close = matchingParen(code, open);
    if (close < 0) continue;
    const inner = code.slice(open + 1, close);
    if (!inner.trim()) continue;
    candidate = { open, close, inner };
  }
  if (!candidate) return { code, injected: false };
  if (hasArgs)
    return {
      code:
        code.slice(0, candidate.open + 1) +
        "__INPUT__, ...__ARGS__" +
        code.slice(candidate.close),
      injected: true,
    };
  const inner = candidate.inner;
  const trim = inner.trimStart();
  // A JSON payload carries its own shape, so hand it over untouched.
  if (structured && (trim.startsWith("{") || trim.startsWith("["))) {
    return {
      code: code.slice(0, candidate.open + 1) + "__INPUT__" + code.slice(candidate.close),
      injected: true,
    };
  }
  // Keep the author's argument shape: only replace the value of a payload-like
  // key (messages[].content, prompt, url, ...) instead of the whole object.
  if (trim.startsWith("{")) {
    const keyed = [
      ...inner.matchAll(/([\w$]+)\s*:\s*(['"`])((?:[^'"`\\]|\\.)*)\2/g),
    ].filter((match) => /^(content|prompt|query|q|text|url|input|message|keyword|search|city|song|title)$/i.test(match[1]));
    if (!keyed.length) return { code, injected: false };
    const last = keyed[keyed.length - 1];
    const quoteAt = last[0].indexOf(last[2], last[1].length);
    const valueStart = last.index + quoteAt;
    const valueEnd = last.index + last[0].length;
    return {
      code:
        code.slice(0, candidate.open + 1) +
        inner.slice(0, valueStart) +
        "__INPUT__" +
        inner.slice(valueEnd) +
        code.slice(candidate.close),
      injected: true,
    };
  }
  // A bare string argument is the common `scrape('demo')` form.
  if (!/^['"`]/.test(trim)) return { code, injected: false };
  return {
    code: code.slice(0, candidate.open + 1) + "__INPUT__" + code.slice(candidate.close),
    injected: true,
  };
}

/** Many snippets end with a bare call (`.then(console.log)`); make it return. */
function injectReturn(code) {
  const lines = code.split("\n");
  let depth = 0;
  let start = -1;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//")) continue;
    for (const char of line) {
      if (char === "(" || char === "{" || char === "[") depth += 1;
      else if (char === ")" || char === "}" || char === "]") depth -= 1;
    }
    start = index;
    if (depth <= 0) break;
  }
  if (start < 0) return code;
  const first = lines[start].trim();
  if (/^(return|const|let|var|if|for|while|switch|try|class|function|module\.exports|export|\/\/|\*)/.test(first))
    return code;
  if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*\s*\(/.test(first)) return code;
  lines[start] = lines[start].replace(/^(\s*)/, "$1return ");
  return lines.join("\n");
}

/** JSON payloads keep their structure; anything else is passed as a string. */
const rawInput = typeof payload.input === "string" ? payload.input : "";
const input = (() => {
  const text = rawInput.trim();
  if (!text.startsWith("{") && !text.startsWith("[")) return rawInput;
  try {
    return JSON.parse(text);
  } catch {
    return rawInput;
  }
})();
const args = Array.isArray(payload.args) ? payload.args : [];
/** Translate the few ESM forms snippets use into our require() shim. */
function esmToCjs(code) {
  return code
    .replace(/^\s*import\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s+(['"])([^'"]+)\2;?/gm, 'const $1 = require("$3");')
    .replace(/^\s*import\s+\{([^}]+)\}\s+from\s+(['"])([^'"]+)\2;?/gm, 'const {$1} = require("$3");')
    .replace(/^\s*import\s+([A-Za-z_$][\w$]*)\s*,\s*\{([^}]+)\}\s+from\s+(['"])([^'"]+)\3;?/gm, 'const $1 = require("$4"); const {$2} = require("$4");')
    .replace(/^\s*import\s+([A-Za-z_$][\w$]*)\s+from\s+(['"])([^'"]+)\2;?/gm, 'const $1 = ((m) => m && m.default ? m.default : m)(require("$3"));')
    .replace(/\bimport\s*\(/g, "__dynamicImport(")
    .replace(/^\s*export\s+default\s+(async\s+)?/gm, "$1")
    .replace(/^\s*export\s*\{[^}]*\}\s*;?/gm, "")
    .replace(/^\s*export\s+(async\s+)?(const|let|var|class|function)\s+/gm, "$1$2 ");
}

const source = esmToCjs(String(payload.code || "").replace(/^\uFEFF?/, "").replace(/^#![^\n]*\n/, ""));

/**
 * Snippets that read a local image/audio file fail with ENOENT because the
 * caller cannot put a file on our disk. When the request carries `file`
 * (base64), write it to every path literal the snippet opens.
 */
function materializeInputFile(code) {
  const file = payload.file;
  if (!file || typeof file.data !== "string" || !file.data) return [];
  const bytes = Buffer.from(file.data, "base64");
  if (!bytes.length) return [];
  const candidates = new Set();
  for (const match of code.matchAll(
    /(['"`])([^'"`\n]+?\.(?:jpe?g|png|webp|gif|bmp|mp3|mp4|wav|ogg|m4a|pdf|txt|json|csv|zip))\1/gi,
  )) {
    const candidate = match[2];
    if (/^[a-z]+:/i.test(candidate) || candidate.includes("${") || candidate.startsWith("/")) continue;
    candidates.add(candidate);
  }
  if (file.name) candidates.add(String(file.name).replace(/^\/+/, ""));
  const written = [];
  for (const relative of [...candidates].slice(0, 10)) {
    try {
      const target = scope(relative);
      fsReal.mkdirSync(path.dirname(target), { recursive: true });
      fsReal.writeFileSync(target, bytes);
      written.push(relative);
    } catch {
      // Path outside the scratch dir or unwritable: skip it.
    }
  }
  return written;
}
const inputFiles = materializeInputFile(source);
const { code: withInput, injected } = injectInput(source, args.length > 0, typeof input === "object" && input !== null);
const transformed = injectReturn(withInput);

const moduleShim = { exports: {} };
const context = createContext({
  console: consoleShim,
  require: makeRequire(),
  __dynamicImport: (name) => Promise.resolve().then(() => makeRequire()(name)),
  module: moduleShim,
  exports: moduleShim.exports,
  process: processShim,
  Buffer,
  URL,
  URLSearchParams,
  TextEncoder,
  TextDecoder,
  crypto,
  btoa: globalThis.btoa,
  atob: globalThis.atob,
  performance: globalThis.performance,
  PerformanceObserver: globalThis.PerformanceObserver,
  FormData,
  Blob,
  File: globalThis.File,
  Headers,
  Request,
  Response,
  ReadableStream,
  structuredClone,
  AbortController,
  AbortSignal,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  setImmediate,
  queueMicrotask,
  fetch: safeFetch,
  __INPUT__: input,
  __ARGS__: args,
  __SLUG__: String(payload.slug || ""),
});
context.global = context;
context.globalThis = context;

const started = Date.now();
const asyncErrors = [];
process.on("unhandledRejection", (reason) => {
  if (asyncErrors.length < 5) asyncErrors.push(reason);
});

let reported = false;
/** Report a crash (including EventEmitter 'error' with no listener) as JSON. */
function reportFailure(error) {
  if (reported) return;
  reported = true;
  const logsSuffix = logs.length ? ` | log: ${logs.slice(-3).join(" ~ ")}` : "";
  const message = error && (typeof error === "object" ? error.message || error.code || "" : String(error));
  process.stdout.write(
    JSON.stringify({
      ok: false,
      code: "SNIPPET_ERROR",
      error: `${message || "Snippet gagal tanpa pesan (kemungkinan event 'error' tanpa handler)."}${logsSuffix}`.slice(0, 600),
      duration_ms: Date.now() - started,
      injected,
      input_files: inputFiles,
    }),
    // A piped stdout write is async: exit only once it is flushed, otherwise a
    // fast failure produces no output at all.
    () => process.exit(0),
  );
}
process.on("uncaughtException", reportFailure);

/**
 * Snippets often fire a request and log from `.then()`; wait until the child
 * has no in-flight requests for a short idle window so that output is captured.
 */
async function settleIdle(maxMs = 12000, graceMs = 1000) {
  const begin = Date.now();
  let idleSince = 0;
  while (Date.now() - begin < maxMs) {
    if (asyncErrors.length) return;
    const pending = process._getActiveRequests().length;
    if (pending > 0) idleSince = 0;
    else if (!idleSince) idleSince = Date.now();
    else if (Date.now() - idleSince >= 250 && Date.now() - begin >= graceMs) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

let value;
try {
  const script = new Script(
    `(async () => {\n${transformed}\n})()`,
    { filename: `${payload.slug || "snippet"}.js` },
  );
  const scriptPromise = script.runInContext(context, { timeout: 20000, breakOnSigint: false });
  // `new Promise(async (resolve, reject) => { throw ... })` leaves the outer
  // promise pending forever; the rejection is all we have. Stop waiting once a
  // rejection arrived and no request is in flight.
  let idleRejection = null;
  let watch;
  const rejectionWatch = new Promise((resolve) => {
    watch = setInterval(() => {
      if (asyncErrors.length && process._getActiveRequests().length === 0) {
        clearInterval(watch);
        idleRejection = asyncErrors[0];
        resolve();
      }
    }, 50);
  });
  value = await Promise.race([scriptPromise, rejectionWatch]);
  clearInterval(watch);
  if (value === undefined && idleRejection) throw idleRejection;
  const callExport = async (fn) => {
    const isClass = /^class\b/.test(Function.prototype.toString.call(fn));
    if (isClass) {
      const instance = new fn();
      const method = Object.getOwnPropertyNames(Object.getPrototypeOf(instance)).find(
        (name) => name !== "constructor" && typeof instance[name] === "function",
      );
      return method ? await instance[method](input, ...args) : instance;
    }
    return await fn(input, ...args);
  };
  if (value === undefined && typeof moduleShim.exports === "function")
    value = await callExport(moduleShim.exports);
  else if (value === undefined && moduleShim.exports && typeof moduleShim.exports === "object") {
    const first = Object.values(moduleShim.exports).find((item) => typeof item === "function");
    if (first) value = await callExport(first);
  }
  await settleIdle();
  if (value === undefined && asyncErrors.length) throw asyncErrors[0];
} catch (error) {
  reportFailure(error);
  // Wait for the failure payload to flush; reportFailure exits the process.
  await new Promise(() => {});
}

let result = value;
if (result === undefined && logs.length) {
  const last = logs[logs.length - 1];
  try {
    result = JSON.parse(last);
  } catch {
    result = last;
  }
}
// Downloader snippets usually return a path they wrote; turn the newest scratch
// file into an inline payload so the HTTP response is self-contained.
let file = null;
if (typeof result === "string") {
  try {
    const candidate = scope(result);
    const stat = fsReal.statSync(candidate);
    if (stat.isFile() && stat.size <= 6_000_000) {
      file = {
        name: path.basename(candidate),
        size: stat.size,
        base64: fsReal.readFileSync(candidate).toString("base64"),
      };
      result = { file: file.name, size: file.size, inline: "base64" };
    }
  } catch {}
}
let serialized;
try {
  serialized = JSON.stringify(result);
} catch {
  serialized = JSON.stringify(String(result));
}
if (serialized && serialized.length > 2_000_000) serialized = JSON.stringify({ truncated: true });
process.stdout.write(
  JSON.stringify({
    ok: true,
    result: serialized === undefined ? null : JSON.parse(serialized),
    logs: logs.slice(0, 20),
    file,
    input_files: inputFiles,
    duration_ms: Date.now() - started,
    injected,
  }),
  // Keep-alive sockets would otherwise hold the child open until the timeout.
  () => process.exit(0),
);
