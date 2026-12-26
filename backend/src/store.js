import pg from "pg";

export class PostgresStore {
  constructor(connectionString) {
    this.pool = new pg.Pool({
      connectionString,
      max: 5,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
      statement_timeout: 5000,
    });
    // Pool errors otherwise become unhandled events; readiness will expose failure.
    this.pool.on("error", () => {
      this.lastPoolError = true;
    });
  }
  async migrate(routes) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(1986021701)");
      await client.query(`CREATE TABLE IF NOT EXISTS zyhuka.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS zyhuka.endpoint_registry (path text PRIMARY KEY, category text NOT NULL, summary text NOT NULL, enabled boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now());
        CREATE TABLE IF NOT EXISTS zyhuka.runtime_checkpoint (id text PRIMARY KEY, payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'), updated_at timestamptz NOT NULL DEFAULT now());
        INSERT INTO zyhuka.schema_versions (version) VALUES (1) ON CONFLICT DO NOTHING;`);
      for (const route of routes)
        await client.query(
          "INSERT INTO zyhuka.endpoint_registry (path, category, summary, enabled) VALUES ($1,$2,$3,true) ON CONFLICT (path) DO UPDATE SET category=EXCLUDED.category, summary=EXCLUDED.summary, enabled=true, updated_at=now()",
          [route.path, route.tag, route.summary],
        );
      await client.query(
        "UPDATE zyhuka.endpoint_registry SET enabled=false WHERE NOT (path = ANY($1::text[]))",
        [routes.map((route) => route.path)],
      );
      await client.query(`CREATE TABLE IF NOT EXISTS zyhuka.request_events (id bigserial PRIMARY KEY, ts timestamptz NOT NULL, method text NOT NULL, endpoint text NOT NULL, status integer NOT NULL, latency_ms integer NOT NULL);
        CREATE INDEX IF NOT EXISTS request_events_ts_idx ON zyhuka.request_events (ts DESC);
        CREATE INDEX IF NOT EXISTS request_events_endpoint_idx ON zyhuka.request_events (endpoint, ts DESC);
        INSERT INTO zyhuka.schema_versions (version) VALUES (2) ON CONFLICT DO NOTHING;`);
      await client.query(`CREATE TABLE IF NOT EXISTS zyhuka.snippets (slug text PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', language text NOT NULL DEFAULT 'javascript', tags text[] NOT NULL DEFAULT '{}', author text NOT NULL DEFAULT 'unknown', views integer NOT NULL DEFAULT 0, copies integer NOT NULL DEFAULT 0, code text NOT NULL DEFAULT '', sample_input text, upstream_updated timestamptz, synced_at timestamptz NOT NULL DEFAULT now());
        CREATE INDEX IF NOT EXISTS snippets_tags_idx ON zyhuka.snippets USING gin (tags);
        INSERT INTO zyhuka.schema_versions (version) VALUES (3) ON CONFLICT DO NOTHING;`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async ping() {
    await this.pool.query("SELECT 1");
    this.lastPoolError = false;
  }
  async load() {
    return (
      (
        await this.pool.query(
          "SELECT payload FROM zyhuka.runtime_checkpoint WHERE id='metrics-v1'",
        )
      ).rows[0]?.payload ?? null
    );
  }
  async save(payload) {
    await this.pool.query(
      "INSERT INTO zyhuka.runtime_checkpoint (id,payload) VALUES ('metrics-v1',$1::jsonb) ON CONFLICT (id) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()",
      [JSON.stringify(payload)],
    );
  }
  async saveEvents(events) {
    if (!events.length) return;
    const values = [];
    const params = [];
    events.forEach((event, index) => {
      const base = index * 5;
      values.push(`($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5})`);
      params.push(event.ts, event.method, event.endpoint, event.status, event.latency_ms);
    });
    await this.pool.query(
      `INSERT INTO zyhuka.request_events (ts, method, endpoint, status, latency_ms) VALUES ${values.join(",")}`,
      params,
    );
    await this.pool.query("DELETE FROM zyhuka.request_events WHERE ts < now() - interval '7 days'");
  }
  async loadEvents(limit = 50) {
    const safe = Math.min(200, Math.max(1, Number(limit) || 50));
    const { rows } = await this.pool.query(
      "SELECT ts, method, endpoint, status, latency_ms FROM zyhuka.request_events ORDER BY ts DESC, id DESC LIMIT $1",
      [safe],
    );
    return rows.map((row) => ({ ts: new Date(row.ts).toISOString(), method: row.method, endpoint: row.endpoint, status: row.status, latency_ms: row.latency_ms }));
  }
  async saveSnippets(snippets) {
    if (!snippets.length) return;
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const payload = JSON.stringify(snippets);
      await client.query(
        `INSERT INTO zyhuka.snippets (slug,title,description,language,tags,author,views,copies,code,sample_input,upstream_updated,synced_at)
         SELECT s->>'slug', s->>'title', coalesce(s->>'description',''), coalesce(s->>'language','javascript'),
                coalesce((SELECT array_agg(value) FROM jsonb_array_elements_text(s->'tags') AS value), '{}'),
                coalesce(s->>'author','unknown'), coalesce((s->>'views')::int,0), coalesce((s->>'copies')::int,0),
                coalesce(s->>'code',''), s->>'sample_input', (s->>'upstream_updated')::timestamptz, now()
         FROM jsonb_array_elements($1::jsonb) AS s
         ON CONFLICT (slug) DO UPDATE SET title=EXCLUDED.title, description=EXCLUDED.description, language=EXCLUDED.language,
           tags=EXCLUDED.tags, author=EXCLUDED.author, views=EXCLUDED.views, copies=EXCLUDED.copies, code=EXCLUDED.code,
           sample_input=EXCLUDED.sample_input, upstream_updated=EXCLUDED.upstream_updated, synced_at=now()`,
        [payload],
      );
      await client.query("DELETE FROM zyhuka.snippets WHERE synced_at < now() - interval '2 minutes'");
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  async loadSnippets() {
    const { rows } = await this.pool.query(
      "SELECT slug,title,description,language,tags,author,views,copies,code,sample_input,upstream_updated,synced_at FROM zyhuka.snippets ORDER BY slug",
    );
    return rows.map((row) => ({
      ...row,
      views: Number(row.views),
      copies: Number(row.copies),
      upstream_updated: row.upstream_updated ? new Date(row.upstream_updated).toISOString() : null,
      synced_at: new Date(row.synced_at).toISOString(),
    }));
  }
  async close() {
    await this.pool.end();
  }
}

// In-memory store for local development only. Data is lost on restart.
export class MemoryStore {
  constructor() {
    this.saved = null;
    this.events = [];
  }
  async migrate() {}
  async ping() {
    if (this.unavailable) throw new Error("offline");
  }
  async load() {
    return this.saved ? structuredClone(this.saved) : null;
  }
  async save(value) {
    this.saved = structuredClone(value);
  }
  async saveEvents(events) {
    this.events.push(...events);
    if (this.events.length > 5000) this.events.splice(0, this.events.length - 5000);
  }
  async loadEvents(limit = 50) {
    return this.events.slice(-Math.min(200, Math.max(1, Number(limit) || 50))).reverse();
  }
  async saveSnippets(snippets) {
    this.snippets = snippets.map((item) => ({ ...item, synced_at: new Date().toISOString() }));
  }
  async loadSnippets() {
    return this.snippets ? structuredClone(this.snippets) : [];
  }
  async close() {
    this.closed = true;
  }
}
