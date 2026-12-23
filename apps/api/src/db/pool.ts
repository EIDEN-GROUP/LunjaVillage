import pg from 'pg';
import { env } from '../env.js';

// Return DATE columns as plain 'YYYY-MM-DD' strings (no timezone drift) and NUMERIC as numbers.
pg.types.setTypeParser(1082, (v: string) => v);
pg.types.setTypeParser(1700, (v: string) => Number(v));

const { Pool } = pg;

/** Anything that can run a query: the pool or a transaction client. */
export type Db = pg.Pool | pg.PoolClient;
export type Tx = pg.PoolClient;
export type QueryRow = pg.QueryResultRow;

let pool: pg.Pool | null = null;
let poolUrl: string | null = null;

export function createPool(connectionString: string): pg.Pool {
  return new Pool({
    connectionString,
    max: env.isTest ? 8 : 20,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    application_name: 'lunja-api',
    allowExitOnIdle: env.isTest,
  });
}

export function getPool(): pg.Pool {
  const url = env.databaseUrl;
  if (!pool || poolUrl !== url) {
    if (pool) void pool.end().catch(() => {});
    pool = createPool(url);
    poolUrl = url;
    pool.on('error', (err) => {
      // Do not crash the process on idle client errors; log once.
      console.error('[db] idle client error:', err.message);
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = null;
    poolUrl = null;
    await p.end();
  }
}

/** Run a single parameterised query. Pass a transaction client as `db` when inside tx(). */
export async function query<T extends QueryRow = QueryRow>(
  text: string,
  params: unknown[] = [],
  db?: Db,
): Promise<pg.QueryResult<T>> {
  const client = db ?? getPool();
  return client.query<T>(text, params as never[]);
}

/** Convenience: return rows only. */
export async function rows<T extends QueryRow = QueryRow>(text: string, params: unknown[] = [], db?: Db): Promise<T[]> {
  const res = await query<T>(text, params, db);
  return res.rows;
}

/** Convenience: return first row or null. */
export async function one<T extends QueryRow = QueryRow>(text: string, params: unknown[] = [], db?: Db): Promise<T | null> {
  const res = await query<T>(text, params, db);
  return res.rows[0] ?? null;
}

/**
 * Run `fn` inside a database transaction. Commits on resolve, rolls back on throw.
 * Nested calls reuse the same client.
 */
export async function tx<T>(fn: (client: Tx) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore rollback failure */
    }
    throw err;
  } finally {
    client.release();
  }
}

/** Type guard for Postgres unique violation. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string };
  if (!e || e.code !== '23505') return false;
  return constraint ? e.constraint === constraint : true;
}

/** Type guard for Postgres exclusion constraint violation (23P01). */
export function isExclusionViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string };
  if (!e || e.code !== '23P01') return false;
  return constraint ? e.constraint === constraint : true;
}
