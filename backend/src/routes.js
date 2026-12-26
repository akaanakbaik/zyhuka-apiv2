import { createHash, randomInt, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import {
  chat as kiyoraChat,
  getHistory as kiyoraHistory,
  imagine as kiyoraImagine,
  resetSession as kiyoraReset,
} from "./kiyora.js";
import { sampleFor } from "./snippet/samples.js";
import { aioDownloader } from "./aio.js";
import { ytdlDownloader } from "./ytdl.js";
import { igdlDownloader } from "./igdl.js";
import { tmailcloudScraper } from "./tmailcloud.js";

const require = createRequire(import.meta.url);
const { AVAILABLE_MODELS, askMiMoWeb } = require("./mimo.cjs");

const text = { type: "string", minLength: 1, maxLength: 8192 };
export const routes = [
  {
    path: "/api/kiyoraai",
    tag: "AI",
    summary: "Chat dengan Kiyora AI (scraper)",
    description:
      "Scraper Kiyora AI dengan riwayat per session. Action chat mengirim prompt, reset menghapus riwayat, history membaca riwayat, dan imagine membuat URL gambar.",
    properties: {
      action: {
        type: "string",
        enum: ["chat", "reset", "history", "imagine"],
        default: "chat",
      },
      prompt: {
        type: "string",
        minLength: 1,
        maxLength: 8192,
        description:
          "Prompt untuk action chat atau imagine. Diabaikan oleh reset dan history.",
        default: "Halo Kiyora, jawab singkat: OK",
      },
      session_id: {
        type: "string",
        minLength: 1,
        maxLength: 64,
        default: "default",
        description: "ID session untuk memisahkan riwayat percakapan.",
      },
    },
    required: [],
    run: async ({ action, prompt, session_id }) => {
      const sessionId = session_id || "default";
      if (action === "reset") return kiyoraReset(sessionId);
      if (action === "history") return kiyoraHistory(sessionId);
      if (action === "imagine") {
        const result = kiyoraImagine(prompt);
        if (!result.status)
          throw Object.assign(new Error(result.error), { statusCode: 422 });
        return result;
      }
      const result = await kiyoraChat(prompt, sessionId);
      if (!result.status)
        throw Object.assign(new Error(`Kiyora AI gagal: ${result.error}`), {
          statusCode: 503,
        });
      return result;
    },
  },
  {
    path: "/api/mimoai",
    tag: "AI",
    summary: "Chat dengan Xiaomi MiMo Studio (scraper)",
    description:
      "Scraper Xiaomi MiMo Studio. Pilih model, aktifkan thinking atau web search, dan kirim prompt. Endpoint memakai MIMO_COOKIE yang diatur di server.",
    properties: {
      input: {
        type: "string",
        minLength: 1,
        maxLength: 8192,
        description: "Prompt yang dikirim ke MiMo Studio.",
        default: "Halo MiMo, jawab singkat: OK",
      },
      model: {
        type: "string",
        enum: AVAILABLE_MODELS,
        default: "mimo-v2.6-pro",
      },
      thinking: { type: "boolean", default: false },
      web_search: {
        type: "string",
        enum: ["enabled", "disabled"],
        default: "disabled",
      },
      conversation_id: { type: "string", maxLength: 64 },
    },
    required: ["input"],
    run: async ({ input, model, thinking, web_search, conversation_id }) => {
      if (!process.env.MIMO_COOKIE?.trim())
        throw Object.assign(
          new Error(
            "MIMO_COOKIE belum dikonfigurasi di server. Tambahkan cookie MiMo Studio ke environment API.",
          ),
          { statusCode: 503 },
        );
      return askMiMoWeb(input, {
        model,
        enableThinking: thinking,
        webSearchStatus: web_search,
        conversationId: conversation_id || undefined,
      });
    },
  },
  {
    path: "/api/aio",
    tag: "Downloader",
    summary: "Downloader universal AllDownloader (scraper)",
    description:
      "Scraper AllDownloader untuk video atau audio dari YouTube, TikTok, Instagram, dan platform lain yang didukung sumber. Kredit scraper: JH a.k.a Dhika (Fiony Bot).",
    properties: {
      url: {
        type: "string",
        minLength: 1,
        maxLength: 2048,
        pattern: "^https?://",
        description: "URL video, audio, atau postingan yang ingin diunduh.",
      },
      format: {
        type: "string",
        enum: ["video", "audio"],
        default: "video",
        description: "Pilih video atau audio (mp3).",
      },
    },
    required: ["url"],
    run: async ({ url, format }) => {
      const result = await aioDownloader(`${url} ${format || "video"}`);
      if (!result.status)
        throw Object.assign(
          new Error(result.error || "AllDownloader gagal memproses URL."),
          { statusCode: 422 },
        );
      return result;
    },
  },
  {
    path: "/api/ytdl",
    tag: "Downloader",
    summary: "Downloader YouTube via SaveTube (scraper)",
    description:
      "Scraper YouTube SaveTube untuk metadata, audio MP3, dan beberapa kualitas video. Kredit scraper: JH a.k.a Dhika (Fiony Bot).",
    properties: {
      url: {
        type: "string",
        minLength: 1,
        maxLength: 2048,
        pattern: "^https?://",
        description: "URL video YouTube (youtube.com atau youtu.be).",
      },
      quality: {
        type: "string",
        pattern: "^\\d{3,4}p$",
        description:
          "Kualitas video pilihan, misalnya 720p. Bila kosong, memakai pilihan default sumber.",
      },
    },
    required: ["url"],
    run: async ({ url, quality }) => {
      const result = await ytdlDownloader([url, quality].filter(Boolean).join(" "));
      if (!result.status)
        throw Object.assign(
          new Error(result.error || "YTDL gagal memproses URL."),
          { statusCode: 422 },
        );
      return result;
    },
  },
  {
    path: "/api/igdl",
    tag: "Downloader",
    summary: "Downloader Instagram via Snapgram (scraper)",
    description:
      "Scraper Snapgram untuk foto/video post, reel, TV, stories, atau profil Instagram. Kredit scraper: JH a.k.a Dhika (Fiony Bot).",
    properties: {
      url: {
        type: "string",
        minLength: 1,
        maxLength: 2048,
        pattern: "^https?://",
        description:
          "URL Instagram, misalnya post, reel, TV, stories, atau profil.",
      },
    },
    required: ["url"],
    run: async ({ url }) => {
      const result = await igdlDownloader(url);
      if (!result.status)
        throw Object.assign(
          new Error(result.error || "IGDL gagal memproses URL."),
          { statusCode: 422 },
        );
      // Gateway token Snapgram sedang membalas 502; URL asli Instagram tetap
      // berfungsi. Pertahankan tautan gateway sebagai snapgramUrl untuk debug.
      if (Array.isArray(result.data?.media)) {
        result.data.media = result.data.media.map((item) => {
          if (!item.originalUrl) return item;
          const directUrl = item.originalUrl.replace(/^http:\/\//i, "https://");
          const snapgramUrl =
            item.downloadUrl && item.downloadUrl !== directUrl
              ? item.downloadUrl
              : undefined;
          return { ...item, downloadUrl: directUrl, snapgramUrl };
        });
      }
      return result;
    },
  },
  {
    path: "/api/tools/tmailcloud",
    tag: "Tools",
    summary: "Email sementara TMailCloud (scraper)",
    description:
      "Scraper TMailCloud untuk daftar domain, generate email sementara, membuat alamat custom, dan membaca inbox. Kredit scraper: JH a.k.a Dhika (Fiony Bot).",
    properties: {
      mode: {
        type: "string",
        enum: ["domains", "generate", "custom", "check"],
        description:
          "domains: daftar domain; generate: email acak; custom: username dan domain sendiri; check: baca inbox.",
      },
      target: {
        type: "string",
        maxLength: 320,
        description:
          "Username untuk mode custom atau alamat email untuk mode check.",
      },
      domain: {
        type: "string",
        maxLength: 253,
        description: "Domain email untuk mode custom.",
      },
    },
    required: ["mode"],
    run: async ({ mode, target, domain }) => {
      const result = await tmailcloudScraper(mode, target || "", domain || "");
      if (!result.status)
        throw Object.assign(
          new Error(result.error || "TMailCloud gagal memproses permintaan."),
          { statusCode: 422 },
        );
      return result;
    },
  },
  {
    path: "/api/tools/base64",
    tag: "Tools",
    summary: "Base64 encode / decode",
    properties: {
      text,
      action: { type: "string", enum: ["encode", "decode"], default: "encode" },
    },
    required: ["text"],
    run(input) {
      if (input.action === "encode")
        return {
          result: Buffer.from(input.text, "utf8").toString("base64"),
          action: "encode",
        };
      try {
        if (
          !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
            input.text,
          )
        )
          throw new Error();
        const bytes = Buffer.from(input.text, "base64");
        if (bytes.toString("base64") !== input.text) throw new Error();
        return {
          result: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
          action: "decode",
        };
      } catch {
        throw Object.assign(
          new Error("Input harus berupa Base64 UTF-8 yang valid."),
          { statusCode: 400 },
        );
      }
    },
  },
  {
    path: "/api/tools/hash",
    tag: "Tools",
    summary: "Hash SHA-256 / SHA-512",
    properties: {
      text,
      algorithm: {
        type: "string",
        enum: ["sha256", "sha512"],
        default: "sha256",
      },
    },
    required: ["text"],
    run: (input) => ({
      algorithm: input.algorithm,
      result: createHash(input.algorithm)
        .update(input.text, "utf8")
        .digest("hex"),
    }),
  },
  {
    path: "/api/tools/uuid",
    tag: "Tools",
    summary: "Generate UUID v4",
    properties: {
      count: { type: "integer", minimum: 1, maximum: 10, default: 1 },
    },
    required: [],
    run: (input) => ({
      version: 4,
      result: Array.from({ length: input.count }, () => randomUUID()),
    }),
  },
  {
    path: "/api/games/maths",
    tag: "Games",
    summary: "Soal matematika acak",
    properties: {
      level: {
        type: "string",
        enum: [
          "noob",
          "easy",
          "medium",
          "hard",
          "extreme",
          "impossible",
          "impossible2",
          "impossible3",
          "impossible4",
          "impossible5",
        ],
        default: "easy",
      },
    },
    required: [],
    run(input) {
      const limits = {
        noob: 10,
        easy: 20,
        medium: 100,
        hard: 1000,
        extreme: 10000,
        impossible: 20000,
        impossible2: 50000,
        impossible3: 100000,
        impossible4: 500000,
        impossible5: 1000000,
      };
      const a = randomInt(1, limits[input.level] + 1),
        b = randomInt(1, limits[input.level] + 1);
      const operation = input.level === "noob" ? 0 : randomInt(0, 4);
      const questions = [
        [`${a} + ${b}`, a + b],
        [`${a} - ${b}`, a - b],
        [`${a} × ${b}`, a * b],
        [`${a * b} ÷ ${b}`, a],
      ];
      return {
        level: input.level,
        question: questions[operation][0],
        answer: questions[operation][1],
      };
    },
  },
  {
    path: "/api/system/info",
    tag: "System",
    summary: "Informasi proses API Zyhuka",
    properties: {},
    required: [],
    run: () => ({
      service: "zyhuka-api",
      version: "0.1.0",
      uptime_seconds: Math.floor(process.uptime()),
      runtime: process.version,
      memory_rss_bytes: process.memoryUsage().rss,
    }),
  },
];

const snippetInputSchema = {
  type: "string",
  maxLength: 4096,
  description: "Argumen yang diteruskan ke snippet (URL, kata kunci, atau teks).",
};

const snippetFilePattern = /(?:readFileSync|createReadStream)\s*\(/i;
const snippetMediaPathPattern =
  /['"`][^'"`]+\.(?:png|jpe?g|webp|gif|bmp|mp3|mp4|wav|ogg|m4a|webm|pdf)['"`]/i;

function snippetPaths(paths, snippets) {
  for (const item of snippets) {
    if (!item.code) continue;
    const tag = (item.tags || []).find((value) => value.length > 1) || "snippets";
    const needsFile =
      snippetFilePattern.test(item.code) &&
      snippetMediaPathPattern.test(item.code);
    const sample = sampleFor(item, needsFile);
    const base = {
      "x-sample": sample,
      "x-input-file": needsFile,
      tags: [`Komunitas · ${tag.toLowerCase()}`],
      summary: item.description?.slice(0, 110) || item.title,
      description: `${item.title}\n\nEndpoint komunitas \`${item.slug}\` oleh ${item.author} (${item.language}). Dijalankan di sandbox terisolasi.${needsFile ? " Snippet ini memakai file lokal; bila perlu, kirim POST dengan field `file` berisi base64." : ""}`,
      responses: {
        200: { description: "Hasil eksekusi snippet; success=true dan data.result berisi output." },
        404: { description: "Slug snippet tidak dikenal." },
        422: {
          description:
            "Snippet gagal dijalankan (success=false). error.code: SNIPPET_ERROR, TIMEOUT, INPUT_REQUIRED, INPUT_FILE_REQUIRED, UPSTREAM_BLOCKED atau UPSTREAM_UNREACHABLE.",
        },
        429: { description: "Terlalu banyak request." },
        503: { description: "Runtime snippet sedang penuh." },
      },
    };
    paths[`/api/${item.slug}`] = {
      get: {
        ...base,
        parameters: [
          {
            name: "input",
            in: "query",
            required: false,
            schema: snippetInputSchema,
            example: sample.input || undefined,
          },
        ],
      },
      post: {
        ...base,
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  input: { ...snippetInputSchema, example: sample.input || undefined },
                  args: {
                    type: "array",
                    items: { type: "string" },
                    maxItems: 8,
                    example: sample.args.length ? sample.args : undefined,
                  },
                  ...(needsFile && {
                    file: {
                      type: "object",
                      description:
                        "File yang dibaca snippet (gambar, audio, atau video). Kirim sebagai { name, data } dengan data berupa base64 tanpa awalan data:. Maksimal 5 MB.",
                      required: ["name", "data"],
                      properties: {
                        name: {
                          type: "string",
                          maxLength: 200,
                          example: sample.file?.name || "image.jpg",
                        },
                        data: { type: "string", description: "Isi file dalam base64." },
                      },
                    },
                  }),
                },
              },
            },
          },
        },
      },
    };
  }
}

export function openapi(origin, snippets = []) {
  const paths = {};
  for (const route of routes) {
    const input = {
      type: "object",
      additionalProperties: false,
      properties: route.properties,
      required: route.required,
    };
    const base = {
      tags: [route.tag],
      summary: route.summary,
      ...(route.description ? { description: route.description } : {}),
      responses: {
        200: {
          description: "Hasil endpoint; success=true dan data berisi hasil.",
        },
        400: { description: "Input tidak valid." },
        429: { description: "Terlalu banyak request." },
      },
    };
    paths[route.path] = {
      get: {
        ...base,
        parameters: Object.entries(route.properties).map(([name, schema]) => ({
          name,
          in: "query",
          required: route.required.includes(name),
          schema,
          example:
            schema.example ??
            schema.default ??
            (name === "text" ? "Halo Zyhuka" : undefined),
        })),
      },
      post: {
        ...base,
        requestBody: {
          required: true,
          content: { "application/json": { schema: input } },
        },
      },
    };
  }
  paths["/api/snippets"] = {
    get: {
      tags: ["Komunitas"],
      summary: "Katalog seluruh endpoint komunitas (cari, filter tag/bahasa, paginasi)",
      parameters: [
        { name: "q", in: "query", schema: { type: "string", maxLength: 80 } },
        { name: "tag", in: "query", schema: { type: "string", maxLength: 40 } },
        { name: "language", in: "query", schema: { type: "string", maxLength: 30 } },
        { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
        { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 24 } },
        { name: "sort", in: "query", schema: { type: "string", enum: ["title", "views", "newest"], default: "title" } },
      ],
      responses: { 200: { description: "Daftar snippet + facet tag." } },
    },
  };
  paths["/api/snippets/stats"] = {
    get: {
      tags: ["Komunitas"],
      summary: "Statistik katalog dan runtime endpoint komunitas",
      responses: { 200: { description: "Statistik sinkronisasi, bahasa, dan eksekusi." } },
    },
  };
  paths["/api/{slug}/source"] = {
    get: {
      tags: ["Komunitas"],
      summary: "Kode sumber satu endpoint komunitas",
      parameters: [
        { name: "slug", in: "path", required: true, schema: { type: "string" } },
      ],
      responses: { 200: { description: "Metadata + kode snippet." }, 404: { description: "Tidak ditemukan." } },
    },
  };
  snippetPaths(paths, snippets);
  return {
    openapi: "3.0.3",
    info: {
      title: "API ZYHUKA",
      version: "0.2.0",
      description:
        "Endpoint mandiri yang telah diimplementasikan. Tidak meneruskan request ke API referensi.",
    },
    servers: [{ url: origin }],
    paths,
  };
}
