#!/usr/bin/env bash
# Restart the background LaunchAgents (stack + n8n) — e.g. after changing .env or code.
set -euo pipefail
UID_NUM="$(id -u)"
for label in com.lunja.village.dev com.lunja.village.preview com.lunja.village.n8n; do
  if launchctl print "gui/$UID_NUM/$label" >/dev/null 2>&1; then
    launchctl kickstart -k "gui/$UID_NUM/$label"
    echo "[bg] restarted $label"
  else
    echo "[bg] $label is not installed — run: bash scripts/background-install.sh"
  fi
done
