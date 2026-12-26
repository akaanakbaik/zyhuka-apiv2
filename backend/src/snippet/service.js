// Catalog + execution service for the Kaai Code Snippet library.
// PostgreSQL is the durable copy, memory the hot copy, Redis optional cache.
import { fetchLibrary } from "./catalog.js";
import { SnippetSandbox } from "./sandbox.js";

const REFRESH_MS = 24 * 60 * 60 * 1000;

export class SnippetService {
  constructor({ store, cache = null, logger = null, refreshMs = REFRESH_MS, sandbox = {}, autoSync = true } = {}) {
    this.autoSync = autoSync;
    this.store = store;
    this.cache = cache;
    this.logger = logger;
    this.refreshMs = refreshMs;
    this.sandbox = new SnippetSandbox(sandbox);
    this.items = new Map();
    this.tags = new Map();
    this.syncedAt = null;
    this.syncing = null;
    this.lastError = null;
    this.counters = { runs: 0, ok: 0, failed: 0, timeout: 0, total_ms: 0 };
    this.perSnippet = new Map();
  }

  async start() {
    try {
      const rows = await this.store.loadSnippets();
      this.#index(rows);
    } catch (error) {
      this.lastError = error.message;
      this.logger?.error({ code: "SNIPPET_LOAD_FAILED" }, "Gagal memuat katalog snippet");
    }
    if (!this.autoSync) return this;
    const stale = !this.syncedAt || Date.now() - this.syncedAt > this.refreshMs;
    if (stale) this.sync().catch(() => {});
    const timer = setInterval(() => this.sync().catch(() => {}), this.refreshMs);
    timer.unref();
    return this;
  }

  #index(rows) {
    this.items = new Map(rows.map((row) => [row.slug, row]));
    this.tags = new Map();
    for (const row of rows)
      for (const tag of row.tags || [])
        this.tags.set(tag, (this.tags.get(tag) || 0) + 1);
    this.syncedAt = rows.reduce(
      (latest, row) => Math.max(latest, Date.parse(row.synced_at) || 0),
      0,
    ) || null;
  }

  async sync() {
    if (this.syncing) return this.syncing;
    this.syncing = (async () => {
      const started = Date.now();
      try {
        const snippets = await fetchLibrary({
          onProgress: (note) =>
            this.logger?.info({ code: "SNIPPET_SYNC_PROGRESS", note }, "Sinkronisasi snippet"),
        });
        if (snippets.length) await this.store.saveSnippets(snippets);
        const rows = await this.store.loadSnippets();
        this.#index(rows);
        this.lastError = null;
        if (this.cache?.client?.status === "ready")
          await this.cache.client
            .set("zyhuka:snippet_meta", JSON.stringify({ synced_at: this.syncedAt, total: this.items.size }), "EX", 86400)
            .catch(() => {});
        return { total: this.items.size, duration_ms: Date.now() - started };
      } catch (error) {
        this.lastError = error.message;
        this.logger?.error({ code: "SNIPPET_SYNC_FAILED" }, "Sinkronisasi katalog snippet gagal");
        throw error;
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }

  list({ q = "", tag = "", language = "", page = 1, limit = 24, sort = "title" } = {}) {
    const needle = q.trim().toLowerCase();
    let items = [...this.items.values()];
    if (needle)
      items = items.filter(
        (item) =>
          item.slug.includes(needle) ||
          item.title.toLowerCase().includes(needle) ||
          item.description.toLowerCase().includes(needle) ||
          (item.tags || []).some((value) => value.toLowerCase().includes(needle)),
      );
    if (tag) items = items.filter((item) => (item.tags || []).includes(tag));
    if (language) items = items.filter((item) => item.language === language);
    const comparators = {
      title: (a, b) => a.title.localeCompare(b.title),
      views: (a, b) => b.views - a.views,
      newest: (a, b) => String(b.upstream_updated).localeCompare(String(a.upstream_updated)),
    };
    items.sort(comparators[sort] || comparators.title);
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 24));
    const safePage = Math.max(1, Number(page) || 1);
    const total = items.length;
    return {
      total,
      page: safePage,
      limit: safeLimit,
      total_pages: Math.max(1, Math.ceil(total / safeLimit)),
      tags: [...this.tags.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, tag || needle ? 60 : 30)
        .map(([name, count]) => ({ name, count })),
      items: items
        .slice((safePage - 1) * safeLimit, safePage * safeLimit)
        .map(({ code, ...rest }) => ({ ...rest, has_code: Boolean(code) })),
    };
  }

  get(slug, { withCode = true } = {}) {
    const item = this.items.get(slug);
    if (!item) return null;
    if (withCode) return item;
    const { code, ...rest } = item;
    return { ...rest, has_code: Boolean(code) };
  }

  stats() {
    const languages = {};
    for (const item of this.items.values())
      languages[item.language] = (languages[item.language] || 0) + 1;
    return {
      total: this.items.size,
      languages,
      tags: this.tags.size,
      with_code: [...this.items.values()].filter((item) => item.code).length,
      synced_at: this.syncedAt ? new Date(this.syncedAt).toISOString() : null,
      upstream: "https://codes-snippet.kaai.my.id",
      last_error: this.lastError,
      runtime: this.sandbox.stats(),
      runs: {
        ...this.counters,
        avg_ms: this.counters.runs
          ? Math.round(this.counters.total_ms / this.counters.runs)
          : 0,
      },
    };
  }

  async run(slug, { input = "", args = [], file = null } = {}) {
    const classify = (message) => {
      const text = String(message || "");
      if (/ENOENT.*open|image must be a buffer/i.test(text)) return "INPUT_FILE_REQUIRED";
      if (/(is required|parameter .*valid|harus berupa|diperlukan|tidak valid|invalid url|invalid phone|process\.exit)/i.test(text))
        return "INPUT_REQUIRED";
      if (/(\b403\b|\b429\b|\b451\b|cf token|recaptcha|turnstile|just a moment|access denied)/i.test(text))
        return "UPSTREAM_BLOCKED";
      if (/(ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|certificate|socket disconnected)/i.test(text))
        return "UPSTREAM_UNREACHABLE";
      return "SNIPPET_ERROR";
    };
    const item = this.items.get(slug);
    if (!item) throw Object.assign(new Error(`Snippet "${slug}" tidak ditemukan.`), { statusCode: 404 });
    if (!item.code) throw Object.assign(new Error("Snippet ini tidak memiliki kode."), { statusCode: 422 });
    const started = Date.now();
    const rawInput = typeof input === "string" ? input : "";
    // An omitted parameter falls back to the demo value the author used, so a
    // bare GET /api/<slug> still returns data instead of an empty scrape.
    const effectiveInput = rawInput === "" && item.sample_input ? item.sample_input : rawInput;
    const filePayload =
      file && typeof file.data === "string" && file.data
        ? { name: typeof file.name === "string" ? file.name : "input.bin", data: file.data }
        : null;
    const result = await this.sandbox.run({
      code: item.code,
      slug,
      input: effectiveInput,
      args: Array.isArray(args) ? args : [],
      file: filePayload,
    });
    const duration = Date.now() - started;
    this.counters.runs += 1;
    this.counters.total_ms += duration;
    if (result.ok) this.counters.ok += 1;
    else if (result.code === "TIMEOUT") this.counters.timeout += 1;
    else this.counters.failed += 1;
    const stat = this.perSnippet.get(slug) || { runs: 0, ok: 0, last_status: null, last_ms: 0 };
    stat.runs += 1;
    stat.ok += result.ok ? 1 : 0;
    stat.last_status = result.ok ? "ok" : result.code || "error";
    stat.last_ms = duration;
    this.perSnippet.set(slug, stat);
    if (this.cache?.client?.status === "ready")
      this.cache.client
        .setex(`zyhuka:snippet:${slug}`, 300, JSON.stringify(result).slice(0, 200000))
        .catch(() => {});
    return {
      slug,
      title: item.title,
      input: effectiveInput,
      injected_input: Boolean(result.injected),
      duration_ms: duration,
      cached: false,
      ...(result.ok
        ? {
            result: result.result,
            logs: result.logs || [],
            file: result.file || null,
            input_files: result.input_files || [],
          }
        : {
            error: {
              code:
                result.code && result.code !== "SNIPPET_ERROR"
                  ? result.code
                  : classify(result.error),
              message: result.error,
            },
          }),
    };
  }
}
