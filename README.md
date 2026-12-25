# Lunja Village — PMS, Direct Booking Engine & Operations Dashboard

A self-hosted, open-source hotel platform for **Lunja Village** (Imi Ouaddar / Taghazout, Morocco): one authoritative inventory, a trilingual direct booking website, and a role-controlled staff dashboard, running entirely on your own infrastructure. The production bootstrap ships real configuration only (property, inventory, rates, channels, one administrator); no demo guests, reservations or staff accounts.

> **Status:** production release, verified end to end on `localhost`. No OTA is connected live (Booking.com runs in manual CSV-import mode) and card payments are disabled until a licensed PSP exists. Before exposing real guest data, complete the operator checklist in `docs/OPERATIONS.md` §8 and `docs/COMPLIANCE.md`.

| Deliverable | URL (local) | App |
|---|---|---|
| Public website + booking engine | http://localhost:5173 | `apps/website` |
| Staff operations dashboard (“Lunja OS”) | http://localhost:5174 | `apps/dashboard` |
| API (Fastify, `/api/v1`) | http://localhost:4000 | `apps/api` |
| Background worker | — (shares the API codebase) | `apps/api/src/worker.ts` |
| PostgreSQL 16 | `localhost:5432` · DB `lunja_village` | — |

**Architecture blueprint (research + site audit + diagrams):** [`research/Lunja_Platform_Blueprint.html`](research/Lunja_Platform_Blueprint.html)
**API & module contract:** [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)

---

## 1. Quick start (from zero)

Prerequisites: **Node.js ≥ 24** (built on 26), **pnpm 12**, **PostgreSQL 16** running locally (`brew services start postgresql@16`), Google Chrome (only for Playwright E2E).

```bash
pnpm install
cp .env.example .env          # set ADMIN_EMAIL (+ ADMIN_PASSWORD, min 10 chars — or leave empty to generate one)
pnpm db:setup                 # creates role + databases (dev, test, E2E), migrates, bootstraps the property
pnpm dev                      # API + worker + website + dashboard
bash scripts/background-install.sh   # optional (macOS): background launchd services + Tailscale dashboard URL (preview :5280)
```

Then open:

- Website → http://localhost:5173
- Dashboard → http://localhost:5174 (sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD`; if `ADMIN_PASSWORD` was empty, the generated password is printed once by `pnpm db:bootstrap`)

### Production bootstrap vs optional demo data

`pnpm db:setup` / `pnpm db:bootstrap` creates **only real configuration**: the organisation, the property and its settings, the 10 RBAC roles and **one General Manager account** (from `ADMIN_EMAIL`), the 5 unit categories, 284 physical units, 4 rate plans, the seasonal rate calendar for the 540-day booking window, the channel registry (direct channels active; Booking.com, Expedia, Airbnb, Agoda, Accor and the legacy eZee engine recorded as *pending approval*), the Booking.com **and Expedia** room-name mappings (5 each, `settings.manualImport = true`), and, only if `N8N_WEBHOOK_URL` is set, the default outbound webhook endpoint. It creates **no** guests, reservations, payments, invoices, tasks, tickets, notifications, promotions or shared staff accounts. Add your team in **Settings → Users**.

A deterministic synthetic dataset stays available for local evaluations and the Playwright suite: `pnpm db:seed:demo` (explicit, never run by the setup/reset scripts and refused when `NODE_ENV=production`). It loads 10 seeded staff accounts (`gm@`, `reservations@`, `frontdesk@`, `housekeeping@`, `housekeeper@`, `maintenance@`, `finance@`, `integrations@`, `auditor@`, `owner@lunja.local`, password `LunjaDemo!2026`), ~1,500 reservations, the mock OTA connector and other demo content. Playwright runs against its **own** database (`lunja_village_e2e`) and its own ports (:4100 / :5273 / :5274), so the main database is never touched by tests.

### Roles (after bootstrap, add staff in Settings → Users)

| Role | Sees / does |
|---|---|
| General Manager | Everything: operations, users, settings, audit |
| Reservations Manager | Reservations, rates, inventory, guests, reports; proposes/approves standard allocation transfers |
| Front Desk | Arrivals/departures, check-in/out, payments, guests |
| Housekeeping Supervisor | Board, tasks, inspections, maintenance reports |
| Housekeeper | Task list & unit cleanliness only |
| Maintenance Manager | Tickets, out-of-order blocks, unit status |
| Finance | Folios, payments, invoices, cash close, reports |
| Integration Administrator | Channels, listing mapping, sync jobs, iCal, webhooks, allocation plans |
| Auditor | Read-only across operations, finance, reports, audit |
| Property Owner | Read-only overview, reports, audit; may approve large allocation transfers |

### Scripts

| Command | What it does |
|---|---|
| `pnpm dev` | Runs API (:4000), worker, website (:5173) and dashboard (:5174) together |
| `bash scripts/background-install.sh` · `background-status.sh` · `background-restart.sh` · `background-uninstall.sh` | macOS LaunchAgents: keep the stack + local n8n + the production dashboard preview (:5280) running in the background (start at login, restart on crash; logs in `data/logs/`) |
| `bash scripts/tailscale-dashboard.sh [public|off]` | Publish the production dashboard preview at `https://<machine>.<tailnet>.ts.net`: default = tailnet-only `serve`, `public` = `tailscale funnel` (internet), `off` = remove. Needs `EXTRA_ALLOWED_ORIGINS` in `.env` |
| `pnpm dev:api` / `dev:worker` / `dev:website` / `dev:dashboard` | Run one process |
| `pnpm db:setup` | Create role & DBs (dev, test, E2E), migrate, bootstrap the production baseline (use `--demo` for the synthetic dataset) |
| `pnpm db:reset` | Drop schema, migrate, bootstrap again (no demo data) |
| `pnpm db:migrate` · `pnpm db:bootstrap` | Apply pending SQL migrations · initialise a fresh property (roles, admin, inventory, rates, channels) |
| `pnpm db:seed:demo` | Load the synthetic demo dataset (local evaluation only; never in production) |
| `pnpm test` | API integration tests (Vitest, real PostgreSQL test DB) |
| `pnpm test:e2e` | Playwright E2E on a dedicated E2E database + ports (API :4100, preview builds :5273/:5274) |
| `pnpm verify` | Typecheck → API tests → E2E → production builds |
| `pnpm build` | Production builds of website & dashboard (+ type check of API) |
| `pnpm backup` | `backups/lunja-<timestamp>.sql.gz` + SHA-256 |
| `pnpm restore <file>` | Restore a backup (checksum verified, replaces `public` schema) |
| `python3 scripts/generate-art.py` | Regenerate the owned SVG illustration series |

---

## 2. What is in the box

### 2.1 Public website (`apps/website`, port 5173)

- Editorial “Atlantic” design system (Fraunces + Manrope + Noto Kufi Arabic, owned SVG poster illustrations, brand tokens sampled from the live lunjavillage.com theme).
- **FR · EN · AR** with full RTL; persisted locale; per-route titles & meta.
- Pages: Home, Stay, Stay detail (5 unit types, live pricing/availability widget), Experiences (weddings, yoga retreats, meetings & events, digital nomads), Activities (surf, aquapark, pools, dining, wellness), Gallery with lightbox, Contact (enquiry → staff inbox), Legal (terms, privacy, cancellation from settings), 404.
- **Direct booking flow**: search → live availability & rate-plan comparison → checkout (itemised quote, guest details, promo code, pay-at-property or bank-transfer deposit) → 20-minute hold with countdown → confirmation (`.ics` download, print, self-service cancellation) → manage by reference + email.
- Talks only to `/api/v1/public/*`; no cookies shared with the dashboard.

### 2.2 Staff dashboard (`apps/dashboard`, port 5174)

“Lunja OS” — 17 screens on one calm operations design system:

- **Overview** — occupancy, ADR, RevPAR, revenue, collected vs outstanding, revenue & occupancy trend, channel mix, alerts, today’s arrivals/departures, housekeeping summary, outstanding balances; a *Getting started* guide on a fresh property (inventory, rates, team, distribution, first booking).
- **Reservations** — inbox with filters/search/pagination, detail view (price breakdown, folio, payments, invoices, status timeline), new manual reservation with rate override, edit, cancel, no-show, check-in, check-out, assign unit, record payment/refund, issue invoice.
- **Calendar** — room-plan grid by unit type across 14+ days with occupancy, arrivals/departures and stay chips.
- **Front desk** — arrivals, in-house, departures, guest declarations (Law 80-14 export CSV), check-in/out, payments.
- **Housekeeping** — unit board with cleanliness state + active task, task queue (start/complete/inspect/cancel/assign), quick unit status update.
- **Maintenance** — ticket queue, create/assign/resolve; resolving with “block inventory” removes the unit from sale and sets it out of order.
- **Inventory** — unit types, physical units (284 configured by the bootstrap), availability blocks with over-allocation guard.
- **Rates** — rate plans, bulk rate calendar editor (price overrides, closed, min/max stay, CTA/CTD, reset), promotions.
- **Guests** — profiles with stay history, consent, masked contact by role.
- **Finance** — summary, payments ledger, invoices (printable view, cancel), cashier shifts with expected/counted/variance.
- **Distribution** — channels & health (honest status: active for direct channels, *pending approval* for OTAs), listing mapping (Booking.com room names, plus Accor C477, legacy eZee and — in the demo dataset only — the mock OTA test connector), sync jobs, webhooks, iCal export feeds, Booking.com CSV importer **and Booking.com email tracker** (paste/upload a confirmation or cancellation email, preview, import; recent email log), allocation pools.
- **Reports** — occupancy/ADR/RevPAR/revenue/channel/rate-plan tables, daily trend chart, metric definitions, CSV exports (reservations, revenue, occupancy, channels).
- **Settings** — property & policies, legal texts FR/EN/AR, users & roles, audit log, my security (MFA enrolment, password change).
- **Messages** — website enquiries with status workflow.
- **Global search** and **notification bell** with per-user read state.
- **Tutorial & assistant (bottom-right dock)** — a skippable spotlight **Tutorial** (13 steps: sidebar, search/notifications, Overview, Reservations, Front desk, Housekeeping, Rates, Distribution, Allocation, Finance, Settings — each step navigates to the matching page and highlights it; Skip / Esc closes it and the button reopens it anytime) and **Ask Helper**, an offline how-to chat that explains pages, buttons, tabs and setup steps and can highlight where a feature lives (**Show me**). The assistant reads only a built-in static manual — no API calls and no access to hotel data — and supports **English, French, Arabic (RTL) and Spanish** (auto-detected from the browser, switchable in the widget and in the tour).

### 2.3 API + worker (`apps/api`, port 4000)

Modular monolith (Fastify 5, PostgreSQL via `pg`, Zod contracts, SQL migrations). Modules: `public`, `auth`, `overview`, `reservations`, `inventory`, `rates`, `guests`, `frontdesk`, `housekeeping`, `maintenance`, `finance`, `reports`, `channels`, `integrations`, `notifications`, `users`, `audit`, `settings`, `search`, `webhooks`, `imports`, `automation`, `allocations`.

- **Session auth**: scrypt (N=32768) password hashing, server-side sessions (hashed 256-bit tokens, sliding + absolute expiry), HttpOnly `SameSite=Lax` cookies, Origin check on cookie-authenticated writes, per-account lockout + rate limits, TOTP MFA (RFC 6238), password change revokes other sessions.
- **RBAC**: 10 roles → 28 permissions, enforced on every staff route with `preHandler` guards; PII masking for roles without `guests:pii`.
- **Inventory safety**: availability computed nightly; holds/bookings/manual bookings/moves/cancellations/check-ins/blocks serialise per unit type with `pg_advisory_xact_lock` inside a transaction; a GiST exclusion constraint on `reservation_items` makes double-assigning a physical unit impossible; holds expire by time (not by job); idempotency keys on hold/booking creation.
- **Money**: integer centimes, server-side pricing (rate plans × rate calendar × minimum stay × extra adults × promo × VAT 10% × tourist tax MAD 22/adult/night), immutable price snapshot on every booking, folio lines auto-posted from the snapshot.
- **Worker** (`apps/api/src/worker.ts`): PostgreSQL queue (`FOR UPDATE SKIP LOCKED`) — hold expiry, pending-booking expiry, email outbox (`.eml` files in `data/outbox/`), departure-clean auto-planning, mock channel heartbeat. No Redis.
- **Ops**: `/healthz`, `/readyz`, `/metrics`; pino logs with secret redaction; request IDs in every error envelope.
- **Honest adapters**: no live OTA calls exist. OTA channels return `409 CONNECTOR_NOT_APPROVED` on sync; a mock connector (present only in the optional demo dataset / tests) simulates inbound bookings and sync jobs for idempotency tests.


## 2.4 n8n automation — outbound booking webhooks

Booking events are pushed to **n8n** (local instance on `http://localhost:5678`) through a transactional outbox:

- **Emitter** (`apps/api/src/lib/webhooks.ts`): every booking mutation (`reservation.created`, `reservation.updated`, `reservation.cancelled`, `reservation.checked_in`, `reservation.checked_out`, `reservation.no_show`, `payment.recorded`) calls `emitWebhookEvent(tx, …)` **inside the same DB transaction**, inserting one `webhook_deliveries` row per subscribed active endpoint and enqueuing a `webhook.deliver` job. No event is lost if the receiver is down.
- **Worker** (`deliverWebhooks` in `worker-lib.ts`): claims due deliveries with `FOR UPDATE SKIP LOCKED`, signs and POSTs them, retries with backoff (attempts² × 15 s, capped at 1 h, 6 attempts), marks permanently failed deliveries and notifies integration admins. Redirects are not followed and URLs must be `http(s)`.
- **Request format** — `POST http://localhost:5678/webhook/lunja-booking` with JSON body:

  ```json
  {
    "id": "evt_<uuid>", "type": "reservation.created", "createdAt": "2026-12-23T10:57:20.398Z",
    "property": { "code": "LUNJA", "name": "Lunja Village", "currency": "MAD", "timezone": "Africa/Casablanca" },
    "data": { "reservation": { "reference": "LJ-2027-001500", "status": "pending", "checkIn": "2027-01-17", "checkOut": "2027-01-20", "guest": { "fullName": "…", "email": "…" }, "unitType": { "code": "BUNG-GDN", "name": { "fr": "…", "en": "…", "ar": "…" } }, "totalMinor": 523380, "balanceMinor": 523380, "currency": "MAD", "…": "…" }, "payment": { "direction": "payment", "method": "cash", "amountMinor": 25000 } }
  }
  ```
  Headers: `X-Lunja-Event`, `X-Lunja-Event-Id`, `X-Lunja-Delivery`, `X-Lunja-Timestamp` (unix seconds), `X-Lunja-Signature: sha256=<hex HMAC_SHA256(secret, timestamp + "." + rawBody)>`, `X-Lunja-Token: hex(HMAC_SHA256(secret, 'lunja.webhook.token.v1'))` — a one-way **derived verification token** for simple n8n checks; the raw signing secret never leaves the platform (seeded local value: `a4e037ad…f1a3`).
- **Management API** (permissions `channels:read` / `channels:write`): `GET/POST /api/v1/webhooks/endpoints`, `PATCH/DELETE /api/v1/webhooks/endpoints/:id`, `POST /api/v1/webhooks/endpoints/:id/test`, `GET /api/v1/webhooks/deliveries`, `POST /api/v1/webhooks/deliveries/:id/retry`, `GET /api/v1/webhooks/events`. The signing secret is returned **only once** at creation.
- **Dashboard**: Distribution → **Webhooks** tab — endpoint cards (active/paused, subscribed events, delivered/pending/failed counters, last error), “Send test event”, delivery log with Retry, and the inbound webhook inbox.
- **Seeded n8n setup** (created through n8n MCP in the local instance):
  - Workflow **“Lunja Village — Booking webhooks → event log”** (`SaLgvRoh3n9IzzQQ`, active): Webhook `POST /webhook/lunja-booking` → Code (validates `X-Lunja-Token`, builds a one-line summary) → IF token valid → **Data Table `lunja_booking_events`** (id `NhmixpY9CxSD4kpi`) insert → Respond `200 {ok:true,…}`; invalid token → `401`.
  - Default endpoint seeded in the platform: name “n8n — booking automation”, URL `http://localhost:5678/webhook/lunja-booking`, secret `lunja-local-n8n-webhook-secret` (override with `N8N_WEBHOOK_URL` / `N8N_WEBHOOK_SECRET` before seeding), subscribed to the 7 reservation/payment events.
  - Extend the workflow with any n8n nodes after the Data Table node (email, WhatsApp, Sheets, Slack…) — the log row already carries `event_type`, `reference`, `status`, `guest_name`, `guest_email`, `check_in`, `check_out`, `total_minor`, `currency`, `summary`.

- **Webhook hardening (production-grade)** — details in `docs/SECURITY.md`:
  - **Callback URL guard (SSRF)** (`checkWebhookTarget`): `http(s)` only, no URL credentials, plain `http://` only for loopback receivers (remote receivers need `https://`), cloud metadata/instance hostnames and link-local (`169.254.0.0/16`, `fe80::/10`), unspecified (`0.0.0.0`, `::`) and CGNAT (`100.64.0.0/10`) addresses are always blocked; loopback/RFC1918/ULA are blocked too when `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`. Checked at endpoint create/patch (`400 WEBHOOK_URL_BLOCKED`) **and re-checked by the worker before every delivery** — a target that becomes unsafe is failed permanently without retries or any request. Redirects are never followed.
  - **Response handling**: receiver response bodies are discarded/cancelled (never buffered) — a huge or hostile response cannot exhaust worker memory; delivery timeout `WEBHOOK_DELIVERY_TIMEOUT_MS` (8 s).
  - **Delivery semantics**: at-least-once (a crash between POST and bookkeeping can redeliver); consumers should deduplicate on `X-Lunja-Event-Id` and treat `X-Lunja-Timestamp` ± 5 min as fresh. Every retry gets a fresh timestamp/signature.
  - **Retention**: succeeded/failed deliveries are pruned after `WEBHOOK_RETENTION_DAYS` (default 90, `0` = keep) by the daily `webhook.prune` worker job; `pending` deliveries are never pruned.
  - **Operational safety**: claim uses `FOR UPDATE SKIP LOCKED` + a 10-minute lease (multi-worker safe), retries `attempts² × 15 s` up to 6 attempts, then `failed` + notification + audit; `retry` resets a delivery to pending.

**Verified live:** a direct booking created via the public API → worker delivered `reservation.created` (HTTP 200, 148 ms) → n8n logged *“New booking LJ-2027-001500 · N8N Webhook Test · 2027-01-17 -> 2027-01-20 · Garden-view bungalow · 5233.80 MAD”*; cancelling it delivered `reservation.cancelled` the same way. Invalid tokens receive `401`. Unit tests cover signature verification, retries/backoff, permanent-failure notification and manual retry.

## 2.5 Booking.com manual mode (CSV importer) & n8n daily briefing

### Booking.com reservations importer (manual mode)

Booking.com does not give a single property direct API access (new connectivity providers are paused) and extranet scraping/bots are ruled out. The legitimate integration is **manual mode**: staff export the reservations report from the Extranet (*Reservations → Download*, CSV), then load it in **Distribution → Import Booking.com**.

- **Core** (`apps/api/src/lib/bookingcom-import.ts`): RFC-4180 CSV parser with delimiter auto-detection (`,` `;` tab), UTF-8 BOM handling and multi-line quoted cells; header-alias auto-mapping (16 fields: booking number, status, guest name/e-mail/phone, dates, room type, rate plan, adults, children, rooms, total, currency, commission, booked-on) with manual override; day-first + ISO dates; European/US money formats (e.g. `MAD 4.380,00`, `4,380.00`).
- **Room mapping**: `channel_listings` for the Booking.com channel first, then name heuristics (bungalow/apartment × garden/pool/sea in FR/EN) and finally the operator-chosen default unit type; rate plans by keyword (flexible, non-refundable, breakfast, half board) then default rate plan.
- **Idempotent**: the Booking.com booking number is stored as `external_ref` on the `booking_com` channel. Re-importing the same file skips rows as duplicates; a later export reporting `cancelled` / `no show` for an already-imported active booking cancels/no-shows the local reservation, releases inventory and emits the matching webhook.
- **Amounts**: the file total and commission are authoritative when present (rounded nightly lines are re-based so room + VAT + tourist tax equals the file total); otherwise the platform pricing engine is used. A negative total is rejected as a row error.
- **Overbooking is never hidden**: an incoming OTA booking is always saved. If there is no availability for the mapped type, it is stored unassigned, flagged in the notes, counted in the result, escalated with a **critical notification** to reservations/GM/front desk, and reported by the daily briefing.
- **Side effects per imported row**: guest upsert (by e-mail), reservation + item + status event, folio lines from the snapshot (closed empty folio for cancelled rows), audit `reservation.import`; batch summary audit `import.bookingcom` + notification. Emits `reservation.created` / `reservation.cancelled` / `reservation.no_show` with `source: "booking_com_import"`, `bookingNumber` and `overbooked` extras → n8n.
- **API** (`modules/imports/routes.ts`, permission `reservations:write`): `POST /api/v1/imports/bookingcom/preview` (row-by-row issues/warnings, mapped unit type/plan, duplicate flags, max 60 rows returned) and `POST /api/v1/imports/bookingcom/commit`. Limits: CSV ≤ 2 MB.
- **Dashboard**: Distribution → **Import Booking.com** tab (or the “Import reservations CSV” button on the Booking.com channel card): choose file or “Load sample CSV”, check mapping/defaults, review the preview, import, then open the resulting reservations from the result table.
- **Sample file**: [`samples/bookingcom-reservations-sample.csv`](samples/bookingcom-reservations-sample.csv) (6 distinct bookings from 4 guests: 5 confirmed + 1 separate cancelled booking; dates in 2027 — imports cleanly with 0 failed rows). Expedia has the matching [`samples/expedia-reservations-sample.csv`](samples/expedia-reservations-sample.csv) (same 6 stays, Expedia headers/formats).

**Verified live:** imported the built-in 3-booking sample through the dashboard as reservations manager → 3 reservations (`LJ-2027-…`), guests, folios, audit rows and 3 n8n webhook deliveries were created; the 3 rows appeared in n8n data table `lunja_booking_events`. Automated coverage: `apps/api/test/bookingcom_import.test.ts` (6 tests: parsers, mapping/preview, commit + folio + webhooks + idempotency + status sync, overbooking tolerance, RBAC/validation) and a dashboard E2E test.

> The Booking.com property **“maroak” (hotel_id 17930643)** attached to the user’s account is **not open yet** (KYP form + location video verification pending, zero reservations), so no real export exists to test against; the importer targets the documented export layout and tolerates column renames via manual mapping. No Booking.com credentials are stored anywhere in the repository, `.env` or logs.

### n8n daily operations briefing (scheduled pull)

Second n8n workflow (created via n8n MCP, **active**):

- **Workflow “Lunja Village — Daily operations briefing (07:00)”** (`3OLPDvnFKCF1fTiY`):
  - `Every day 07:00 (Africa/Casablanca)` Schedule Trigger → `GET http://127.0.0.1:4000/api/v1/automation/briefing` (HTTP Request, header `Authorization: Bearer $AUTOMATION_TOKEN`) → Code “Format briefing row” (one-line summary + alerts) → **Data Table `lunja_daily_briefings`** (id `k7rCSsWeUM9jeW3i`) insert.
  - Manual trigger for on-demand runs: `curl -X POST http://localhost:5678/webhook/lunja-briefing` (returns the row inserted).
  - Workflow timezone is set to `Africa/Casablanca`; use `127.0.0.1` (not `localhost`) in HTTP Request nodes — n8n resolves `localhost` to IPv6 `::1` while the API listens on IPv4.
- **API** (`modules/automation/routes.ts`): `GET /api/v1/automation/ping` and `GET /api/v1/automation/briefing?date=YYYY-MM-DD` (default: today in the property timezone), authenticated only by `Authorization: Bearer <AUTOMATION_TOKEN>` (timing-safe compare; cookies/sessions are not accepted). Defaults for local dev: `AUTOMATION_TOKEN=lunja-local-automation-token` — rotate in any shared environment.
- **Briefing payload**: property, summary counts (arrivals, departures, in-house, occupancy % = sold tonight / active units, unpaid count + amount, housekeeping pending, dirty/in-progress units, open + urgent maintenance tickets), `arrivalsList` (unit type, balance, unit assignment, status), `departuresList`, `alerts` (unpaid balance, urgent tickets, dirty units, overbooking-risk reservations in the next 7 days), `lookahead`. Overbooking risk is computed **per night** (sum of active item quantities per unit type and stay date vs active units), then counts the reservations overlapping an oversold night.

**Verified live:** `curl -X POST http://localhost:5678/webhook/lunja-briefing` returned `200` with the formatted row (`62 arrival(s) · 43 departure(s) · 105 in-house · 54% occupancy · 365 unpaid (2256055.16 MAD) · 35 dirty unit(s) · 1 urgent ticket(s)`) and inserted row `id=1` into `lunja_daily_briefings`; unauthenticated requests to the API return `401`. Automated coverage: `apps/api/test/automation.test.ts` (5 tests: token enforcement, empty briefing + date validation, live counts/alerts, overbooking integration with the importer).

## 2.6 Channel allocation pools — Operating Model B (Team Guide phase 3)

The platform implements the Team Guide's recommended **Operating Model B (allocation + monitoring)**: each channel is limited to its own pool per category and night, pace alerts fire at 70 / 85 / 95 %, and stock only moves through **staff-approved transfers** (no automatic moves).

- **Allocated vs shared mode** — an `allocation_days` row switches ONE (unit type, stay date) to **allocated mode**; category-dates without a row stay in **shared inventory** (legacy behaviour). The two methods are never mixed on the same category-date. `channel_allocations` holds one pool per channel (anchor) per night.
- **Pools** — the **direct family** (website + front desk + phone) shares one direct pool (anchor `website`); every OTA / connector owns its pool. **Unallocated** capacity stays unsold until allocated. On allocated nights, channel-scoped availability = `min(global availability, pool allocated − pool bookings − pool holds)` (holds belong to the direct pool). This applies to the public website search/holds/bookings, staff manual reservations (by chosen channel), mock OTA inbound and the Booking.com importer (which still imports + flags overbooking instead of rejecting). Property-wide views (inventory grid, reports) keep global availability.
- **Pace alerts (adjustable)** — defaults **70 %** *warning* (alert only), **85 %** *suggest a transfer* (only when another pool has spare free units), **95 %** *critical* (stop-sell or urgent transfer); a pool at 0 allocation is shown as stop-sell (and over-allocation if bookings exist). Shown on the board and suggested in the panel; the hourly worker job **`allocation.monitor`** scans the next 7 nights and notifies reservations/GM/owner/integration once per day for suggest/critical pools (never moves anything itself). The n8n daily briefing reports `allocationSuggestPools` / `allocationCriticalPools` and raises a critical alert.
- **Transfer workflow** — *calculate* only free units (`allocated − booked − holds − direct safety stock`) → *propose* (category, from pool, to pool, date range, quantity) → *approve* (accept, edit quantity, or reject with reason; **above `largeTransferThreshold` only General Manager or Owner** can approve) → *update both pools atomically* in one transaction (pool versions + day version bumped) → *verify & log* (per-night before/after snapshot in `allocation_transfers.applied`, audit `allocation.transfer_approved`, notification). Approval **re-validates under the inventory lock** and refuses stale calculations (`409 ALLOCATION_STALE`) without applying anything. **Kill switch** (`transfersEnabled=false`) blocks every propose/approve instantly; **disconnected channels** (account `disabled` / `error` / `not_connected`) cannot send or receive transfers. Booked, held and blocked units are never moved.
- **Policy (`allocation_settings`, per property)** — `transfersEnabled` (kill switch), `largeTransferThreshold` (default 10), `directSafetyStock` default (0), `warnPercent` / `suggestPercent` / `criticalPercent` (70/85/95). Edits are audited (`allocation.settings_updated`).
- **API** (`modules/allocations/routes.ts`): `GET /allocations/board` (per date/type: sellable, allocated, unallocated, safety stock, pools with allocated/booked/held/free/transferable/usage/level/alert + channel disconnect state), `GET/PATCH /allocations/settings`, `PUT /allocations/plan` (set pools for a category + date range → allocated mode), `DELETE /allocations/plan` (revert range to shared), `GET /allocations/suggestions`, `GET/POST /allocations/transfers`, `POST /allocations/transfers/:id/approve`, `POST /allocations/transfers/:id/reject`. Permissions: `allocations:read` (GM, reservations manager, integration admin, auditor, owner), `allocations:write` (GM, reservations manager, integration admin), `allocations:approve` (GM, reservations manager, owner — big transfers GM/owner only).
- **Dashboard** — new **Allocation** screen (`/allocation`, Revenue group): date-navigable board with per-category pool tables (allocated / booked / held / free / transferable / usage bar / pace badge), shared-mode hint, "Edit plan" modal (pools per channel + safety stock, or revert range to shared), suggestions with one-click "Propose transfer", transfers history with approve (quantity edit) / reject modals, kill switch toggle and threshold policy panel. Notification links open `/allocation?date=…&type=…` filtered to the category.
- **Audit**: `allocation.plan_set`, `allocation.plan_disabled`, `allocation.transfer_proposed`, `allocation.transfer_approved`, `allocation.transfer_rejected`, `allocation.settings_updated`.

**Verified:** API tests `apps/api/test/allocations.test.ts` (8 tests: plan + pool caps + shared switch, capacity incl. blocks, direct-family sharing, importer/mock behaviour, safety-stock-aware proposals, approvals with edits, stale/refusal paths, kill switch, disconnected channel, RBAC, levels/suggestions, hourly monitor + dedupe) and a dashboard E2E test (set plan → consume pool → suggestion → propose → approve → pools updated → revert to shared). Editing a plan or approving a transfer never bypasses global availability; channels without a live connector must be adjusted manually in their extranet after a transfer.

## 2.7 Booking.com email tracking (inbound notifications)

Booking.com does not offer a live API to single properties, so besides the CSV report the platform also reads **Booking.com notification emails**: confirmations create the reservation, cancellations cancel it and release the room. Everything is parsed in-process (no external service, no IMAP library required, no network calls while parsing).

- **Parser** (`apps/api/src/lib/bookingcom-email.ts`): headers + MIME multipart (up to 5 levels), `text/plain` preferred with HTML→text fallback, `base64` and `quoted-printable` bodies with charset decoding, RFC 2047 encoded `Subject`/`From`; extracts booking number (`Booking number: …`, spaced digits, `Réservation n° …`), guest name (EN/FR labels incl. `Client :`), contact details if present, check-in/check-out dates (ISO, day-first numeric, month-name dates in **English and French**), room type, rate plan, adults/children/rooms, total/commission/currency (`MAD 4,380.00`, `4.380,00 €`, …); classifies **confirmation / modification / cancellation**; returns blocking `issues[]` when the email is not usable.
- **Import service** (`lib/bookingcom-email-import.ts`): confirmations reuse the CSV importer unchanged (**same mapping** through `channel_listings`/heuristics/defaults, file total & commission, folio, audit, overbooking tolerance + critical alert, `reservation.created` webhook with `source: 'booking_com_import'`, `via: 'email'`). Cancellations take a direct transactional path (no dates needed): find the reservation by channel `booking_com` + Booking.com booking number under `FOR UPDATE`, lock inventory, cancel with reason “Cancelled at Booking.com (email notification)”, release the room, emit `reservation.cancelled` (`source: 'booking_com_email'`), notify front desk / reservations manager / GM. Unusable emails → `422 EMAIL_NOT_RECOGNIZED` with the list of issues.
- **Idempotency**: every handled message is logged in `email_imports` (migration `008_email_imports.sql`) with a **partial unique index on Message-ID** (header-less pastes are hashed into a stable `sha256:…` id); bookings stay idempotent by Booking.com booking number. Re-sending the same email returns `alreadyProcessed: true`; a new email about an already-imported booking is logged as `duplicate`; a cancellation for an unknown booking number is logged as `failed` with an explanatory message.
- **Three intake channels**:
  1. **Dashboard / API** (`reservations:write`): `POST /api/v1/imports/bookingcom/email/preview` (no writes), `POST /api/v1/imports/bookingcom/email/commit`, `GET /api/v1/imports/bookingcom/emails` (log; `reservations:read`). Dashboard: **Distribution → Import Booking.com → “Or track a Booking.com email”**: load a `.eml` file or paste the email, *Analyse email* (kind, booking number, guest, stay, mapped category & rate plan, total, issues/warnings, readiness), then *Import this booking* / *Apply cancellation*, with a *Recent email imports* table below.
  2. **Watched inbox folder** (`data/inbox/`): drop `.eml` or `.txt` Booking.com emails there; the worker job **`email.inbox.process`** (every tick, max 20 files per pass) imports them as `system@lunja.local` and moves each file to `data/inbox/processed`, `failed` or `ignored` with a `<name>.<ts>.result.json` sidecar. Non-Booking.com mail is ignored.
  3. **Automation endpoint for n8n / mail rules** (`POST /api/v1/automation/inbox/bookingcom`, `Authorization: Bearer <AUTOMATION_TOKEN>`, 600/min): body `{ raw }` or `{ from, subject, text }` → same outcome (actor `automation@lunja.local`). An n8n Gmail/IMAP trigger can forward every Booking.com email to it; no external credentials are preconfigured locally.
- **Limitations (honest)**: modification emails for an already-imported booking are reported as duplicate — date/guest changes are not auto-applied (re-import the CSV report for those); a cancellation needs the booking number only; a confirmation without readable dates is refused with an explicit issue list.

**Verified:** `apps/api/test/bookingcom_email.test.ts` (9 tests: parser with multipart/base64/QP/HTML/French dates/cancellation/unknown, preview → commit, idempotency by Message-ID and booking number, cancellation flow with inventory release + webhook + notification + audit, overbooking tolerance, RBAC/validation, automation endpoint auth + dedupe, inbox-folder processing + sidecars) and a dashboard E2E test (paste confirmation → import → paste cancellation → apply → reservation cancelled).

## 2.8 Delivery log (everything built so far)

The complete, detailed history with reasoning, bugs and verification runs is in [`docs/PROJECT_HISTORY.md`](docs/PROJECT_HISTORY.md). At a glance:

| Phase | Outcome |
|---|---|
| Discovery & blueprint | Research reconciled into `research/Lunja_Platform_Blueprint.html`; scope, architecture and open decisions fixed |
| Core platform | 8 SQL migrations, 23 API modules + worker, FR/EN/AR booking website, 18-screen Lunja OS dashboard, 54 API + 12 E2E tests, backup drill |
| Booking.com account test | Extranet account inspected (property `maroak` not open, zero reservations, no direct API) → manual mode chosen; no credentials stored |
| CSV importer | Extranet reservations report import: mapping, idempotency, file amounts, overbooking alerts, webhooks, dashboard tab, sample CSV |
| n8n automation | Booking webhooks → n8n event log workflow; token-protected automation API + scheduled **daily operations briefing** workflow (07:00 Africa/Casablanca) |
| Webhook hardening | Derived `X-Lunja-Token` (raw secret never sent), SSRF callback guard, response-body cap, daily retention pruning, replay/idempotency docs |
| Operating Model B | Channel allocation pools per category/night, 70/85/95 % pace alerts, staff-approved transfers (free units only, direct safety stock, stale re-check, kill switch, GM/Owner rule for large transfers), hourly monitor, Allocation board |
| Production conversion | Demo data removed from the running product; production bootstrap + single administrator; demo seed explicit/local-only; E2E on its own database + production preview builds; new sign-in design, Getting started guide, bug fixes |
| Email tracking | Booking.com confirmation/cancellation emails parsed and imported from dashboard, `data/inbox` folder or automation endpoint, idempotent, logged in `email_imports` |
| Enterprise ops | SMTP delivery with retries, IMAP automated capture for all six OTAs, manual CSV/email parity for Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee (5 mappings each, channel settings, dashboard six-channel selector + sample generator), optional partner-gated Partner API mode (metadata, credential checklist, token-exchange check, enable/disable), explicit import rate limits, separate login subdomain + shared cookie, Prometheus metrics + worker heartbeat + ops-monitor alerting, Postgres-backed rate-limit store, CI/CD templates in `ci/` (disabled until enabled), deploy script, OTA limits & ban-risk research doc |


## 2.9 Enterprise operations: outbound email, automated capture, Expedia, login subdomain, monitoring

### Outbound email (SMTP)
`EMAIL_DRIVER=outbox` (local default) writes RFC 5322 `.eml` files to `data/outbox/`; **`EMAIL_DRIVER=smtp`** delivers the guest emails (booking confirmation, cancellation, staff alerts) through `SMTP_URL`:
- `smtps://user:pass@host:465` (implicit TLS) or `smtp://user:pass@host:587` (STARTTLS is **required** for non-loopback hosts unless `SMTP_ALLOW_PLAINTEXT=true`), `AUTH PLAIN` or `AUTH LOGIN`, multipart/alternative text + HTML, UTF-8 base64, RFC 2047 encoded subjects.
- Implemented in `apps/api/src/lib/smtp.ts` with no external dependency; worker job `email.send` (`flushEmailOutbox`) sends up to 20 queued emails per pass with retry/backoff (`attempts² × 30 s`, max 5 attempts → `failed` with `last_error`; `email_outbox.next_attempt_at`).

### Automated inbound email capture (IMAP)
Besides the dashboard paste/upload and the `data/inbox` folder, the worker can poll a real mailbox:
- `IMAP_URL=imaps://user:pass@host:993?mailbox=INBOX` (plain `imap://` only for local/test relays). Worker job **`email.imap.poll`** runs at most once per `IMAP_POLL_SECONDS` (120 s), searches `UNSEEN` messages **from every OTA sender in the registry** (Booking.com, Expedia/Hotels.com, Airbnb, Agoda, Accor, Yanolja/eZee), imports each confirmation/cancellation/modification with the system actor (`imap@lunja.local`), marks handled messages `\Seen` and leaves transient failures unseen for retry. Nothing else in the mailbox is read or modified (`lib/imap.ts`, no external dependency).
- Four intake channels in total: dashboard/API, watched folder (`data/inbox`), IMAP and the bearer-authenticated automation endpoint (`POST /api/v1/automation/inbox/ota` plus per-channel aliases `/automation/inbox/{bookingcom|expedia|airbnb|agoda|accor|ezee}`, e.g. n8n Gmail/IMAP trigger). The channel is detected from the email itself for all six OTAs.

### Manual-mode OTA imports — six channels with parity + optional Partner API

Every OTA channel (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee) works the same way, in three modes:

1. **Manual CSV import (always on).** `/api/v1/imports/{slug}/{preview|commit}` for slugs `bookingcom`, `expedia`, `airbnb`, `agoda`, `accor`, `ezee` — same parser, header aliases (*Reservation ID / Itinerary number / Confirmation code / Booking ID / Booking reference / Reservation No.*), mapping, idempotency by booking number, overbooking alerts, folio, audit (`import.<channel>`) and webhooks. Reservations are stored under their channel with the channel commission when the file has none.
2. **Email capture (all six channels).** The shared parser detects the OTA from the sender/subject/body (`booking.com`, `expedia.com/hotels.com`, `airbnb.com`, `agoda.com`, `accor.com`, `ezee.com/ezeetechnosys.com/yanolja.com`) and imports confirmations / cancellations under the right channel (`email_imports.channel_code`, `/imports/{slug}/emails`).
3. **Optional Partner API (partner-gated).** Each OTA API is partner-only — no self-serve key exists for a single property. `GET /api/v1/channels` exposes each channel's `ota.api` metadata (network, protocol, auth, official docs URL, requirements, published rate limits, required env vars, missing env vars, enabled/partnerId/lastCheck). `PUT /api/v1/channels/{code}/api-partner` enables it **only** when the partner credentials exist in the server environment (otherwise `422 PARTNER_CREDENTIALS_MISSING` listing the missing variables); `POST /api/v1/channels/{code}/sync` then performs the documented token exchange (Booking.com JSON machine-account exchange; Agoda OAuth2 `client_credentials`; others OAuth2 with partner-issued `*_API_TOKEN_URL`), records a `partner_api_verify` sync job and discards the token. Disabling returns the channel to manual mode. Nothing scrapes the extranets and no OTA credential is stored in the database.

- **Setup parity**: the production bootstrap seeds **5 room-name mappings per OTA (30 total)** — Bungalow-Garden View / Pool / Sea, Apartment-Garden View / Sea → the 5 categories, editable in Distribution → Listing mapping — sets `manualImport: true` on all six channel accounts, stores optional external hotel IDs (`BOOKING_COM_HOTEL_ID`, `EXPEDIA_HOTEL_ID`, `ACCOR_HOTEL_ID` default `C477`, `YANOLJA_EZEE_HOTEL_ID` default `46558`), and ships `samples/bookingcom-reservations-sample.csv` and `samples/expedia-reservations-sample.csv` (6 stays each; the dashboard's *Load sample CSV* generates 3 test bookings for any of the six channels).
- **Dashboard**: the Channel imports tab has a selector for all six OTAs; any channel that is not connected live shows a small warning (*“{channel} is not connected live — manual only here (no automatic sync)”*). Channel cards show *Not connected live — manual import & email only* or *Partner API enabled*, with **Import … reservations**, **Partner API** (metadata, credentials checklist, optional partner ID, enable/disable) and **Check partner API** buttons.
- **Import rate limits (per IP)**: CSV preview 60/min, CSV commit 30/min, email preview 120/min, email commit 60/min, email log 240/min, automation inbox 600/min — on top of the global limit. Full API facts, limits and the **ban-risk analysis** live in [`docs/OTA_LIMITS_AND_BAN_RISK.md`](docs/OTA_LIMITS_AND_BAN_RISK.md).
- **Partner API env vars** (all optional, `.env.example` documents them): `{BOOKING_COM|EXPEDIA|AIRBNB|AGODA|ACCOR|YANOLJA_EZEE}_API_CLIENT_ID`, `…_API_CLIENT_SECRET`, plus `…_API_TOKEN_URL` where the partner issues the token endpoint (all except Booking.com/Agoda) and optional `…_API_BASE_URL`.

### Separate domains / subdomains (website · dashboard · login · API)
- Production topology: `lunjavillage.com` (website), `app.lunjavillage.com` (dashboard), `login.lunjavillage.com` (sign-in portal), `api.lunjavillage.com` (API) — all in `deploy/Caddyfile`.
- Build the dashboard with `VITE_LOGIN_URL=https://login.lunjavillage.com` and `VITE_DASHBOARD_URL=https://app.lunjavillage.com`. Unauthenticated visitors on the dashboard are redirected to `login.../login?returnTo=<dashboard URL>`; the login portal (same build, only `/login` served) sends the user back after sign-in. `returnTo` is validated against an allow-list (no open redirect).
- API: `LOGIN_URL` is added to the CORS/CSRF allowed origins; `COOKIE_DOMAIN=.lunjavillage.com` sets the session cookie on the parent domain so app + login subdomains share it. Local dev without `VITE_LOGIN_URL` keeps the same-origin `/login` (unchanged).

### Monitoring, alerting, logs & rate limiting
- **`GET /metrics`** — Prometheus text format: `http_requests_total{method,route,status}`, latency histogram `http_request_duration_seconds`, process memory, DB pool gauges, `lunja_jobs{status}`, failed webhook deliveries, email outbox queued/failed, `lunja_worker_heartbeat_age_seconds`. Optional protection with `METRICS_TOKEN` (Bearer).
- **`GET /healthz`** — `{ status: ok|degraded, checks: { database, worker: { lastSeenAt, ageSeconds, stale } } }`; **`/readyz`** DB readiness. The worker writes `worker_heartbeats` on every scheduled tick.
- **Ops monitor** (worker job `ops.monitor`, hourly): de-duplicated alerts (notification + audit `system.alert` + optional email to `ALERT_EMAIL`) for failing jobs, stuck jobs, failed webhook deliveries, failed outbound emails, missing/stale worker heartbeat; also prunes expired rate-limit counters.
- **Rate limiting**: global limit configurable (`RATE_LIMIT_MAX` / `RATE_LIMIT_WINDOW`, default 1200/min) plus per-route limits on public writes, auth, imports, automation and webhooks; safe key generator for aborted requests; **`RATE_LIMIT_STORE=postgres`** keeps fixed-window counters in `rate_limit_counters` so several API instances share limits without Redis.
- **Logs**: structured pino JSON to stdout (`LOG_LEVEL`), request-id header, secret/cookie/token redaction → journald/your log agent.

### CI/CD (templates — NOT enabled)
GitHub Actions workflow templates are provided in `ci/github-actions/` (`ci.yml`: Postgres service + typecheck + API tests + builds + Playwright on the E2E DB with Chromium; `deploy.yml`: manual rsync + `scripts/deploy.sh` release). They are intentionally kept out of `.github/workflows/` so **nothing runs until you enable them** — see `ci/README.md`. `scripts/deploy.sh` (backup → install → build → `VITE_*` URLs → migrate → restart systemd units → health checks) can already be run manually on a server.


---

## 3. Repository layout

```text
.
├── research/                     # untouched discovery material + Lunja_Platform_Blueprint.html
├── samples/                      # bookingcom-reservations-sample.csv — example Extranet export for the importer
├── apps/
│   ├── api/                      # Fastify API + worker
│   │   ├── src/{app.ts,server.ts,worker.ts,env.ts}
│   │   ├── src/db/               # pool, migrations/*.sql, migrate.ts, seed.ts, seed-data.ts
│   │   ├── src/lib/              # auth, rbac, pricing, availability, allocations, channel-pools, bookingcom-import/-email, smtp, imap, metrics, rate-limit-store, ops-monitor, folio, audit, notify, crypto, time, http
│   │   ├── src/modules/          # 19 domain modules (routes.ts + service/queries)
│   │   └── test/                 # vitest integration tests (real PostgreSQL)
│   ├── website/                  # public SPA (Vite 8, React 19, Tailwind 4), :5173
│   └── dashboard/                # staff SPA, :5174
├── packages/contracts/           # Zod input schemas, DTO types, enums, RBAC matrix (@lunja/contracts)
├── scripts/                      # db-setup, db-reset, backup, restore, verify, generate-art.py, deploy.sh, background-*.sh (macOS LaunchAgents), serve-dashboard.mjs, tailscale-dashboard.sh
├── tests/e2e/                    # Playwright specs
├── docs/                         # API contract, operations, security, compliance, decisions
├── data/                         # runtime uploads + email outbox (git-ignored)
├── backups/                      # backup artefacts (git-ignored)
├── .env.example                  # names + local dummy values only
└── pnpm-workspace.yaml
```

---

## 4. Key design decisions (short form — full ADR log in `docs/DECISIONS.md`)

1. **Modular monolith + separate worker process** — one transaction for every inventory decision; simplest to secure, back up and reason about.
2. **Website and dashboard are separate apps** — separate ports/origins/builds, separate API namespaces (`/public/*` vs session-auth), separate design languages and blast radius.
3. **No Next.js server, no Redis, no MinIO, no ORM** — static SPAs + Fastify + PostgreSQL-only queue. Smallest defensible open-source stack; avoids the 2026 Next.js/RSC advisories and archived/FSL/AGPL components flagged in the research notes.
4. **Pooled inventory with transactional revalidation** — 284 units sold as 5 categories; physical unit assigned at booking/check-in; advisory locks + exclusion constraint.
5. **Synthetic seed only** — 284 units (104 bungalows + 180 apartments across 5 view types), 4 rate plans, 3 promotions, 10 channels, 18 listing mappings, 1,500+ reservations around today, folios/payments/invoices/tasks/tickets.
6. **No card data, no live payments** — pay-at-property and bank transfer only; card gateway disabled behind `PAYMENTS_CARD_ENABLED=false`.
7. **Mock-only distribution** — Booking.com/Expedia/Airbnb/Agoda/Accor/Yanolja remain “pending approval” with explanatory messages; nothing is scraped or automated.

---

## 5. Scope & limits

**Deliberately out of scope for this local release**

- Live OTA/CRS APIs, channel-manager writes, scraping or extranet automation — none exist without written provider approval; none are simulated as “connected”.
- Online card payment gateway (needs an approved Moroccan PSP and fee approval).
- Restaurant POS, events module, dynamic AI pricing, multi-property UI, native mobile apps, official tele-declaration API submission (the platform prepares the declaration export for STDN instead), PDF binary generation for invoices (print-ready HTML view is provided).
- Inbound email tracking covers Booking.com confirmation, modification (treated as confirmation; changes to an existing booking are reported as duplicate) and cancellation emails; it does not connect to a mailbox by itself (use the dashboard, the `data/inbox` folder, or an email automation/n8n trigger calling the automation endpoint).
- Email delivery: the worker writes `.eml` files to `data/outbox/` (driver `outbox`); SMTP is a documented extension point.

**Open business decisions (owned by management, not encoded in code):** legal owner/operator of Lunja Village today and Accor's contract scope, status of the “210 suites”, true active inventory register, ownership of OTA listings, data controller & CNDP filings, invoice/tax specifics, current Yanolja/IPMS247 contract. See `research/README.md` §20 (D-01…D-16).

---

## 5.1 Verification status (last run: 23 December 2026)

`pnpm verify` completed with **exit 0** (TypeScript typecheck → Vitest against `lunja_village_test` → Playwright against its own `lunja_village_e2e` database and production preview builds on :5273 / :5274 / API :4100 → production builds):

| Gate | Result |
|---|---|
| TypeScript typecheck (api · website · dashboard) | ✅ 0 errors |
| API integration tests (Vitest against real PostgreSQL test DB) | ✅ **107 / 107 passed** in 13 files — `booking` (public flow, holds, idempotency, concurrency, cancellation, RBAC/PII/CSRF), `inventory_rates`, `operations` (front desk → housekeeping → check-out, maintenance blocks, mock OTA, iCal, notifications, users, settings, audit, search), `finance_reports` (payments, invoices, cash shifts, reports, CSV, worker jobs), `auth_hardening` (lockout, cookie flags, session revocation, CSRF/CORS, password change, TOTP MFA, no secret leakage), `webhooks` (8: endpoint CRUD + RBAC + secret masking, signed events delivered to a local HTTP receiver, HMAC verification, **derived `X-Lunja-Token` (raw secret never sent)**, retry/backoff, permanent-failure notification, test event, paused/unreachable endpoints, **SSRF guard at create/patch/delivery with permanent failure for blocked targets**, **daily pruning + retention**), `hardening` (6: webhook target SSRF matrix incl. metadata/link-local/IPv4-mapped/CGNAT/credentials/strict-private mode, derived-token properties, production config guard), `bookingcom_import` (6: CSV/date/money parsers, preview + mapping override + duplicates, commit with file amounts/folios/guests/audit/webhooks + idempotent re-import + cancellation sync, overbooking flag + critical notification, RBAC/validation), `automation` (5: bearer-token enforcement incl. staff-cookie rejection, ping, empty briefing + date validation, live counts/alerts, per-night overbooking integration with the importer), `allocations` (8: plan + pool caps + shared-mode switch, capacity incl. blocks, direct-family pooling across website/front desk/phone, importer & mock-OTA pool behaviour, direct-safety-stock-aware proposals, approval edits, stale refusal, kill switch, disconnected channels, big-transfer GM/Owner rule, RBAC, 70/85/95 levels, suggestions with donor spare units, hourly monitor dedupe), `bookingcom_email` (10: parser — multipart, base64, quoted-printable, RFC 2047, HTML-only, French month dates, cancellation detection, unknown sender; preview → commit creates the reservation with mapped category, file total, folio, audit and webhook; idempotency by Message-ID and booking number; cancellation email cancels + releases inventory + webhook + notification + system actor; unknown booking logged as failed; validation/RBAC/overbooking; automation endpoint bearer auth + dedupe; watched inbox folder with processed/ignored sidecars), `production_ops` (11: SMTP delivery via a local fake SMTP server incl. AUTH PLAIN, multipart text+HTML, retry/backoff/permanent failure + ops alert and `.eml` outbox; Expedia CSV + email import parity with separate channel, commission and cancellation; IMAP capture against a fake IMAP server with UNSEEN-from search, import and \Seen marking; worker heartbeat + Prometheus metrics + health checks; ops monitor de-dup alerts and counter cleanup; PgRateLimitStore shared/namespaced counters; production bootstrap OTA parity across all six OTA channels — 5 room-name mappings each, manual-import settings, no mock channel; shipped Booking.com + Expedia sample CSVs preview and import cleanly with 6 rows each / 0 failed, channel-aware labels), `ota_channels` (5: Airbnb/Agoda/Accor/eZee email detection + import + Airbnb cancellation; Airbnb and eZee CSV imports with channel audit; Partner API metadata/gating for all six channels; Booking.com Partner API token exchange against a local fake server incl. rejected credentials, sync job, audit, disable; Agoda OAuth2 form exchange) |
| Playwright end-to-end (system Chrome, dedicated E2E database) | ✅ **18 / 18 passed** — E2E global setup seeds `lunja_village_e2e`; API on :4100, website and dashboard served from production builds (`vite preview`) on :5273 / :5274; the main database is never touched — website (7): home + FR/EN/AR RTL, live search, stay detail plans, full booking + self-service cancel, manage by reference, contact form, legal/gallery/404; dashboard (8): GM browses all operational screens (incl. **Allocation**) + reservation detail, front desk check-in → check-out → housekeeping task, mock sync + inbound booking, **Booking.com manual import (sample CSV → preview → import → reservation detail)**, **Allocation (Model B): set plan → consume pool → critical suggestion → propose → approve → both pools updated → revert to shared**, **Booking.com email tracking (paste confirmation → preview → import → paste cancellation → apply → reservation cancelled)**, **Expedia manual import (channel selector + sample CSV → 3 reservations under the Expedia channel)**, **Airbnb manual import (six-channel selector, “not connected live” warning, sample preview, channel switch to Agoda)**, **guide (skippable 13-step spotlight tutorial → Next/Esc/skip, offline assistant answer → “Show me” navigates to Distribution imports with highlight, French answer, Arabic RTL)**, role-based access, login errors/redirects |
| Production builds | ✅ `apps/website/dist` and `apps/dashboard/dist` built |
| Operating Model B (live, dev stack) | ✅ Allocation screen reviewed at 1440×900 with a populated plan (pool table, 100 % critical pace alert, suggestions with donor pool and quantity, transfers history, policy/kill-switch panel); E2E verified plan creation, suggestion generation, transfer proposal, approval (`1→0 / 1→2`, version bump), and revert to shared inventory |
| Production readiness | ✅ `pnpm audit` clean (25 Dec 2026 audit); production start guard refuses dev defaults; Caddyfile now proxies `/api/*` on the three web hosts with strict CSP and blocks `/metrics`; production webhook targets are private-network-blocked by default; TOTP secrets encrypted at rest (AES-256-GCM); backup dumps owner-only; full audit report in `docs/SECURITY.md` §3b |
| Booking.com importer → n8n (live) | ✅ dashboard import of 3 sample bookings created 3 reservations + 3 `lunja_booking_events` rows in n8n (created ×2, cancelled ×1, amounts `4380.00` / `3560.00` / `5400.00` MAD, mapped unit types and plans) |
| Webhook hardening (live, dev stack) | ✅ n8n rejects the raw signing secret (`401`) and accepts only the derived `X-Lunja-Token` (`200`); a dashboard-triggered `webhook.test` event was delivered by the worker to n8n in 277 ms (`HTTP 200`, `attempts 1`, no error) |
| n8n daily briefing (live) | ✅ `POST /webhook/lunja-briefing` → HTTP 200, row `id=1` inserted in `lunja_daily_briefings` (`62 arrival(s) · 43 departure(s) · 105 in-house · 54% occupancy · 365 unpaid (2256055.16 MAD) · 35 dirty unit(s) · 1 urgent ticket(s)`); schedule trigger active at 07:00 `Africa/Casablanca`; API returns `401` without the bearer token |
| Production bootstrap / fresh database | ✅ `pnpm db:reset` → **1 administrator** (`admin@lunjavillage.com`, General Manager), **284 units** in 5 categories, 4 rate plans, **8,220** rate-calendar rows, 9 channels (no mock OTA), 30 channel listings (5 room-name mappings × 6 OTA channels), 1 webhook endpoint, **0 guests / 0 reservations / 0 payments**; public availability returns 40 / 32 / 32 / 110 / 70 units; admin login + `/overview` verified on the running stack |
| Backup → reset → restore drill (production baseline) | ✅ backup `lunja-20261223-133725.sql.gz` (272 KB, SHA-256 verified) → `pnpm db:reset` (1 admin / 284 units / 0 reservations) → `pnpm restore` (checksum OK); logical data dump before/after **identical on every business table** (the only diff was `pg_dump`'s random `\restrict` nonce; live worker-mutated `jobs`/`sessions` excluded); 4 audit rows, 8,220 rate rows and 284 units restored |
| Booking.com email tracking (live API tests) | ✅ confirmation and cancellation emails parsed and imported in-process; Message-ID / booking-number idempotency; cancellation releases inventory and emits `reservation.cancelled`; inbox folder & automation endpoint covered by tests; dashboard panel + recent-email log E2E-verified |
| Enterprise ops | ✅ SMTP driver, IMAP poller, Expedia CSV/email parity (API + dashboard channel imports), login subdomain support (`VITE_LOGIN_URL` / `LOGIN_URL` / `COOKIE_DOMAIN`), Prometheus `/metrics` + worker heartbeat + ops monitor alerts, shared Postgres rate-limit store; CI/CD templates kept inactive in `ci/` |
| Bug fixes from the production audit | ✅ rate-limit key generator no longer throws on aborted requests with an undefined IP (500 log noise removed); KPI summary tile labels no longer truncated on 1440 px (`line-clamp-2`); `E2E` contact test origin corrected for the dedicated dashboard port; demo copy removed from login, sidebar, distribution page, legal pages and website footers; new `/login` design + fresh-property *Getting started* guide verified with screenshots (desktop 1440×900, mobile 390×844) |
| Visual QA | Screenshots reviewed at 1440×900 and 390×844: redesigned staff sign-in (desktop + mobile), fresh-property Overview with the *Getting started* guide, empty Reservations, Front desk, Distribution (9 real channels, no mock OTA), Allocation, Settings → Users, website home and legal pages. Earlier passes covered 13 website views (incl. Arabic RTL) and 20+ dashboard views |

> Local tip: start the stack with `pnpm dev` (API :4000, worker, website :5173, dashboard :5174). To keep it running in the background on this Mac (launchd, starts at login, restarts on crash) run `bash scripts/background-install.sh`; logs go to `data/logs/`. With Tailscale connected, `https://macbook-pro-m5-max.tail17d4b9.ts.net` serves the production dashboard preview (:5280) — `tailscale-dashboard.sh public` makes it public via Funnel, default is tailnet-only. Worker output goes to the log; emails appear as `.eml` files under `data/outbox/`.

## 6. Documentation

| Document | Content |
|---|---|
| [`docs/README.md`](docs/README.md) | Documentation index — which document answers which question |
| [`docs/PROJECT_HISTORY.md`](docs/PROJECT_HISTORY.md) | Complete project history start to now: every phase, feature, bug, decision, test run and verification, with file map |
| [`research/Lunja_Platform_Blueprint.html`](research/Lunja_Platform_Blueprint.html) | Research synthesis, live site audit, architecture, data model, flows, swarm plan, Model B addendum |
| [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) | Every endpoint, permission, DTO, side effect, worker handler, test requirements (incl. §19b webhooks, §19c Booking.com CSV, §19d automation, §19e allocation pools, §19f email tracking) |
| [`docs/OPERATIONS.md`](docs/OPERATIONS.md) | Runbook: start/stop, first-time bootstrap, configuration, backup/restore drill, worker jobs, everyday procedures, troubleshooting, production deployment |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Threat model, implemented controls, verification table, known gaps, secrets policy |
| [`docs/COMPLIANCE.md`](docs/COMPLIANCE.md) | Morocco: Law 80-14, Law 09-08/CNDP, VAT/tourist tax, payments — software support vs operator duties |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture decision records (ADR 001–031) and open business decisions |
| [`docs/OTA_LIMITS_AND_BAN_RISK.md`](docs/OTA_LIMITS_AND_BAN_RISK.md) | Deep research on rate limits and partner API access for Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee, our own import rate limits & file limits, mailbox limits, optional Partner API gating and account-ban / ToS risk analysis with safe-use checklist |
| [`deploy/README.md`](deploy/README.md) | Production deployment on a single VM: Caddyfile, systemd units, env, bootstrap, releases, backups |

> **Before real guest data.** The production bootstrap creates configuration and one administrator only; you remain the data controller. Complete the go-live checklist (`research/README.md` §22), the operator duties in `docs/COMPLIANCE.md` (CNDP formalities, Law 80-14 declarations, invoices/ICE), rotate the local dev secrets and follow `docs/OPERATIONS.md` §8 / `deploy/README.md` when moving to a server. The synthetic demo dataset (`pnpm db:seed:demo`) is for local evaluation only.
