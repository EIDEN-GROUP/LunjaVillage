#!/usr/bin/env bash
# Stop and remove the macOS LaunchAgents created by scripts/background-install.sh.
# PostgreSQL (brew service) and Tailscale serve are left untouched — disable them separately if needed:
#   brew services stop postgresql@16
#   tailscale serve --https=443 off   (or: bash scripts/tailscale-dashboard.sh off)
set -euo pipefail
UID_NUM="$(id -u)"
AGENTS="$HOME/Library/LaunchAgents"
for label in com.lunja.village.dev com.lunja.village.preview com.lunja.village.n8n; do
  if launchctl print "gui/$UID_NUM/$label" >/dev/null 2>&1; then
    launchctl bootout "gui/$UID_NUM/$label" 2>/dev/null || true
    echo "[bg] stopped $label"
  fi
  rm -f "$AGENTS/$label.plist"
done
echo "[bg] LaunchAgents removed. Local stack stopped; PostgreSQL/Tailscale remain as before."
