#!/usr/bin/env bash
# Server-side release step (run by hand over SSH or by the CD workflow template).
# Installs dependencies, builds the SPAs with the production URLs, applies migrations, restarts the systemd
# services and waits for the health endpoints. A database backup is taken before migrations.
#
# Environment read from .env on the server. Optional build overrides:
#   VITE_LOGIN_URL=https://login.lunjavillage.com VITE_DASHBOARD_URL=https://app.lunjavillage.com
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
# shellcheck disable=SC1091
source .env
set +a

if [ "${SKIP_BACKUP:-0}" != "1" ]; then
  echo "[deploy] pre-release database backup"
  bash scripts/backup.sh
fi

echo "[deploy] install dependencies"
pnpm install --frozen-lockfile

echo "[deploy] build website + dashboard"
pnpm build

echo "[deploy] apply database migrations"
pnpm db:migrate

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files | grep -q '^lunja-api\.service'; then
  echo "[deploy] restart services"
  sudo systemctl restart lunja-api lunja-worker
fi

echo "[deploy] health checks"
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4000/healthz >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS http://127.0.0.1:4000/healthz | head -c 400; echo
curl -fsS http://127.0.0.1:4000/readyz; echo
echo "[deploy] done. Logs: journalctl -u lunja-api -u lunja-worker -f"
