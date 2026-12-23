/**
 * Lightweight in-process Prometheus metrics for the API (no dependency).
 *
 * Exposed at GET /metrics in Prometheus text exposition format (v0.0.4). Keeps per-(method, route, status) request
 * counters and duration sums/counts plus a latency histogram, and the caller adds database/worker gauges.
 */

const HISTOGRAM_BUCKETS_MS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10_000];

interface RequestStat {
  count: number;
  durationSumMs: number;
  buckets: number[]; // counts per bucket (non-cumulative), length = buckets + 1 (last = +Inf)
}

const requests = new Map<string, RequestStat>();

function label(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, ' ');
}

/** Record one finished HTTP request (called from an onResponse hook). */
export function recordHttpRequest(method: string, route: string, statusCode: number, durationMs: number): void {
  const key = `${method.toUpperCase()}|${route}|${statusCode}`;
  let stat = requests.get(key);
  if (!stat) {
    stat = { count: 0, durationSumMs: 0, buckets: new Array(HISTOGRAM_BUCKETS_MS.length + 1).fill(0) };
    requests.set(key, stat);
  }
  stat.count += 1;
  stat.durationSumMs += durationMs;
  let idx = HISTOGRAM_BUCKETS_MS.findIndex((b) => durationMs <= b);
  if (idx === -1) idx = HISTOGRAM_BUCKETS_MS.length;
  stat.buckets[idx] += 1;
  // Cap cardinality (unmatched routes can otherwise be unbounded).
  if (requests.size > 4000) requests.clear();
}

/** Render the HTTP request metrics (counters + latency histogram) in Prometheus text format. */
export function renderHttpMetrics(): string {
  const out: string[] = [];
  out.push('# HELP http_requests_total Total HTTP requests handled by the API.');
  out.push('# TYPE http_requests_total counter');
  for (const [key, stat] of requests) {
    const [method, route, status] = key.split('|');
    out.push(`http_requests_total{method="${label(method)}",route="${label(route)}",status="${label(status)}"} ${stat.count}`);
  }
  out.push('# HELP http_request_duration_seconds HTTP request latency.');
  out.push('# TYPE http_request_duration_seconds histogram');
  for (const [key, stat] of requests) {
    const [method, route] = key.split('|');
    const base = `method="${label(method)}",route="${label(route)}"`;
    let cumulative = 0;
    HISTOGRAM_BUCKETS_MS.forEach((bucket, i) => {
      cumulative += stat.buckets[i];
      out.push(`http_request_duration_seconds_bucket{${base},le="${(bucket / 1000).toFixed(3)}"} ${cumulative}`);
    });
    cumulative += stat.buckets[HISTOGRAM_BUCKETS_MS.length];
    out.push(`http_request_duration_seconds_bucket{${base},le="+Inf"} ${cumulative}`);
    out.push(`http_request_duration_seconds_sum{${base}} ${(stat.durationSumMs / 1000).toFixed(6)}`);
    out.push(`http_request_duration_seconds_count{${base}} ${stat.count}`);
  }
  return out.join('\n');
}

/** Render a Prometheus gauge line. */
export function gauge(name: string, help: string, value: number, labels: Record<string, string> = {}): string {
  const entries = Object.entries(labels);
  const lbl = entries.length ? `{${entries.map(([k, v]) => `${k}="${label(v)}"`).join(',')}}` : '';
  return `# HELP ${name} ${help}\n# TYPE ${name} gauge\n${name}${lbl} ${Number.isFinite(value) ? value : 0}`;
}
