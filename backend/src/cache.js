import Redis from "ioredis";

// Redis is a hot cache in front of PostgreSQL, never the source of truth.
// If it is unavailable the API keeps serving from memory + PostgreSQL.
export function createCache(url) {
  if (!url) return null;
  const client = new Redis(url, {
    lazyConnect: true,
    connectTimeout: 3000,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
  });
  let healthy = false;
  let lastError = null;
  client.on("ready", () => {
    healthy = true;
    lastError = null;
  });
  client.on("error", (error) => {
    healthy = false;
    lastError = error;
  });
  client.on("end", () => {
    healthy = false;
  });
  const connect = client.connect().catch(() => {
    healthy = false;
  });
  const safe = (promise) =>
    Promise.resolve(promise).catch(() => {
      healthy = false;
      return null;
    });
  const recentKey = "zyhuka:recent_events";
  return {
    client,
    status: () => (healthy ? "ready" : "unavailable"),
    lastError: () => lastError?.code || null,
    async ready() {
      await connect;
      return healthy;
    },
    async ping() {
      if (!healthy) return false;
      try {
        await client.ping();
        return true;
      } catch {
        healthy = false;
        return false;
      }
    },
    async pushEvent(event) {
      if (!healthy) return;
      await safe(
        client
          .multi()
          .lpush(recentKey, JSON.stringify(event))
          .ltrim(recentKey, 0, 199)
          .exec(),
      );
    },
    async recent(limit) {
      if (!healthy) return [];
      const rows = await safe(client.lrange(recentKey, 0, Math.max(0, limit - 1)));
      if (!rows) return [];
      const items = [];
      for (const row of rows) {
        try {
          items.push(JSON.parse(row));
        } catch {
          // Ignore a corrupt entry instead of failing the endpoint.
        }
      }
      return items;
    },
    async close() {
      await safe(client.quit());
      client.disconnect();
    },
  };
}
