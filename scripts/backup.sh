#!/usr/bin/env bash
# Logical backup of the Lunja database: gzip-compressed SQL dump + SHA-256 checksum.
set -euo pipefail
# Backups contain guest data and password hashes — keep them owner-only.
umask 077
cd "$(dirname "$0")/.."
set -a
# shellcheck disable=SC1091
source .env
set +a
mkdir -p backups
chmod 700 backups
STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="backups/lunja-${STAMP}.sql.gz"
pg_dump --no-owner --no-privileges --clean --if-exists "$DATABASE_URL" | gzip -9 > "$FILE"
shasum -a 256 "$FILE" | awk '{print $1}' > "${FILE}.sha256"
echo "[backup] wrote $FILE ($(du -h "$FILE" | cut -f1))"
echo "[backup] checksum $(cat "${FILE}.sha256")"
echo "[backup] restore with: bash scripts/restore.sh $FILE"
