import Fastify, { LogController } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { routes, openapi } from "./routes.js";
import { Metrics } from "./metrics.js";
import { SnippetService } from "./snippet/service.js";

export async function buildApp({
  store,
  origin = "http://127.0.0.1:3100",
  allowedOrigins = ["https://zyhuka-apiv2.vercel.app"],
  logger = false,
  trustProxy = false,
  rateMax = 120,
  flushMs = 10000,
  socketMs = 2000,
  heartbeatMs = 15000,
  maxWsClients = 25,
  recentLimit = 50,
  historyDays = 30,
  cache = null,
  autoSyncSnippets = true,
} = {}) {
  if (!store) throw new Error("A database store is required");
  socketMs = Math.min(30000, Math.max(250, Number(socketMs) || 2000));
  flushMs = Math.min(60000, Math.max(1000, Number(flushMs) || 10000));
  heartbeatMs = Math.min(60000, Math.max(2000, Number(heartbeatMs) || 15000));
  maxWsClients = Math.min(200, Math.max(1, Number(maxWsClients) || 25));
  await store.migrate(routes);
  const metrics = new Metrics(routes, await store.load(), { recentLimit, historyDays });
  const app = Fastify({
    logger,
    logController: new LogController({ disableRequestLogging: () => true }),
    bodyLimit: 8 * 1024 * 1024,
    requestTimeout: 15000,
    // Long snippet runs must outlive the sandbox timeout (25 s default).
    connectionTimeout: 65000,
    trustProxy,
    ajv: { customOptions: { removeAdditional: false } },
  });
  let databaseHealthy = true,
    lastSaveError = null,
    flushing = null;
  app.decorate("metrics", metrics);
  async function flush() {
    if (flushing) return flushing;
    const pendingEvents = metrics.drainEvents();
    flushing = (async () => {
      if (pendingEvents.length && store.saveEvents) await store.saveEvents(pendingEvents);
      await store.save(metrics.checkpoint());
    })()
      .then(() => {
        databaseHealthy = true;
        lastSaveError = null;
      })
      .catch((error) => {
        databaseHealthy = false;
        lastSaveError = error;
        app.log.error(
          { code: error.code || "DB_CHECKPOINT_FAILED" },
          "Zyhuka metrics checkpoint failed",
        );
      })
      .finally(() => {
        flushing = null;
      });
    return flushing;
  }
  app.decorate("flushMetrics", flush);
  await app.register(cors, {
    origin: (value, callback) =>
      callback(null, !value || allowedOrigins.includes(value)),
    credentials: false,
    methods: ["GET", "POST", "OPTIONS"],
    maxAge: 600,
  });
  await app.register(rateLimit, {
    max: rateMax,
    timeWindow: "1 minute",
    allowList: (request) =>
      ["/healthz", "/readyz"].includes(request.routeOptions.url),
  });
  await app.register(websocket, {
    options: { maxPayload: 1024, perMessageDeflate: false },
  });

  app.addHook("onRequest", async () => metrics.begin());
  app.addHook("onResponse", async (request, reply) => {
    metrics.end();
    const path = request.routeOptions.url;
    if (
      ["/healthz", "/readyz", "/api/openapi.json", "/ws"].includes(path) ||
      path?.startsWith("/api/monitor/") ||
      request.method === "OPTIONS"
    )
      return;
    metrics.record(path, request.method, reply.statusCode, reply.elapsedTime);
    // Mirror the event into Redis so /api/monitor/recent stays fast and
    // survives an API restart even before the PostgreSQL flush happens.
    if (cache)
      cache.pushEvent({
        ts: new Date().toISOString(),
        method: request.method,
        endpoint: path,
        ip: "not collected",
        user_agent: "not collected",
        status: reply.statusCode,
        latency_ms: Math.max(0, Math.round(reply.elapsedTime)),
      });
  });
  app.addHook("onSend", async (request, reply, payload) => {
    if (request.routeOptions.url !== "/api/openapi.json")
      reply.header("Cache-Control", "no-store");
    return payload;
  });
  app.setErrorHandler((error, request, reply) => {
    const status =
      error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;
    if (status >= 500)
      app.log.error(
        { code: error.code || "INTERNAL_ERROR", requestId: request.id },
        "Zyhuka API request failed",
      );
    reply.code(status).send({
      success: false,
      error: {
        code:
          status === 429
            ? "RATE_LIMITED"
            : status === 404
              ? "NOT_FOUND"
              : status === 422
                ? "UNPROCESSABLE"
                : status === 502
                  ? "UPSTREAM_ERROR"
                  : status === 503
                    ? "RUNTIME_BUSY"
                    : status >= 500
                    ? "INTERNAL_ERROR"
                    : "INVALID_REQUEST",
        message:
          status === 429
            ? "Terlalu banyak request. Coba lagi sebentar."
            : status === 404 ||
                 status === 422 ||
                 status === 502 ||
                 status === 503
              ? String(error.message || "Permintaan tidak dapat diproses.")
              : status >= 500
                ? "Terjadi kesalahan server."
                : "Parameter atau format request tidak valid.",
      },
      request_id: request.id,
    });
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "Endpoint belum tersedia di backend Zyhuka.",
      },
    }),
  );
  app.get("/healthz", () => ({
    success: true,
    service: "zyhuka-api",
    version: "0.1.0",
  }));
  app.get("/readyz", async (request, reply) => {
    try {
      await store.ping();
      databaseHealthy = true;
      return { success: true, database: "ready" };
    } catch {
      databaseHealthy = false;
      return reply.code(503).send({ success: false, database: "unavailable" });
    }
  });
  // Community snippet library: catalog in PostgreSQL, execution in a sandbox.
  const snippets = new SnippetService({
    store,
    cache,
    logger: app.log,
    autoSync: autoSyncSnippets,
    sandbox: {
      concurrency: Number(process.env.SNIPPET_CONCURRENCY) || 4,
      timeoutMs: Number(process.env.SNIPPET_TIMEOUT_MS) || 25000,
    },
  });
  await snippets.start();
  app.decorate("snippets", snippets);
  const catalogQuery = (properties) => ({
    type: "object",
    additionalProperties: false,
    properties,
  });
  app.get(
    "/api/snippets",
    {
      schema: {
        querystring: catalogQuery({
          q: { type: "string", maxLength: 80 },
          tag: { type: "string", maxLength: 40 },
          language: { type: "string", maxLength: 30 },
          page: { type: "integer", minimum: 1 },
          limit: { type: "integer", minimum: 1, maximum: 100 },
          sort: { type: "string", enum: ["title", "views", "newest"] },
        }),
      },
    },
    (request) => ({ success: true, data: snippets.list(request.query) }),
  );
  app.get("/api/snippets/stats", () => ({ success: true, data: snippets.stats() }));
  app.get(
    "/api/:slug/source",
    {
      schema: {
        params: {
          type: "object",
          required: ["slug"],
          properties: { slug: { type: "string", maxLength: 120 } },
        },
      },
    },
    (request, reply) => {
      const item = snippets.get(request.params.slug);
      if (!item)
        return reply.code(404).send({
          success: false,
          error: { code: "SNIPPET_NOT_FOUND", message: "Snippet tidak ditemukan." },
        });
      return { success: true, data: item };
    },
  );
  const runSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      input: { type: "string", maxLength: 4096 },
      args: { type: "array", items: { type: "string" }, maxItems: 8 },
      // Base64 file for snippets that read a local image/audio path.
      file: {
        type: "object",
        additionalProperties: false,
        required: ["data"],
        properties: {
          name: { type: "string", maxLength: 160 },
          data: { type: "string", maxLength: 7_500_000 },
        },
      },
    },
  };
  for (const method of ["GET", "POST"])
    app.route({
      method,
      url: "/api/:slug",
      schema: {
        params: {
          type: "object",
          required: ["slug"],
          properties: { slug: { type: "string", maxLength: 120 } },
        },
        [method === "GET" ? "querystring" : "body"]: runSchema,
      },
      config: {
        rateLimit: {
          max: Math.min(Math.max(Number(process.env.SNIPPET_RATE_MAX) || 30, 1), 5000),
          timeWindow: "1 minute",
        },
      },
      handler: async (request, reply) => {
        const input = method === "GET" ? request.query : request.body || {};
        const data = await snippets.run(request.params.slug, input);
        if (data.error)
          return reply.code(422).send({
            success: false,
            error: {
              code: data.error.code,
              message: data.error.message,
              slug: data.slug,
              duration_ms: data.duration_ms,
            },
            request_id: request.id,
          });
        return { success: true, data, request_id: request.id };
      },
    });
  app.get("/api/openapi.json", (request, reply) =>
    reply
      .header("Cache-Control", "public, max-age=60")
      .send(openapi(origin, [...snippets.items.values()])),
  );
  for (const route of routes) {
    const input = {
      type: "object",
      additionalProperties: false,
      properties: route.properties,
      required: route.required,
    };
    for (const method of ["GET", "POST"])
      app.route({
        method,
        url: route.path,
        schema: { [method === "GET" ? "querystring" : "body"]: input },
        handler: async (request) => ({
          success: true,
          data: await route.run(
            method === "GET" ? request.query : request.body,
          ),
          request_id: request.id,
        }),
      });
  }
  function snapshotObject() {
    const result = metrics.snapshot(app.websocketServer.clients.size);
    if (!databaseHealthy) {
      result.healthy_nodes = 0;
      result.nodes[0].status = "degraded";
    }
    result.monitoring.database = databaseHealthy ? "ready" : "unavailable";
    result.monitoring.cache = cache ? cache.status() : "not configured";
    result.monitoring.generated_at = new Date().toISOString();
    return result;
  }
  function snapshot() {
    return JSON.stringify(snapshotObject());
  }
  // Flexible HTTP monitoring API: same live data as the WebSocket frame,
  // queryable without keeping a socket open. All responses are no-store.
  const monitorQuery = (properties) => ({
    type: "object",
    additionalProperties: false,
    properties,
  });
  app.get("/api/monitor/snapshot", (request, reply) =>
    reply.send({ success: true, data: snapshotObject() }),
  );
  app.get("/api/monitor/health", (request, reply) => {
    const frame = snapshotObject();
    return reply.send({
      success: true,
      data: {
        healthy_nodes: frame.healthy_nodes,
        total_nodes: frame.total_nodes,
        database: frame.monitoring.database,
        cache: frame.monitoring.cache,
        uptime_sec: frame.monitoring.uptime_sec,
        active_connections: frame.monitoring.active_connections,
        active_requests: frame.monitoring.active_requests,
        generated_at: frame.monitoring.generated_at,
      },
    });
  });
  app.get(
    "/api/monitor/endpoints",
    {
      schema: {
        querystring: monitorQuery({
          q: { type: "string", maxLength: 100 },
          sort: { type: "string", enum: ["requests", "errors", "latency", "success_rate"] },
          order: { type: "string", enum: ["asc", "desc"] },
          min_requests: { type: "integer", minimum: 0 },
          limit: { type: "integer", minimum: 1, maximum: 200 },
          offset: { type: "integer", minimum: 0 },
        }),
      },
    },
    (request) => {
      const { q = "", sort = "requests", order = "desc", min_requests = 0, limit = 200, offset = 0 } = request.query;
      const key = { requests: (v) => v.requests, errors: (v) => v.requests - v.success_rate * v.requests / 100, latency: (v) => v.avg_latency_ms, success_rate: (v) => v.success_rate }[sort];
      let items = snapshotObject().endpoint_catalog.filter(
        (item) => item.requests >= min_requests && (!q || item.endpoint.includes(q)),
      );
      items.sort((a, b) => (key(a) - key(b)) * (order === "asc" ? 1 : -1));
      const total = items.length;
      items = items.slice(offset, offset + limit);
      return { success: true, data: { total, offset, limit, items } };
    },
  );
  app.get(
    "/api/monitor/recent",
    { schema: { querystring: monitorQuery({ limit: { type: "integer", minimum: 1, maximum: 200 } }) } },
    async (request) => {
      const limit = request.query.limit ?? 50;
      const frame = snapshotObject();
      // Redis first (cross-restart, newest), then in-memory, then PostgreSQL.
      const hot = cache ? await cache.recent(limit) : [];
      const seen = new Set(hot.map((item) => `${item.ts}|${item.endpoint}|${item.status}`));
      let items = [
        ...hot,
        ...frame.data.traffic.recent_requests.filter(
          (item) => !seen.has(`${item.ts}|${item.endpoint}|${item.status}`),
        ),
      ].slice(0, limit);
      if (items.length < limit && store.loadEvents) {
        try {
          const persisted = await store.loadEvents(limit);
          const known = new Set(items.map((item) => `${item.ts}|${item.endpoint}|${item.status}`));
          items = [...items, ...persisted.filter((item) => !known.has(`${item.ts}|${item.endpoint}|${item.status}`))].slice(0, limit);
        } catch {}
      }
      return { success: true, data: { total: items.length, items: items.slice(0, limit) } };
    },
  );
  app.get(
    "/api/monitor/history",
    { schema: { querystring: monitorQuery({ days: { type: "integer", minimum: 1, maximum: 90 } }) } },
    (request) => {
      const days = request.query.days ?? historyDays;
      const frame = snapshotObject();
      const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
      const pick = (map) => Object.fromEntries(Object.entries(map).filter(([day]) => day >= cutoff));
      return { success: true, data: { days, request_history: pick(frame.data.metrics.request_history), error_history: pick(frame.data.errors.error_history) } };
    },
  );
  app.get("/api/monitor/traffic", (request, reply) => {
    const frame = snapshotObject();
    return reply.send({ success: true, data: { status_buckets: frame.data.traffic.status_buckets, by_method: frame.data.traffic.by_method, endpoint_hits: frame.data.traffic.endpoint_hits, endpoint_hourly_24h: frame.data.traffic.endpoint_hourly_24h, monitoring: frame.monitoring } });
  });
  app.get(
    "/ws",
    {
      websocket: true,
      preValidation: async (request, reply) => {
        if (
          request.headers.origin &&
          !allowedOrigins.includes(request.headers.origin)
        )
          return reply.code(403).send({ success: false });
        if (app.websocketServer.clients.size >= maxWsClients)
          return reply.code(503).send({ success: false });
      },
    },
    (socket) => {
      socket.on("error", () => {});
      socket.isAlive = true;
      socket.on("pong", () => { socket.isAlive = true; });
      socket.on("message", (raw) => {
        const text = raw.toString().trim();
        if (text === "ping" || text === '{"type":"ping"}') {
          if (socket.readyState === 1) socket.send(JSON.stringify({ type: "pong", ts: new Date().toISOString() }));
          return;
        }
        socket.close(1008, "Server-push stream only");
      });
      // Give injection/real clients a chance to attach their message listeners.
      setImmediate(() => {
        if (socket.readyState === 1) socket.send(snapshot());
      });
    },
  );
  const flushTimer = setInterval(flush, flushMs);
  flushTimer.unref();
  const socketTimer = setInterval(() => {
    if (!app.websocketServer.clients.size) return;
    const payload = snapshot();
    for (const socket of app.websocketServer.clients) {
      if (socket.bufferedAmount > 65536) {
        socket.close(1013, "Client too slow");
        continue;
      }
      if (socket.readyState === 1) socket.send(payload);
    }
  }, socketMs);
  socketTimer.unref();
  const heartbeatTimer = setInterval(() => {
    for (const socket of app.websocketServer.clients) {
      if (socket.isAlive === false) { socket.terminate(); continue; }
      socket.isAlive = false;
      if (socket.readyState === 1 && socket.ping) socket.ping();
    }
  }, heartbeatMs);
  heartbeatTimer.unref();
  app.addHook("preClose", async () => {
    clearInterval(flushTimer);
    clearInterval(socketTimer);
    clearInterval(heartbeatTimer);
    for (const socket of app.websocketServer.clients) socket.terminate();
  });
  app.addHook("onClose", async () => {
    if (flushing) await flushing;
    await flush();
    await store.close();
    if (lastSaveError)
      app.log.error(
        { code: "DB_FINAL_CHECKPOINT_FAILED" },
        "Metrics since the last successful checkpoint may be lost",
      );
  });
  return app;
}
