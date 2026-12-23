import { getPool } from './db/pool.js';
import { assertProductionConfig, env } from './env.js';
import { runScheduledTick, runWorkerOnce } from './worker-lib.js';

/**
 * Lunja background worker — runs in its own process, shares the API codebase and database.
 * Jobs: hold expiry, pending-booking expiry, email outbox (.eml files), housekeeping planning, mock channel heartbeat.
 */
async function main(): Promise<void> {
  assertProductionConfig();
  const pool = getPool();
  const workerId = `worker-${process.pid}`;
  let stopping = false;
  let polling = false;
  let tickTimer: NodeJS.Timeout | null = null;
  let pollTimer: NodeJS.Timeout | null = null;

  const safeTick = async () => {
    try {
      await runScheduledTick(pool, workerId);
    } catch (err) {
      console.error(`[worker] scheduled tick failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const safePoll = async () => {
    if (polling || stopping) return;
    polling = true;
    try {
      await runWorkerOnce(pool, workerId);
    } catch (err) {
      console.error(`[worker] poll failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      polling = false;
    }
  };

  console.log(`[worker] started ${workerId} · poll ${env.workerPollMs} ms · tick ${env.workerTickSeconds} s`);
  await safeTick();
  await safePoll();
  tickTimer = setInterval(() => void safeTick(), env.workerTickSeconds * 1000);
  pollTimer = setInterval(() => void safePoll(), env.workerPollMs);

  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] ${signal} received — stopping`);
    if (tickTimer) clearInterval(tickTimer);
    if (pollTimer) clearInterval(pollTimer);
    // Let an in-flight poll finish (up to 5 s) so a delivery/expiry job is not cut in half, then exit.
    const started = Date.now();
    const finish = () => {
      if (polling && Date.now() - started < 5000) {
        setTimeout(finish, 100);
        return;
      }
      process.exit(0);
    };
    setTimeout(finish, 50);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
