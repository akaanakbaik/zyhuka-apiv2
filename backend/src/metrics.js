import { cpus, totalmem } from "node:os";
import { statfsSync } from "node:fs";

function percentile(samples, p) {
  if (!samples.length) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return +sorted[index].toFixed(2);
}

export class Metrics {
  constructor(routes, checkpoint = null, options = {}) {
    this.paths = new Set(routes.map((route) => route.path));
    this.recentLimit = Math.min(200, Math.max(1, Number(options.recentLimit) || 50));
    this.historyDays = Math.min(90, Math.max(1, Number(options.historyDays) || 30));
    this.sampleCap = Math.min(5000, Math.max(20, Number(options.sampleCap) || 1000));
    this.counts = {};
    for (const path of [...this.paths, "__unmatched__"]) {
      const old = checkpoint?.counts?.[path];
      this.counts[path] = {
        requests: Number(old?.requests) || 0,
        errors: Number(old?.errors) || 0,
        totalMs: Number(old?.totalMs) || 0,
        ewmaMs: Number(old?.ewmaMs) || 0,
      };
    }
    this.history = checkpoint?.history ?? {};
    this.errorHistory = checkpoint?.errorHistory ?? {};
    this.hourly = checkpoint?.hourly ?? {};
    this.buckets = checkpoint?.buckets ?? {};
    this.methodCounts = checkpoint?.methodCounts ?? { GET: 0, POST: 0, OTHER: 0 };
    this.recent = [];
    this.latencies = [];
    this.endpointSamples = new Map();
    this.requestTimes = [];
    this.pendingEvents = [];
    this.activeRequests = 0;
    this.activePeak = 0;
    this.prune();
  }
  prune() {
    const dayCutoff = new Date(Date.now() - this.historyDays * 86400000)
      .toISOString()
      .slice(0, 10);
    for (const map of [this.history, this.errorHistory])
      for (const day of Object.keys(map)) if (day < dayCutoff) delete map[day];
    const hourCutoff = new Date(Date.now() - 24 * 3600000)
      .toISOString()
      .slice(0, 13);
    for (const path of Object.keys(this.hourly)) {
      if (!this.paths.has(path)) {
        delete this.hourly[path];
        continue;
      }
      for (const hour of Object.keys(this.hourly[path]))
        if (hour < hourCutoff) delete this.hourly[path][hour];
    }
  }
  begin() {
    this.activeRequests++;
    if (this.activeRequests > this.activePeak) this.activePeak = this.activeRequests;
  }
  end() {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
  }
  record(path, method, status, duration) {
    const key = this.paths.has(path) ? path : "__unmatched__";
    const value = this.counts[key];
    const safeMethod = ["GET", "POST"].includes(method) ? method : "OTHER";
    const ms = Math.max(0, Number(duration) || 0);
    value.requests++;
    if (status >= 400) value.errors++;
    value.totalMs += ms;
    value.ewmaMs =
      value.requests === 1 ? ms : value.ewmaMs * 0.65 + ms * 0.35;
    this.methodCounts[safeMethod] = (this.methodCounts[safeMethod] || 0) + 1;
    const now = new Date().toISOString(),
      nowMs = Date.now(),
      day = now.slice(0, 10),
      hour = now.slice(0, 13);
    this.history[day] = (this.history[day] || 0) + 1;
    if (status >= 400)
      this.errorHistory[day] = (this.errorHistory[day] || 0) + 1;
    if (this.paths.has(path)) {
      this.hourly[path] ??= {};
      this.hourly[path][hour] = (this.hourly[path][hour] || 0) + 1;
    }
    const bucket = `${Math.floor(status / 100)}xx`;
    this.buckets[bucket] = (this.buckets[bucket] || 0) + 1;
    // Do not collect query strings, request bodies, raw IP addresses or user agents.
    const recentEntry = {
      ts: now,
      method: safeMethod,
      endpoint: key,
      ip: "not collected",
      user_agent: "not collected",
      status,
      latency_ms: Math.round(ms),
    };
    this.recent.unshift(recentEntry);
    this.recent.length = Math.min(this.recent.length, this.recentLimit);
    this.latencies.push(ms);
    if (this.latencies.length > this.sampleCap) this.latencies.shift();
    if (this.paths.has(path)) {
      let samples = this.endpointSamples.get(path);
      if (!samples) {
        samples = [];
        this.endpointSamples.set(path, samples);
      }
      samples.push(ms);
      if (samples.length > 200) samples.shift();
    }
    this.requestTimes.push(nowMs);
    if (this.requestTimes.length > 5000) this.requestTimes.shift();
    if (this.pendingEvents.length < 1000)
      this.pendingEvents.push({ ts: now, method: safeMethod, endpoint: key, status, latency_ms: Math.round(ms) });
    this.prune();
  }
  drainEvents() {
    const events = this.pendingEvents;
    this.pendingEvents = [];
    return events;
  }
  checkpoint() {
    return structuredClone({
      counts: this.counts,
      history: this.history,
      errorHistory: this.errorHistory,
      hourly: this.hourly,
      buckets: this.buckets,
      methodCounts: this.methodCounts,
    });
  }
  ratePerMinute(windowMs) {
    const cutoff = Date.now() - windowMs;
    let n = 0;
    for (let i = this.requestTimes.length - 1; i >= 0; i--) {
      if (this.requestTimes[i] < cutoff) break;
      n++;
    }
    return +(n / (windowMs / 60000)).toFixed(2);
  }
  snapshot(connections = 0) {
    const total = Object.values(this.counts).reduce(
      (n, v) => n + v.requests,
      0,
    );
    const errors = Object.values(this.counts).reduce((n, v) => n + v.errors, 0);
    const memoryTotal = process.constrainedMemory?.() || totalmem();
    const rss = process.memoryUsage().rss;
    let disk = {};
    try {
      const fs = statfsSync(process.cwd());
      disk = {
        disk_total_gb: +((fs.blocks * fs.bsize) / 1e9).toFixed(2),
        disk_used_gb: +(((fs.blocks - fs.bfree) * fs.bsize) / 1e9).toFixed(2),
        disk_usage_percent: +(
          ((fs.blocks - fs.bfree) / fs.blocks) *
          100
        ).toFixed(1),
      };
    } catch {}
    const latencyPercentiles = {
      p50: percentile(this.latencies, 50),
      p95: percentile(this.latencies, 95),
      p99: percentile(this.latencies, 99),
      samples: this.latencies.length,
    };
    const node = {
      name: "ZYHUKA-API",
      status: "healthy",
      latency_ms: Math.round(
        this.latencies.reduce((a, b) => a + b, 0) /
          (this.latencies.length || 1),
      ),
      conns: connections,
      system: {
        cpu_model: cpus()[0]?.model ?? "unknown",
        cpu_cores: cpus().length,
        memory_used_mb: Math.round(rss / 1e6),
        memory_total_mb: Math.round(memoryTotal / 1e6),
        memory_usage_percent: +((rss / memoryTotal) * 100).toFixed(1),
        runtime_engine: "Node.js",
        runtime_version: process.version,
        ...disk,
      },
    };
    const endpoint_catalog = [...this.paths]
      .map((endpoint) => {
        const c = this.counts[endpoint],
          rate = c.requests ? (c.errors / c.requests) * 100 : 0;
        const samples = this.endpointSamples.get(endpoint) ?? [];
        return {
          endpoint,
          requests: c.requests,
          success_rate: +(100 - rate).toFixed(2),
          error_rate: +rate.toFixed(2),
          avg_latency_ms: c.requests ? +(c.totalMs / c.requests).toFixed(2) : 0,
          latency_percentiles_ms: {
            p50: percentile(samples, 50),
            p95: percentile(samples, 95),
            samples: samples.length,
          },
          aether: {
            bayesian_confidence: "N/A",
            kalman_uncertainty: "N/A",
            lyapunov_exponent: "N/A",
            stability_class: "not measured",
          },
          nodes: [
            {
              node: node.name,
              success: c.requests - c.errors,
              fail: c.errors,
              ewma_latency_ms: +c.ewmaMs.toFixed(2),
            },
          ],
        };
      })
      .sort((a, b) => b.requests - a.requests);
    return {
      type: "stats",
      healthy_nodes: 1,
      total_nodes: 1,
      nodes: [node],
      endpoint_catalog,
      monitoring: {
        uptime_sec: Math.floor(process.uptime()),
        active_connections: connections,
        active_requests: this.activeRequests,
        active_requests_peak: this.activePeak,
        avg_latency_ms_recent: +(
          this.latencies.reduce((a, b) => a + b, 0) /
          (this.latencies.length || 1)
        ).toFixed(2),
        latency_percentiles_ms: latencyPercentiles,
        request_rate: {
          per_minute_last_60s: this.ratePerMinute(60000),
          per_minute_last_300s: this.ratePerMinute(300000),
          requests_last_60s: this.requestTimes.filter((t) => t >= Date.now() - 60000).length,
        },
        by_method: { ...this.methodCounts },
        failover_rate_recent: 0,
        avg_node_fail_rate: total ? +((errors / total) * 100).toFixed(2) : 0,
        status_buckets: this.buckets,
        attack_detection: "not implemented",
      },
      data: {
        metrics: {
          total_hits: total,
          total_requests: total,
          request_history: this.history,
        },
        errors: {
          total: errors,
          by_endpoint: Object.fromEntries(
            Object.entries(this.counts).map(([path, c]) => [path, c.errors]),
          ),
          error_history: this.errorHistory,
        },
        attacks: { total: 0, attack_history: {}, supported: false },
        traffic: {
          recent_requests: this.recent,
          status_buckets: this.buckets,
          by_method: { ...this.methodCounts },
          endpoint_hits: Object.fromEntries(
            endpoint_catalog.map((v) => [v.endpoint, v.requests]),
          ),
          endpoint_hourly_24h: this.hourly,
        },
        updatedAt: new Date().toISOString(),
      },
    };
  }
}
