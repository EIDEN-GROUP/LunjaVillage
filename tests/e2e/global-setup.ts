import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Playwright global setup: (re)creates the dedicated E2E database and loads the synthetic demo fixture
 * into it. The dev/production database is never touched by the E2E suite.
 */
export default async function globalSetup(): Promise<void> {
  const raw = process.env.E2E_DATABASE_URL ?? 'postgresql://lunja:lunja_dev_password@localhost:5432/lunja_village_e2e';
  const url = new URL(raw);
  const dbName = url.pathname.replace(/^\//, '');
  if (!/^[a-z0-9_]+$/i.test(dbName)) throw new Error(`Unsafe E2E database name: ${dbName}`);
  const user = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const env = { ...process.env, PGPASSWORD: password };
  const adminUrl = new URL(url.toString());
  adminUrl.pathname = '/postgres';
  const exists = execFileSync('psql', [adminUrl.toString(), '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${dbName}'`], { env, encoding: 'utf8' }).trim();
  if (exists !== '1') {
    execFileSync('createdb', ['-h', url.hostname, '-p', url.port || '5432', '-U', user, '-O', user, dbName], { env, stdio: 'inherit' });
  }
  const cwd = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  execFileSync('pnpm', ['--filter', '@lunja/api', 'exec', 'tsx', 'src/db/seed.ts'], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url.toString(), NODE_ENV: 'development', ADMIN_EMAIL: '' },
  });
  console.log(`[e2e] database "${dbName}" seeded with the E2E fixture (demo data stays out of the app database)`);
}
