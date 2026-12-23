# Secure production architecture for the hotel operations dashboard (checked 22 December 2026)

Evidence labels: **[P]** = read directly from the primary source (registry, advisory, official doc). **[S]** = secondary press or a search summary only.
Versions move weekly; re-check on build day.

## 1. Stack versions, licences, security status

### Takeaway
Most of the prior spec really is open source, but four items need correcting: MinIO is abandoned, self-hosted Sentry is source-available (FSL), Redis 8 is tri-licensed, and Grafana is AGPL. Next.js had five critical RCE advisories between 25 Aug and 14 Oct 2026 and React Server Components had another, so a stack without React Server Components has a much smaller attack surface for a staff-only dashboard.

### Cited Findings

| Component | Latest stable (date) | Licence | Status and minimum safe version | Source |
|---|---|---|---|---|
| Next.js | 16.5.3 (17 Dec 2026); 15.x line 15.5.31 (15 Dec) | MIT | Minimum **16.5.2 / 15.5.31**. v15 support ends 31 Jan 2027; v14 and older are EOL | [npm](https://registry.npmjs.org/next), [release 16.5.2](https://github.com/vercel/next.js/releases/tag/v16.5.2), [endoflife.date](https://endoflife.date/nextjs) [P; EOL dates from endoflife.date] |
| React | 19.3.1 (14 Oct 2026) | MIT | With server components, minimum 19.3.1 / 19.2.9 / 19.1.10 / 19.0.9 | [npm](https://registry.npmjs.org/react), [GHSA-xqc2-xf4c-x3h3](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3) [P] |
| Node.js | 26.15.1 (LTS since 28 Oct 2026); 24.24.0 | see repo | v24 supported to 30 Apr 2028, v26 to 30 Apr 2029, v22 to 30 Apr 2027 | [endoflife.date](https://endoflife.date/nodejs) |
| PostgreSQL | 19.0 (19 Nov 2026); 18.7; 17.12 | PostgreSQL Licence | v14 went EOL 12 Nov 2026; v18 supported to 14 Nov 2030 | [versioning](https://www.postgresql.org/support/versioning/), [licence](https://www.postgresql.org/about/licence/) [P] |
| Fastify | 5.12.10 (15 Dec 2026) | MIT | Minimum **5.12.2**: four high advisories (validation and auth bypass) published 30 Sep 2026 | [npm](https://registry.npmjs.org/fastify), [GHSA-p68q-wchp-6fh7](https://github.com/advisories/GHSA-p68q-wchp-6fh7) [P] |
| NestJS | 12.7.5 (22 Dec 2026) | MIT | No high/critical advisory returned for @nestjs/core | [npm](https://registry.npmjs.org/@nestjs/core) [P] |
| Prisma | npm `latest` tag is **8.0.0-rc.45, a release candidate**; last stable 7.10.1 (15 Oct 2026) | Apache-2.0 | Pin 7.10.1; a plain `npm install prisma` currently installs an RC | [npm](https://registry.npmjs.org/prisma) [P] |
| Drizzle ORM | 0.45.4 (8 Oct 2026); 1.0 still beta | Apache-2.0 | Minimum **0.45.2** (SQL injection, CVE-2026-39356) | [npm](https://registry.npmjs.org/drizzle-orm), [GHSA-gpj5-g38j-94v9](https://github.com/advisories/GHSA-gpj5-g38j-94v9) [P] |
| Better Auth | 1.7.31 (18 Dec 2026) | MIT | Minimum **1.7.7** (critical CVE-2026-114607: sign in as another user) | [npm](https://registry.npmjs.org/better-auth), [GHSA-965c-763c-88jm](https://github.com/advisories/GHSA-965c-763c-88jm) [P] |
| BullMQ | 6.9.0 (19 Dec 2026) | MIT | Now also has a Postgres backend; v6.7.x notes still contain Postgres bug fixes | [npm](https://registry.npmjs.org/bullmq), [releases](https://github.com/taskforcesh/bullmq/releases) [P] |
| pg-boss (alternative) | 12.43.0 (17 Dec 2026) | MIT | Queue inside PostgreSQL; can create jobs in an existing DB transaction | [npm](https://registry.npmjs.org/pg-boss), [README](https://github.com/timgit/pg-boss) [P] |
| Redis | 8.12.2 (8 Dec 2026) | **Choice of RSALv2, SSPLv1 or AGPLv3** from v8 | Only the AGPLv3 option is OSI open source; 7.2 and older are BSD | [LICENSE](https://github.com/redis/redis/blob/unstable/LICENSE.txt) [P] |
| Valkey | 9.2.2 (Dec 2026) | BSD-3-Clause | Maintained; the straightforward open-source choice | [repo](https://github.com/valkey-io/valkey) [P] |
| MinIO | Last release 15 Oct 2025 | AGPL-3.0 | **Repository archived; README says "THIS REPOSITORY IS NO LONGER MAINTAINED"**; community edition is source-only. Vendor points to AIStor Free (proprietary free licence) or AIStor Enterprise | [README](https://github.com/minio/minio) [P] |
| Sentry self-hosted | 26.12.1 (18 Dec 2026) | **FSL-1.1-Apache-2.0: source-available, not open source** | Recommends 32 GB RAM (works with 16 GB + 16 GB swap) | [LICENSE](https://github.com/getsentry/self-hosted/blob/master/LICENSE.md), [requirements](https://develop.sentry.dev/self-hosted/) [P] |
| GlitchTip | 7.0.2 (20 Dec 2026) | MIT | Recommended 512 MB RAM; needs PostgreSQL 14+, Valkey optional | [install](https://glitchtip.com/documentation/install), [repo](https://gitlab.com/glitchtip/glitchtip-backend) [P] |
| Prometheus | 3.17.0 (11 Dec 2026) | Apache-2.0 | Maintained | [repo](https://github.com/prometheus/prometheus) [P] |
| Grafana | 13.4.0 (8 Dec 2026) | **AGPL-3.0-only** (some directories Apache-2.0) | Open source, but copyleft | [LICENSING](https://github.com/grafana/grafana/blob/main/LICENSING.md) [P] |
| Caddy | 2.11.9 (5 Nov 2026) | Apache-2.0 | Minimum 2.11.8 (high advisory, host-based root escape, 4 Nov 2026) | [advisories](https://github.com/caddyserver/caddy/security/advisories) [P] |
| Nginx | mainline 1.31.11 (9 Dec 2026); 1.30.9 on the 1.30 branch | BSD-2-Clause | Maintained | [repo](https://github.com/nginx/nginx), [endoflife.date](https://endoflife.date/nginx) |
| Vitest | 5.1.2 (25 Nov 2026) | MIT | Maintained | [npm](https://registry.npmjs.org/vitest) [P] |
| Playwright | 1.66.1 (17 Dec 2026) | Apache-2.0 | Maintained | [npm](https://registry.npmjs.org/@playwright/test) [P] |
| Zod | 4.6.7 (12 Oct 2026) | MIT | Minimum **4.6.6** (high, memory exhaustion) | [npm](https://registry.npmjs.org/zod), [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) [P] |

Critical advisories worth naming:
- React RSC RCE, Dec 2025, CVE-2025-55182: fixed in 19.0.1 / 19.1.2 / 19.2.1 — [GHSA-fv66-9v8q-g76r](https://github.com/advisories/GHSA-fv66-9v8q-g76r) [P]
- React RSC RCE, Nov 2026, CVE-2026-126187. The advisory calls exploitable cases "extremely rare". Apps whose React code does not use a server are not affected — [GHSA-xqc2-xf4c-x3h3](https://github.com/advisories/GHSA-xqc2-xf4c-x3h3) [P]
- Next.js RCE through image optimisation of AVIF files, fixed 16.3.3 / 15.5.24 — [GHSA-2xp9-vwfh-vxw4](https://github.com/advisories/GHSA-2xp9-vwfh-vxw4) [P]
- Next.js RCE on Windows-hosted servers, CVE-2026-75604, fixed 16.3.3 / 15.5.24 — [GHSA-p293-qw3h-jr36](https://github.com/advisories/GHSA-p293-qw3h-jr36) [P]
- Next.js RCE in next/og ImageResponse, fixed 16.3.6 — [GHSA-vcvr-r3jv-pc5j](https://github.com/advisories/GHSA-vcvr-r3jv-pc5j) [P]
- Next.js RCE in `use cache` functions returning typed arrays, fixed 16.4.1 — [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr) [P]
- Next.js RCE through SVG image optimisation on glibc Linux, fixed 16.4.1 / 15.5.28 — [GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw) [P]
- Next.js 16.5.2 / 15.5.31 (15 Dec 2026) fix five further high advisories, plus a middleware authorisation bypass rated medium — [release](https://github.com/vercel/next.js/releases/tag/v16.5.2), [advisories](https://github.com/vercel/next.js/security/advisories) [P]
- Better Auth: passkey sign-in is **not** gated by the two-factor plugin, and WebAuthn user verification is enforced only if `userVerification` is set to `"required"` — [two-factor source](https://github.com/better-auth/better-auth/blob/main/packages/better-auth/src/plugins/two-factor/index.ts), [passkey source](https://github.com/better-auth/better-auth/blob/main/packages/passkey/src/routes.ts) [via Context7]

### Inferences
- Smallest stack that is still secure: React single-page app (static files) + one Fastify API/worker codebase in TypeScript + PostgreSQL 18 + pg-boss + Better Auth + Zod + Drizzle, behind Caddy, with GlitchTip or a hosted error tracker and an external uptime check. Drop NestJS, Redis/Valkey, BullMQ, MinIO, Prometheus/Grafana and self-hosted Sentry at launch.
- Next.js is a defensible choice only with a named person who patches within days. If used: turn off image optimisation, enforce authorisation in the data layer and never only in middleware.
- PostgreSQL 18.7 is the cautious pick: 19.0 is about five weeks old and has had no minor release yet.
- With pg-boss, the booking write and the outgoing job commit in one transaction, which gives the outbox pattern without an extra service.
- File storage: use the hosting provider's object storage, not MinIO.
- AGPL (Grafana, Redis option) is not a cost problem for unmodified internal use, but "free/open source" in the spec needs the caveat. This is not legal advice.

### Gaps
- MinIO's removal of admin features from the community web console was not verified here; archiving makes it moot.
- Advisory lists came from GitHub's database, filtered to high/critical, first page only. "None returned" is not proof of none. Valkey advisories could not be retrieved.
- Vite (the likely SPA build tool) was not checked.

## 2. PostgreSQL: overbooking prevention and row-level security

### Takeaway
Use an exclusion constraint per **physical unit** with a `daterange`. It guards internal unit assignment only. It cannot stop two OTAs selling the last room; the channel manager's availability sync does that.

### Cited Findings
- The PostgreSQL docs show this exact pattern: `EXCLUDE USING GIST (room WITH =, during WITH &&)` with `btree_gist` — [range types](https://www.postgresql.org/docs/current/rangetypes.html) [P]
- `WITHOUT OVERLAPS` for PRIMARY KEY/UNIQUE, and `PERIOD` for foreign keys, arrived in **PostgreSQL 18** — [18.0 release notes](https://www.postgresql.org/docs/release/18.0/) [P]
- `UNIQUE (id, valid_at WITHOUT OVERLAPS)` behaves like the equivalent EXCLUDE constraint and also rejects empty ranges; `btree_gist` is the expected companion — [CREATE TABLE](https://www.postgresql.org/docs/current/sql-createtable.html) [P]
- RLS is default-deny when enabled with no policy. Superusers, BYPASSRLS roles and normally the **table owner** bypass it unless `FORCE ROW LEVEL SECURITY` is set. Uniqueness and foreign-key checks always bypass RLS — [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) [P]

### Inferences
- Prefer EXCLUDE over WITHOUT OVERLAPS here, because EXCLUDE accepts a `WHERE` predicate, so cancelled bookings can be left out:
  `EXCLUDE USING gist (unit_id WITH =, stay WITH &&) WHERE (status <> 'cancelled')`
- Store stays as `[check-in, check-out)` so same-day turnover is not a conflict.
- Never reject an incoming OTA booking because of this constraint: the guest already holds a reservation. Save it unassigned and raise an alert. Apply the constraint to the unit-assignment table, not to the raw reservation table.
- OTA bookings usually arrive per room type, so availability by type also needs a count against capacity, done in a transaction with a row lock.
- For one property, RLS is defence in depth. Role checks in the API come first; run the app as a non-owner role.

### Gaps
- Exact room types and quantities must come from the hotel; the 100-284 unit range is unresolved.

## 3. Security standards

### Takeaway
Target OWASP ASVS 5.0.0 Level 2 and keep card data out of the dashboard entirely. With a redirect or emailed payment link, the hotel's e-commerce channel can aim for SAQ A without the script-protection criterion.

### Cited Findings
- ASVS current stable is **5.0.0** (30 May 2025). It says "Most applications should be striving to achieve" Level 2, which covers about 70% of requirements — [release](https://github.com/OWASP/ASVS/releases/tag/v5.0.0_release), [levels](https://github.com/OWASP/ASVS/blob/v5.0.0_release/5.0/en/0x03-What-is-the-ASVS.md) [P]
- ASVS 6.3.3 (Level 2) requires multi-factor authentication, or a combination of single factors, for access — [V6](https://github.com/OWASP/ASVS/blob/v5.0.0_release/5.0/en/0x15-V6-Authentication.md) [P]
- OWASP Top 10 current edition is **2025**: A01 Broken Access Control, A02 Security Misconfiguration, A03 Software Supply Chain Failures, A07 Authentication Failures, A09 Security Logging and Alerting Failures, A10 Mishandling of Exceptional Conditions — [Top 10:2025](https://owasp.org/Top10/2025/) [P]
- PCI DSS **v4.0.1** is still the version featured by the Council — [document library](https://www.pcisecuritystandards.org/document_library/) [P]
- FAQ 1588: the SAQ A script-attack criterion applies only to merchants whose page **embeds** a processor's payment form (iframe). It does not apply to redirects or fully outsourced payment such as an emailed payment link. Embedders can use 6.4.3/11.6.1-style controls or obtain confirmation from the processor — [FAQ 1588](https://www.pcisecuritystandards.org/faqs/1588/) [P]
- The current SAQ A document is reported as revision 1, January 2025 — [PCI SSC blog](https://blog.pcisecuritystandards.org/important-updates-announced-for-merchants-validating-to-self-assessment-questionnaire-a) [S, document itself not opened]
- PCI SSC revised FAQ 1331 in August 2026, narrowing "not applicable" treatment in assessor reports — [bulletin](https://www.pcisecuritystandards.org/wp-content/uploads/2026/08/2026_FAQ_1331_Bulletin_FINAL.pdf) [S, bulletin not opened]
- NIST SP 800-63B-4: minimum 15 characters for password-only, 8 when used with MFA; no composition rules; no periodic rotation; blocklist check required; paste and password managers allowed — [SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) [P]
- Same document: at AAL2 a phishing-resistant option must be offered; SMS/voice codes are "restricted"; AAL2 sessions should reauthenticate within 24 hours and after 1 hour of inactivity; syncable authenticators (passkeys) are allowed at AAL2, not AAL3 — [SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) [P]

### Inferences
- Staff login: passkeys with user verification required; password + TOTP as fallback; no SMS; individual accounts, no shared front-desk login. A 1-hour idle limit will need a quick passkey re-tap on front-desk machines.
- SAQ A covers the e-commerce channel only. If staff see, type or store card numbers or OTA virtual cards (phone, paper, extranet, PMS), a different SAQ may apply. The acquiring bank decides.

### Gaps
- Which SAQ the hotel completes today, and whether card data is visible in its PMS, is unknown.

## 4. Integration reliability (Beds24 and eZee)

### Takeaway
Treat webhooks as a hint and scheduled polling as the truth. Both vendors are rate-limited, and Beds24 has no sandbox.

### Cited Findings
Beds24 API V2:
- Default **100 credits per 5 minutes**, account-wide across all tokens; cost varies per request. Raising to 200 costs €10/month. Exceeding it gives 429 or a "Usage limit exceeded" error. Remaining credits are in the response headers — [API V2 wiki](https://wiki.beds24.com/index.php/API_V2.0) [P]
- Tokens last 24 hours. Refresh tokens expire after 30 days unused. Long-life tokens are **read-only** and expire after 90 days unused. Scopes are fixed at creation, and invite codes can be tied to IP addresses — [wiki](https://wiki.beds24.com/index.php/API_V2.0) [P]
- Booking webhooks fire on new bookings and significant changes (dates, cancellations), **not on every guest detail change**. Bookings created through the API trigger one only with `allowWebhooks=true` — [wiki](https://wiki.beds24.com/index.php/API_V2.0) [P]
- Webhooks are asynchronous, with an average delay of about one minute — [webhooks](https://wiki.beds24.com/index.php/Category:Webhooks) [P]
- **Inventory** webhooks are retried several times over 30 minutes without a 2xx reply, then dropped. No retry policy is stated for booking webhooks — [inventory webhooks](https://wiki.beds24.com/index.php/Inventory_Webhooks) [P]
- The spec labels the V2 booking webhook payload **"Alpha"**. A custom header can be set. Versions include `twoNoPersonalData`, and an `additionalData` option can add CVC and card token — [OpenAPI file](https://beds24.com/api/v2/apiV2.yaml) [P]
- `GET /bookings` supports `modifiedFrom`, for catch-up polling — [OpenAPI file](https://beds24.com/api/v2/apiV2.yaml) [P]
- About 100 bookings per page; POST limit about 1 MB. Price/availability changes may take up to 24 hours to sync if nothing else changes. **"There is no sandbox"** — [wiki](https://wiki.beds24.com/index.php/API_V2.0) [P]

eZee / YCS API:
- Limits per auth key: 5 requests per 5 seconds, 60 per minute, 3,600 per hour, 86,400 per day; lower for a single endpoint (25 per minute). 429 when exceeded; a request may not span more than 30 days — [eZee API](https://api.ezeetechnosys.com/) [P]
- "Retrieve all Bookings" returns new, modified and cancelled bookings. A separate "Booking Received Notification" call acknowledges receipt — [eZee API](https://api.ezeetechnosys.com/) [P]
- A push option for bookings exists, sent about every 5 minutes as XML, aimed at revenue-management systems — [eZee API](https://api.ezeetechnosys.com/) [P]
- Several endpoints carry the API key **in the URL query string** — [eZee API](https://api.ezeetechnosys.com/) [P]
- Sandbox accounts are self-registered; production access requires contacting the vendor — [eZee API](https://api.ezeetechnosys.com/) [P]

### Inferences
- Webhook flow: check a long random secret in the custom header (no payload signature is documented) → store the raw event → reply 200 → process in the queue → re-read the booking from the API before acting.
- Use `twoNoPersonalData` and `additionalData: none`. Enabling CVC would pull card data into the dashboard and destroy the SAQ A position.
- Reconcile: poll `modifiedFrom` every 5 minutes with an overlap, plus a nightly full comparison of future stays.
- Idempotency: unique key on (source, external booking ID); upsert only if the update is newer; unique job key on every outgoing change.
- Outage of the channel manager: the dashboard goes read-only for rates and availability, shows "last synced at", queues changes with backoff, and staff work directly in the vendor panel or OTA extranets. OTAs keep selling on their last known availability, so keep a small safety buffer on scarce room types.
- Outage of the dashboard: the channel manager and OTAs keep syncing without it. This is the main argument for not building a channel manager.
- Launch read-only first; enable writes later on one test room, since Beds24 has no sandbox.
- For eZee, redact URLs in logs and proxies because keys sit in query strings.

### Gaps
- Beds24 booking-webhook retry behaviour and signing: not documented on the pages read. Ask support in writing.
- Whether the hotel's eZee contract includes API access, and at what price, is unknown.

## 5. Hosting, backups and cost

### Takeaway
Plan on roughly **€25-100 per month excluding VAT**: the low end is a self-managed VPS, the high end adds managed PostgreSQL. This excludes the channel manager subscription, email, and the labour to maintain it.

### Cited Findings
- OVHcloud VPS (from, ex VAT): VPS-1 €3.81 (2 vCores/4 GB), VPS-2 €7.21 (4/8 GB), VPS-3 €10.40 (6/12 GB), VPS-4 €19.96 (8/24 GB); the page lists **weekly** backup as included — [OVHcloud VPS](https://www.ovhcloud.com/en-ie/vps/) [P]. A search summary said daily; the page itself said weekly.
- Hetzner cost-optimised CX23 €5.99, CX33 €8.99, CX43 €16.49, all shown **"not available"** — [Hetzner cost-optimised](https://www.hetzner.com/cloud/cost-optimized) [P]
- Hetzner regular CPX22 from €16.99, CPX32 from €30.49 (varies by location) — [Hetzner regular](https://www.hetzner.com/cloud/regular-performance) [P]
- Hetzner raised prices in April and again on 15 June 2026, so older blog prices are wrong — [heise](https://heise.de/-11333037) [S]
- Hetzner Object Storage: €6.49/month base including 1 TB — [Object Storage](https://www.hetzner.com/storage/object-storage/) [P]
- OVHcloud managed PostgreSQL: single-node Discovery B3-4 about €62.44/month; older Essential DB1-4 about €54.46/month — [OVHcloud prices](https://www.ovhcloud.com/en-ie/public-cloud/prices/) [P]
- Supabase Pro from $25/month with 7-day daily backups; point-in-time recovery is $100/month extra per 7 days — [Supabase pricing](https://supabase.com/pricing) [P]
- Morocco: Nindohost VPS from 349 DH/month ex tax, with Morocco or Europe selectable, but its page contradicts itself on datacentre location; backup from 149 DH/month — [Nindohost](https://nindohost.ma/en/servers/vps) [P]
- OVHcloud announced a Casablanca Local Zone with VPS from summer 2025 — [Le Matin](https://lematin.ma/economie/ovhcloud-lance-ses-serveurs-prives-virtuels-au-maroc-des-lete-2025/273697/amp) [S]; its Morocco VPS page did not confirm a Casablanca location in the text read — [OVHcloud](https://www.ovhcloud.com/en/vps/vps-morocco) [P]
- PostgreSQL supports point-in-time recovery through WAL archiving, and `archive_timeout` limits how old unarchived data can be — [docs](https://www.postgresql.org/docs/current/continuous-archiving.html) [P]
- pgBackRest, a PostgreSQL backup tool, is actively maintained (2.60.2, 21 Dec 2026) — [repo](https://github.com/pgbackrest/pgbackrest) [P]

### Inferences
Cost arithmetic (monthly, ex VAT):
- Low: OVH VPS-3 €10.40 + VPS-1 staging €3.81 + off-site object storage €6.49 = **€20.70**, about €25 with small extras.
- Self-managed on Hetzner: CPX32 €30.49 + CPX22 staging €16.99 + storage €6.49 + Beds24 credit upgrade €10 = **€63.97**.
- High: VPS-3 €10.40 + VPS-2 staging €7.21 + managed PostgreSQL €62.44 + storage €6.49 + Beds24 upgrade €10 = **€96.54**.

Suggested targets (our proposal, not a standard): RPO 5-15 minutes using WAL archiving to a **different provider**, RTO 4 hours, 30 days retention, encrypted and undeletable by the app server's credentials, with a restore test every quarter. Data loss is partly recoverable by re-reading bookings from the channel manager.
- Provider snapshots alone (weekly at OVH) do not meet this target.

### Gaps
- Moroccan data-protection law (CNDP, transfers abroad) was outside this assignment and can decide EU versus Morocco hosting. Check before choosing.
- PITR retention included with OVH managed PostgreSQL was not verified.

## 6. Recent incidents and what the hotel should do

### Takeaway
The likeliest attack is a staff member tricked into giving away an extranet or channel-manager login. Channel managers themselves were breached this month, so vendor due diligence is not optional.

### Cited Findings
- **Lighthouse (channel manager, 7 Dec 2026)**: intruder accessed Channel Manager and Reservation Manager; up to 1,200 hotels; names, phones, emails and stay dates for stays from 7 Dec, including cancelled bookings. Lighthouse found no sign of card data access. On 9 Dec some hotels could not enter reservations or check guests in — [ITdaily](https://itdaily.com/blogs/security/lighthouse-data-breach-hotels-reservations/) [S]
- Cause is unconfirmed: ITdaily gives none, while one opinion piece says it was reportedly a hotel login session on an infected computer — [Hospitality Net](https://www.hospitalitynet.org/opinion/4136023/the-scammer-has-your-booking-number) [S]
- **tripla**: breach may have exposed booking data for about 2,000 properties — [eSecurity Planet](https://www.esecurityplanet.com/threats/news-tripla-hotel-booking-data-breach-japan-apac/) [S]
- At least 13 booking-software providers have reported guest-data incidents since September 2026. **Beds24, eZee and Yanolja are not named in that article**, which does not prove they were unaffected — [ShortTermRentalz](https://shorttermrentalz.com/news/booking-software-data-breaches-guest-phishing/) [S]
- **Booking.com, April 2026**: customers notified from 13 April that unauthorised parties accessed reservation data (names, emails, addresses, phones). Malwarebytes attributes it to compromised hotel partners via ClickFix; Booking.com is not reported as confirming that cause — [Malwarebytes](https://www.malwarebytes.com/blog/data-breaches/2026/04/booking-com-breach-gives-scammers-what-they-need-to-target-guests) [S]
- **Otelier (2024, reported Jan 2025)**: infostealer on an employee's machine → Jira credentials → S3 keys found in tickets. Attackers claim 7.8 TB; Hilton, Marriott and Hyatt data involved — [BleepingComputer](https://www.bleepingcomputer.com/news/security/otelier-data-breach-exposes-info-hotel-reservations-of-millions/amp/), [HIBP](https://haveibeenpwned.com/Breach/Otelier) [S; size is the attackers' claim]
- **ClickFix / Storm-1865**: fake Booking.com email → fake CAPTCHA → staff told to paste a command into Windows Run → credential stealers. Microsoft recommends phishing-resistant authentication, MFA on every account without exclusions, and going to the site directly instead of using email links — [Microsoft](https://www.microsoft.com/en-us/security/blog/2025/03/13/phishing-campaign-impersonates-booking-com-delivers-a-suite-of-credential-stealing-malware/) [P]
- Booking.com tells partners to enable 2FA, report suspicious activity immediately, and says it never asks for a password or card number — [Booking.com partner safety](https://www.booking.com/trust-and-safety/partners.html) [P]

### Inferences
Hotel checklist:
1. Individual extranet accounts with 2FA or passkey; remove ex-staff; quarterly review.
2. Block Windows Run, PowerShell and mshta on front-desk PCs; staff work without admin rights; endpoint protection on every PC.
3. One rule for staff: never paste a command from a web page, never log in from an email link.
4. Tell guests at booking that the hotel never asks for card details by WhatsApp or message link.
5. Ask the chosen vendor in writing: any unauthorised access in 2026? MFA mandatory? IP restrictions? breach notice within 24-48 hours?
6. API token: least scope, IP-restricted, stored in a secret store, rotation rehearsed.
7. Dashboard: mask guest contact details by role, log and alert on bulk views and exports, delete old guest data on a schedule.

### Gaps
- No Beds24- or eZee-specific breach was found in one search; ask the vendors directly.
- Original Lighthouse and tripla notices were not opened.
