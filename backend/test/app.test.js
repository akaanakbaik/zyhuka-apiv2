import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { buildApp } from "../src/app.js";

class MemoryStore {
  async migrate(routes) {
    this.routes = routes;
  }
  async ping() {
    if (this.unavailable) throw new Error("offline");
  }
  async load() {
    return this.saved ?? null;
  }
  async save(value) {
    this.saved = structuredClone(value);
  }
  async loadSnippets() {
    return this.snippets ?? [];
  }
  async saveSnippets(items) {
    this.snippets = structuredClone(items);
  }
  async close() {
    this.closed = true;
  }
}

const demo = {
  slug: "demo-snippet",
  title: "Demo snippet",
  description: "Menjumlahkan dua angka.",
  language: "javascript",
  tags: ["tools"],
  author: "tester",
  views: 3,
  copies: 1,
  code: 'return Number("2") + 3;',
  sample_input: null,
  upstream_updated: null,
  synced_at: new Date().toISOString(),
};

const chatDemo = {
  ...demo,
  slug: "demo-chat",
  title: "Demo chat",
  description: "Membaca pesan terakhir dari objek messages.",
  tags: ["ai"],
  code: 'const reply = ({ messages }) => messages[messages.length - 1].content;\nreturn reply({ messages: [{ role: "user", content: "hi!" }] });',
};

test("standalone endpoints validate input, expose a truthful catalog and persist aggregates", async (t) => {
  const store = new MemoryStore();
  store.snippets = [demo, chatDemo];
  const app = await buildApp({ store, autoSyncSnippets: false });
  t.after(() => app.close());
  const spec = (await app.inject("/api/openapi.json")).json();
  assert.equal(Object.keys(spec.paths).length, 16);
  assert.ok(!spec.paths["/api/ai/duckai"]);
  assert.ok(spec.paths["/api/demo-snippet"].get);
  assert.equal(
    (await app.inject("/api/snippets/demo-snippet")).statusCode,
    404,
  );
  const imagined = await app.inject(
    "/api/kiyoraai?action=imagine&prompt=kucing%20lucu",
  );
  assert.equal(imagined.statusCode, 200);
  assert.match(imagined.json().data.result.url, /prompt=kucing%20lucu$/);
  const reset = await app.inject(
    "/api/kiyoraai?action=reset&session_id=unit-test",
  );
  assert.equal(reset.statusCode, 200);
  assert.equal(reset.json().data.message, "Session reset successfully");
  const catalog = (await app.inject("/api/snippets?limit=5")).json().data;
  assert.equal(catalog.total, 2);
  const listed = catalog.items.find((item) => item.slug === "demo-snippet");
  assert.ok(listed);
  assert.equal(listed.code, undefined);
  assert.equal((await app.inject("/api/snippets?q=zzz")).json().data.total, 0);
  assert.equal((await app.inject("/api/snippets/stats")).json().data.total, 2);
  assert.equal(
    (await app.inject("/api/missing-snippet")).statusCode,
    404,
  );
  const executed = (
    await app.inject("/api/demo-snippet?input=5")
  ).json();
  assert.equal(executed.data.result, 5);
  const chat = (await app.inject("/api/demo-chat?input=halo%20dunia")).json();
  assert.equal(chat.data.result, "halo dunia");
  assert.equal(chat.data.injected_input, true);
  assert.equal((await app.inject("/api/demo-snippet/source")).json().data.slug, "demo-snippet");
  assert.equal(
    (await app.inject("/api/ai/duckai?prompt=hello")).statusCode,
    404,
  );
  const encoded = (
    await app.inject("/api/tools/base64?text=Halo%20Zyhuka")
  ).json();
  assert.equal(encoded.data.result, "SGFsbyBaeWh1a2E=");
  const decoded = await app.inject({
    method: "POST",
    url: "/api/tools/base64",
    payload: { text: encoded.data.result, action: "decode" },
  });
  assert.equal(decoded.json().data.result, "Halo Zyhuka");
  assert.equal(
    (await app.inject("/api/tools/base64?text=!!!&action=decode")).statusCode,
    400,
  );
  assert.equal((await app.inject("/api/aio")).statusCode, 400);
  assert.equal((await app.inject("/api/ytdl")).statusCode, 400);
  assert.equal((await app.inject("/api/ytdl?url=https%3A%2F%2Fyoutube.com%2Fwatch%3Fv%3Dx&quality=abc")).statusCode, 400);
  assert.equal((await app.inject("/api/igdl")).statusCode, 400);
  assert.equal((await app.inject("/api/tools/tmailcloud")).statusCode, 400);
  assert.equal(
    (await app.inject("/api/tools/tmailcloud?mode=ngawur")).statusCode,
    400,
  );
  assert.equal((await app.inject("/api/tools/hash")).statusCode, 400);
  assert.equal(
    (await app.inject("/api/tools/hash?text=abc&algorithm=md5")).statusCode,
    400,
  );
  assert.equal(
    (await app.inject("/api/tools/hash?text=abc&unknown=1")).statusCode,
    400,
  );
  assert.equal(
    (await app.inject("/api/tools/hash?text=abc")).json().data.result,
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert.equal((await app.inject("/api/tools/uuid?count=11")).statusCode, 400);
  const uuids = (await app.inject("/api/tools/uuid?count=3")).json().data
    .result;
  assert.equal(new Set(uuids).size, 3);
  assert.match(
    uuids[0],
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  for (const level of [
    "noob",
    "easy",
    "medium",
    "hard",
    "extreme",
    "impossible5",
  ]) {
    const res = (await app.inject(`/api/games/maths?level=${level}`)).json();
    assert.equal(res.success, true);
    assert.ok(Number.isSafeInteger(res.data.answer));
    const [a, op, b] = res.data.question.split(" ");
    const expected =
      op === "+"
        ? +a + +b
        : op === "-"
          ? +a - +b
          : op === "×"
            ? +a * +b
            : +a / +b;
    assert.equal(res.data.answer, expected);
  }
  for (const [rawPath, item] of Object.entries(spec.paths)) {
    const path = rawPath.replace("{slug}", "demo-snippet");
    for (const method of Object.keys(item)) {
      const payload =
        path.includes("hash") || path.includes("base64")
          ? { text: "test" }
          : path === "/api/snippets"
            ? { q: "demo" }
            : {};
      const url = method === "get" && payload.text ? `${path}?text=test` : path;
      if (path === "/api/demo-snippet" && method === "get") continue; // executed above with a real input
      if (path === "/api/mimoai") continue; // needs a live MiMo cookie
      if (path === "/api/kiyoraai") continue; // calls the live upstream
      if (path === "/api/aio") continue; // calls the live AllDownloader upstream
      if (path === "/api/ytdl") continue; // calls the live SaveTube upstream
      if (path === "/api/igdl") continue; // calls the live Snapgram upstream
      if (path === "/api/tools/tmailcloud") continue; // calls the live TMailCloud upstream
      assert.equal(
        (
          await app.inject({
            method: method.toUpperCase(),
            url,
            ...(method === "post" ? { payload } : {}),
          })
        ).statusCode,
        200,
        `${method} ${path}`,
      );
    }
  }
  assert.equal((await app.inject("/readyz")).statusCode, 200);
  store.unavailable = true;
  assert.equal((await app.inject("/readyz")).statusCode, 503);
  assert.equal((await app.inject("/healthz")).statusCode, 200);
  store.unavailable = false;
  await app.flushMetrics();
  assert.ok(store.saved.counts["/api/tools/hash"].requests > 0);
  const checkpoint = JSON.stringify(store.saved);
  assert.ok(!checkpoint.includes("SGFsbyBaeWh1a2E="));
  assert.ok(!checkpoint.includes("user_agent"));
});

test("rate limits, body limits and CORS policies are applied", async (t) => {
  const app = await buildApp({ store: new MemoryStore(), rateMax: 2 });
  t.after(() => app.close());
  for (let i = 0; i < 2; i++)
    assert.equal((await app.inject("/api/tools/uuid")).statusCode, 200);
  assert.equal((await app.inject("/api/tools/uuid")).statusCode, 429);
  assert.equal((await app.inject("/healthz")).statusCode, 200);
  const allowed = await app.inject({
    url: "/healthz",
    headers: { origin: "https://zyhuka-apiv2.vercel.app" },
  });
  assert.equal(
    allowed.headers["access-control-allow-origin"],
    "https://zyhuka-apiv2.vercel.app",
  );
  const blocked = await app.inject({
    url: "/healthz",
    headers: { origin: "https://unrelated.example" },
  });
  assert.equal(blocked.headers["access-control-allow-origin"], undefined);
  const oversized = await app.inject({
    method: "POST",
    url: "/api/tools/hash",
    headers: { "content-type": "application/json" },
    payload: JSON.stringify({ text: "x".repeat(8_500_000) }),
    remoteAddress: "192.0.2.4",
  });
  assert.equal(oversized.statusCode, 413);
});

test("Monitor WebSocket sends the frontend contract with real counters and cleans up", async (t) => {
  const app = await buildApp({ store: new MemoryStore(), socketMs: 100 });
  t.after(() => app.close());
  await app.inject("/api/tools/uuid");
  await app.ready();
  const ws = await app.injectWS("/ws", {
    headers: { origin: "https://zyhuka-apiv2.vercel.app" },
  });
  t.after(() => ws.terminate());
  const [data] = await once(ws, "message");
  const frame = JSON.parse(data.toString());
  assert.equal(frame.type, "stats");
  assert.equal(frame.endpoint_catalog.length, 11);
  assert.equal(frame.data.metrics.total_requests, 1);
  assert.equal(
    frame.data.traffic.recent_requests[0].endpoint,
    "/api/tools/uuid",
  );
  assert.ok(
    !Number.isNaN(Date.parse(frame.data.traffic.recent_requests[0].ts)),
  );
  assert.equal(frame.data.traffic.recent_requests[0].ip, "not collected");
  assert.equal(frame.data.attacks.supported, false);
  assert.equal(frame.endpoint_catalog[0].aether.bayesian_confidence, "N/A");
  assert.ok(frame.monitoring.latency_percentiles_ms.samples >= 1);
  assert.ok(Number.isFinite(frame.monitoring.request_rate.per_minute_last_60s));
  ws.send("ping");
  const [pongRaw] = await once(ws, "message");
  const pong = JSON.parse(pongRaw.toString());
  assert.equal(pong.type, "pong");
});

test("HTTP monitoring API exposes live snapshot, endpoints, recent, history and traffic", async (t) => {
  const app = await buildApp({ store: new MemoryStore() });
  t.after(() => app.close());
  await app.inject("/api/tools/uuid");
  await app.inject("/api/tools/uuid");
  await app.inject("/api/tools/hash?text=abc");
  const snapshot = (await app.inject("/api/monitor/snapshot")).json();
  assert.equal(snapshot.success, true);
  assert.equal(snapshot.data.data.metrics.total_requests, 3);
  assert.equal(snapshot.data.data.traffic.by_method.GET, 3);
  assert.equal(snapshot.data.monitoring.database, "ready");
  const health = (await app.inject("/api/monitor/health")).json();
  assert.equal(health.data.healthy_nodes, 1);
  assert.ok(Number.isFinite(health.data.uptime_sec));
  const endpoints = (await app.inject("/api/monitor/endpoints?sort=requests&order=desc&limit=2")).json();
  assert.equal(endpoints.data.items.length, 2);
  assert.equal(endpoints.data.items[0].endpoint, "/api/tools/uuid");
  assert.equal(endpoints.data.items[0].requests, 2);
  const filtered = (await app.inject("/api/monitor/endpoints?q=hash")).json();
  assert.equal(filtered.data.total, 1);
  assert.equal(filtered.data.items[0].endpoint, "/api/tools/hash");
  const recent = (await app.inject("/api/monitor/recent?limit=2")).json();
  assert.equal(recent.data.items.length, 2);
  assert.equal(recent.data.items[0].endpoint, "/api/tools/hash");
  const history = (await app.inject("/api/monitor/history?days=1")).json();
  assert.ok(Object.values(history.data.request_history).reduce((a, b) => a + b, 0) >= 3);
  const traffic = (await app.inject("/api/monitor/traffic")).json();
  assert.equal(traffic.data.status_buckets["2xx"], 3);
  assert.equal(traffic.data.endpoint_hits["/api/tools/uuid"], 2);
  assert.equal((await app.inject("/api/monitor/endpoints?unknown=1")).statusCode, 400);
});
