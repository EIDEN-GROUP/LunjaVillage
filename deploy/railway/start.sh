#!/bin/sh
# Review hosting on Railway: migrate, bootstrap once, then run API + worker + the public server.
set -e
cd /app
pnpm db:migrate
pnpm db:bootstrap || echo "bootstrap skipped (database already initialised)"
pnpm --filter @lunja/api start &
pnpm --filter @lunja/api start:worker &
exec node deploy/railway/serve.mjs
