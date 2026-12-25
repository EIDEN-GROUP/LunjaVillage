#!/usr/bin/env bash
# Install macOS LaunchAgents so the whole Lunja Village stack (API, worker, website, dashboard) and the local
# n8n instance keep running in the background: started at login, restarted on crash, logs in data/logs/.
# PostgreSQL is managed by Homebrew (brew services). The dashboard is published on the private tailnet with
# `tailscale serve` (https://<machine>.<tailnet>.ts.net → http://127.0.0.1:5174).
#
# Usage: bash scripts/background-install.sh
# Uninstall / stop: bash scripts/background-uninstall.sh   Status: bash scripts/background-status.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
UID_NUM="$(id -u)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$ROOT/data/logs"
N8N_DIR="${N8N_DIR:-$HOME/Desktop/my stuff/stuff-for-projects}"
N8N_PLIST="$AGENTS/com.lunja.village.n8n.plist"
DEV_PLIST="$AGENTS/com.lunja.village.dev.plist"
PREVIEW_PLIST="$AGENTS/com.lunja.village.preview.plist"
PUBLIC_PORT="${PUBLIC_DASHBOARD_PORT:-5280}"
TS_BIN="${TAILSCALE_BIN:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"
PNPM_BIN="$(command -v pnpm || true)"

if [ -z "$PNPM_BIN" ]; then
  echo "[bg] pnpm not found in PATH — open a terminal where 'pnpm -v' works and rerun."
  exit 1
fi
PNPM_DIR="$(dirname "$PNPM_BIN")"
NODE_DIR="$(dirname "$(command -v node || echo /usr/local/bin/node)")"
N8N_NODE="$(command -v node || true)"
PLIST_PATH="$NODE_DIR:$PNPM_DIR:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

mkdir -p "$AGENTS" "$LOGS"

stop_port() {
  local port="$1" pids
  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "[bg] stopping process on :$port ($pids)"
    kill $pids 2>/dev/null || true
  fi
}

echo "[bg] stopping existing LaunchAgents / foreground dev processes…"
launchctl bootout "gui/$UID_NUM/com.lunja.village.dev" 2>/dev/null || true
launchctl bootout "gui/$UID_NUM/com.lunja.village.preview" 2>/dev/null || true
launchctl bootout "gui/$UID_NUM/com.lunja.village.n8n" 2>/dev/null || true
# Only stop processes whose working directory is this repository (do not touch other pnpm dev projects).
kill_repo_procs() {
  local pattern="$1" pid cwd
  for pid in $(pgrep -f "$pattern" 2>/dev/null || true); do
    cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | awk '/^n/{print substr($0,2); exit}')"
    case "$cwd" in
      "$ROOT"|"$ROOT"/*) kill "$pid" 2>/dev/null || true ;;
    esac
  done
}
kill_repo_procs "concurrently -k -n api,worker,website,dashboard"
kill_repo_procs "tsx watch --clear-screen=false src/worker.ts"
kill_repo_procs "pnpm --filter @lunja/api dev"
kill_repo_procs "pnpm dev"
for port in 4000 5173 5174 5280 5678; do stop_port "$port"; done
sleep 2
for port in 4000 5173 5174 5280 5678; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "[bg] port $port is still in use — stop that process and rerun."
    exit 1
  fi
done

# ── Lunja dev stack (pnpm dev: API :4000, worker, website :5173, dashboard :5174) ─────────────────────────
cat > "$DEV_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lunja.village.dev</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-lc</string>
    <string>cd "$ROOT" &amp;&amp; exec pnpm dev</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PLIST_PATH</string>
    <key>HOME</key><string>$HOME</string>
  </dict>
  <key>StandardOutPath</key><string>$LOGS/dev.log</string>
  <key>StandardErrorPath</key><string>$LOGS/dev.err.log</string>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$UID_NUM" "$DEV_PLIST"
launchctl enable "gui/$UID_NUM/com.lunja.village.dev"
echo "[bg] installed & started com.lunja.village.dev (logs: $LOGS/dev.log, $LOGS/dev.err.log)"

# ── Production dashboard server (served publicly/tailnet via Tailscale serve|funnel on :PUBLIC_PORT) ──────
echo "[bg] building dashboard production bundle for the public/tailnet preview…"
( cd "$ROOT" && pnpm --filter @lunja/dashboard build >/dev/null 2>&1 ) || echo "[bg] dashboard build failed — preview will serve the previous dist"
cat > "$PREVIEW_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lunja.village.preview</string>
  <key>ProgramArguments</key>
  <array>
    <string>$N8N_NODE</string>
    <string>$ROOT/scripts/serve-dashboard.mjs</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PLIST_PATH</string>
    <key>HOME</key><string>$HOME</string>
    <key>DASHBOARD_PORT</key><string>$PUBLIC_PORT</string>
    <key>API_PROXY_TARGET</key><string>http://127.0.0.1:4000</string>
  </dict>
  <key>StandardOutPath</key><string>$LOGS/preview.log</string>
  <key>StandardErrorPath</key><string>$LOGS/preview.err.log</string>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$UID_NUM" "$PREVIEW_PLIST"
launchctl enable "gui/$UID_NUM/com.lunja.village.preview"
echo "[bg] installed & started com.lunja.village.preview (production build via scripts/serve-dashboard.mjs on :$PUBLIC_PORT, logs: $LOGS/preview.log)"

# ── Local n8n instance (separate folder — optional) ───────────────────────────────────────────────────────
if [ -x "$N8N_DIR/start-n8n.sh" ] && [ -n "$N8N_NODE" ]; then
  # Launch n8n through `node` with the same environment as start-n8n.sh. (macOS privacy blocks launchd-spawned
  # shells from executing shell-script files located in ~/Desktop; node reading JS there works, as the dev stack does.)
  cat > "$N8N_PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lunja.village.n8n</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-lc</string>
    <string>cd "$N8N_DIR" &amp;&amp; exec "$N8N_NODE" ./node_modules/n8n/bin/n8n start</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$PLIST_PATH</string>
    <key>HOME</key><string>$HOME</string>
    <key>N8N_USER_FOLDER</key><string>$N8N_DIR/.n8n-data</string>
    <key>N8N_PORT</key><string>5678</string>
    <key>N8N_HOST</key><string>127.0.0.1</string>
    <key>N8N_LISTEN_ADDRESS</key><string>127.0.0.1</string>
    <key>N8N_PROTOCOL</key><string>http</string>
    <key>N8N_SECURE_COOKIE</key><string>false</string>
    <key>N8N_DIAGNOSTICS_ENABLED</key><string>false</string>
    <key>N8N_VERSION_NOTIFICATIONS_ENABLED</key><string>false</string>
    <key>N8N_PERSONALIZATION_ENABLED</key><string>false</string>
    <key>N8N_HIRING_BANNER_ENABLED</key><string>false</string>
    <key>GENERIC_TIMEZONE</key><string>Africa/Casablanca</string>
    <key>TZ</key><string>Africa/Casablanca</string>
  </dict>
  <key>StandardOutPath</key><string>$LOGS/n8n.log</string>
  <key>StandardErrorPath</key><string>$LOGS/n8n.err.log</string>
</dict>
</plist>
PLIST
  launchctl bootstrap "gui/$UID_NUM" "$N8N_PLIST"
  launchctl enable "gui/$UID_NUM/com.lunja.village.n8n"
  echo "[bg] installed & started com.lunja.village.n8n (logs: $LOGS/n8n.log)"
else
  echo "[bg] n8n not found at $N8N_DIR — skipped (set N8N_DIR to override)"
fi

# ── PostgreSQL (Homebrew service — starts at login) ───────────────────────────────────────────────────────
if command -v brew >/dev/null 2>&1; then
  if ! lsof -nP -iTCP:5432 -sTCP:LISTEN >/dev/null 2>&1; then
    brew services start postgresql@16 >/dev/null 2>&1 || true
  fi
fi

# ── Tailscale HTTPS domain: keeps public Funnel if already enabled, otherwise tailnet-only Serve ───────────
if [ -x "$TS_BIN" ]; then
  DNS_NAME="$("$TS_BIN" status --json 2>/dev/null | python3 -c 'import sys,json; print((json.load(sys.stdin).get("Self") or {}).get("DNSName","").rstrip("."))' 2>/dev/null || true)"
  FUNNEL_STATUS="$("$TS_BIN" funnel status 2>&1 || true)"
  if printf '%s' "$FUNNEL_STATUS" | grep -qi "funnel on"; then
    "$TS_BIN" funnel --bg --https=443 "http://127.0.0.1:$PUBLIC_PORT" >/dev/null 2>&1 \
      && echo "[bg] Tailscale Funnel (PUBLIC) → https://${DNS_NAME:-<machine>.<tailnet>.ts.net}"
  elif "$TS_BIN" serve --bg --https=443 "http://127.0.0.1:$PUBLIC_PORT" >/dev/null 2>&1; then
    echo "[bg] Tailscale serve (tailnet only) → https://${DNS_NAME:-<machine>.<tailnet>.ts.net}"
  else
    echo "[bg] Tailscale is not connected — connect the Tailscale app, then run: bash scripts/tailscale-dashboard.sh [public]"
  fi
fi

# ── Wait for health ───────────────────────────────────────────────────────────────────────────────────────
printf "[bg] waiting for services"
READY=0
for _ in $(seq 1 60); do
  if curl -fsS http://localhost:4000/healthz >/dev/null 2>&1 \
    && lsof -nP -iTCP:5173 -sTCP:LISTEN >/dev/null 2>&1 \
    && lsof -nP -iTCP:5174 -sTCP:LISTEN >/dev/null 2>&1 \
    && lsof -nP -iTCP:"$PUBLIC_PORT" -sTCP:LISTEN >/dev/null 2>&1 \
    && curl -fsS http://localhost:4000/readyz >/dev/null 2>&1; then
    READY=1
    break
  fi
  printf "."
  sleep 1
done
printf "\n"
if [ "$READY" = 1 ]; then
  echo "[bg] all services are up (API :4000, website :5173, dashboard :5174, public preview :$PUBLIC_PORT)$(lsof -nP -iTCP:5678 -sTCP:LISTEN >/dev/null 2>&1 && echo ', n8n :5678')"
else
  echo "[bg] services did not all become healthy within 60 s — check: bash scripts/background-status.sh"
  exit 1
fi
