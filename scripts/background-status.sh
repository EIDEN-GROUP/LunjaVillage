#!/usr/bin/env bash
# Status of the background Lunja Village services (LaunchAgents + ports + health + Tailscale dashboard URL).
set -uo pipefail
UID_NUM="$(id -u)"
TS_BIN="${TAILSCALE_BIN:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"

echo "=== LaunchAgents"
for label in com.lunja.village.dev com.lunja.village.preview com.lunja.village.n8n; do
  line="$(launchctl list 2>/dev/null | awk -v l="$label" '$3 == l {print "pid="$1" last_exit="$2}')"
  if [ -n "$line" ]; then echo "  $label: $line"; else echo "  $label: not loaded"; fi
done
echo "  PostgreSQL (brew): $(launchctl list 2>/dev/null | awk '$3 == "sh.brew.postgresql@16" {print "pid="$1" last_exit="$2}' | head -1)"

echo "=== Ports"
for entry in "4000 API" "5173 website" "5174 dashboard (dev)" "5280 dashboard (public build)" "5432 PostgreSQL" "5678 n8n"; do
  port="${entry%% *}"; name="${entry#* }"
  pid="$(lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR==2{print $2}' | head -1)"
  if [ -n "$pid" ]; then echo "  :$port $name — listening (pid $pid)"; else echo "  :$port $name — not listening"; fi
done

echo "=== Health"
hz="$(curl -fsS --max-time 3 http://localhost:4000/healthz 2>/dev/null || true)"
if [ -n "$hz" ]; then
  echo "$hz" | python3 -c 'import sys,json; d=json.load(sys.stdin); print("  API", d.get("status"), "| db:", d.get("checks",{}).get("database"), "| worker age:", d.get("checks",{}).get("worker",{}).get("ageSeconds"), "s")'
else
  echo "  API health check failed (http://localhost:4000/healthz)"
fi
for url in "http://localhost:5173" "http://localhost:5174" "http://localhost:5280" "http://localhost:5678/healthz"; do
  code="$(curl -s -o /dev/null --max-time 3 -w '%{http_code}' "$url" || true)"
  echo "  $url → ${code:-000}"
done

echo "=== Tailscale"
if [ -x "$TS_BIN" ]; then
  dns="$("$TS_BIN" status --json 2>/dev/null | python3 -c 'import sys,json; print((json.load(sys.stdin).get("Self") or {}).get("DNSName","").rstrip("."))' 2>/dev/null || true)"
  if [ -n "$dns" ]; then
    FUNNEL_STATUS="$("$TS_BIN" funnel status 2>&1 || true)"
    if printf '%s' "$FUNNEL_STATUS" | grep -qi "funnel on"; then
      echo "  dashboard URL: https://$dns (PUBLIC via Tailscale Funnel)"
      printf '%s\n' "$FUNNEL_STATUS" | sed 's/^/  /' | head -8
    else
      echo "  dashboard URL: https://$dns (tailnet only)"
      "$TS_BIN" serve status 2>&1 | sed 's/^/  /' | head -8
    fi
    code="$(curl -s -o /dev/null --max-time 5 -w '%{http_code}' "https://$dns/" || true)"
    echo "  https://$dns/ → ${code:-000}"
  else
    echo "  Tailscale is not connected — open the Tailscale app, then run: bash scripts/tailscale-dashboard.sh"
  fi
else
  echo "  Tailscale app not found"
fi

echo "=== Logs"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
echo "  tail -f $(basename "$ROOT")/data/logs/dev.log (and dev.err.log)"
