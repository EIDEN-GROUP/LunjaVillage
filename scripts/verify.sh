#!/usr/bin/env bash
# Full local verification: typecheck, API integration tests, Playwright E2E and production builds.
# Assumes `pnpm db:setup` has been run at least once and PostgreSQL is running.
set -euo pipefail
cd "$(dirname "$0")/.."
echo "── 1/4 typecheck ─────────────────────────────────────────────"
pnpm typecheck
echo "── 2/4 API integration tests (real PostgreSQL test database) ─"
pnpm test
echo "── 3/4 Playwright end-to-end (website + dashboard + API) ─────"
pnpm test:e2e
echo "── 4/4 production builds ─────────────────────────────────────"
pnpm build
echo "✔ verify complete"
