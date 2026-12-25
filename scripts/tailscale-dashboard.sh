#!/usr/bin/env bash
# Publish the staff dashboard (production build preview on 127.0.0.1:5280) with Tailscale:
#   bash scripts/tailscale-dashboard.sh            → tailnet only  (tailscale serve, HTTPS)
#   bash scripts/tailscale-dashboard.sh public     → PUBLIC internet (tailscale funnel, HTTPS)
#   bash scripts/tailscale-dashboard.sh off        → remove the proxy
# URL: https://<machine>.<tailnet>.ts.net
# WARNING: `public` exposes the login page + API to the whole internet. Use a strong admin password, enable MFA,
# keep rate limits active (default) and never share the URL publicly.
set -euo pipefail
TS_BIN="${TAILSCALE_BIN:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"
if [ ! -x "$TS_BIN" ]; then TS_BIN="$(command -v tailscale || true)"; fi
if [ -z "$TS_BIN" ] || [ ! -x "$TS_BIN" ]; then
  echo "[tailscale] CLI not found (install Tailscale or set TAILSCALE_BIN)"; exit 1
fi
if ! "$TS_BIN" status >/dev/null 2>&1; then
  echo "[tailscale] Tailscale is not connected — open the Tailscale app and sign in first."; exit 1
fi
MODE="${1:-tailnet}"
PORT="${PUBLIC_DASHBOARD_PORT:-5280}"
if [ "$MODE" = "off" ]; then
  "$TS_BIN" funnel reset >/dev/null 2>&1 || true
  "$TS_BIN" serve --https=443 off >/dev/null 2>&1 || true
  echo "[tailscale] dashboard proxy removed"
  exit 0
fi
if [ "$MODE" = "public" ]; then
  "$TS_BIN" funnel --bg --https=443 "http://127.0.0.1:$PORT"
  echo "[tailscale] PUBLIC — dashboard is reachable by anyone on the internet. Enable MFA on the admin account."
else
  "$TS_BIN" serve --bg --https=443 "http://127.0.0.1:$PORT"
  echo "[tailscale] dashboard available on your tailnet only."
fi
DNS_NAME="$("$TS_BIN" status --json 2>/dev/null | python3 -c 'import sys,json; print((json.load(sys.stdin).get("Self") or {}).get("DNSName","").rstrip("."))')"
echo "[tailscale] URL: https://$DNS_NAME"
echo "[tailscale] (EXTRA_ALLOWED_ORIGINS in .env must contain https://$DNS_NAME; restart the API after changing it.)"
