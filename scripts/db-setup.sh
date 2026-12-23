#!/usr/bin/env bash
# Create the local PostgreSQL role + databases (dev, test, E2E), run migrations and bootstrap the
# production baseline (roles, property, admin account, inventory, rates, channels — no demo data).
# Usage: bash scripts/db-setup.sh [--no-seed] [--demo]
#   --no-seed  create databases + migrations only
#   --demo     load the synthetic demo dataset into the dev database instead of the production baseline
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[setup] .env created from .env.example — set ADMIN_EMAIL (and optionally ADMIN_PASSWORD) before running the bootstrap"
fi
set -a
# shellcheck disable=SC1091
source .env
set +a

if ! pg_isready -q 2>/dev/null; then
  echo "[setup] PostgreSQL is not accepting connections on localhost:5432."
  echo "        Start it first:  brew services start postgresql@16"
  exit 1
fi

parse_url() {
  node -e '
    const u = new URL(process.argv[1]);
    console.log([decodeURIComponent(u.username), decodeURIComponent(u.password), u.hostname, u.port || "5432", u.pathname.slice(1)].join("\t"));
  ' "$1"
}

IFS=$'\t' read -r DB_USER DB_PASS DB_HOST DB_PORT DB_NAME <<< "$(parse_url "$DATABASE_URL")"
IFS=$'\t' read -r T_USER _T_PASS _T_HOST _T_PORT TEST_DB_NAME <<< "$(parse_url "${TEST_DATABASE_URL:-$DATABASE_URL}")"
E2E_URL="${E2E_DATABASE_URL:-postgresql://${DB_USER}:${DB_PASS}@${DB_HOST}:${DB_PORT}/${DB_NAME}_e2e}"
IFS=$'\t' read -r _E_USER _E_PASS _E_HOST _E_PORT E2E_DB_NAME <<< "$(parse_url "$E2E_URL")"

echo "[setup] role=$DB_USER host=$DB_HOST:$DB_PORT databases=$DB_NAME, $TEST_DB_NAME, $E2E_DB_NAME"

# 1. Role (idempotent)
psql -h "$DB_HOST" -p "$DB_PORT" -d postgres -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS}' CREATEDB;
  ELSE
    ALTER ROLE ${DB_USER} WITH LOGIN PASSWORD '${DB_PASS}';
  END IF;
END
\$\$;
SQL

# 2. Databases (idempotent): dev, test, E2E (Playwright)
for db in "$DB_NAME" "$TEST_DB_NAME" "$E2E_DB_NAME"; do
  if ! psql -h "$DB_HOST" -p "$DB_PORT" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '${db}'" | grep -q 1; then
    createdb -h "$DB_HOST" -p "$DB_PORT" -O "$DB_USER" "$db"
    echo "[setup] created database $db"
  fi
  psql -h "$DB_HOST" -p "$DB_PORT" -d "$db" -v ON_ERROR_STOP=1 -q -c "ALTER SCHEMA public OWNER TO ${DB_USER}; GRANT ALL ON SCHEMA public TO ${DB_USER};" >/dev/null
done

# 3. Migrations + bootstrap (dev database)
pnpm --filter @lunja/api db:migrate
if [ "${1:-}" = "--demo" ]; then
  pnpm --filter @lunja/api db:seed:demo
elif [ "${1:-}" != "--no-seed" ]; then
  pnpm --filter @lunja/api db:bootstrap
fi

# 4. Migrations on the test + E2E databases (E2E data is (re)seeded by Playwright's global setup)
NODE_ENV=test pnpm --filter @lunja/api db:migrate
DATABASE_URL="$E2E_URL" pnpm --filter @lunja/api db:migrate

echo "[setup] done. Start everything with: pnpm dev"
echo "        Website    http://localhost:5173"
echo "        Dashboard  http://localhost:5174   (sign in with ADMIN_EMAIL / ADMIN_PASSWORD from .env)"
echo "        API        http://localhost:4000/healthz"
echo "        Demo data (local only): pnpm db:seed:demo"
