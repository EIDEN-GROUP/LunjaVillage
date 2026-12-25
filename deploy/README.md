# Production deployment (single VM, systemd + Caddy)

Reference layout for a self-hosted Linux server. Adapt paths/domains to your environment.

| Hostname | Served by | Notes |
|---|---|---|
| `https://lunjavillage.com` (+ `www`) | Caddy → `/srv/lunja/apps/website/dist` + `/api/*` proxy | Public booking website (static SPA, strict CSP, `try_files` fallback); same-origin `/api/*` → API |
| `https://app.lunjavillage.com` | Caddy → `/srv/lunja/apps/dashboard/dist` + `/api/*` proxy | Staff dashboard — put behind VPN/IP allow-list where possible; strict CSP; `noindex` |
| `https://login.lunjavillage.com` | Caddy → `/srv/lunja/apps/dashboard/dist` + `/api/*` proxy | **Separate login portal**: same build, only `/login` is served on this host; redirects to `app.` after sign-in |
| `https://api.lunjavillage.com` | Caddy → `127.0.0.1:4000` | Fastify API; never expose port 4000 directly; `/metrics` is blocked with 403 at the proxy (scrape `127.0.0.1:4000/metrics` on the host) |
| PostgreSQL 16 | `127.0.0.1:5432` only | Firewall it; no public access |
| n8n (optional) | `http://127.0.0.1:5678` | Same host is fine; webhooks target loopback |

> **Not enabled yet:** the GitHub Actions CI/CD templates live in `ci/github-actions/` (inactive until copied to
> `.github/workflows/` — see `ci/README.md`). Nothing runs automatically on push.

## Steps

1. **OS packages**: Node 24+, pnpm 12+, PostgreSQL 16+, Caddy 2. Create an unprivileged `lunja` user and `/srv/lunja`.
2. **DNS**: point `lunjavillage.com`, `www`, `app`, `login` and `api` at the server (Caddy issues TLS automatically).
3. **Code & env**: copy the repository to `/srv/lunja`, create `.env` from `.env.example` with **production secrets**
   (`openssl rand -hex 32` for `SESSION_SECRET`, `openssl rand -hex 24` for `AUTOMATION_TOKEN` and `N8N_WEBHOOK_SECRET`,
   a strong `DATABASE_URL` password, `METRICS_TOKEN`). Set:
   - `NODE_ENV=production`, `APP_URL=https://lunjavillage.com`, `DASHBOARD_URL=https://app.lunjavillage.com`,
     `LOGIN_URL=https://login.lunjavillage.com`, `API_URL=https://api.lunjavillage.com`, `COOKIE_DOMAIN=.lunjavillage.com`
     (shared session cookie for the dashboard + login subdomains), `TRUST_PROXY=loopback`;
   - `RATE_LIMIT_STORE=postgres` (shared rate-limit counters if you run several API instances), `MFA_ENFORCED_ROLES=general_manager,owner,reservations_manager,integration_admin`;
   - **outbound email**: `EMAIL_DRIVER=smtp`, `SMTP_URL=smtps://user:pass@smtp.yourprovider.tld:465`, `EMAIL_FROM=Lunja Village <reservations@lunjavillage.com>`, `ALERT_EMAIL=ops@lunjavillage.com`;
   - **automated email capture** (optional): `IMAP_URL=imaps://user:pass@imap.yourprovider.tld:993?mailbox=INBOX` — the worker polls UNSEEN Booking.com / Expedia notifications every `IMAP_POLL_SECONDS` (120 s) and imports them; use a dedicated mailbox or a server-side rule;
   - `ADMIN_EMAIL` + `ADMIN_PASSWORD` (min 10 chars; leave empty to generate one printed once) and the `PROPERTY_*` identity values.
   `chmod 600 .env`. The API/worker **refuse to start** in production while dev defaults are in use (`productionConfigIssues`).
4. **Install, build, migrate, bootstrap**:
   ```bash
   cd /srv/lunja
   pnpm install --frozen-lockfile
   VITE_LOGIN_URL=https://login.lunjavillage.com VITE_DASHBOARD_URL=https://app.lunjavillage.com pnpm build
   pnpm db:migrate
   pnpm db:bootstrap     # first install only: roles, property, administrator, 284 units, rates, channels (no demo data)
   ```
   Sign in as the administrator, change the password if one was generated, enable MFA, then create staff accounts in Settings → Users.
   Never run `pnpm db:seed:demo` on the production database.
5. **Services**:
   ```bash
   sudo cp deploy/lunja-api.service deploy/lunja-worker.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now lunja-api lunja-worker
   journalctl -u lunja-api -u lunja-worker -f
   ```
6. **Proxy**: copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`, edit domains/paths, `systemctl reload caddy`.
   The Caddyfile proxies `/api/*` on the website/dashboard/login hosts to the API (the SPAs call relative `/api/v1`,
   so cookies stay first-party and the CSRF Origin check matches), serves strict CSP + security headers, and blocks
   `/metrics` on `api.`. `WEBHOOK_ALLOW_PRIVATE_NETWORKS` defaults to **false** in production — set it to `true` only
   if n8n/webhook receivers run on localhost or a private network. TOTP MFA secrets are encrypted at rest with a key
   derived from `SESSION_SECRET` (rotating it requires users to re-enrol MFA). `pnpm backup` writes owner-only files.
7. **Releases**: `NODE_ENV=production bash scripts/deploy.sh` (backup → install → build → migrate → restart → health
   checks) or the manual GitHub Actions workflow once you enable `ci/github-actions/deploy.yml`.
8. **Monitoring, alerting & logs**:
   - `GET /healthz` — API + database + worker heartbeat (`checks.worker.stale`); `GET /readyz` — DB readiness only.
   - `GET /metrics` — Prometheus text format (HTTP counters + latency histogram, process memory, DB pool, pending/failed
     jobs, failed webhook deliveries, email outbox, worker heartbeat age). Protect with `METRICS_TOKEN` and/or scrape
     from localhost only; add a Prometheus scrape job + alert rules (e.g. `up == 0`, `lunja_worker_heartbeat_age_seconds > 180`,
     `lunja_jobs{status="failed"} > 0`, `lunja_email_outbox{status="failed"} > 0`, 5xx rate).
   - **Ops monitor** (worker job `ops.monitor`, hourly): raises de-duplicated in-app notifications + audit rows
     (`system.alert`) to the General Manager and integration admin, and emails `ALERT_EMAIL` when outbound mail is
     configured, for: failing/stuck jobs, failed webhook deliveries, failed outbound emails and a stale/missing worker
     heartbeat. Alert email delivery itself is visible in `email_outbox`.
   - **Logs**: both services log structured JSON (pino) to stdout → `journalctl` (systemd). Ship with your usual agent
     (Vector/Filebeat/Promtail) and configure retention + rotation; secrets and cookies are redacted. Set `LOG_LEVEL=info`
     (or `warn`) in production.
9. **Backups**: nightly `pnpm backup` (cron/systemd timer) copied off-host, encrypted; include n8n's own database/data if
   you rely on the n8n workflows; verify restores periodically (`pnpm restore <file>`; checksum enforced).

### Local macOS background mode (optional, for the office Mac rather than the server)
`bash scripts/background-install.sh` registers two LaunchAgents (`com.lunja.village.dev`, `com.lunja.village.n8n`) so the full local stack and n8n start at login, restart on crash and run without a terminal; `scripts/background-status.sh`, `background-restart.sh` and `background-uninstall.sh` manage them. `bash scripts/tailscale-dashboard.sh` publishes the production dashboard preview (:5280) on your private tailnet at `https://<machine>.<tailnet>.ts.net`; `tailscale-dashboard.sh public` makes it public via Tailscale Funnel (harden first: MFA, strong admin password, rotated secrets, rate limits on). Add that origin to `EXTRA_ALLOWED_ORIGINS` in `.env` and restart the API. Logs: `data/logs/dev.log`, `data/logs/preview.log`, `data/logs/n8n.log`.

See `docs/OPERATIONS.md` §8 for the full runbook and `docs/SECURITY.md` for the hardening checklist.
