#!/usr/bin/env bash
# Restore a backup produced by scripts/backup.sh into the database in DATABASE_URL.
# WARNING: replaces the current public schema. Usage: bash scripts/restore.sh backups/lunja-XXXX.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
FILE="${1:?Usage: bash scripts/restore.sh <backup.sql.gz>}"
[ -f "$FILE" ] || { echo "[restore] file not found: $FILE"; exit 1; }
if [ -f "${FILE}.sha256" ]; then
  EXPECTED="$(cat "${FILE}.sha256")"
  ACTUAL="$(shasum -a 256 "$FILE" | awk '{print $1}')"
  if [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "[restore] checksum mismatch — refusing to restore"; exit 1
  fi
  echo "[restore] checksum OK"
fi
set -a
# shellcheck disable=SC1091
source .env
set +a
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
gunzip -c "$FILE" | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null
echo "[restore] restored $FILE into ${DATABASE_URL##*/}"
psql "$DATABASE_URL" -tAc "SELECT 'reservations=' || count(*) FROM reservations" 2>/dev/null || true
