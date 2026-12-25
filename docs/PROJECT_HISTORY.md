# Lunja Village Platform — Project History (start to now)

This document records everything that was done on the Lunja Village platform, from the initial research folder to
the current production-ready state, with the reasoning, the concrete implementation, the bugs found and how each
phase was verified. It is written to be read on its own: no prior conversation is needed.

- **Last updated:** 23 December 2026 (Phase 10: enterprise operations)
- **Companion documents:** [`README.md`](../README.md) (overview and quick start), [`API_CONTRACT.md`](API_CONTRACT.md),
  [`OPERATIONS.md`](OPERATIONS.md), [`SECURITY.md`](SECURITY.md), [`COMPLIANCE.md`](COMPLIANCE.md),
  [`DECISIONS.md`](DECISIONS.md), [`research/Lunja_Platform_Blueprint.html`](../research/Lunja_Platform_Blueprint.html).

---

## 1. Timeline at a glance

| # | Phase | Main outcome |
|---|---|---|
| 1 | Discovery & architecture blueprint | Research synthesised into a 13-chapter HTML blueprint; architecture and scope decisions fixed |
| 2 | Core platform build | PostgreSQL schema, Fastify API + worker, trilingual booking website, 17-screen operations dashboard, tests, backup drill |
| 3 | Booking.com account test & manual mode | Real Extranet account inspected; property `maroak` found not open; no direct API → manual mode chosen |
| 4 | Booking.com CSV importer | Extranet reservations report import (preview, mapping, idempotent commit, overbooking alerts, webhooks, dashboard tab) |
| 5 | n8n automation | Outbound booking webhooks (workflow 1) + scheduled daily operations briefing (workflow 2) + bearer automation API |
| 6 | Webhook security deep dive | Derived verification token, SSRF guard, response-body cap, retention pruning, OWASP-grounded hardening |
| 7 | Operating Model B (Team Guide) | Channel allocation pools, 70/85/95 % pace alerts, staff-approved transfers, kill switch, allocation board |
| 8 | Production conversion & design pass | Demo data removed, production bootstrap + single admin, E2E isolated on its own DB, new sign-in design, Getting started guide, bug fixes |
| 9 | Booking.com email tracking | Inbound Booking.com confirmation/cancellation emails parsed and imported (dashboard, inbox folder, automation endpoint) |
| 10 | Enterprise operations | SMTP delivery with retries, IMAP automated capture, Expedia import parity, separate login subdomain, Prometheus metrics + worker heartbeat + ops-monitor alerts, Postgres rate-limit store, CI/CD templates (inactive) + deploy script |

Test growth across the phases: **54 → 65 → 73 → 81 → 90 → 99 → 100 → 101 → 106 → 107 API integration tests** (6 → 13 files) and
**12 → 13 → 14 → 15 → 16 → 17 → 18 Playwright E2E tests**.

---

## 2. Phase 1 — Discovery & architecture blueprint

**Inputs.** The `research/` folder contained several conflicting sources about Lunja Village (Imi Ouaddar /
Taghazout, Morocco): a long research README, a final report, a *Booking System Team Guide*, a calculator, a PDF
reservation report, research notes and a live-website audit. Numbers such as unit counts (104 / 114 / 204 / 284 /
426 / 494) and room types (3 vs 5 vs 6) contradicted each other.

**What was produced.**
- `research/Lunja_Platform_Blueprint.html` — a self-contained HTML document (13 chapters) reconciling the sources:
  property facts and conflicts, live-site audit, constraints, architecture, data model, booking lifecycle, finance,
  compliance (Law 80-14, Law 09-08/CNDP, VAT, tourist tax), security, operations, role/screen matrix, roadmap and
  the open business decisions (D-01…).
- The blueprint was later extended with an addendum when Operating Model B became live (phase 7).

**Non-negotiables inherited from the research.**
- Free / open-source / self-hosted only: no paid PMS, channel manager, database, auth, queue or analytics SaaS.
- No scraping or bot automation of OTA extranets; no fake connectivity; no card data stored.
- Synthetic data for development; real operator decisions (ownership, contracts, CNDP formalities) stay open and are
  never hard-coded as assumptions.

**Key decisions taken (full records in `docs/DECISIONS.md`, ADR 001–025).**
- Modular monolith (**Fastify 5**) + a separate worker process sharing the codebase; **PostgreSQL 16** with raw SQL
  (`pg`) and SQL migrations — no Next.js, NestJS, ORM, Redis or Docker.
- Website and dashboard are independent **React 19 + Vite 8 + Tailwind 4** SPAs (`apps/website` :5173,
  `apps/dashboard` :5174); API on :4000; n8n on :5678; PostgreSQL on :5432.
- Inventory = pooled unit types with transactional revalidation (`pg_advisory_xact_lock`) and a GiST exclusion
  constraint for physical assignment; holds expire by time, not by a worker.
- Server-authoritative pricing with immutable snapshots; money as integer centimes; dates half-open
  `[check_in, check_out)`; timestamps UTC rendered in `Africa/Casablanca`.
- Custom session auth (scrypt, DB sessions, TOTP MFA), RBAC (10 roles × permission matrix), audit trail, PII
  masking, Origin-based CSRF protection, per-route rate limits.
- Honest connectors: no live OTA calls; iCal export only; payments limited to pay-at-property / bank transfer.
- Brand system: palette sampled from the live theme, Manrope + Fraunces + Noto Kufi Arabic, and an owned SVG
  illustration series generated by `scripts/generate-art.py`.

---

## 3. Phase 2 — Core platform

### 3.1 Database (PostgreSQL, SQL migrations)

| Migration | Contents |
|---|---|
| `001_core.sql` | organisations, properties, property_settings, roles, users, user_property_roles, sessions, mfa_challenges |
| `002_inventory.sql` | zones, buildings, unit_types, units, rate_plans, rate_calendar, availability_blocks, channels, channel_accounts, channel_listings, promotions |
| `003_booking.sql` | guests, inventory_holds, reservations, reservation_items (GiST no-overlap), reservation_status_events, idempotency_keys, folios, folio_lines, cash_shifts, payments, invoice_counters, invoices |
| `004_ops.sql` | housekeeping_tasks, maintenance_tickets, audit_events, notifications, jobs, email_outbox, sync_jobs, webhook_inbox, ical_feeds, contact_messages |
| `005_notification_reads.sql` | notification_reads (per-user read state) |
| `006_webhooks.sql` | webhook_endpoints, webhook_deliveries (transactional outbox) |
| `007_allocations.sql` | allocation_days, channel_allocations, allocation_transfers, allocation_settings (Model B) |
| `008_email_imports.sql` | email_imports (Booking.com email tracking, Message-ID dedupe) |

### 3.2 API modules (`apps/api/src/modules`)

`public`, `auth`, `overview`, `reservations`, `inventory`, `rates`, `guests`, `frontdesk`, `housekeeping`,
`maintenance`, `finance`, `reports`, `channels`, `integrations`, `notifications`, `users`, `audit`, `settings`,
`search` — plus the later modules `webhooks`, `imports`, `automation`, `allocations`.

Shared libraries (`apps/api/src/lib`): `auth`, `audit`, `availability`, `allocations`, `channel-pools`, `crypto`,
`errors`, `folio`, `http`, `notify`, `pricing`, `time`, `webhooks`, `bookingcom-import`, `bookingcom-email`,
`bookingcom-email-import`.

Highlights:
- **Booking engine**: holds (20 min TTL) → confirmation (pay at property / bank transfer) → manage by reference +
  email → self-service cancellation with policy calculation; promo codes, VAT 10 %, tourist tax MAD 22/adult/night,
  deposit %, `.ics` download; worker cancels expired pending bookings and refunds.
- **Operations**: reservations inbox with filters and full detail (price breakdown, folio, payments, invoices,
  status timeline), calendar grid, front desk arrivals / in-house / departures, guest declaration export
  (Law 80-14), housekeeping board and tasks, maintenance tickets with inventory-blocking resolution, inventory
  blocks with over-allocation guard, rate plans + seasonal calendar + promotions, guests with consent and masked PII,
  finance (payments, invoices, cash shifts with variance), reports + CSV exports, settings (property, legal texts,
  users, audit, MFA), contact messages, global search, notifications.
- **Security**: scrypt (N=32768), server-side hashed session tokens, HttpOnly/SameSite cookies, lockout, TOTP,
  password change revoking other sessions, RBAC `preHandler` on every staff route, rate limits, audit events,
  pino log redaction, `/healthz` `/readyz` `/metrics`.

### 3.3 Public website (`apps/website`)

13 routes: Home, Stay, Stay detail (live pricing/availability widget), Book, Checkout, BookingView, Manage by
reference + email, Experiences, Activities, Gallery (lightbox), Contact (enquiry → staff inbox), Legal (terms,
privacy, cancellation from settings), 404. Trilingual **FR / EN / AR** with RTL, persisted locale, per-route meta
and JSON-LD, owned SVG poster illustrations, the “Atlantic” design system (Fraunces + Manrope + Noto Kufi Arabic).

### 3.4 Staff dashboard (`apps/dashboard`, “Lunja OS”)

Screens: Login, Overview, Reservations, Reservation detail, Calendar, Front desk, Housekeeping, Maintenance,
Inventory, Rates, Guests, Guest detail, Finance, Distribution, Reports, Contact messages, Settings, Allocation
(18 page components incl. Login and Not Found). Role-aware navigation, notification bell with read state, global
search, modals/drawers, skeleton/empty/error states.

### 3.5 Worker (`apps/api/src/worker.ts` + `worker-lib.ts`)

PostgreSQL job queue (`FOR UPDATE SKIP LOCKED`), recurring tick, handlers: `hold.expire`,
`reservation.expire_pending`, `email.send` (writes `data/outbox/*.eml`), `housekeeping.plan`, `channel.sync`
(mock channels only), and later `webhook.deliver`, `webhook.prune`, `allocation.monitor`, `email.inbox.process`.

### 3.6 Initial verification

- API tests (54 across 6 files): booking flow, inventory/rates, operations, finance/reports, auth hardening,
  webhooks. Playwright E2E (12): website 7, dashboard 5.
- Backup → reset → restore drill on the synthetic development dataset (identical restored row hash).
- `pnpm audit` clean; production builds of website and dashboard.

---

## 4. Phase 3 — Booking.com account test & manual mode

- With the operator's consent, the real Booking.com account was opened in a dedicated temporary Chrome profile
  (no credentials stored in the repository, `.env`, logs or documentation; the temporary profile and helper script
  were deleted afterwards).
- **Findings**: the login also opens *Booking.com for Business* and the **Extranet** for the property **“maroak”**
  (`hotel_id 17930643`, username `maroak17930643`, Morocco, Sidi Youssef, 80000 Agadir). The property is **not
  open**: a “Know Your Partner” (KYP) form, location verification video, rooms and rates still have to be
  completed; there are **zero reservations**, and the public page is not live. Booking.com has paused new
  connectivity providers, so there is **no direct API** to connect a single property.
- **Consequence**: the legitimate, rule-compliant path is **manual mode** — import the Extranet reservations report
  (CSV/XLSX), map Booking.com room names to our categories, and use iCal exports. No scraping or extranet bots.
- Recommended follow-ups recorded: rotate the shared password, enable 2FA, complete the KYP/location/rooms steps
  when the property opens.

---

## 5. Phase 4 — Booking.com CSV importer (manual mode)

**Problem.** Staff export the reservations report from the Extranet (*Reservations → Download*) and need it in the
PMS without duplicate bookings, without losing file amounts and without hiding overbookings.

**Built.**
- `apps/api/src/lib/bookingcom-import.ts` + `apps/api/src/modules/imports/routes.ts` (permission `reservations:write`):
  - `POST /api/v1/imports/bookingcom/preview` — RFC-4180 parser with delimiter auto-detection (`,` `;` tab), UTF-8
    BOM, quoted/multi-line cells; 16 fields auto-mapped from header aliases (booking number, status, guest name,
    e-mail, phone, check-in, check-out, room type, rate plan, adults, children, rooms, total, currency, commission,
    booked on) with manual override; dates ISO or day-first (`DD/MM/YYYY`, `DD.MM.YYYY`, `DD-MM-YYYY`); money in
    European/US formats and currency symbols; per-row `issues[]` (blocking) and `warnings[]`.
  - Room mapping: `channel_listings` for Booking.com → name heuristics (bungalow/apartment × garden/pool/sea in
    FR/EN) → operator default unit type. Rate plans by keyword (flexible, non-refundable, breakfast, half board) →
    default.
  - `POST /api/v1/imports/bookingcom/commit` — per-row transaction: advisory inventory lock, pricing engine (or
    file total when present, nightly lines re-based so room + VAT + tourist tax equals the file total), guest
    upsert, `LJ-<year>-<seq>` reference, `channel_code='booking_com'`, `source='import'`, `external_ref` = Booking.com
    number, folio lines, status event, audit `reservation.import`, batch audit `import.bookingcom` + notification.
  - **Idempotent** by booking number: re-imports are skipped. A later report with `cancelled` / `no show` updates an
    active local booking, releases inventory, writes `reservation.import_status_sync` and emits the webhook.
  - **Overbooking is never hidden**: an incoming booking without availability is still imported (unassigned,
    flagged `OVERBOOKING`, critical notification, counted in the result and in the daily briefing).
  - Webhooks: `reservation.created` / `reservation.cancelled` / `reservation.no_show` with `source:
    'booking_com_import'` and `via: 'csv'` (email imports add `via: 'email'`).
- Dashboard: Distribution → **Import Booking.com** tab (`BookingComImportTab`): file picker, built-in sample CSV
  generator, mapping/defaults selects, preview table with issues/warnings/duplicates, commit button, result table
  linking to reservations. Sample file: `samples/bookingcom-reservations-sample.csv`.
- Tests: `apps/api/test/bookingcom_import.test.ts` (6 tests) + dashboard E2E (sample CSV → preview → import →
  reservation detail).

**Bugs found & fixed during this phase**
- Preview rejected every row because `mapping.bookingNumber === 0` was treated as missing (`!0`) → fixed to an
  explicit `undefined`/`< 0` check.
- File totals differed slightly from the platform price (VAT/tax rounding) → nightly lines are re-based
  proportionally so the folio equals the file total to the centime.
- Importer advertised 2 MB CSVs but the global JSON body limit was 1 MB → per-route `bodyLimit: 4_000_000`.

---

## 6. Phase 5 — n8n automation

### 6.1 Outbound booking webhooks → n8n (workflow 1)

- **Outbox** (`006_webhooks.sql`, `lib/webhooks.ts`, `modules/webhooks/routes.ts`): every booking mutation
  (`reservation.created/updated/cancelled/checked_in/checked_out/no_show`, `payment.recorded`) calls
  `emitWebhookEvent(tx, …)` **inside the same transaction**, inserting one `webhook_deliveries` row per subscribed
  endpoint and enqueuing `webhook.deliver`. Worker claims due deliveries with `FOR UPDATE SKIP LOCKED` + lease,
  signs and POSTs them, retries with backoff (`attempts² × 15 s`, 6 attempts, delayed retry job per attempt), then
  marks `failed`, notifies integration admins + GM and audits `webhook.delivery_failed`. Manual retry endpoint.
- Management API (`channels:read/write`): endpoints CRUD, reveal secret once, test event, deliveries list/retry.
  Dashboard: Distribution → **Webhooks** tab.
- **n8n workflow “Lunja Village — Booking webhooks → event log”** (`SaLgvRoh3n9IzzQQ`, active): Webhook
  `POST /webhook/lunja-booking` → Code (validates token, builds a one-line summary) → IF → Data Table
  `lunja_booking_events` (`NhmixpY9CxSD4kpi`) insert → Respond 200 (invalid token → 401).
- Live verified with real bookings, cancellations and check-ins arriving in the n8n data table.

### 6.2 Daily operations briefing (workflow 2)

- **Automation API** (`modules/automation/routes.ts`): bearer-token authentication (`AUTOMATION_TOKEN`,
  timing-safe compare; cookies/sessions are not accepted):
  - `GET /api/v1/automation/ping`
  - `GET /api/v1/automation/briefing?date=YYYY-MM-DD` — arrivals, departures, in-house, occupancy %
    (sold tonight / active units), unpaid count + amount, housekeeping pending, dirty/in-progress units,
    maintenance open/urgent, `arrivalsList`, `departuresList`, `alerts[]`, lookahead overbooking risk computed
    **per night** (item quantities per unit type and stay date vs active units), and later allocation pace counts
    (`allocationSuggestPools`, `allocationCriticalPools`).
- **n8n workflow “Lunja Village — Daily operations briefing (07:00)”** (`3OLPDvnFKCF1fTiY`, active): Schedule
  Trigger 07:00 `Africa/Casablanca` **and** manual webhook `POST /webhook/lunja-briefing` → HTTP Request
  `GET http://127.0.0.1:4000/api/v1/automation/briefing` with `Authorization: Bearer …` → Code “Format briefing
  row” → Data Table `lunja_daily_briefings` (`k7rCSsWeUM9jeW3i`).
- Tests: `apps/api/test/automation.test.ts` (5 tests: token enforcement incl. rejection of staff cookies, empty
  briefing, date validation, live counts/alerts, overbooking with importer). Live verified (`POST
  /webhook/lunja-briefing` → 200, row id 1).

**Bugs found & fixed**
- n8n resolved `localhost` to IPv6 `::1` while the API listens on IPv4 → HTTP Request nodes use `127.0.0.1`.
- The briefing's overbooking query compared a **7-day sum** against unit capacity instead of checking per-night
  capacity → rewritten with a per-night `generate_series`/capacity CTE (risk went from a bogus 412 to the correct 0).
- A column reference `unit_type_id` was ambiguous in a subquery → qualified with `ri.unit_type_id`.

---

## 7. Phase 6 — Webhook security deep dive

Compared the outbox pipeline with OWASP webhook guidance and fixed five concrete weaknesses:

| Finding | Fix |
|---|---|
| `X-Lunja-Token` carried the **raw signing secret** on every delivery (any log/proxy capture could forge HMACs) | Token is now `HMAC-SHA256(secret, "lunja.webhook.token.v1")` (one-way). n8n workflow updated; live test: derived token → 200, raw secret → 401 |
| Any `http(s)` URL accepted (cloud metadata `169.254.169.254`, link-local, non-loopback plain http, embedded credentials) | `checkWebhookTarget()` at create/update (`400 WEBHOOK_URL_BLOCKED`) **and re-checked before every delivery** (unsafe target → permanent failure, no request, no retries); metadata/instance hostnames, link-local v4/v6 incl. IPv4-mapped, unspecified, CGNAT always blocked; loopback/RFC1918/ULA blocked when `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`; redirects never followed |
| Receiver responses were read with `res.text()` (unbounded memory) | Response bodies are cancelled, never buffered |
| `webhook_deliveries` grew forever (payloads include guest PII) | Daily `webhook.prune` job deletes succeeded/failed deliveries older than `WEBHOOK_RETENTION_DAYS` (default 90; pending never pruned) |
| No replay/idempotency guidance | Documented at-least-once semantics, fresh timestamp/signature per retry, ±5 min freshness window, `X-Lunja-Event-Id` as idempotency key, Node verification snippet in `API_CONTRACT.md` §19b |

Also: delivery claim uses a 10-minute lease + `SKIP LOCKED` (multi-worker safe); `pnpm test` now includes
`webhooks.test.ts` (8 tests) and `hardening.test.ts` (6 tests covering the SSRF matrix, token derivation and the
production config guard). Live test event delivered to n8n with HTTP 200 in 277 ms.

---

## 8. Phase 7 — Operating Model B (Team Guide)

The Team Guide recommends *allocation + monitoring*: per-channel pools, 70/85/95 % pace alerts, and a transfer
workflow with staff approval. The initial build used shared inventory; this phase implemented Model B.

**Schema (`007_allocations.sql`).** `allocation_days(property_id, unit_type_id, stay_date, direct_safety_stock,
version)` marks a category-date as **allocated**; nights without a row stay **shared** (never mixed on the same
category-date). `channel_allocations` holds one pool per anchor channel per night (versioned).
`allocation_transfers` stores proposals, calculations, applied before/after snapshots and decisions.
`allocation_settings` holds the policy per property: `transfers_enabled` (kill switch), `large_transfer_threshold`
(default 10), `direct_safety_stock`, `warn_percent` 70, `suggest_percent` 85, `critical_percent` 95.

**Pools.** The direct family (website + front desk + phone) shares one direct pool anchored on `website`; each
OTA/connector owns its pool. Unallocated capacity stays unsold. On allocated nights, channel-scoped availability =
`min(global availability, allocated − pool bookings − pool holds)` (holds count against the direct pool).
Wired into public availability/holds/bookings, staff manual create/update, mock OTA inbound and the Booking.com
importer (still imports over-pool bookings + flags overbooking). Property-wide views omit `channelCode` and keep
global availability.

**Pace levels.** `normal` < warn; `warning` ≥ 70 % (alert only); `suggest` ≥ 85 % (with a donor pool with spare
units); `critical` ≥ 95 % (stop-sell or urgent transfer); `stop_sell` at 0 allocation (with over-allocation note
if consumed > 0). Suggestions compute donor + quantity. Worker job `allocation.monitor` runs at most hourly, scans
the next 7 nights and notifies once per day per pool/level (never moves anything). The n8n daily briefing reports
the counts and alerts on critical pools.

**Transfer workflow.**
1. *Calculate* free units: `allocated − consumed − (direct ? direct safety stock : 0)` per night.
2. *Propose*: `POST /allocations/transfers` (category, from pool, to pool, date range, quantity, note). Refused
   with `ALLOCATION_NOT_ENABLED`, `INSUFFICIENT_FREE_POOL` (with `maxMove` + per-night calculation),
   `CHANNEL_DISCONNECTED`, `TRANSFERS_PAUSED`.
3. *Approve / edit / reject*: `POST /allocations/transfers/:id/approve` (optional quantity/dates/pools edit) or
   `/reject` (reason). Under the inventory lock the free units are re-calculated; stale data → `409
   ALLOCATION_STALE` with **nothing applied**. Above `large_transfer_threshold` only General Manager or Owner may
   approve (reservations manager gets 403).
4. *Update both pools atomically* (source guarded `allocated >= qty`, destination upsert, versions + day version
   bumped) in one transaction — no partial state.
5. *Verify & log*: per-night before/after in `applied`, audit `allocation.transfer_approved`, notification;
   `allocation.plan_set|plan_disabled|transfer_proposed|transfer_rejected|settings_updated` are audited too.

**API & RBAC.** New permissions `allocations:read` (GM, reservations manager, integration admin, auditor, owner),
`allocations:write` (GM, reservations manager, integration admin), `allocations:approve` (GM, reservations
manager, owner). Endpoints: board, settings, plan (PUT/DELETE), suggestions, transfers list/create/approve/reject.

**Dashboard.** New **Allocation** screen (`/allocation`, Revenue group): KPI tiles, date-navigable board with pool
tables (allocated/booked/held/free/transferable/usage bar/pace badge), shared-mode hints, **Edit plan** modal
(pools per channel, safety stock, revert range to shared), suggestions with “Propose transfer”, transfers table with
Approve (quantity edit) / Reject modals, kill-switch toggle, threshold policy panel; deep links
`/allocation?date=…&type=…`. Docs updated in README §2.6, `API_CONTRACT.md` §19e, `OPERATIONS.md`, `SECURITY.md`,
`DECISIONS.md` ADR 023 and the blueprint addendum.

**Bug found by tests.** Global availability (no `channelCode`) returned 0 on allocated nights because the SQL
joined `allocation_days` even when no pool was requested → the `alloc` CTE is now gated by `$7::uuid IS NOT NULL`.

**Verification.** `apps/api/test/allocations.test.ts` (8 tests) + dashboard E2E (set plan → consume pool → critical
suggestion → propose → approve → pools updated → revert to shared). Live screenshot review at 1440×900.

---

## 9. Phase 8 — Production conversion & design pass

### 9.1 Production bootstrap, demo data removed

- **`apps/api/src/db/bootstrap.ts` + `bootstrap-data.ts`** (`pnpm db:bootstrap`): creates only real configuration —
  organisation + property from env, property settings (15:00/11:00, VAT 10 %, tourist tax 2200 minor, deposit 20 %,
  hold TTL 20 min, pending TTL 24 h, free cancel 48 h, booking window 540 days, invoice series/footer, FR/EN/AR
  legal texts), 10 roles, **one administrator** (`ADMIN_EMAIL`, `ADMIN_NAME`, password from `ADMIN_PASSWORD` or a
  generated 16-char password printed once, minimum 10 chars), 5 unit categories, 284 units, 22 buildings, 5 zones,
  4 rate plans, 8,220 seasonal rate-calendar rows, 9 real channels (website/front desk/phone active; Booking.com,
  Expedia, Airbnb, Agoda, Accor, Yanolja/eZee *pending approval* — **no mock OTA**), 5 Booking.com listings, the
  default outbound webhook endpoint only when `N8N_WEBHOOK_URL` is set, and an audit row `system.bootstrap`.
  No guests, reservations, payments, invoices, tasks, tickets, notifications, promotions or staff accounts.
- The synthetic dataset became an explicit local/E2E tool: `pnpm db:seed:demo`, refused when
  `NODE_ENV=production` (unless `FORCE_SEED=1`); `db:setup`/`db:reset` never call it. Truncate lists include all new
  tables (`allocation_*`, `channel_allocations`, `email_imports`, `notification_reads`).
- Scripts updated: root `db:bootstrap`, `db:seed:demo`, `db:reset` (drop schema → migrate → bootstrap);
  `scripts/db-setup.sh` creates dev, test **and E2E** databases, migrates and bootstraps (`--demo` optional);
  `.env.example` documents all bootstrap variables (quoted values for `source .env` compatibility).
- Dev database converted: 1 admin, 284 units, 0 guests, 0 reservations, 9 channels, 5 listings, 8,220 rate rows.

### 9.2 Demo copy removed from the product

- Dashboard: demo credential box removed from Login; demo footer/status removed from Shell (now property name,
  version and timezone); Distribution copy no longer advertises the mock connector; demo seed accounts are no
  longer referenced.
- Website: demo footnotes removed from Footer, Contact, Gallery, BookingView, NotFound; legal wording rewritten in
  FR/EN/AR (terms, privacy, cancellation, disclaimer, privacy note) with no “demonstration / synthetic data”
  phrases; `footer.demo` key removed.
- Legal texts in `seed-data.ts` now reuse the clean production texts.

### 9.3 E2E isolated from the application database

- Playwright `globalSetup` (`tests/e2e/global-setup.ts`) creates/seeds the dedicated `lunja_village_e2e` database
  with the synthetic fixture; the suite runs against API :4100 and **production builds** served by `vite preview`
  on :5273 (website) and :5274 (dashboard) with `API_PROXY_TARGET` (Vite 8 blocks a second dev server per app, so
  preview builds are used — closer to production). The main database and the dev servers are untouched.
- Test helpers read the E2E ports; the contact-form spec origin was corrected to the dashboard E2E URL.

### 9.4 UI/UX design pass

Skills applied: `frontend-design`, `antislop` (during mode), `antislop-ui`, `design-review`, `accessibility-audit`.
Design read: calm editorial operations for a Moroccan Atlantic resort; **ENERGY 2 / RHYTHM 2 / MOTION 1**.

- **New sign-in screen (`Login.tsx`)**: split layout, deep-ink identity panel with a bespoke flat-colour coast
  illustration (peach sun, headland huts, sea bands, wave lines) in the brand mark palette, **Fraunces** display
  type (added to the dashboard, matching the website) with Manrope UI, clean form panel, show/hide password,
  MFA step, mobile layout without the identity panel, no demo account box, no gradient orbs, no dead controls.
- **Overview Getting started guide**: on a fresh property (no activity), a numbered checklist (inventory ready →
  rates & policies → add your team → connect distribution → first booking) with deep links; disappears once
  bookings exist.
- **Component fixes**: `SummaryTile` labels wrap (no more “Housekeeping pe…” truncation at 1440 px); overview
  empty copy “No outstanding balances.”; `--font-display` theme token.
- Reviewed with Playwright screenshots at 1440×900 and 390×844: login desktop/mobile, fresh Overview, empty
  Reservations, Front desk, Distribution (9 real channels), Allocation, Settings → Users, website home and legal.

### 9.5 Bugs fixed in this phase

- `@fastify/rate-limit` default key generator crashed (`ip.toLowerCase()` on `undefined`) when a client aborted a
  request before the socket was gone → custom `keyGenerator` falls back to `request.socket?.remoteAddress ??
  'unknown'`; unhandled 500 log noise eliminated.
- `.env` values with spaces broke `source .env` → quoted in `.env` and `.env.example`.
- Vite 8 command lock prevented a second dev server for the E2E stack → switched E2E to preview builds.

---

## 10. Phase 9 — Booking.com email tracking (inbound notifications)

**User request.** “When someone books on Booking.com, does the system know the room was booked — from the email
message?” Before this phase the answer was no (only CSV imports and outbound notifications). Now it is yes.

**Schema (`008_email_imports.sql`).** `email_imports` logs every handled message: `message_id` (partial unique
index per property), `source` (`api` / `inbox` / `automation`), `from_email`, `subject`, `kind`
(`confirmation` / `cancellation` / `modification` / `unknown`), `booking_number`, `status` (`processed` /
`duplicate` / `failed` / `ignored`), `import_status`, `reservation_id`, `reference`, `message`, `parsed jsonb`,
`created_by`, `created_at`.

**Parser (`lib/bookingcom-email.ts`).** Zero-dependency email parsing: header unfolding, MIME multipart up to 5
levels, `text/plain` preferred with HTML→text fallback (entities, `<br>`, block tags), `base64` and
`quoted-printable` with charset decoding, RFC 2047 encoded words in `From`/`Subject`. Extracts booking number
(`Booking number: …`, spaced digits, `Réservation n° …`, bare “booking 1234567890”), guest name (EN/FR labels
including `Client :`), e-mail/phone, check-in/out from ISO, day-first numeric or month-name dates in **English and
French**, room type, rate plan, adults/children/rooms, total/commission/currency (European and US money formats).
Kind detection: cancellation by subject keywords or body phrases (“has been cancelled”, “a été annulée”, …);
modification by subject; confirmation by subject/body or by being a Booking.com email with number + dates.
Clear `issues[]` when the email is not usable (not Booking.com, missing booking number, unknown kind, missing or
invalid dates). `buildCsvFromBookingEmail()` produces the 16-column CSV row + explicit mapping.

**Import service (`lib/bookingcom-email-import.ts`).**
- `previewBookingComEmail()` — no writes; returns parsed fields, mapped category & rate plan, duplicate/existing
  reservation, blocking `issues`, non-blocking `warnings`, `ready`, `alreadyProcessed`, message.
- `importBookingComEmail(pool, propertyId, actor, { raw, defaults, source })`:
  - validates (422 `EMAIL_NOT_RECOGNIZED` with issues), dedupes by Message-ID (already seen → `alreadyProcessed`
    with previous outcome), reserves a log row via `ON CONFLICT DO NOTHING`, resolves defaults (first active
    category, `flex` rate plan or first active).
  - **Confirmation / modification** → `commitBookingComImport(..., source: 'email')`: identical safeguards to the
    CSV path (mapping, file total/commission, folio, audit, overbooking alert, `reservation.created` webhook with
    `source: 'booking_com_import'`, `via: 'email'`, actor type `system` for automated sources).
  - **Cancellation** → direct transactional path (dates not required): locate reservation by channel `booking_com`
    + `external_ref` under `FOR UPDATE`, lock inventory, cancel with reason “Cancelled at Booking.com (email
    notification)”, deactivate items, status event, audit `reservation.import_status_sync`, emit
    `reservation.cancelled` (`source: 'booking_com_email'`), notify front desk / reservations manager / GM.
    Unknown booking → `failed` outcome logged; already cancelled/checked-out → `duplicate`.
  - Every outcome updates the `email_imports` row; list endpoint returns the log.

**Three intake channels.**
1. **Dashboard / API** (staff, `reservations:write`): `POST /imports/bookingcom/email/preview`,
   `POST /imports/bookingcom/email/commit`; `GET /imports/bookingcom/emails` (`reservations:read`).
   Dashboard: Distribution → *Import Booking.com* → **Or track a Booking.com email** panel (load `.eml` or paste,
   Analyse, preview, Import / Apply cancellation, recent email imports log). Body limit 2 MB; `raw` ≤ 400 000 chars.
2. **Watched inbox folder** (worker job `email.inbox.process`): `data/inbox/*.eml|*.txt` (max 20 per pass) →
   Booking.com notifications imported as `system@lunja.local` (`created_by = NULL`), non-Booking mail ignored, each
   file moved to `data/inbox/processed|failed|ignored` with a `<name>.<ts>.result.json` sidecar.
3. **Automation endpoint for n8n / mail rules** (`POST /api/v1/automation/inbox/bookingcom`, bearer
   `AUTOMATION_TOKEN`, 600/min): `{ raw }` or `{ from, subject, text }` → same outcome (source `automation`,
   actor `automation@lunja.local`).

**Bug caught by tests.** The “N rooms” phrase pattern (`(\d{1,2})\s+rooms?\b`) matched “2027\nRoom type” and read
27 rooms; the pattern now requires a plural “rooms” with a non-digit boundary, and labelled patterns are tried
first. Also added the French `Client :` name label and `Réservation n° …` booking-number forms.

**Verification.** `apps/api/test/bookingcom_email.test.ts` (9 tests: parser incl. multipart/base64/quoted-printable/
HTML/French dates/cancellation/unknown, preview + commit + webhook + audit + log, idempotency, cancellation flow
with inventory release, unknown-booking failure, validation/RBAC/overbooking, automation endpoint auth + dedupe,
inbox folder processing + sidecars) and a dashboard E2E test (paste confirmation → preview → import → paste
cancellation → apply → reservation shows Cancelled). Docs updated in README §2.7, `API_CONTRACT.md` §19f,
`OPERATIONS.md`, `SECURITY.md`, `DECISIONS.md` ADR 025.

---

## 10b. Phase 10 — Enterprise operations, Expedia parity, monitoring & CI/CD templates

**Outbound email (SMTP).** `apps/api/src/lib/smtp.ts` implements a dependency-free SMTP client (implicit TLS for
`smtps://`, STARTTLS for `smtp://`, `AUTH PLAIN`/`AUTH LOGIN`, RFC 5322 multipart/alternative text+HTML, UTF-8 base64,
RFC 2047 subjects, dot-stuffing, timeouts). `flushEmailOutbox` now delivers through SMTP when `EMAIL_DRIVER=smtp` +
`SMTP_URL` and retries failed mail with backoff (`attempts² × 30 s`, max 5 → `failed` with `last_error`,
`email_outbox.next_attempt_at`), while the local `outbox` driver keeps writing `.eml` files. Plain SMTP is refused for
non-loopback hosts unless `SMTP_ALLOW_PLAINTEXT=true`. Guests now actually receive booking / cancellation emails once
an SMTP relay is configured.

**Automated inbound capture (IMAP).** `lib/imap.ts` is a small IMAP4rev1 client (implicit TLS, LOGIN, SELECT, UID
SEARCH UNSEEN FROM sender, UID FETCH BODY.PEEK[], UID STORE +FLAGS (\Seen), LOGOUT). The worker job `email.imap.poll`
runs at most once per `IMAP_POLL_SECONDS` (120 s) when `IMAP_URL` is set, searches **only** Booking.com / Expedia mail,
imports confirmations, modifications and cancellations with the system actor, marks handled messages seen and leaves
transient failures unseen. The folder (`data/inbox`) and bearer automation endpoint (`/automation/inbox/ota`, alias
`/automation/inbox/bookingcom`) remain available; every imported message is logged in `email_imports` (sources:
`api`, `inbox`, `automation`, `imap`).

**Expedia import parity.** The importer, email parser and email import service were generalised over OTA channels
(`booking_com` | `expedia`):
- CSV: `/imports/expedia/preview|commit` (header aliases for Expedia reports — *Reservation ID / Itinerary number /
  Room description / Primary guest*, statuses *Booked/Modified*), channel `expedia` on reservations, channel commission
  (15 %) when the file has none, audit `import.expedia`, webhook `source: expedia_import`, cancellation sync, overbooking
  alerts.
- Email: channel detection from sender/subject/body (`@expedia.com`, `Itinerary number`, *New reservation*), expiry log
  `email_imports.channel_code`, channel-scoped email log endpoints (`/imports/expedia/emails`,
  `/imports/bookingcom/emails`), Expedia cancellation wording.
- Dashboard: Distribution tab renamed **Channel imports**, Booking.com / Expedia channel selector, Expedia channel card
  button, channel-aware sample CSV generator, email panel parameterised per channel.
- **Setup parity completed in the follow-up**: 5 Expedia room-name mappings seeded by the bootstrap (and demo seed) like
  Booking.com, `manualImport` setting + optional `EXPEDIA_HOTEL_ID` on both channel accounts, `samples/expedia-reservations-sample.csv`,
  and explicit import rate limits (CSV preview 60/min, commit 30/min, email preview 120/min, commit 60/min, log 240/min).
  While verifying the live stack, both sample CSVs were found to repeat a booking number in a final "cancelled" row, which
  the importer rejects as an in-file duplicate, so each sample import reported `failed: 1` and the cancellation never
  applied. Both samples now contain 6 distinct stays (5 confirmed + 1 separate cancelled booking) and import cleanly;
  a regression test (`production_ops`, 11th test) previews and commits both files and asserts 6 imported / 0 failed on
  the first run and 6 duplicates / 0 failed on a re-import. Same live pass: the Expedia import preview now labels its
  key field **Reservation ID** (“Unique Expedia itinerary number”) instead of Booking.com wording, and `formatMoney`
  keeps two decimals whenever centimes are present (e.g. `MAD 4,514.40`, not `MAD 4,514.4`).
- **Limits and ban-risk analysis** written up in `docs/OTA_LIMITS_AND_BAN_RISK.md` (terms quotes, risk matrix, safe-use
  checklist, Gmail/Outlook IMAP limits — Gmail 2,500 MB IMAP/day, 15 simultaneous connections, app password or OAuth;
  Outlook.com/365 requires OAuth2 and rejects password LOGIN). The platform never logs in to or scrapes the OTAs.
- Limits researched and documented (`API_CONTRACT.md` §19g): Booking.com Connectivity API quotas (10,000 req/min total,
  700/min reservation summary, 200/min RtB, 10/min Report API, 250 req/day Historical Reservations) and Expedia Lodging
  Supply GraphQL (50 TPS + operation limits) / Rapid shopping API (per-minute + daily capacity, 429 + rate-limit
  headers) apply to approved connectivity providers only; single properties keep using extranet report downloads, which
  can be split by year/month when large.

**Separate domains/subdomains for website, dashboard, login and API.** `LOGIN_URL` is added to the API CORS/CSRF
allow-list and `COOKIE_DOMAIN` sets the session cookie's `Domain` (e.g. `.lunjavillage.com`). The dashboard build accepts
`VITE_LOGIN_URL` + `VITE_DASHBOARD_URL`: unauthenticated visitors on `app.` are sent to `login./login?returnTo=…`; the
same build on the login host serves only `/login` and returns to the dashboard through an allow-listed `returnTo`
(no open redirect). `deploy/Caddyfile` now defines `lunjavillage.com`, `app.`, `login.` and `api.` blocks; `deploy/README.md`
was rewritten with DNS, env, email, monitoring, backups and CI/CD steps. Local development keeps the same-origin
`/login` (zero config).

**Monitoring, alerting & logs.** `lib/metrics.ts` + `/metrics` expose Prometheus text (HTTP counters and latency
histogram, process memory, DB pool, jobs by status, failed webhooks, email outbox, worker heartbeat age), optionally
protected by `METRICS_TOKEN`. `/healthz` now reports `checks.database` and `checks.worker` (`stale` after 180 s) and
`status: ok|degraded`; the worker records `worker_heartbeats` on each scheduled tick. New worker job `ops.monitor`
(hourly) raises de-duplicated in-app notifications + audit rows (`system.alert`) and optional emails to `ALERT_EMAIL`
for failing/stuck jobs, failed webhook deliveries, failed outbound emails and a missing/stale worker heartbeat, and
prunes expired rate-limit counters.

**Enterprise rate limiting.** Global limit configurable (`RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW`); new
`lib/rate-limit-store.ts` (`PgRateLimitStore`) implements the `@fastify/rate-limit` store contract on a
`rate_limit_counters` table with atomic fixed-window upserts and per-route namespaces — enabled with
`RATE_LIMIT_STORE=postgres` so several API instances share counters without Redis. Existing per-route limits remain.

**CI/CD templates (intentionally not enabled).** `ci/github-actions/ci.yml` (PostgreSQL 16 service, typecheck, API
tests, builds, Playwright on the E2E DB with `PLAYWRIGHT_CHANNEL=chromium`) and `ci/github-actions/deploy.yml` (manual
`workflow_dispatch`, SSH rsync + `scripts/deploy.sh`) live in `ci/` with a `ci/README.md`; they are **not** in
`.github/workflows/`, so nothing runs on push until the operator enables them. `scripts/deploy.sh` performs the
server-side release (pre-release backup, install, build, migrate, restart systemd units, health checks) and can be run
by hand today.

**Database (`009_production_ops.sql`).** `email_outbox.next_attempt_at`, `email_imports.channel_code` + source `imap`,
`worker_heartbeats`, `rate_limit_counters`.

**Bugs found while building this phase.**
- Cancellation status-sync SQL after the channel generalisation referenced `$9` with only eight parameters → fixed to `$8`
  (caught by the existing Booking.com importer test).
- `recordHeartbeat` passed an unused `$1` parameter (name was a literal) → pg “could not determine data type of parameter
  $1”; fixed to a single JSONB parameter.
- The metrics test initially asserted that `/metrics` contained its own request before the `onResponse` hook ran → test
  corrected to assert a previous request's counter.
- The import dashboard CTA check had to be updated for the parameterised button label (“Import Booking.com reservations”),
  and the email panel title wording was changed to “Or track an email from …” (grammar-neutral for Expedia).

**Verification.** `apps/api/test/production_ops.test.ts` (9 tests: fake SMTP server delivery with AUTH PLAIN + multipart
text/HTML, SMTP retry/backoff/permanent failure + ops alert + `.eml` fallback, Expedia CSV import (channel, commission,
idempotency, audit, notification), Expedia email confirmation + cancellation parity with channel-scoped logs, fake IMAP
server capture with UNSEEN search, fetch, import, `\Seen` marking and personal-mail exclusion, heartbeat + Prometheus
metrics + health checks, ops monitor de-dup alerts and counter cleanup, PgRateLimitStore shared + namespaced counters)
and an E2E test for the Expedia channel selector + sample CSV import. Full `pnpm verify`: **99/99 API tests (12 files),
16/16 E2E, builds green**.

## 10c. Phase 11 — Multi-OTA channels, email capture for every OTA & optional Partner API (25 December 2026)

**Goal.** Treat every OTA channel as a first-class citizen (not just Booking.com and Expedia), make the OTA API path
available *only* as an optional partner-gated mode, set up email capture for all channels, and make the dashboard
honest and clear about which channels are manual-only.

**Verified API facts (from official documentation, recorded in `apps/api/src/lib/ota-channels.ts`):**

| OTA | Programme / protocol | Auth & endpoint | Requirements | Published limits |
|---|---|---|---|---|
| Booking.com | Connectivity APIs — XML (OTA 2003B / B.XML) + JSON | Machine account Client ID/Secret → JWT via `POST https://connectivity-authentication.booking.com/token-based-authentication/exchange` (token 1 h, max 30/h) | Certified Connectivity Partner; new providers paused | 10,000/min all endpoints; reservationssummary 700/min; notification endpoints 75/min; RtB 200/min; Report API 10/min; Historical 250/provider/property/day |
| Expedia | Lodging Supply GraphQL API | OAuth2 bearer token (partner-issued token endpoint; base `https://services.expediapartnercentral.com`) | API License Agreement + connectivity partner certification | 50 TPS + per-operation limits (HTTP 200 `RATE_LIMIT_EXCEEDED`) |
| Airbnb | Software partner API — REST/JSON + OAuth2 | OAuth2 client issued per approved partner | Approved software partner (property/channel management); no self-serve keys | Per agreement |
| Agoda | Direct Supply / YCS API — XML + JSON | OAuth 2.0 client credentials `POST https://supply.agoda.com/token-based-authentication/v2/exchange` → Bearer 1 h; IP whitelist; API-key auth ends 2026 | Partner onboarding + certification (GetProduct, SetAriV2, GetBookingList, GetBookingDetails) + pilot | Client ID 100/h & 2,100/day (90/h, 2,000/day successful); IP 220/h & 4,400/day |
| Accor | Hotel Interface Hub — REST/JSON | Credentials issued by Accor; integration host `https://dev-api.accor.com` | Accor “Hotel Interface” Partner + per-hotel ticket | Per agreement |
| Yanolja / eZee | Partner API — REST/JSON | Credentials issued by Yanolja Cloud Solution | Partner agreement; paid add-on | Per agreement |

**What was built:**
- **OTA registry** (`apps/api/src/lib/ota-channels.ts`): one source of truth for the six channels — slug, label, email
  sender domains, extranet export path, sample email fields, channel-specific number label/hint, manual-mode message
  and the verified partner-API profile; reads partner credentials from `process.env` at call time.
- **Optional Partner API mode** (`lib/partner-api.ts`, `modules/channels/routes.ts`):
  `GET /channels` adds `ota: ChannelOtaInfo` (API facts, docs URL, requirements, limits, required/missing env vars,
  `credentialsConfigured`, `enabled`, `partnerId`, `lastCheck`). `PUT /channels/:code/api-partner` (OTA channels only;
  `channels:write`) enables/disables; enabling without server credentials returns `422 PARTNER_CREDENTIALS_MISSING`
  with the missing variable names, success sets `connector_type='api'`, account `active`, audit
  `channel.api_partner_enable`. `POST /channels/:code/sync` performs the documented token exchange only (Booking.com
  JSON exchange; OAuth2 `client_credentials` for the others), records a `partner_api_verify` job, `lastCheck`,
  `last_error`/`last_sync_at` and audit `channel.sync`; the access token is never stored or logged. Disabling returns
  to manual mode; every other sync still returns `409 CONNECTOR_NOT_APPROVED`.
- **Email capture for all six OTAs** (`bookingcom-email.ts`, `bookingcom-email-import.ts`): channel detection from
  sender domains/body across Booking.com, Expedia/Hotels.com, Airbnb, Agoda, Accor and eZee/Yanolja; OTA sender
  addresses are never captured as guest emails; IMAP polls UNSEEN mail from every OTA sender domain; inbox folder and
  automation endpoint (`/automation/inbox/ota` + aliases `bookingcom|expedia|airbnb|agoda|accor|ezee`) import under
  the detected channel; confirmation and cancellation both work.
- **Manual imports for all six channels**: `/imports/{bookingcom|expedia|airbnb|agoda|accor|ezee}/*` share the parser;
  header aliases and status words extended for all channels; the booking-number field label is channel-aware
  (Reservation ID, Confirmation code, Booking ID, Booking reference, Reservation No., Booking number); audit
  `import.<channel>`; `import.yanolja_ezee` for eZee.
- **Bootstrap / demo seed**: 5 room-name mappings per OTA (**30 listings** in production bootstrap; demo seed adds
  Airbnb and Agoda too), `manualImport: true` on all six channel accounts, optional external hotel IDs
  (`ACCOR_HOTEL_ID` default C477, `YANOLJA_EZEE_HOTEL_ID` default 46558), uniform manual-mode channel messages.
- **Dashboard (Distribution)**: channel cards show *Not connected live — manual import & email only* (with the network
  name) or *Partner API enabled* + **Check partner API**, **Import {name} reservations** for every OTA and a
  **Partner API** modal (docs link, auth/endpoint, requirements, rate limits, env-var checklist, optional partner ID,
  enable/disable). The Channel imports tab has a six-channel selector (URL-driven), a small warning when the selected
  channel is not connected live, a sample CSV generator per channel and channel-aware email placeholder; E2E now 17
  tests (new Airbnb/Agoda warning + selector test).
- **Config / docs**: `.env.example` documents all optional partner API variables; README, API contract, operations,
  security, decisions (ADR 027), docs index and `OTA_LIMITS_AND_BAN_RISK.md` (sections 3b–3c + sources) updated.

**Verification:** `pnpm verify` → typecheck 0 errors · API **106 / 106 in 13 files** (new `ota_channels.test.ts`: 5 tests
— Airbnb/Agoda/Accor/eZee email detection + import + Airbnb cancellation; Airbnb + eZee CSV imports with channel audit;
Partner API metadata + gating for all six channels; Booking.com token exchange against a local fake server incl.
rejected credentials, sync job, audit, disable; Agoda OAuth2 form exchange) · Playwright **18 / 18** · production builds.

---

## 10d. Phase 12 — Tutorial & offline how-to assistant (25 December 2026)

**Goal.** Make the dashboard self-explanatory without touching hotel data: a skippable guided tutorial with simple
highlights (bottom-right corner) and a small AI-style help chat that knows how the system works in every language.

**What was built (`apps/dashboard/src/guide/`):**
- **Tutorial** (`GuideOverlays.tsx`, `GuideDock.tsx`, steps in `i18n.ts`): floating bottom-right **Tutorial** button opens
  a 13-step spotlight tour — welcome, sidebar navigation, search/notifications/account, Overview, Reservations, Front
  desk, Housekeeping, Rates, Distribution, Allocation, Finance, Settings and finish. Each step navigates to its route,
  measures the `[data-tour]` target and draws a dimmed cutout highlight (page-level steps spotlight the top region of
  the page; navigation/top-bar steps spotlight the sidebar/top-bar tools). **Next / Back / Finish**, progress bar,
  **Skip tour** + **Esc** (marks it done; the button reopens it anytime), arrow-key navigation and an in-tour language
  selector. Steps the current role cannot access are skipped automatically (same permission check as the router).
  Tour state is local to the browser; no API call is made.
- **Assistant chat** (`AssistantChat.tsx`, `knowledge.ts`, `GuideContext.tsx`): **Ask Helper** opens a compact chat panel
  with 23 built-in how-to entries (setup checklist, reservations, front desk, housekeeping, maintenance, rates,
  inventory, distribution imports, Partner API, email capture & sending, finance, users & roles, MFA/password,
  overview, reports, calendar, guests, messages, search, distribution tabs, access/permissions, backups) plus greeting,
  thanks and fallback replies. Each answer is rendered from the static manual only — **no network/API call and no access
  to hotel, guest or session data** (stated in the UI: “How-to guide · no access to your data”, “Offline how-to guide”).
  Answers can offer **Show me**: the chat closes, the dashboard navigates to the relevant page and a highlight card
  spotlights it. Suggestion chips cover the most common questions.
- **All languages:** English, French, Arabic (RTL — panel, bubbles and tour card set `dir="rtl"`) and Spanish. The
  language is auto-detected from the browser (`navigator.language`), persisted in `localStorage` (`lunja.guide.lang`)
  and switchable in the chat header and the tour card. Matching normalises accents, case, Arabic hamza/diacritics
  (U+064B–U+065F, so `أستورد` → `استورد`) and the Arabic definite article (`الأسعار` ↔ `أسعار`), handles simple plurals
  in titles and uses multilingual keyword phrases + high-signal intent boosts (import/CSV, partner/API, email/IMAP,
  check-in/out) so the same topic is found from an English, French, Arabic or Spanish question.
- **Shell integration:** `GuideProvider` wraps the dashboard shell, `GuideDock` sits at the bottom-right (z-70; chat
  z-85; tour/highlight overlay z-100), `data-tour` anchors added to the sidebar, top-bar tools, global search and the
  page-content region. Existing pages untouched apart from those attributes.
- **Verification:** dedicated Playwright E2E test (tutorial opens → step 2 Navigation → Skip → reopen → Next ×4 lands on
  Reservations with the step card → Esc; assistant answers “How do I import Booking.com reservations?” with “Channel
  imports — CSV & email” → **Show me** navigates to `/distribution?tab=imports` and shows the highlight card → Got it;
  French question returns the French answer; Arabic switches the panel to RTL). Matching unit-checked against 30+
  questions across EN/FR/AR/ES via `tsx`. Live screenshots reviewed: dock, tour welcome/spotlight, chat open/answer,
  Show-me highlight, French and Arabic (RTL) panels — no console errors.

---

## 10e. Phase 13 — Security audit deep dive (25 December 2026)

**Trigger.** Request to rename the assistant (“Ask Helper” / “Helper assistant”) and to check everything for security
with a deep search and deep dive.

**Rename.** Guide dock button → **Ask Helper**, chat title → **Helper assistant** (FR « Demander à Helper » / « Assistant
Helper », AR « اسأل Helper » / « مساعد Helper », ES « Preguntar a Helper » / « Asistente Helper »), tour finish text and
docs/tests updated; E2E guide test still passes.

**Method.** Full manual review (API bootstrap, auth/MFA, RBAC, public endpoints, imports & e-mail parser, webhooks/SSRF,
channels & Partner API, automation, dashboard guide, Caddy/systemd/backup scripts, tracked secrets) + `pnpm audit` /
`pnpm outdated` + web research on 2025–2026 advisories (Fastify, @fastify/rate-limit, React Router, React RSC, OWASP
Top 10 2025, OWASP LLM Top 10 2026) + adversarial parser benchmarks.

**Dependency review (all patched, `pnpm audit` clean):** Fastify **5.12.10** (≥ fixed versions for CVE-2026-133326 /
GHSA-xf8g-mcp2-r5vm auth-bypass-on-disconnect and the 5.12.10 fix; HTTP/2-only CVE-2026-154395 not applicable — API is
HTTP/1.1); @fastify/rate-limit **11.3.1** (≥ 11.3.0 for CVE-2026-133312 manual-flow race, ≥ 11.2.0 for CVE-2026-15144
IPv6 keys; app uses default atomic limiter + DB lockout); react-router-dom **7.18.8** (≥ 7.18.5 for framework/RSC
CVE-2026-139996/139997; app is library-mode SPA); React 19.3.1 SPA without RSC (RSC advisories not applicable);
Vite bumped 8.4.5 → **8.4.6** (dev-only).

**Findings & fixes:**

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | **High (DoS)** | `parseBookingComEmail` quadratic regexes: guest e-mail `matchAll(/[A-Z0-9._%+-]+@…/)` took **29.9 s on 100 KB plain text** (400 KB raw limit → minutes CPU per request), reachable via import preview/commit, automation inbox and inbound IMAP mail (worker hang); `htmlToText` `<[^>]+>` / raw-text regexes quadratic on `<`-heavy HTML | Linear tokenizer `extractGuestEmail` + single-pass `htmlToText` scanner; benchmark 400 KB adversarial payloads now 4–53 ms; CSV parser verified linear (2 M chars ≤ 200 ms); regression test in `bookingcom_email.test.ts` (10th test) |
| 2 | Medium | `WEBHOOK_ALLOW_PRIVATE_NETWORKS` defaulted `true` in production too | Default `!isProduction` (false in production); local n8n requires explicit `true`; documented in `.env.example`, Caddyfile, OPERATIONS |
| 3 | Medium | TOTP MFA secrets stored plaintext in `users.totp_secret` | AES-256-GCM encryption at rest (`enc:v1:`, key from `SESSION_SECRET`) with transparent legacy-plaintext upgrade on next MFA login; test asserts ciphertext at rest + legacy upgrade; `SESSION_SECRET` rotation caveat documented |
| 4 | Low | Caddyfile: no CSP on SPAs, missing `/api/*` proxy on website/app/login (SPAs use relative `/api/v1`), `/metrics` publicly proxied | Added strict CSP + Permissions-Policy, same-origin `/api/*` reverse_proxy in the three web hosts, `respond /metrics 403` on api host |
| 5 | Low | Backups created with default umask | `umask 077` + `chmod 700 backups` |
| 6 | Low | Partner API toggle/sync only had global rate limit | `PUT /channels/:code/api-partner` 30/min, `POST /channels/:code/sync` 60/min |
| 7 | Low | `safeReturnTo` accepted `/\…` relative prefix; docs link lacked `noopener` | Hardened prefix check; `rel="noopener noreferrer"` |
| 8 | Info | Assistant could be mistaken for an LLM with data access | Verified no fetch/api/XHR/WebSocket/sendBeacon in `guide/`, React-escaped text only, localStorage = language + tutorial flags, matcher linear (10k-char questions × 50 < 130 ms); OWASP LLM Top 10 2026 risks not applicable (no model/tools/data) |

**No finding (reviewed controls):** scrypt/timing-safe auth, dummy hash, lockout + generic errors, MFA challenge limits,
cookie flags, CSRF origin, CORS allow-list, Helmet CSP, generic 500 handler, pino redaction, parameterised SQL with
whitelisted ORDER BY/columns/enum report export, RBAC property scoping, 192-bit public tokens, webhook HMAC/derived
token/SSRF matrix/no redirects, secrets absent from git, production start guard, systemd hardening. Full report:
`docs/SECURITY.md` §3b.

**Verification:** `pnpm verify` → typecheck 0 errors · API **107 / 107 in 13 files** · Playwright **18 / 18** · builds.

---

## 10f. Phase 14 — macOS background services & Tailscale dashboard domain (25 December 2026)

- **Always-on background mode (macOS LaunchAgents):** `scripts/background-install.sh` registers `com.lunja.village.dev`
  (`pnpm dev`: API :4000, worker, website :5173, dashboard :5174) and `com.lunja.village.n8n` (local n8n :5678, launched
  through `node ./node_modules/n8n/bin/n8n start` with the `start-n8n.sh` environment — launchd/TCC refuses to execute
  shell-script files located under `~/Desktop`). Both use `RunAtLoad` + `KeepAlive`, logs go to `data/` and
  `data/logs/` (`dev.log`, `dev.err.log`, `n8n.log`, `n8n.err.log`), and the installer stops only this repo's previous
  processes before starting. Companion scripts: `background-status.sh`, `background-restart.sh`,
  `background-uninstall.sh`. PostgreSQL remains the Homebrew service (`sh.brew.postgresql@16`).
- **Tailscale dashboard domain:** `scripts/tailscale-dashboard.sh` runs `tailscale serve --bg --https=443
  http://127.0.0.1:5174` → `https://macbook-pro-m5-max.tail17d4b9.ts.net` (tailnet-only HTTPS, no public funnel).
  Wiring: Vite dev servers bind `127.0.0.1` and `allowedHosts: ['.ts.net']`; API `EXTRA_ALLOWED_ORIGINS` adds the
  tailnet origin to CORS/CSRF (`https://macbook-pro-m5-max.tail17d4b9.ts.net` in local `.env`). Verified live: login,
  overview and Helper dock over the Tailscale URL and over localhost, no console errors; status script shows API,
  website, dashboard, PostgreSQL and n8n healthy.
- **Docs:** OPERATIONS §1 (*Background services on macOS & Tailscale dashboard domain*, `EXTRA_ALLOWED_ORIGINS` config
  row), README quick start + scripts table, deploy/README, SECURITY (tailnet-only exposure), DECISIONS ADR 030,
  `.env.example`.
- **Checks:** `pnpm verify` still green (107 API tests / 18 E2E / builds; the only code change is `EXTRA_ALLOWED_ORIGINS`
  in `env.ts` and Vite host/allowedHosts). CI/CD remains disabled.

---

## 10g. Phase 15 — Public Tailscale Funnel access + public-exposure hardening (25 December 2026)

- **Request:** make `https://macbook-pro-m5-max.tail17d4b9.ts.net` accessible to the public internet (previously
  tailnet-only via `tailscale serve`).
- **Hardening before enabling Funnel:**
  - New LaunchAgent `com.lunja.village.preview` builds and serves the **production dashboard bundle** with
    `scripts/serve-dashboard.mjs` — a dependency-free Node static server + same-origin `/api` proxy on `127.0.0.1:5280`
    with strict CSP + HSTS + `X-Frame-Options`/`X-Content-Type-Options`/`Referrer-Policy`/`Permissions-Policy`/`X-Robots-Tag`.
    (Vite preview was tried first but its single-instance lock collided with Playwright's own preview server on :5274;
    the Node server runs alongside the E2E suite.) Tailscale Serve and Funnel both target `:5280` — the Vite dev server
    is never exposed.
  - Rate-limit allow-list now applies **only in tests** (`env.isTest`), so requests arriving through the local proxy are
    limited (1200/min global + per-route) per real client IP (`TRUST_PROXY=loopback`, `X-Forwarded-For` from the proxy).
  - Rotated local dev-default secrets: `SESSION_SECRET` (64 hex), `AUTOMATION_TOKEN` (48 hex), `N8N_WEBHOOK_SECRET`
    (48 hex). Updated `webhook_endpoints.secret` in the DB, patched both n8n workflows via the n8n MCP
    (`GET /api/v1/automation/briefing` Authorization header; derived `X-Lunja-Token` in the webhook validation code).
    Verified: briefing run 2 → 3 rows, webhook test 102 → 103 events, both deliveries `succeeded`.
  - Scripts: `tailscale-dashboard.sh` gains `public` (Funnel) and `off` modes, default is tailnet-only Serve to :5280;
    `background-install.sh` adds the preview agent, builds the dashboard, keeps Funnel on if already enabled;
    `background-status.sh` / `background-restart.sh` / `background-uninstall.sh` include the preview agent.
- **Funnel enabled:** `tailscale funnel --bg --https=443 http://127.0.0.1:5280`; public DNS (DoH) now resolves to
  Tailscale funnel ingress IPs. Verified through the **public ingress** (not the tailnet IP): `GET /` 200 (production
  HTML), `GET /api/v1/public/unit-types` 200 with `x-ratelimit-*` headers, `GET /api/v1/automation/briefing` 401 without
  token, `POST /api/v1/auth/login` 200 + `GET /auth/me` authenticated via the public URL, CSP/security headers present.
  Playwright against the public URL and `http://localhost:5280`: login → Overview, Helper dock, styles loaded, no console
  errors. Preview `HTTP/2 200` with `content-security-policy`, `strict-transport-security`, `x-frame-options: DENY`.
- **Caveats documented** (`SECURITY.md`, `OPERATIONS.md`, ADR 031): anyone on the internet can reach the login page —
  enable MFA on the admin account; the API runs in development mode on this Mac (not the hardened production
  deployment); Mac must stay awake/online; switch back with `tailscale-dashboard.sh` (tailnet-only) or `off`.
- **Docs:** OPERATIONS §1, README, SECURITY, DECISIONS ADR 031, docs index, `.env.example` (already had
  `EXTRA_ALLOWED_ORIGINS`). `pnpm verify` re-run; CI/CD still disabled.

---

## 11. Bugs found & fixed — consolidated list

| Area | Bug | Fix |
|---|---|---|
| n8n briefing | HTTP Request used `localhost` → IPv6 `::1` refused | URLs use `127.0.0.1` |
| Automation briefing | Overbooking risk compared a 7-day quantity sum with capacity (412 false positives) | Per-night capacity CTE; correct 0 |
| Automation briefing | Ambiguous `unit_type_id` in subquery | Qualified columns |
| CSV importer | `!mapping.bookingNumber` treated column index 0 as missing | Explicit `undefined`/`< 0` check |
| CSV importer | Rounded nightly lines ≠ file total | Proportional re-base of nightly lines |
| Imports | 2 MB CSV limit vs 1 MB global body limit | Per-route `bodyLimit: 4_000_000` |
| Webhooks | Raw signing secret sent in `X-Lunja-Token` | One-way derived verification token; n8n updated |
| Webhooks | SSRF via arbitrary callback URLs | `checkWebhookTarget` at create/patch/delivery; metadata/link-local/credentials/plain-http blocked |
| Webhooks | Unbounded receiver response read | Bodies cancelled, never buffered |
| Webhooks | Deliveries never pruned | Daily `webhook.prune` + `WEBHOOK_RETENTION_DAYS` |
| Allocations | Global availability returned 0 on allocated nights | `alloc` CTE gated by channel presence |
| Allocations | Availability tests assumed 3 nights | Fixture date range corrected (plan covers 4 nights) |
| Rate limiter | `ip.toLowerCase()` on undefined after aborted requests → 500 log noise | Safe `keyGenerator` fallback |
| Dashboard | `SummaryTile` labels truncated at 1440 px | Two-line wrap instead of `truncate` |
| Dashboard | Overview empty copy “Every active reservation is fully paid.” on empty DB | “No outstanding balances.” |
| Production config | `.env` values with spaces broke `source .env` | Quoted values in `.env` / `.env.example` |
| E2E | Vite 8 command lock blocked a second dev server | E2E serves production builds via `vite preview` |
| E2E | Contact spec used hard-coded `:5174` origin | Uses the shared `DASHBOARD` constant (:5274) |
| Email parser | “N rooms” pattern matched “2027\nRoom type” → 27 rooms | Plural + boundary pattern; labels first |
| Email parser | French “Client :” and “Réservation n° …” not recognised | Added FR labels/patterns |
| OTA importer | Status-sync SQL placeholder `$9` with eight parameters after generalising channels | `$8`; caught by the Booking.com importer test |
| Worker heartbeat | `recordHeartbeat` passed an unused SQL parameter (`could not determine data type of parameter $1`) | Single JSONB parameter |
| Metrics test | Asserted `/metrics` contained its own request before `onResponse` recorded it | Asserts a previous request's counter instead |

---

## 12. Current state (23 December 2026)

**Running locally** (`pnpm dev`): API :4000, worker, website :5173, dashboard :5174, n8n :5678.
Database `lunja_village` is the **production baseline**: 1 administrator (`admin@lunjavillage.com`, General
Manager), 284 units in 5 categories, 4 rate plans, 8,220 rate-calendar rows, 9 channels (Booking.com, Expedia, …),
30 channel listings (5 room-name mappings × 6 OTA channels), 1 outbound webhook endpoint, **0 guests, 0 reservations, 0 payments**. The synthetic demo dataset exists only in
the dedicated `lunja_village_e2e` database and via the explicit `pnpm db:seed:demo` command.

**n8n (local instance)**: two active workflows — “Lunja Village — Booking webhooks → event log”
(`SaLgvRoh3n9IzzQQ`) and “Lunja Village — Daily operations briefing (07:00)” (`3OLPDvnFKCF1fTiY`), with data
tables `lunja_booking_events` and `lunja_daily_briefings`.

**Verification (`pnpm verify` → exit 0)**
- TypeScript typecheck: api, website, dashboard — 0 errors.
- API integration tests: **107 / 107 in 13 files** against `lunja_village_test`: `booking`, `inventory_rates`,
  `operations`, `finance_reports`, `auth_hardening`, `webhooks` (8), `hardening` (6), `bookingcom_import` (6),
  `automation` (5), `allocations` (8), `bookingcom_email` (10), `production_ops` (11: SMTP, IMAP, Expedia CSV/email,
  monitoring, rate-limit store, production bootstrap OTA parity, shipped sample CSV parity), `ota_channels` (5:
  six-channel email detection/import, Airbnb/eZee CSV + audit, Partner API gating + token exchange for Booking.com
  and Agoda against a local fake server).
- Playwright E2E: **18 / 18** on `lunja_village_e2e` with production preview builds (:4100 / :5273 / :5274).
- Production builds: `apps/website/dist`, `apps/dashboard/dist`.
- Backup → reset → restore drill on the production baseline: backup `lunja-20261223-133725.sql.gz` (272 KB,
  SHA-256 verified) → `pnpm db:reset` (1 admin / 284 units / 0 reservations) → `pnpm restore` (checksum OK);
  business data identical before/after (only `pg_dump`’s random `\restrict` nonce differs; live worker-mutated
  `jobs`/`sessions` excluded).
- `pnpm audit`: no known vulnerabilities.
- Screenshots reviewed: sign-in desktop + mobile (390×844), fresh Overview with Getting started, empty
  Reservations, Front desk, Distribution (9 channels), Allocation, Settings → Users, website home and legal.

---

## 13. Open items & operator responsibilities

- **Booking.com property `maroak` (17930643)** is still not open in the Extranet (KYP form, location video,
  rooms/rates). Once opened, export the reservations report CSV and/or forward Booking.com notification emails
  into the inbox / automation endpoint; the Booking.com password shared during testing should be rotated.
- **No live OTA API** (Booking.com paused new providers; others partner-gated). `mock_ota` exists only in the demo
  dataset / tests. `CONNECTOR_*_ENABLED` stay false. iCal export and the CSV/email imports are the working paths.
- **Payments**: pay-at-property / bank transfer only; `PAYMENTS_CARD_ENABLED=false` until a licensed Moroccan PSP
  is approved.
- **Email**: outbound sending is implemented (SMTP driver); it needs a relay (`SMTP_URL`) to leave the server — the
  default local `outbox` driver only writes `.eml` files. Inbound OTA email capture is in-process too (IMAP poller when
  `IMAP_URL` is set, `data/inbox` folder, dashboard paste or automation endpoint); modification emails for
  already-imported bookings are reported as duplicate (date changes are not auto-applied; use the CSV report).
- **CI/CD**: workflow templates exist in `ci/github-actions/` but are intentionally **not enabled** — copy them to
  `.github/workflows/` when ready (`ci/README.md`); `scripts/deploy.sh` can be run manually on a server.
- **Payments**: payment provider choice is pending the operator's decision; card processing stays disabled
  (`PAYMENTS_CARD_ENABLED=false`).
- **Login subdomain**: requires the production dashboard build (`VITE_LOGIN_URL`, `VITE_DASHBOARD_URL`) and `LOGIN_URL` /
  `COOKIE_DOMAIN` on the API; local development keeps the same-origin `/login`.
- **Business decisions** still owned by the operator (see `research/README.md` §20 and `DECISIONS.md`): legal
  operator, Accor contract scope, the “210 suites”, real inventory audit (284 units configured from research —
  verify physically), OTA listing ownership, data controller & CNDP filings, invoice/ICE details, allocation
  policy values (thresholds, safety stock, large-transfer threshold, who approves).
- **Production hardening backlog** (`SECURITY.md` §4): enforced MFA roles, external penetration test, shared
  rate-limit store for multi-instance API, CSP at the static host, dependency scanning automation, off-site
  encrypted backups, log retention, DNS-rebinding-safe egress for webhooks.
- **Before real guest data**: complete the go-live checklist, generate production secrets (the API/worker refuse
  to start in `NODE_ENV=production` with development defaults), follow `deploy/README.md` (Caddy + systemd) and
  `OPERATIONS.md` §8.

---

## 14. Repository map (files added or materially changed across the project)

```
.
├── README.md                         # overview, quick start, features, verification record
├── research/                         # untouched sources + Lunja_Platform_Blueprint.html (live architecture doc)
├── docs/
│   ├── PROJECT_HISTORY.md            # this document
│   ├── README.md                     # documentation index
│   ├── API_CONTRACT.md               # endpoints, modules, worker, webhooks, imports, automation, allocations, email
│   ├── OPERATIONS.md                 # processes, setup/bootstrap, config, backups, jobs, procedures, deploy
│   ├── SECURITY.md                   # threat model, controls, verification, backlog
│   ├── COMPLIANCE.md                 # Morocco: Law 80-14, Law 09-08/CNDP, VAT, tourist tax, payments
│   └── DECISIONS.md                  # ADR 001–029
├── deploy/                           # Caddyfile (website/app/login/api), systemd units (API, worker), deployment steps
├── ci/                               # GitHub Actions CI/CD templates (inactive until enabled) + README
├── samples/bookingcom-reservations-sample.csv, expedia-reservations-sample.csv
├── scripts/                          # db-setup.sh, db-reset.sh, backup.sh, restore.sh, verify.sh, deploy.sh, generate-art.py
├── tests/e2e/                        # website.spec.ts, dashboard.spec.ts, helpers.ts, global-setup.ts
├── packages/contracts/               # shared constants (roles, permissions, labels), types, Zod schemas
├── apps/
│   ├── api/src/
│   │   ├── app.ts, server.ts, worker.ts, worker-lib.ts, env.ts
│   │   ├── db/ { bootstrap.ts, bootstrap-data.ts, seed.ts, seed-data.ts, migrate.ts, migrations/001…009 }
│   │   ├── lib/ { auth, audit, availability, allocations, channel-pools, ota-channels, partner-api, bookingcom-import, bookingcom-email,
│   │   │          bookingcom-email-import, smtp, imap, metrics, rate-limit-store, ops-monitor, crypto, errors,
│   │   │          folio, http, notify, pricing, time, webhooks }
│   │   ├── modules/ { allocations, audit, auth, automation, channels, finance, frontdesk, guests, housekeeping,
│   │   │             imports, integrations, inventory, maintenance, notifications, overview, public, rates,
│   │   │             reports, reservations, search, settings, users, webhooks }
│   │   └── test/ { 13 Vitest suites + helpers.ts }
│   ├── website/                      # React 19 + Vite 8 SPA — FR/EN/AR, 13 routes, owned SVG illustrations
│   └── dashboard/                    # React 19 + Vite 8 SPA — Lunja OS: 18 page components incl. Allocation; guide/ (tutorial + offline assistant, EN/FR/AR/ES)
└── data/                             # git-ignored runtime: outbox/, inbox/, uploads/
```

**Scripts:** `pnpm dev` · `pnpm build` · `pnpm typecheck` · `pnpm test` · `pnpm test:e2e` · `pnpm verify` ·
`pnpm db:setup` · `pnpm db:migrate` · `pnpm db:bootstrap` · `pnpm db:reset` · `pnpm db:seed:demo` · `pnpm backup` ·
`pnpm restore <file>`.

**Environment additions (phase 11):** optional Partner API credentials — `{BOOKING_COM|EXPEDIA|AIRBNB|AGODA|ACCOR|YANOLJA_EZEE}_API_CLIENT_ID`, `…_API_CLIENT_SECRET`, `…_API_TOKEN_URL`, `…_API_BASE_URL`; `ACCOR_HOTEL_ID`, `YANOLJA_EZEE_HOTEL_ID` (bootstrap defaults C477 / 46558).

**Environment additions (phase 10):** `SMTP_ALLOW_PLAINTEXT`, `ALERT_EMAIL`, `IMAP_URL`, `IMAP_MAILBOX`,
`IMAP_POLL_SECONDS`, `IMAP_MAX_PER_POLL`, `LOGIN_URL`, `COOKIE_DOMAIN`, `METRICS_TOKEN`, `RATE_LIMIT_MAX`,
`RATE_LIMIT_WINDOW`, `RATE_LIMIT_STORE`, build vars `VITE_LOGIN_URL` / `VITE_DASHBOARD_URL`.

**Environment additions over time:** `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `WEBHOOK_DELIVERY_TIMEOUT_MS`,
`AUTOMATION_TOKEN`, `WEBHOOK_RETENTION_DAYS`, `WEBHOOK_ALLOW_PRIVATE_NETWORKS`, `TRUST_PROXY`, `E2E_DATABASE_URL`,
bootstrap variables (`ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `ORG_NAME`, `PROPERTY_*`, `CHECK_IN_TIME`,
`CHECK_OUT_TIME`, `VAT_RATE_PERCENT`, `TOURIST_TAX_MINOR`, `DEPOSIT_PERCENT`, `INVOICE_SERIES`).
