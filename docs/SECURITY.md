# Security & Privacy

Bar: **OWASP ASVS 5.0 Level 2** for a staff-only operations dashboard and a public booking engine holding guest PII (no card data). This document lists what is implemented, how it is verified, and what remains for production.

## 1. Threat model (short)

| Asset | Threat | Control |
|---|---|---|
| Guest PII (names, contacts, stay history, masked ID metadata) | Account takeover, over-broad staff access, IDOR | RBAC on every route, PII masking, per-property scoping, no raw ID documents, audit log, MFA, lockout, session revocation |
| Inventory & money | Double booking, price tampering, duplicate submits | Server-side pricing, advisory-lock transactions, GiST exclusion constraint, idempotency keys, holds with expiry |
| Staff accounts | Credential stuffing, shared logins, stolen cookies | scrypt hashes, per-account lockout (5 → 15 min), per-IP rate limits, HttpOnly SameSite cookies, 12 h sliding / 7 d absolute sessions, revocation on disable/password change |
| Public forms | Spam, enumeration, abuse | Rate limits, generic lookup errors, Zod validation, body limit 1 MB, output escaping by React |
| Distribution | Fake connectivity, scraped OTA data, SSRF | No outbound OTA calls, mock-only connector, iCal export only (no URL fetching) |
| Outbound webhooks (n8n) | Forged events, SSRF via endpoint URLs/redirects, PII leakage, lost events | Only `channels:write` roles (GM, integration admin) configure endpoints; `http(s)` URL validation; redirects not followed; 8 s timeout; HMAC-SHA256 signature + shared token header; secret shown once and masked afterwards; events queued in the DB transaction (outbox) and retried; payloads with guest PII go only to admin-configured trusted automation |
| Operations | Secret leakage, backup loss | `.env` git-ignored, redacted logs, no secrets in audit diffs, checksummed backups |

## 2. Implemented controls

### Authentication
- Passwords hashed with **scrypt** (N=32768, r=8, p=1, 64-byte key, 16-byte random salt), constant-time comparison (`apps/api/src/lib/crypto.ts`).
- Session tokens: 32 random bytes (base64url); only SHA-256 hashes stored in `sessions`. Cookie `lunja_session`: `HttpOnly`, `SameSite=Lax`, `path=/`, `Secure` when `NODE_ENV=production`, `Max-Age` = session TTL.
- Sliding expiry (12 h, refreshed at most once per minute) capped by absolute lifetime (7 d from session creation). Logout revokes the session; `logout-all` revokes every session; password change and account disable revoke all sessions.
- Failed logins: per-account counter → lock 15 min after 5 failures; generic `INVALID_CREDENTIALS`; unknown-email attempts still run a scrypt verification to reduce timing leaks. Login route limited to 30 requests / 15 min per IP.
- **TOTP MFA** (RFC 6238, SHA-1, 6 digits, 30 s, ±1 step window) with enrol / confirm / disable (password re-check, blocked for roles in `MFA_ENFORCED_ROLES`) and a 5-minute, attempt-limited challenge ticket between password and session.
- **No default production credentials.** The bootstrap creates a single administrator from `ADMIN_EMAIL` (password from `ADMIN_PASSWORD`, or a random 16-character password printed once). There are no shared or well-known logins; staff accounts are created individually in Settings → Users with least privilege. The synthetic demo dataset (which includes documented local-only accounts) is opt-in (`pnpm db:seed:demo`), refused when `NODE_ENV=production`, and E2E runs against its own database.

### Authorization
- Permission matrix in `packages/contracts/src/constants.ts`: **10 roles × 28 permissions**, computed from all assigned roles. Enforced server-side in Fastify `preHandler` (`requireAuth`, `requirePermission('…')`); the dashboard only hides UI.
- Every staff query filters by `property_id` taken from the session (`sessionOf(request).property.id`) — never from client input. Cross-property / unknown IDs return 404.
- PII decorator: roles without `guests:pii` (e.g. housekeeper, maintenance, auditor, housekeeping supervisor, finance, owner) receive `email: null`, `phone: null` plus `emailMasked` / `phoneMasked`. Verified by tests.
- Sensitive exports (guest declarations, reports) and all mutations write `audit_events` in the same transaction.

### CSRF, CORS, headers
- Cookie-authenticated unsafe requests must carry an `Origin` (or `Referer`) in the allow-list (`APP_URL`, `DASHBOARD_URL`, plus localhost/127.0.0.1 variants); otherwise `403 CSRF_ORIGIN`. Combined with `SameSite=Lax` and JSON-only bodies.
- CORS: explicit origin allow-list with credentials; only the configured website/dashboard origins.
- Helmet: `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'` on API responses, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: cross-origin` (for `/media` images), COEP off.
- No server-side rendering or templating → no XSS surface in the API; the SPAs are React (auto-escaped).

### Input & data integrity
- Zod validation for every body (`parse()` → 422 with field issues). Query params parsed explicitly. `bodyLimit` 1 MB. UUIDs validated before hitting SQL; all SQL is parameterised.
- Fastify `trustProxy: false` locally; enable and configure only behind a trusted reverse proxy in production.
- Public booking endpoints are rate-limited globally (1200 req/min per IP in production mode) and protected by double-submit idempotency, server-side revalidation and hold expiry.
- Public booking lookup returns one generic 404 for unknown reference or email (no enumeration).
- CSV exports neutralise formula injection (`=`, `+`, `-`, `@` prefixed with `'`) and set `Content-Disposition: attachment`.
- Error envelopes never include stack traces; logs go through pino with redaction of `cookie`, `authorization`, `set-cookie`, password/token fields.

### Payments & guest data minimisation
- **No PAN, CVV, track data or card credentials** are modelled, accepted or stored anywhere. Payment methods are recorded references (`cash`, `bank_transfer`, `card_terminal` reference string, `payment_link`, `ota_collect`, `other`). Card gateway disabled (`PAYMENTS_CARD_ENABLED=false`).
- Identity documents: only `document_type`, `document_number_masked` (last 4), nationality and expiry are stored; raw document numbers sent to `PATCH /guests/:id` are masked before storage and never logged or audited.
- Marketing consent is a separate explicit flag, never inferred from a booking.
- Retention tooling: reservation expiry, hold expiry, guest-declaration export timestamping; production should add scheduled pruning (guest declarations 12 months, stale audit per policy).

### Inventory & money integrity
- Per-unit-type `pg_advisory_xact_lock` inside transactions for hold, confirm, manual create, modify, cancel, no-show, check-in, check-out, assign, block, mock inbound.
- `reservation_items_unit_no_overlap` GiST exclusion constraint prevents overlapping active stays on the same physical unit; violations map to `409 UNIT_CONFLICT`.
- Holds stop counting at `expires_at` even if the worker is down.
- Price snapshot on reservation and folio lines from the snapshot; rate changes cannot rewrite confirmed totals.
- Overpayment and over-refund rejected (`409 OVERPAYMENT`); negative adjustments that would make total < 0 rejected.

### Channel allocation (Operating Model B)
- **Authorisation**: `allocations:read` (board/suggestions/transfers/settings), `allocations:write` (plan, policy, propose), `allocations:approve` (approve/reject). Owner has read+approve, reservations manager read/write/approve, integration admin read/write, auditor read, housekeeping/front desk/maintenance none. Transfers above `largeTransferThreshold` require a General Manager or Owner role server-side.
- **Integrity**: all pool mutations (plan, propose, approve) take the per-category inventory advisory lock; approval re-computes free units under lock and refuses stale data (`ALLOCATION_STALE`) — never a partial update (source decrement guarded by `allocated >= qty`, destination upsert in the same transaction). Transfers can never touch booked, held or blocked units (free excludes consumption) and respect the direct safety stock.
- **Abuse / error safety**: kill switch (`transfersEnabled=false`) blocks every propose/approve; disconnected channels are excluded from transfers and as suggestion donors; pool levels are derived, never trusted from the client; every plan change, proposal, approval, rejection and policy change is audited with actor/diff (`allocation.plan_set|plan_disabled|transfer_proposed|transfer_approved|transfer_rejected|settings_updated`).
- **Visibility**: board/pools are property-scoped; no guest PII is included in allocation endpoints; notifications only carry unit-type codes, dates, pool names and counts.

### Inbound email tracking (OTA notifications — six channels)
- **No network or code execution while parsing**: the email parser runs entirely in-process on the submitted text (no link fetching, no attachment opening, no macro/HTML scripts executed; HTML is reduced to text). HTTP body limit 2 MB per email route, `raw` ≤ 400 000 characters (`VALIDATION_ERROR` otherwise).
- **Dedupe & integrity**: `email_imports` has a partial unique index on `(property_id, message_id)`; header-less pastes hash the subject+text into the Message-ID. Bookings stay idempotent by `(channel booking_com, external_ref)`; cancellations run in one transaction under the inventory lock and cannot double-apply. `email_imports` is written for every handled message (status, import status, reservation, message).
- **Authorisation**: staff endpoints require `reservations:write` (preview/commit) and `reservations:read` (log); the automation endpoint `/api/v1/automation/inbox/bookingcom` accepts only `Authorization: Bearer <AUTOMATION_TOKEN>` (timing-safe, no cookies/CSRF) and is rate limited (600/min). Automated imports are attributed to `system`/`automation@lunja.local` (`actor_type='system'`, `created_by = NULL`), never to a staff user.
- **Inbox folder**: `data/inbox` is outside the `/media` static root and git-ignored; the worker only reads `.eml`/`.txt` files, moves them to `processed`/`failed`/`ignored` with a result sidecar and ignores non-Booking.com mail.
- **Data**: parsed email fields (guest name, contact details if present, dates, amounts) are stored in `email_imports.parsed` with the same sensitivity as a reservation; access follows staff permissions and the table is included in backups/restore.

### Enterprise operations (email, IMAP, rate limits, metrics, subdomains)
- **Outbound SMTP**: TLS required for non-loopback relays (implicit TLS or STARTTLS); plain SMTP only for loopback unless `SMTP_ALLOW_PLAINTEXT=true`; credentials live in `SMTP_URL` in `.env` (not logged); retries bounded (5 attempts, backoff), permanent failures surface through notifications + `ALERT_EMAIL`.
- **Inbound IMAP**: read-only scope — the worker only runs `SEARCH UNSEEN FROM "booking.com" / "expedia.com"` and fetches those messages (`BODY.PEEK[]`), marks handled messages `\Seen`, never deletes or moves mail and ignores everything else; `imaps://` TLS in production; imported messages pass through the same validation/dedupe as other email sources.
- **Rate limiting**: global + per-route limits include `x-ratelimit-*` / `retry-after`; safe key generator for aborted requests; `RATE_LIMIT_STORE=postgres` stores only `(key, count, expires_at)` (IP / hashed keys, no PII), pruned hourly; auth lockout and per-route auth limits remain in place.
- **Metrics/health**: `/metrics` exposes only operational counters (no guest data); protect with `METRICS_TOKEN` and/or localhost-only scraping. `/healthz` exposes DB/worker status only.
- **Login subdomain**: the session cookie uses `HttpOnly; SameSite=Lax; Secure` in production and optional `Domain=COOKIE_DOMAIN` (parent domain); CORS/CSRF allow-list includes `LOGIN_URL` only; post-login `returnTo` is validated against an allow-list (no open redirect); MFA unchanged on the portal.
- **Dashboard guide & assistant (client-side only)**: the Tutorial and the “Ask Lunja” assistant live entirely in the dashboard bundle (`apps/dashboard/src/guide/`). The assistant answers from a static built-in manual — it makes **no API or network calls**, reads no session/property/guest data and cannot modify anything; the UI states “no access to your data”. “Show me” only performs in-app navigation and a visual highlight. `localStorage` stores the chosen guide language and tutorial-dismissed flag only (no personal data). Supported languages: EN / FR / AR (RTL) / ES.
- **CI/CD**: workflow templates are inactive under `ci/`; the CD template uses repository secrets + protected environment and runs the same `scripts/deploy.sh` a human would.
- **OTA account safety**: the platform never automates an OTA extranet, never stores OTA passwords and never scrapes OTA sites. Manual report uploads and own-mailbox email capture work for all six channels (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee). Import endpoints carry tighter per-route rate limits (CSV preview 60/min, commit 30/min, email preview 120/min, commit 60/min, log 240/min). Limits, terms quotes and ban-risk checklist: `docs/OTA_LIMITS_AND_BAN_RISK.md`.
- **Optional Partner API mode (partner-gated)**: off by default; every OTA sync returns `409 CONNECTOR_NOT_APPROVED` until an operator with `channels:write` enables *Partner API* on the channel. Enabling requires the partner credentials to exist in the API server environment — otherwise `422 PARTNER_CREDENTIALS_MISSING` lists the missing variables. Credentials are read from `process.env` at request time: never stored in the database, never returned by `/channels` (only ✓/✕ per env var name), never written to audit rows or logs. The connection check performs the documented OAuth-style token exchange only, discards the access token (it is never persisted or logged), and records the outcome in `sync_jobs` / `settings.apiPartner.lastCheck` / audit. Disabling returns the channel to manual mode. No extranet scraping or unofficial API exists anywhere in the codebase.

### Automation & channel imports
- Automation endpoints (`/api/v1/automation/*`) accept **only** `Authorization: Bearer <AUTOMATION_TOKEN>`; comparison is timing-safe, cookies and staff sessions are ignored, and the token is never logged. Rotate `AUTOMATION_TOKEN` in `.env` and in the n8n HTTP Request header together.
- The daily briefing exposes operational counts and guest names for arrivals/departures to machines holding the token — treat the token like a service credential (no browser/dashboard exposure).
- Booking.com importer: file text is parsed server-side (no macro/HTML execution, 2 MB cap), amounts/dates are validated, all writes run in per-row transactions with inventory locks, the actor is recorded in audit + snapshot, and RBAC requires `reservations:write`. No Booking.com credentials are stored in the repository, `.env`, logs or the database; staff export the CSV manually from the Extranet (no scraping, no extranet automation).
- Overbooking tolerance is deliberate (an incoming OTA booking is never rejected) and is always paired with a critical notification + audit + duplicate-safe `external_ref`.

### Outbound webhooks (n8n)
- **Signing secret never transmitted:** `X-Lunja-Signature` is `HMAC-SHA256(secret, "${timestamp}.${rawBody}")`, and `X-Lunja-Token` is a one-way derived verification token `HMAC-SHA256(secret, "lunja.webhook.token.v1")`. Capturing a delivery (n8n logs, proxies) does not reveal the signing secret. One random `whsec_` secret (24 random bytes) per endpoint; returned once at creation, masked everywhere else; never logged.
- **SSRF guard** (`checkWebhookTarget`): scheme allow-list (non-loopback receivers require `https://`), no URL credentials, metadata/instance hostnames, link-local (`169.254.0.0/16`, `fe80::/10`, IPv4-mapped forms), unspecified and CGNAT ranges always blocked; loopback/RFC1918/ULA blocked when `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`; hostname resolved and every address checked at endpoint create/update (`400 WEBHOOK_URL_BLOCKED`) **and** re-checked before each delivery (unsafe → permanent failure, no request, no retries). Redirects are never followed (`redirect: 'manual'`).
- **Resource safety:** delivery timeout 8 s, receiver response bodies are cancelled rather than buffered, payload cap via API body limits; claim uses `FOR UPDATE SKIP LOCKED` + lease (safe with several workers).
- **Replay / duplication:** every retry carries a fresh timestamp and signature; envelope `id` = `X-Lunja-Event-Id` is stable across retries and documented as the idempotency key; consumers should enforce a ±5 min timestamp window and deduplicate on the event ID (at-least-once delivery).
- **Retention:** finished deliveries are pruned daily after `WEBHOOK_RETENTION_DAYS` (default 90); pending deliveries are never pruned; permanent failures notify integration admins + audit `webhook.delivery_failed`.
- **Residual risk (documented):** DNS rebinding between validation and connect is not fully eliminated by `fetch` (mitigate with an egress proxy/network isolation, `deploy/README.md`); the n8n workflow checks the derived token rather than the HMAC signature (the HMAC + verification snippet is provided in `API_CONTRACT.md` §19b for receivers that can read the raw body).

### Operations
- **Production start guard:** with `NODE_ENV=production`, API and worker refuse to start while `SESSION_SECRET`, `AUTOMATION_TOKEN`, `N8N_WEBHOOK_SECRET` or the database password use development defaults (`productionConfigIssues`, tested).
- **Rate limiting:** global 1200 req/min per IP plus per-route limits on public writes (holds 30/10 min, bookings 20/10 min, lookup 20/15 min, cancel 20/10 min, contact 5/h, quote 60/min, iCal 60/min) and automation endpoints; login/MFA 30/15 min + per-account lockout. Behind a reverse proxy set `TRUST_PROXY=loopback` (default `false` so `X-Forwarded-For` cannot be spoofed).
- **Deployment hardening:** `deploy/` ships a Caddyfile (TLS/HSTS, security headers, dashboard `noindex`, body size cap) and systemd units (unprivileged user, `ProtectSystem=strict`, `NoNewPrivileges`, graceful stop). `.env` is git-ignored and mode `600`. `pnpm audit` reports no known vulnerabilities.
- Secrets live only in `.env` (git-ignored) / process environment. `.env.example` has dummy values. No secrets in front-end bundles.
- Backups: gzip SQL dump + SHA-256; restore verifies checksum; drill documented in `OPERATIONS.md`.
- Health endpoints: `/healthz`, `/readyz` (DB ping), `/metrics` (no sensitive data).
- Dependencies pinned to minimum-safe versions from the research snapshot (Fastify 5.12.10, Zod 4.6.7, React 19.3.1, Vite 8.4, Vitest 5.1, Playwright 1.66, pg 8.23). No Next.js server, no Redis, no MinIO. Run `pnpm audit` before each release.

## 3. Verification performed

| Check | Where |
|---|---|
| Two concurrent requests for the last unit → one 201, one 409 SOLD_OUT | `apps/api/test/booking.test.ts` |
| Idempotent replay (holds & bookings), hold expiry, cancellation release | `apps/api/test/booking.test.ts` |
| CSRF origin enforcement (`403 CSRF_ORIGIN`) | `apps/api/test/booking.test.ts` |
| RBAC (housekeeper 403 on writes) & PII masking | `apps/api/test/booking.test.ts`, `operations.test.ts` |
| Account lockout (5th failure → 423), logout-all revocation, password change revokes other sessions, TOTP enrol/challenge/verify/disable, no secret leakage in users API | `apps/api/test/auth_hardening.test.ts` (6 tests) |
| CORS preflight allow-list (website origin allowed, foreign origin refused) | `apps/api/test/auth_hardening.test.ts` |
| Overpayment rejection, invoice numbering, cash-shift variance | `apps/api/test/finance_reports.test.ts` |
| Non-mock channel sync refused `CONNECTOR_NOT_APPROVED` | `apps/api/test/operations.test.ts` |
| iCal export contains no guest names | `apps/api/test/operations.test.ts` |
| Webhooks: RBAC (housekeeper 403), secret masked after creation, HMAC signature verifies on a real HTTP receiver, derived `X-Lunja-Token` (never the raw secret), subscribed-only delivery, retry/backoff, permanent failure notification + audit, paused endpoint silent, unreachable receiver recorded, SSRF guard at create/patch/delivery, rejected delivery bodies not buffered, daily pruning + retention limits | `apps/api/test/webhooks.test.ts` (8 tests) |
| Channel allocation (Model B): plan + pool caps + shared-mode switch, capacity incl. blocks, direct-family pooling, importer/mock interaction, safety-stock-aware transfer proposals, approval edits, stale refusal, kill switch, disconnected channels, RBAC & big-transfer rule, threshold levels, suggestions, hourly monitor dedupe | `apps/api/test/allocations.test.ts` (8 tests) + dashboard E2E |
| Booking.com email tracking: MIME parser (multipart, base64, quoted-printable, RFC 2047, HTML-only, French month dates, cancellation detection, unknown email), preview/import API, idempotency by Message-ID and booking number, cancellation flow (inventory released, webhook `reservation.cancelled`, notification, audit, system actor), overbooking tolerance, RBAC/validation, automation endpoint auth, watched inbox folder (processed/ignored/sidecars), email log endpoint | `apps/api/test/bookingcom_email.test.ts` (9 tests) + dashboard E2E (confirmation email imported, cancellation email cancels) |
| Enterprise ops: SMTP AUTH PLAIN + multipart delivery via fake SMTP server, retry/backoff/permanent failure + ops alert, `.eml` fallback; Expedia CSV/email parity and channel isolation; IMAP UNSEEN-from capture with `\Seen` marking via fake IMAP server; heartbeat/metrics/health; ops monitor de-dup + counter pruning; Postgres rate-limit store namespacing | `apps/api/test/production_ops.test.ts` (9 tests) + Expedia E2E |
| Hardening: webhook target SSRF matrix (metadata, link-local v4/v6, IPv4-mapped, unspecified, CGNAT, credentials, schemes, strict-private mode), derived-token properties, production config guard | `apps/api/test/hardening.test.ts` (6 tests) |
| Booking.com CSV importer: parser (delimiters, quotes, dates, money), alias/override mapping, preview issues, commit totals/commission/folios/guests/audit/webhooks, idempotent re-import, cancellation sync releasing inventory, overbooking flag + critical notification, RBAC + validation | `apps/api/test/bookingcom_import.test.ts` (6 tests) + dashboard E2E |
| Automation API: bearer-only auth (staff cookie and wrong tokens → 401), ping, empty briefing + date validation, live counts/alerts, per-night overbooking detection with the importer | `apps/api/test/automation.test.ts` (5 tests) |
| Secret redaction & headers | manual: `curl -sI http://localhost:4000/healthz` |
| Backup/restore drill | `pnpm backup` → `pnpm restore` (see `OPERATIONS.md`) |
| Production bootstrap & fresh database | `pnpm db:reset` → 1 administrator, 284 units, 4 rate plans, 8,220 rate-calendar rows, 9 channels (no mock OTA), 5 listings, 0 guests/reservations/payments; admin login + overview on the running stack; public availability live (40/32/32/110/70); production start guard verified |
| Login page | Demo credentials box removed; no shared logins; password field with show/hide; MFA step; verified desktop + mobile (390×844) |

## 4. Known gaps / production hardening backlog

- No external penetration test, WAF, or SIEM shipping yet (required before real guest data).
- `MFA_ENFORCED_ROLES` is empty by default; set the privileged role codes and enforce operationally in production.
- Rate-limit store is in-memory (single API instance). For multiple instances use a shared store or sticky single instance.
- No account recovery / email verification flow (accounts are provisioned by the GM).
- No content-security-policy on the Vite dev servers (they are dev tools); production static hosts should serve the SPAs with a strict CSP (`default-src 'self'; img-src 'self' data:; connect-src 'self' https://api.<domain>`), HSTS and `frame-ancestors 'none'`.
- File uploads are not exposed; `/media` serves only files placed in `data/uploads` by operators.
- Dependency scanning is manual (`pnpm audit`); add Dependabot/Renovate and a patch SLA (Next.js-style incidents in the research notes show the risk is real).
- Log retention, backup encryption and off-site copy must be configured on the server (`OPERATIONS.md` §8).
- CNDP formalities and controller/processor agreements are prerequisites outside this codebase (`COMPLIANCE.md`).
