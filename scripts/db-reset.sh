#!/usr/bin/env bash
# Drop the public schema of the dev database, re-run migrations and bootstrap the production baseline.
# Demo data is NEVER loaded here (use `pnpm db:seed:demo` explicitly if you want the synthetic dataset).
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
# shellcheck disable=SC1091
source .env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DROP TABLE IF EXISTS schema_migrations CASCADE;" >/dev/null 2>&1 || true
pnpm --filter @lunja/api db:migrate
pnpm --filter @lunja/api db:bootstrap
