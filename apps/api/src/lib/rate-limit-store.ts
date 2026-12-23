import type { Pool } from 'pg';
import { getPool } from '../db/pool.js';

export interface RateLimitStoreResult {
  current: number;
  ttl: number;
}

type Callback = (err: Error | null, res?: RateLimitStoreResult) => void;

/**
 * Shared fixed-window rate-limit store backed by PostgreSQL (@fastify/rate-limit custom store contract).
 *
 * Used when RATE_LIMIT_STORE=postgres so every API instance enforces the same counters without Redis. One atomic
 * upsert per request on the `rate_limit_counters` table; expired rows are removed by the hourly ops monitor.
 */
export class PgRateLimitStore {
  /**
   * @param prefix namespaces the counter keys (global store = '', each route-scoped child gets a stable prefix so the
   *   global limit and per-route limits never share a counter). Route registration order is deterministic across
   *   API instances, so the child numbering lines up between instances.
   */
  constructor(
    _options?: unknown,
    private readonly prefix = '',
    private readonly counter: { next: number } = { next: 0 },
  ) {}

  incr(rawKey: string, cb: Callback, timeWindow: number): void {
    const key = `${this.prefix}${rawKey}`.slice(0, 400);
    const windowMs = Math.max(1000, Math.round(timeWindow));
    getPool()
      .query(
        `INSERT INTO rate_limit_counters (key, count, expires_at)
         VALUES ($1, 1, now() + ($2::double precision * interval '1 millisecond'))
         ON CONFLICT (key) DO UPDATE SET
           count = CASE WHEN rate_limit_counters.expires_at <= now() THEN 1 ELSE rate_limit_counters.count + 1 END,
           expires_at = CASE WHEN rate_limit_counters.expires_at <= now()
                             THEN now() + ($2::double precision * interval '1 millisecond')
                             ELSE rate_limit_counters.expires_at END
         RETURNING count, GREATEST(EXTRACT(EPOCH FROM (expires_at - now())) * 1000, 0)::int AS ttl`,
        [key, windowMs],
      )
      .then((res) => {
        const row = res.rows[0] ?? { count: 1, ttl: windowMs };
        cb(null, { current: Number(row.count), ttl: Number(row.ttl) });
      })
      .catch((err) => cb(err instanceof Error ? err : new Error(String(err))));
  }

  /** @fastify/rate-limit calls child() once per route to create a route-scoped store. */
  child(): PgRateLimitStore {
    return new PgRateLimitStore(undefined, `${this.prefix}${++this.counter.next}:`, this.counter);
  }
}
