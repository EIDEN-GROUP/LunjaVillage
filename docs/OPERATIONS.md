# Operations Runbook

Local & single-server operations for the Lunja Village platform. Everything here was exercised on the build machine (macOS, Homebrew PostgreSQL 16, Node 26, pnpm 12, system Chrome).

## 1. Processes & ports

| Process | Command | Port | Notes |
|---|---|---|---|
| API | `pnpm dev:api` (tsx watch) / `pnpm --filter @lunja/api start` | 4000 | Binds `127.0.0.1` |
| Worker | `pnpm dev:worker` / `pnpm --filter @lunja/api start:worker` | — | Same codebase & DB as API |
| Website (Vite) | `pnpm dev:website` | 5173 | Proxies `/api`, `/media` → 4000 |
| Dashboard (Vite) | `pnpm dev:dashboard` | 5174 | Proxies `/api`, `/media` → 4000 |
| PostgreSQL | `brew services start postgresql@16` | 5432 | DB `lunja_village`, test DB `lunja_village_test` |

`pnpm dev` runs all four Node processes under `concurrently` and stops them together on Ctrl-C.

To keep them running in the background on this Mac (launchd, without a terminal) — plus the production preview on :5280 published via Tailscale Serve/Funnel — see *Background services on macOS* below. Local n8n runs on :5678 from its own folder (`start-n8n.sh`).


### Background services on macOS (LaunchAgents) & Tailscale dashboard domain

Everything keeps running without a terminal, starts at login and restarts on crash:

| Script | What it does |
|---|---|
| `bash scripts/background-install.sh` | Installs & starts three user LaunchAgents: **`com.lunja.village.dev`** (`pnpm dev`: API :4000, worker, website :5173, dashboard dev :5174; logs `data/logs/dev.log` + `dev.err.log`), **`com.lunja.village.preview`** (builds the dashboard and serves the **production build** with `scripts/serve-dashboard.mjs` — a Node static server + same-origin `/api` proxy with CSP/security headers on :5280; logs `preview.log`), and **`com.lunja.village.n8n`** (local n8n :5678 launched through `node ./node_modules/n8n/bin/n8n start` with the `start-n8n.sh` env — launchd/TCC blocks executing shell scripts under `~/Desktop`; logs `data/logs/n8n.log`). Stops only this repo's previous processes, ensures Homebrew PostgreSQL is running, re-applies Tailscale (keeps **Funnel** if it is on, otherwise tailnet-only Serve) → `http://127.0.0.1:5280`, waits for health. `N8N_DIR`, `PUBLIC_DASHBOARD_PORT` (default 5280), `TAILSCALE_BIN` override. |
| `bash scripts/background-status.sh` | LaunchAgents / PIDs, ports (4000, 5173, 5174, 5280, 5432, 5678), API health, HTTP checks, Tailscale mode (Funnel vs tailnet-only) + URL check |
| `bash scripts/background-restart.sh` | Restart the three LaunchAgents — run after editing `.env` or code |
| `bash scripts/background-uninstall.sh` | Stop and remove the LaunchAgents (PostgreSQL and Tailscale stay as they are) |
| `bash scripts/tailscale-dashboard.sh` | **Tailnet only**: `tailscale serve --bg --https=443 http://127.0.0.1:5280` |
| `bash scripts/tailscale-dashboard.sh public` | **PUBLIC internet**: `tailscale funnel --bg --https=443 http://127.0.0.1:5280` — anyone with the URL reaches the dashboard login + API |
| `bash scripts/tailscale-dashboard.sh off` | Remove the Tailscale proxy |

- **Tailscale HTTPS URL:** `https://<machine>.<tailnet>.ts.net` (here `https://macbook-pro-m5-max.tail17d4b9.ts.net`). The public/tailnet traffic always goes to the **production dashboard build on `127.0.0.1:5280`** served by `scripts/serve-dashboard.mjs` (not the Vite dev server) with CSP + security headers; its `/api/*` proxy forwards `X-Forwarded-For` and the API runs with `TRUST_PROXY=loopback` so rate limits key on the real client IP. The API allows the tailnet/Funnel origin via `EXTRA_ALLOWED_ORIGINS` in `.env`.
- **Public exposure (Funnel) checklist:** the public mode is currently **ON** on this Mac. Anyone on the internet can open the login page, so keep: a strong admin password, **MFA enabled** (Settings → My security), rotated secrets in `.env` (done: `SESSION_SECRET`, `AUTOMATION_TOKEN`, `N8N_WEBHOOK_SECRET`; n8n workflows + `webhook_endpoints.secret` updated), rate limits enforced for all environments (loopback allow-list is test-only), and the automation endpoints bearer-protected (401 without the rotated token). The API runs in development mode locally — for real guest production use, deploy the hardened single-VM setup (`deploy/`). Switch back to private/tailnet-only with `bash scripts/tailscale-dashboard.sh` or remove with `off`. The Mac must stay awake and online; when it sleeps the URL stops responding.
- Logs: `tail -f data/logs/dev.log data/logs/preview.log data/logs/n8n.log`. Files are git-ignored (`data/`).
- Set `TRUST_PROXY=loopback` in `.env` when the API sits behind the local Vite proxy. Local dev URLs remain `http://localhost:5173` / `http://localhost:5174`; the production preview is `http://localhost:5280`.

### Health checks

```bash
curl -s http://localhost:4000/healthz   # {"status":"ok",...}
curl -s http://localhost:4000/readyz    # {"status":"ready","db":"up"} or 503
curl -s http://localhost:4000/metrics   # uptime, request counts, RSS
```

## 2. First-time setup & reset

```bash
pnpm install
cp .env.example .env      # set ADMIN_EMAIL (and ADMIN_PASSWORD, min 10 chars; leave empty to generate one)
brew services start postgresql@16
pnpm db:setup             # role lunja + databases (dev, test, E2E) + migrations + production bootstrap
pnpm dev
```

`pnpm db:bootstrap` (`scripts/db-reset.sh` = drop schema + migrate + bootstrap) initialises a **fresh production baseline** and refuses to run on a database that already has a property unless `--reset` is passed.

### What the production bootstrap creates

- 1 organisation, 1 property (from `PROPERTY_*` env: Lunja Village, `Africa/Casablanca`, MAD) and its settings: check-in 15:00 / check-out 11:00, VAT 10 %, tourist tax MAD 22/adult/night, deposit 20 %, hold TTL 20 min, pending-booking TTL 24 h, free cancellation 48 h, booking window 540 days, invoice series `FAC`, invoice footer, FR/EN/AR terms, privacy and cancellation texts.
- 10 RBAC roles and **one administrator** (`ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` or a generated 16-character password printed once) with the General Manager role. Add every other staff member in **Settings → Users**.
- 5 unit categories, 5 zones, 22 buildings and **284 units** (104 bungalows: 40 garden / 32 pool / 32 sea · 180 apartments: 110 garden / 70 sea), all `active` and `clean`.
- 4 rate plans (Flexible, Non-refundable −10 %, B&B +MAD 120, Half Board +MAD 320) and the seasonal `rate_calendar` overrides for the whole 540-day booking window (summer +25 %, December +12–35 %, April/May/September +10 %, weekends +8 %).
- 9 channels: website, front desk and phone are active; Booking.com, Expedia, Airbnb, Agoda, Accor (C477) and Yanolja/eZee are *pending approval* with manual-mode messages (no live connector) and `manualImport: true`. **30 room-name → category mappings** (5 per OTA channel) so manual CSV/email imports map cleanly out of the box; optional external hotel IDs stored per channel (`BOOKING_COM_HOTEL_ID`, `EXPEDIA_HOTEL_ID`, `ACCOR_HOTEL_ID` default C477, `YANOLJA_EZEE_HOTEL_ID` default 46558).
- The default outbound webhook endpoint → n8n **only if `N8N_WEBHOOK_URL` is set** (secret `N8N_WEBHOOK_SECRET`).
- **Nothing else**: no guests, reservations, payments, invoices, tasks, tickets, notifications, promotions or shared staff accounts. An audit row `system.bootstrap` records the initialisation.
- Local folders: `data/outbox/` (outbound `.eml` files), `data/inbox/` (inbound Booking.com notification emails to track), `data/uploads/` (`/media` static files). All are git-ignored.

### Optional demo dataset (local evaluation and E2E only)

`pnpm db:seed:demo` loads the deterministic synthetic dataset (seed `20261222`) into the selected database: 10 seeded staff accounts (`gm@`, `reservations@`, `frontdesk@`, `housekeeping@`, `housekeeper@`, `maintenance@`, `finance@`, `integrations@`, `auditor@`, `owner@lunja.local`, password `LunjaDemo!2026`), 180 synthetic guests, ~1,500 reservations around today, folios, payments, invoices, tasks, tickets, notifications, the **mock OTA connector** (test only) and sample sync/webhook rows. It refuses to run when `NODE_ENV=production` (override only with `FORCE_SEED=1`), is never called by `db:setup`/`db:reset`, and is loaded into the dedicated **E2E database** by the Playwright global setup (`tests/e2e/global-setup.ts`). Reset demo data at any time with `pnpm db:reset` (back to the clean production baseline) or `pnpm db:seed:demo`.

## 3. Configuration (`.env`)

See `.env.example` for the full annotated list. Highlights:

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` / `TEST_DATABASE_URL` / `E2E_DATABASE_URL` | `…/lunja_village`, `…/lunja_village_test`, `…/lunja_village_e2e` | Application, API test and Playwright databases |
| `BOOKING_COM_HOTEL_ID` / `EXPEDIA_HOTEL_ID` | `lunja-village` / empty | OTA property identifiers stored on the channel account by the bootstrap |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` | `admin@lunjavillage.com` / empty / `Property Administrator` | Initial administrator created by `pnpm db:bootstrap`. An empty password generates one (printed once); set it explicitly in production. |
| `ORG_NAME`, `PROPERTY_*` | EIDEN Group, Lunja Village, Imi Ouaddar… | Property identity used by the bootstrap (name, legal name, address, city, region, postal code, country, phone, email, ICE, latitude, longitude). |
| `CHECK_IN_TIME` / `CHECK_OUT_TIME` / `VAT_RATE_PERCENT` / `TOURIST_TAX_MINOR` / `DEPOSIT_PERCENT` | 15:00 / 11:00 / 10 / 2200 / 20 | Operation defaults written to `property_settings` by the bootstrap (editable later in Settings). |
| `SESSION_SECRET` | local dev string | Change in any shared environment (`openssl rand -hex 32`). Also derives the AES-256-GCM key that encrypts TOTP MFA secrets at rest — rotating it invalidates existing MFA enrolments (users re-enrol their authenticator app) |
| `SESSION_TTL_HOURS` / `SESSION_ABSOLUTE_TTL_DAYS` | 12 / 7 | Sliding and absolute session life |
| `HOLD_TTL_MINUTES` | 20 (seed also has `property_settings.hold_ttl_minutes`) | Hold lifetime; settings in DB are authoritative for the API |
| `EMAIL_DRIVER` / `EMAIL_FROM` | `outbox` / `reservations@lunjavillage.com` | `outbox` writes `.eml` files to `data/outbox/`; `smtp` delivers through `SMTP_URL` |
| `SMTP_URL` | empty | `smtps://user:pass@host:465` (implicit TLS) or `smtp://user:pass@host:587` (STARTTLS required for non-loopback hosts). Used when `EMAIL_DRIVER=smtp` |
| `SMTP_ALLOW_PLAINTEXT` / `ALERT_EMAIL` | false / empty | Allow plain SMTP for trusted loopback relays; address that receives ops-monitor alert emails |
| `IMAP_URL` / `IMAP_MAILBOX` / `IMAP_POLL_SECONDS` / `IMAP_MAX_PER_POLL` | empty / INBOX / 120 / 20 | Automated OTA email capture (`imaps://user:pass@host:993?mailbox=INBOX`); empty disables the `email.imap.poll` job |
| `{BOOKING_COM\|EXPEDIA\|AIRBNB\|AGODA\|ACCOR\|YANOLJA_EZEE}_API_CLIENT_ID` / `…_API_CLIENT_SECRET` / `…_API_TOKEN_URL` / `…_API_BASE_URL` | empty | **Optional Partner API mode only.** Partner credentials read from the server environment at request time (never stored in the DB). Required only if you are an approved partner and enable *Partner API* on the channel card. `*_API_TOKEN_URL` is needed for Expedia, Airbnb, Accor and Yanolja/eZee (Booking.com and Agoda have documented token endpoints built in). |
| `LOGIN_URL` / `COOKIE_DOMAIN` | empty | Separate login subdomain origin (added to CORS/CSRF allow-list) and shared session cookie domain (e.g. `.lunjavillage.com`). Dashboard build vars: `VITE_LOGIN_URL`, `VITE_DASHBOARD_URL` |
| `EXTRA_ALLOWED_ORIGINS` | empty | Comma-separated extra origins allowed by CORS/CSRF — e.g. the Tailscale dashboard URL `https://macbook-pro-m5-max.tail17d4b9.ts.net` (set in local `.env`) |
| `METRICS_TOKEN` | empty | If set, `/metrics` requires `Authorization: Bearer <token>`. In production the Caddyfile blocks `/metrics` on `api.` (403); scrape `127.0.0.1:4000/metrics` directly or use the token |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW` / `RATE_LIMIT_STORE` | 1200 / 1 minute / memory | Global API rate limit and store (`memory` single instance, `postgres` shared counters for several API instances) |
| `E2E_DATABASE_URL` | `…_e2e` | Dedicated Playwright database (created by `scripts/db-setup.sh`, seeded by `tests/e2e/global-setup.ts`) |
| `PAYMENTS_CARD_ENABLED` | `false` | Card gateway stays disabled until an approved PSP exists |
| `MFA_ENFORCED_ROLES` | empty | Comma-separated role codes that cannot disable TOTP |
| `CONNECTOR_*_ENABLED` | only `MOCK` and `ICAL` true | Real OTA connectors remain disabled; the mock connector exists only when the demo dataset created its channel |
| `WORKER_POLL_MS` / `WORKER_TICK_SECONDS` | 2000 / 30 | Worker loop timings |
| `N8N_WEBHOOK_URL` / `N8N_WEBHOOK_SECRET` | `http://localhost:5678/webhook/lunja-booking` / `lunja-local-n8n-webhook-secret` | Outbound webhook endpoint (booking events → n8n). The bootstrap creates it only when `N8N_WEBHOOK_URL` is set; use a unique secret in production. |
| `WEBHOOK_DELIVERY_TIMEOUT_MS` | 8000 | Timeout per webhook POST attempt |
| `WEBHOOK_RETENTION_DAYS` | 90 | Succeeded/failed webhook deliveries older than this are pruned by the daily `webhook.prune` job (`0` = never prune; pending deliveries are never pruned) |
| `WEBHOOK_ALLOW_PRIVATE_NETWORKS` | `true` in dev/test, **`false` in production** | Allow webhook receivers on loopback / RFC1918 / IPv6 ULA (set `true` in production only if n8n runs on localhost/private network). Link-local/metadata/CGNAT/unspecified and non-loopback `http://` are always blocked. Set `false` when n8n is exposed over HTTPS on a public host |
| `TRUST_PROXY` | false | Fastify `trustProxy`: `false`, `true`, a hop count, or e.g. `loopback` when Caddy/Nginx runs on the same host (required for per-client rate limiting behind a proxy) |
| `AUTOMATION_TOKEN` | `lunja-local-automation-token` | Bearer token for `/api/v1/automation/*` (n8n daily briefing workflow). Rotate here **and** in the n8n HTTP Request node header. |

**Secrets policy:** `.env` is git-ignored; `.env.example` contains names and dummy values only. Logs redact cookies, Authorization headers, passwords and tokens. Audit logs never contain secrets, hashes or card data.

## 4. Backups & restore drill

```bash
pnpm backup                                   # → backups/lunja-YYYYmmdd-HHMMSS.sql.gz + .sha256
pnpm restore backups/lunja-YYYYmmdd-HHMMSS.sql.gz
```

`backup.sh` runs `pg_dump --no-owner --no-privileges --clean --if-exists | gzip -9` and writes a SHA-256 checksum. `restore.sh` refuses a file whose checksum does not match, drops/recreates `public`, and pipes the dump into `psql` with `ON_ERROR_STOP=1`.

**Drill (run after every schema change):**
1. `pnpm backup` → note file.
2. Record row counts (`reservations`, `payments`, `audit_events`).
3. `pnpm db:reset` (or corrupt state).
4. `pnpm restore <file>` → checksum OK, counts identical, `pnpm --filter @lunja/api start` boots and login works.

**Production hardening to add on the server:** ship backups off-host (second provider), encrypt at rest (`age`/`gpg`), run nightly via cron, keep 30 daily + 12 monthly copies, and perform a documented restore drill quarterly. For geo-redundancy use `pg_basebackup` + WAL archiving.

### Drill record

| Date | Backup | Size | Checksum | Before | After reset | After restore |
|---|---|---|---|---|---|---|
| 2026-12-23 | `backups/lunja-20261223-104141.sql.gz` | 964 KB | SHA-256 verified by `restore.sh` | 1,511 reservations · 1,276 payments · 69 audit events · hash `94a066a19ccc` | 1,499 reservations · 1,274 payments · 6 audit events | **identical** to before (counts + hash) — API and worker restarted cleanly afterwards |

## 5. Worker jobs

Queue table `jobs` (claim with `FOR UPDATE SKIP LOCKED`, exponential backoff `attempts² × 5 s`, max 5 attempts). The worker enqueues four recurring jobs every `WORKER_TICK_SECONDS`:

| Job | What it does |
|---|---|
| `hold.expire` | Flips timed-out active holds to `expired`. (Availability already ignores holds whose `expires_at ≤ now()`, so a stopped worker never freezes inventory.) |
| `reservation.expire_pending` | Cancels `pending` bank-transfer bookings older than `pending_booking_ttl_hours`, releases inventory, refunds any payment received, writes a status event + audit + notification. |
| `email.send` | Flushes queued `email_outbox` rows into `data/outbox/<id>.eml` (RFC 822 text) and marks them sent. |
| `housekeeping.plan` | Creates `departure_clean` tasks (due tomorrow, priority normal) for tomorrow’s departures that have none; notifies the housekeeping supervisor when it adds tasks. |
| `channel.sync` | Mock channels only: records a succeeded `scheduled_sync` job and bumps `channel_accounts.last_sync_at`. Non-mock channels are never contacted. |
| `webhook.deliver` | Outbound webhooks (n8n): delivers due `webhook_deliveries` with HMAC signatures, retries with backoff (attempts² × 15 s) and a delayed retry job per attempt; permanent failures notify integration admins. Enqueued in the same transaction as booking events and by the 30 s tick as a safety net. |
| `webhook.prune` | Once per UTC day: deletes `succeeded`/`failed` webhook deliveries older than `WEBHOOK_RETENTION_DAYS` (default 90). Pending deliveries are never deleted. |
| `allocation.monitor` | At most hourly: scans the next 7 nights of allocation pools and notifies staff once per day about pools at the suggestion (≥ 85 %) or critical (≥ 95 %) threshold, naming a donor pool with spare units. Never moves stock automatically. |
| `email.inbox.process` | Every tick: reads `data/inbox/*.eml|*.txt`, imports OTA notification emails from all six channels (confirmations create the booking, cancellations cancel it and release inventory) with the system actor, moves each file to `data/inbox/processed|failed|ignored` with a `.result.json` sidecar. |
| `email.imap.poll` | Only when `IMAP_URL` is set; at most once per `IMAP_POLL_SECONDS` (120 s): searches UNSEEN mail from every OTA sender domain in the registry (booking.com, expedia.com/hotels.com, airbnb.com, agoda.com, accor.com, ezee.com/ezeetechnosys.com/yanolja.com), imports each notification (source `imap`, system actor) under the detected channel, marks handled messages `\Seen`; transient errors stay unseen for retry. |
| `ops.monitor` | At most hourly: checks failed/stuck jobs, failed webhook deliveries, failed outbound emails, worker heartbeat (missing/stale) → in-app notification + audit `system.alert` + optional email to `ALERT_EMAIL` (de-duplicated per title for 12 h); prunes expired `rate_limit_counters`. |

Manual checks:

```bash
psql "$DATABASE_URL" -c "select kind, status, count(*) from jobs group by 1,2 order by 1;"
ls -la data/outbox | tail
# outbound webhooks (n8n)
psql "$DATABASE_URL" -c "select event_type, status, attempts, http_status, last_error from webhook_deliveries order by created_at desc limit 10;"
# X-Lunja-Token is the derived verification token (not the signing secret); compute it from the endpoint secret:
#   node -e "console.log(require('crypto').createHmac('sha256','lunja-local-n8n-webhook-secret').update('lunja.webhook.token.v1').digest('hex'))"
#   → a4e037ad3d7703a01c4576d8a71ac135ed70f57f3c108bf3c3142a59ad23f1a3
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:5678/webhook/lunja-booking -H 'Content-Type: application/json' -H 'X-Lunja-Token: a4e037ad3d7703a01c4576d8a71ac135ed70f57f3c108bf3c3142a59ad23f1a3' -d '{"id":"evt_ping","type":"webhook.test","data":{}}'   # expect 200 (the raw secret now returns 401)
```

### n8n workflows (local instance `http://localhost:5678`)

| Workflow | Trigger | Flow |
|---|---|---|
| **Lunja Village — Booking webhooks → event log** (`SaLgvRoh3n9IzzQQ`) | Webhook `POST /webhook/lunja-booking` (called by the platform worker) | Validate the derived `X-Lunja-Token` → insert `lunja_booking_events` → respond 200 (401 on invalid token) |
| **Lunja Village — Daily operations briefing (07:00)** (`3OLPDvnFKCF1fTiY`) | Schedule daily 07:00 `Africa/Casablanca`, plus `POST /webhook/lunja-briefing` for on-demand runs | `GET http://127.0.0.1:4000/api/v1/automation/briefing` with `Authorization: Bearer $AUTOMATION_TOKEN` → format row → insert `lunja_daily_briefings` |

```bash
# on-demand daily briefing (returns the inserted row)
curl -s -X POST http://localhost:5678/webhook/lunja-briefing -H 'Content-Type: application/json' -d '{}'
# direct API check (401 without the token)
curl -s -H "Authorization: Bearer $AUTOMATION_TOKEN" "http://127.0.0.1:4000/api/v1/automation/briefing?date=$(date +%F)" | head -c 400
```

Both workflows are active and validated (`n8n_validate_workflow`: 0 errors). The workflow rejects the raw signing secret (401) and accepts only the derived verification token. Deliveries are at-least-once: rows can repeat after a crash/retry, so deduplicate on `event_id` when consuming. Data tables: `lunja_booking_events` (`NhmixpY9CxSD4kpi`), `lunja_daily_briefings` (`k7rCSsWeUM9jeW3i`). Use `127.0.0.1` in n8n HTTP Request URLs (Node resolves `localhost` to IPv6 `::1`, the API binds IPv4).

**n8n is down / workflow inactive:** bookings still succeed. Deliveries stay `pending` and retry with backoff (15 s, 60 s, 135 s, 240 s, 375 s → then `failed` with a notification). Activate the workflow in n8n or start n8n (`n8n start`, port 5678), then use **Distribution → Webhooks → Retry** on failed rows (or `POST /api/v1/webhooks/deliveries/:id/retry`). `GET /api/v1/webhooks/deliveries?status=failed` lists them.

If jobs accumulate as `pending`, check the worker log for repeated errors (`last_error` column on `jobs`). Retrying is safe: handlers are written to be idempotent (status-guarded updates, dedupe keys on recurring jobs).

## 6. Everyday procedures

- **Daily opening** — Overview page: arrivals/departures, unpaid balances, housekeeping pending, alerts (urgent maintenance, stale sync). Front desk → Arrivals. Housekeeping → Board.
- **Channel allocation (Operating Model B)** — Revenue → **Allocation**. Category-dates start in *shared inventory*; click **Edit plan** (direct pool, each OTA pool, direct safety stock) to switch a category + date range to *allocated mode* (pools cannot exceed sellable capacity = active units − blocks). Watch the board: **Filling fast (70 %)** = alert only; **Transfer suggested (85 %)** = a donor pool has spare free units (the suggestions panel proposes the quantity); **Critical (95 %)** = consider stop-sell (lower the pool to 0 via Edit plan) or an urgent transfer. Propose from the suggestion → approve in the Transfers table (edit quantity if needed; above the large-transfer threshold only GM/Owner can approve) → both pools update atomically and the move is logged. Reject with a reason if not needed. **Kill switch**: toggle *Transfers enabled* off to pause all propose/approve instantly; claims keep working. A pool showing **Over-allocation** means pre-existing bookings exceed the pool — top up the pool from another pool (transfer) or edit the plan. Channels with no live connector (Booking.com, Expedia, …) must be updated manually in their extranet after a transfer; live connectors push on next sync. To go back to shared inventory: **Edit plan → Switch range back to shared inventory** (removes pools for the range; existing bookings are untouched). Policy (thresholds 70/85/95, large-transfer threshold, default safety stock) lives in the *Transfer policy & thresholds* panel and is audited.
- **OTA channel imports (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee)** — every OTA is configured identically: 5 room-name mappings per channel in Distribution → Listing mapping, `manualImport: true`, optional external hotel ID. Go to **Distribution → Channel imports**, pick the channel (or click **Import … reservations** on its channel card), load the CSV report downloaded from the partner extranet (Booking.com: Extranet → Reservations → Download · Expedia: Partner Central → Reservations → Download list · Airbnb: Reservations → Export · Agoda: YCS → Bookings → Export · Accor partner portal · eZee/Yanolja extranet), or click **Load sample CSV** to try 3 test bookings. The importer maps room names via the listing mappings / heuristics / defaults, keeps the file amounts and commission, flags overbookings instead of rejecting them, is idempotent by booking number, writes audit `import.<channel>` and emits `reservation.*` webhooks to n8n. A channel that is not connected live shows a small warning (*“{channel} is not connected live — manual only here”*). Files above 2 MB / 400 000 characters should be split by date range. Limits and ban-risk notes: `docs/OTA_LIMITS_AND_BAN_RISK.md`.
- **OTA email tracking (all six channels)** — four ways in, all idempotent (Message-ID + booking number): (1) **Distribution → Channel imports → Or track an email from <channel>**: load a `.eml` file or paste the email, *Analyse email*, review the parsed fields/mapped category/total/issues, then *Import this booking* (confirmation) or *Apply cancellation*; the *Recent email imports* table shows every handled message. The channel is detected from the sender/body (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee), so any summary email can be pasted on any channel tab. (2) **Inbox folder**: drop `.eml`/`.txt` OTA notification emails into `data/inbox/` on the server; the worker (`email.inbox.process`) imports them and moves each file to `processed/`, `failed/` or `ignored/` with a `.result.json` sidecar. (3) **IMAP mailbox**: set `IMAP_URL=imaps://user:app-password@imap.gmail.com:993?mailbox=INBOX`; the worker polls UNSEEN mail from all OTA sender domains every 120 s, imports the booking and marks the message `\Seen`. Outlook.com/Microsoft 365 require OAuth2 — use (4). (4) **Automation endpoint**: `POST /api/v1/automation/inbox/ota` (or per-channel alias `/automation/inbox/{bookingcom|expedia|airbnb|agoda|accor|ezee}`) with `Authorization: Bearer $AUTOMATION_TOKEN` and `{ raw }` or `{ from, subject, text }` — e.g. an n8n Gmail/Outlook trigger. Deduplicated by Message-ID and booking number.
- **Optional Partner API mode (partners only)** — every OTA API is partner-only, so live sync is off by default. If you hold a partner agreement: (1) put the credentials in the API server `.env` (`BOOKING_COM_API_CLIENT_ID/SECRET`, etc. — see `.env.example`; add `*_API_TOKEN_URL` for Expedia/Airbnb/Accor/Yanolja-eZee if your partner account issues one) and restart the API; (2) Distribution → Channels & health → **Partner API** on the channel card shows the provider's docs URL, requirements, rate limits and a ✓/✕ credentials checklist; enter an optional partner ID and click **Enable Partner API** (refused with 422 `PARTNER_CREDENTIALS_MISSING` while anything is missing); (3) click **Check partner API** to run the documented token exchange — the result appears in Sync jobs (`partner_api_verify`), on the channel card (last check) and in the audit log; the access token is never stored. **Disable Partner API** returns the channel to manual mode. The check proves the credentials; full ARI/reservation sync still requires the partner programme's certification.
- **Outbound email (SMTP)** — set `EMAIL_DRIVER=smtp` and `SMTP_URL=smtps://user:pass@host:465` (or `smtp://…:587` with STARTTLS). Check delivery: `psql "$DATABASE_URL" -c "select status, attempts, last_error, sent_at from email_outbox order by created_at desc limit 10"`. Failed emails retry with backoff (max 5 attempts) and trigger the hourly ops alert + `ALERT_EMAIL`. The local default (`EMAIL_DRIVER=outbox`) only writes `.eml` files to `data/outbox/`.
- **Monitoring & alerts** — `curl -s http://localhost:4000/healthz` (API + DB + worker heartbeat), `curl -s -H "Authorization: Bearer $METRICS_TOKEN" http://localhost:4000/metrics` (Prometheus text; scrape it from Prometheus/Grafana Agent/VictoriaMetrics). The hourly `ops.monitor` job notifies GM + integration admin (and `ALERT_EMAIL` if configured) about failing jobs, failed webhooks/emails, and a missing/stale worker. Logs are structured JSON on stdout: `journalctl -u lunja-api -u lunja-worker -f`.
- **Booking.com reservations import (manual mode)** — Extranet → *Reservations → Download* (CSV) → dashboard **Distribution → Import Booking.com** → *Choose CSV file* → check the auto-detected column mapping and default unit type / rate plan → *Analyse file* → review issues/warnings/duplicates → *Import N reservations*. Rows already imported are skipped; a later export with `cancelled` / `no show` updates the existing reservation and releases inventory. Overbookings are imported unassigned and raise a critical notification (never silently rejected) — reconcile them from Reservations. A ready-made example lives in `samples/bookingcom-reservations-sample.csv`. First-time room-name mappings can be edited in Distribution → Listings so future exports map exactly.
- **Tutorial & assistant (in the dashboard)** — bottom-right dock: **Tutorial** opens a 13-step highlighted tour (Skip tour / Esc stops it; the button reopens it) and **Ask Helper** opens the offline how-to chat (EN/FR/AR/ES, switchable in the widget; suggestion chips cover setup, imports, front desk, Partner API, finance, email, users). The assistant only explains the system from a built-in manual and never reads or changes hotel data; **Show me** opens the relevant page and highlights it. Admin steps it explains: Settings → My security (password + TOTP), Settings → Users & roles → “New staff user”, Distribution → Channel imports, Distribution → Channels & health → Partner API.
- **Daily briefing in n8n** — runs automatically at 07:00; to run it now: `curl -X POST http://localhost:5678/webhook/lunja-briefing`; results collect in the n8n data table `lunja_daily_briefings` (alerts column lists unpaid balances, urgent tickets, dirty units and any overbooking-risk nights).
- **Manual OTA booking (manual mode)** — Reservations → New reservation → choose channel (e.g. Booking.com) + external reference; system recalculates availability immediately. Staff update the other channels in their own extranets. The platform never claims live OTA connectivity.
- **Guest declarations (Law 80-14)** — Front desk → Guest declarations → pick date → Export CSV (marks exported, logs audit). Upload the file to STDN as per the operator’s approved procedure.
- **Check-in** — Front desk → Arrivals → Check in (assign unit if needed). Pooled inventory: any assignable active unit of the type.
- **Check-out** — Front desk → Departures → Check out. Unit becomes `dirty`, a departure-clean task is created, folio closes. Early check-out releases the remaining nights.
- **Room out of order** — Maintenance → Resolve with “block inventory” + end date, or Inventory → Blocks → New block. Over-allocation is rejected with a 409.
- **Rate changes** — Rates → Rate calendar → pick type + plan + range → Bulk edit or click a day. Every change is audited; confirmed bookings keep their price snapshot.
- **Cash close** — Finance → Cash shifts → Close shift → enter counted cash; variance is stored with the shift.
- **Invoice** — Reservation detail → Issue invoice (sequence `<series>-<year>-000001`), or Finance → Invoices → view/print/cancel.

## 7. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL not running → `brew services start postgresql@16` |
| API exits with migration error | Re-run `pnpm db:migrate`; check `schema_migrations` table |
| `ERR_PNPM_IGNORED_BUILDS` on install | `pnpm approve-builds --all --yes` then `pnpm install` (pnpm 12 requires approving esbuild) |
| Dashboard actions fail with `CSRF_ORIGIN` | You are calling the API from an origin other than `APP_URL`/`DASHBOARD_URL`; add it to `.env` |
| `SOLD_OUT` unexpectedly | Check Inventory → Blocks and unit statuses; holds expire after 20 min but stop counting immediately at expiry |
| 401 on every dashboard call | Session expired/revoked → sign in again; cookies are host-only |
| E2E cannot find Chrome | `playwright.config.ts` uses `channel: 'chrome'`; install Chrome or change to a bundled browser |
| Port already in use | `lsof -ti:4000 \| xargs kill` (or 5173/5174) |
| n8n HTTP Request fails `connect ECONNREFUSED ::1:4000` | Replace `localhost` with `127.0.0.1` in the node URL (IPv6 vs IPv4 resolution) |
| n8n webhook returns `404` / `Workflow could not be started` | Workflow is inactive or was edited — activate it in n8n; check `n8n_validate_workflow` |
| `POST /api/v1/imports/bookingcom/commit` returns `EMPTY_IMPORT` | The file has only a header row or uses a delimiter other than `,` `;` tab — re-export or paste as CSV |
| Booking.com import shows “No column is mapped…” | Use the field selects in step 2 to map booking number / check-in / check-out to the right columns, then *Refresh preview* |
| Outbound emails stay `queued`/`failed` | `EMAIL_DRIVER=smtp` needs `SMTP_URL`; check `email_outbox.last_error` (auth refused, STARTTLS missing for a non-loopback host → use `smtps://` or the provider's 587 port; rate limit). With `EMAIL_DRIVER=outbox` emails are only written to `data/outbox/` |
| IMAP capture imports nothing | `IMAP_URL` must use `imaps://` (or `imap://` for local test relays) and the mailbox must contain UNSEEN messages from one of the OTA domains (booking.com, expedia.com/hotels.com, airbnb.com, agoda.com, accor.com, ezee.com/ezeetechnosys.com/yanolja.com); check worker logs for `[worker] imap`; try `IMAP_MAILBOX=INBOX` explicitly |
| Partner API button disabled / 422 `PARTNER_CREDENTIALS_MISSING` | The dialog lists the missing env vars; set them in the API `.env`, restart the API, then enable. Manual CSV/email import keeps working meanwhile |
| `GET /metrics` returns 401 | `METRICS_TOKEN` is set — send `Authorization: Bearer <METRICS_TOKEN>` in the scrape config |
| Login subdomain redirects in a loop or shows the app on login host | Build the dashboard with `VITE_LOGIN_URL` + `VITE_DASHBOARD_URL`; set API `LOGIN_URL` and `COOKIE_DOMAIN`; make sure all subdomains are in the CORS/CSRF allow-list (`APP_URL`, `DASHBOARD_URL`, `LOGIN_URL`) |
| `429 RATE_LIMITED` from the API | Client hit the global or per-route limit (`RATE_LIMIT_MAX`, per-route values); behind a proxy set `TRUST_PROXY=loopback` so limits key on the real client IP; use `RATE_LIMIT_STORE=postgres` when running several API instances |
| Email import returns `422 EMAIL_NOT_RECOGNIZED` | The email is not a Booking.com notification or a field is missing (booking number, check-in/out). Use the CSV report for that booking; `details.issues` lists what was missing |
| Email import says “This email was already handled earlier” | Same `Message-ID` — the email was already applied; no duplicate booking is created |
| Cancellation email: “No reservation matches Booking.com booking number …” | Import the original confirmation/CSV first (the booking was never in the PMS) or check the number; the attempt is logged as `failed` in `email_imports` |
| Files stay in `data/inbox` | The worker must be running (`pnpm dev` starts it). Check worker logs for `[worker] email inbox:`; files move to `processed`, `failed` or `ignored` |
| A Booking.com modification email did not update dates | Modifications of already-imported bookings are reported as duplicate; re-import the Extranet CSV report (date changes stay manual for now) |
| Webhook returns `401` at n8n after changing `N8N_WEBHOOK_SECRET` | The n8n workflow checks the derived token `HMAC_SHA256(secret, 'lunja.webhook.token.v1')` — update the Code node's token constant (see the command above) |
| `400 WEBHOOK_URL_BLOCKED` when saving an endpoint | The URL uses plain `http://` to a non-loopback host, embeds credentials, or targets a metadata/link-local address — use `https://` or `http://localhost` |
| API/worker exits at startup with “Refusing to start in production…” | `NODE_ENV=production` with development defaults — set strong `SESSION_SECRET`, `AUTOMATION_TOKEN`, `N8N_WEBHOOK_SECRET` and the real `DATABASE_URL` |
| Allocation: `409 ALLOCATION_EXCEEDS_CAPACITY` | The planned pools exceed the sellable capacity (active units − blocks) on the date shown in the error details — reduce the pools on that night or lift the block |
| Allocation: `409 INSUFFICIENT_FREE_POOL` | Not enough free units in the source pool (`maxMove` in details): free = allocated − booked/holds − direct safety stock. Top up the source pool via Edit plan or choose a smaller quantity |
| Allocation: `409 ALLOCATION_STALE` | The pools changed between proposal and approval — nothing was applied. Re-read the board, then edit the quantity on approval or reject and propose again |
| Allocation: `409 TRANSFERS_PAUSED` | The kill switch is off — re-enable *Transfers enabled* in the policy panel |
| Allocation: `409 CHANNEL_DISCONNECTED` | The channel account is disabled / in error / not connected; fix it in Distribution or choose another pool |
| Allocation: `409 ALLOCATION_NOT_ENABLED` | Part of the range is not in allocated mode — set an allocation plan for the whole range first |
| Delivery status `failed` with “Blocked webhook target” | The receiver URL resolves to a blocked address (metadata/link-local/unspecified, or private when `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`) — point it at a valid HTTPS receiver and use Retry |

## 8. Moving to a server later (production shape)

1. Provision a Linux VM (owned/approved; data residency reviewed — see `COMPLIANCE.md`). Install Node 24+, pnpm, PostgreSQL 16+, Caddy or Nginx.
2. Build: `pnpm install --frozen-lockfile && pnpm build` → `apps/website/dist`, `apps/dashboard/dist`. Serve statically. Dashboard should sit behind IP allow-list/VPN or SSO proxy; it is `noindex`.
3. Reverse proxy: `lunjavillage.com` → website; `app.<domain>` → dashboard; `api.<domain>` → Fastify (or same-origin `/api`). Force HTTPS/HSTS, `Secure` cookies (`NODE_ENV=production`), body limits, rate limits, no direct public access to PostgreSQL (bind `localhost`/private network, firewall).
4. Run API and worker under systemd or a process manager (restart on failure, dedicated unprivileged user). Run migrations as a release step (`pnpm db:migrate`), never automatically in the serving path beyond startup.
5. Configure off-host encrypted backups, uptime probe on `/healthz`, log rotation, and alerting on `/readyz`, failed jobs, failed webhook deliveries and stale syncs.
6. Keep `CONNECTOR_*_ENABLED=false` and `PAYMENTS_CARD_ENABLED=false` unless approval evidence exists.

**CI/CD templates (not enabled):** GitHub Actions workflows are provided in [`ci/github-actions/`](../ci/README.md) (`ci.yml`, `deploy.yml`) but kept outside `.github/workflows/` so nothing runs until you copy them; `scripts/deploy.sh` can already be run manually on a server (`NODE_ENV=production bash scripts/deploy.sh`).

**Ready-made deployment files** live in [`deploy/`](../deploy/README.md): `Caddyfile` (website + dashboard + API reverse proxy with TLS and security headers), `lunja-api.service` and `lunja-worker.service` (systemd, unprivileged user, `ProtectSystem=strict`, graceful `SIGTERM`). `deploy/README.md` has the step-by-step checklist. In production the API and worker **refuse to start** while development defaults are in use (`SESSION_SECRET`, `AUTOMATION_TOKEN`, `N8N_WEBHOOK_SECRET`, dev DB password) — `assertProductionConfig()` lists every offending variable. Set `TRUST_PROXY=loopback` when Caddy runs on the same host so per-route rate limits see real client IPs.

**Hardening status after the production-readiness audit:** per-route rate limits on public write endpoints (holds 30/10 min, bookings 20/10 min, lookup 20/15 min, cancel 20/10 min, contact 5/h, quote 60/min, availability 240/min, iCal 60/min, automation 600/min), webhook URL SSRF guard + derived verification token + response-body cap + daily retention pruning, `pnpm audit` clean, `.env` mode `600`.
