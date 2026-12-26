import { buildApp } from "./app.js";
import { PostgresStore, MemoryStore } from "./store.js";
import { createCache } from "./cache.js";

const memoryStore = !process.env.DATABASE_URL && process.env.ALLOW_MEMORY_STORE === "1";
if (!process.env.DATABASE_URL && !memoryStore)
  throw new Error("DATABASE_URL is required (or set ALLOW_MEMORY_STORE=1 for local development)");
const publicOrigin = new URL(
  process.env.PUBLIC_ORIGIN || "http://127.0.0.1:3100",
).origin;
const allowedOrigins = (
  process.env.CORS_ORIGINS || "https://zyhuka-apiv2.vercel.app"
)
  .split(",")
  .map((value) => new URL(value.trim()).origin);
// This mode assumes the container port is only reachable through the loopback
// binding / its own isolated Docker network. The host proxy must replace XFF.
const trustProxy =
  process.env.TRUST_PROXY === "private"
    ? [
        "127.0.0.0/8",
        "::1/128",
        "10.0.0.0/8",
        "172.16.0.0/12",
        "192.168.0.0/16",
      ]
    : false;
const store = memoryStore ? new MemoryStore() : new PostgresStore(process.env.DATABASE_URL);
// Redis is optional: without REDIS_URL the API still works (memory + PostgreSQL).
const cache = createCache(process.env.REDIS_URL);
if (cache) await cache.ready();
const intEnv = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};
let app;
try {
  app = await buildApp({
    store,
    origin: publicOrigin,
    allowedOrigins,
    trustProxy,
    logger: { level: "info" },
    // Flexible monitoring tuning, all via environment variables.
    socketMs: intEnv("MONITOR_SOCKET_MS", 2000),
    flushMs: intEnv("MONITOR_FLUSH_MS", 10000),
    heartbeatMs: intEnv("MONITOR_HEARTBEAT_MS", 15000),
    maxWsClients: intEnv("MONITOR_MAX_WS_CLIENTS", 25),
    recentLimit: intEnv("MONITOR_RECENT_LIMIT", 50),
    historyDays: intEnv("MONITOR_HISTORY_DAYS", 30),
    rateMax: intEnv("RATE_MAX_PER_MINUTE", 120),
    cache,
  });
  await app.listen({
    host: process.env.HOST || "127.0.0.1",
    port: Number(process.env.PORT || 3100),
  });
  if (memoryStore)
    app.log.warn("MemoryStore active: metrics are not persisted. Local development only.");
} catch (error) {
  console.error(
    JSON.stringify({
      event: "zyhuka_startup_failed",
      code: error.code || "STARTUP_ERROR",
    }),
  );
  await store.close();
  if (cache) await cache.close();
  process.exit(1);
}
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 15000);
  deadline.unref();
  try {
    await app.close();
    if (cache) await cache.close();
    clearTimeout(deadline);
  } catch {
    process.exitCode = 1;
  }
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
