// Parent side of the snippet sandbox: one child process per execution, hard
// timeout, bounded concurrency, per-run scratch directory that is always removed.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const childPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "child.js");
const DEFAULT_TIMEOUT = 25000;

export class SnippetSandbox {
  constructor({ timeoutMs = DEFAULT_TIMEOUT, concurrency = 4, queueLimit = 40 } = {}) {
    this.timeoutMs = Math.min(45000, Math.max(3000, Number(timeoutMs) || DEFAULT_TIMEOUT));
    this.concurrency = Math.min(16, Math.max(1, Number(concurrency) || 4));
    this.queueLimit = Math.max(this.concurrency, Number(queueLimit) || 40);
    this.active = 0;
    this.queue = [];
  }

  stats() {
    return { active: this.active, queued: this.queue.length, concurrency: this.concurrency };
  }

  async run({ code, slug, input = "", args = [], file = null }) {
    if (typeof code !== "string" || !code.trim())
      throw Object.assign(new Error("Snippet tidak memiliki kode."), { statusCode: 422 });
    if (this.active >= this.concurrency && this.queue.length >= this.queueLimit)
      throw Object.assign(new Error("Runtime snippet sedang penuh. Coba lagi."), { statusCode: 503 });
    await new Promise((resolve) => {
      if (this.active < this.concurrency) return resolve();
      this.queue.push(resolve);
    });
    this.active += 1;
    try {
      return await this.#exec({ code, slug, input, args, file });
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  async #exec({ code, slug, input, args, file }) {
    const scratch = await mkdtemp(path.join(tmpdir(), "zyhuka-snippet-"));
    try {
      return await new Promise((resolve) => {
        const child = spawn(process.execPath, ["--max-old-space-size=128", childPath], {
          cwd: scratch,
          stdio: ["pipe", "pipe", "pipe"],
          env: { PATH: "/usr/local/bin:/usr/bin:/bin", NODE_ENV: "production", TZ: "UTC" },
        });
        let stdout = "";
        let stderr = "";
        let settled = false;
        const finish = (payload) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (!child.killed) child.kill("SIGKILL");
          resolve(payload);
        };
        const timer = setTimeout(
          () =>
            finish({
              ok: false,
              code: "TIMEOUT",
              error: `Snippet melebihi batas waktu ${this.timeoutMs} ms.`,
              duration_ms: this.timeoutMs,
            }),
          this.timeoutMs,
        );
        child.stdout.on("data", (chunk) => {
          stdout += chunk;
          if (stdout.length > 12_000_000) finish({ ok: false, code: "TOO_LARGE", error: "Respons snippet terlalu besar." });
        });
        child.stderr.on("data", (chunk) => {
          if (stderr.length < 4000) stderr += chunk;
        });
        child.on("error", (error) =>
          finish({ ok: false, code: "SPAWN_FAILED", error: error.message }),
        );
        child.on("close", () => {
          if (settled) return;
          try {
            const parsed = JSON.parse(stdout.trim() || "{}");
            finish(parsed);
          } catch {
            finish({
              ok: false,
              code: "BAD_OUTPUT",
              error: (stderr.trim() || "Snippet tidak mengembalikan output.").slice(0, 400),
            });
          }
        });
        child.stdin.on("error", () => {});
        child.stdin.end(JSON.stringify({ code, slug, input, args, file, scratch }));
      });
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => {});
    }
  }
}
