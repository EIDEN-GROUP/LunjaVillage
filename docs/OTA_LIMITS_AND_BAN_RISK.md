# OTA limits, rate limits, partner APIs and account-suspension risk (Booking.com · Expedia · Airbnb · Agoda · Accor · Yanolja/eZee · mailboxes)

Last reviewed: 25 December 2026. This note answers three questions: **which limits exist** on the six OTA channels and
the email providers; **how the platform behaves against them**; and **whether anything the platform does could put an
OTA account at risk of suspension**.

> **Short answer.** Every OTA listed has documented **rate limits — but only on their partner / connectivity APIs**,
> which are reserved for approved connectivity providers or software partners; a single property cannot get a
> self-serve key. The platform therefore works in **manual mode + email capture for all six channels** (Booking.com,
> Expedia, Airbnb, Agoda, Accor, Yanolja/eZee): staff download the reservation report from the extranet and the platform
> imports the CSV; OTA notification emails are detected by sender/body and read from the property's own mailbox.
> **Optional Partner API mode** exists per channel and opens only when (a) the property holds a partner agreement and
> (b) the partner credentials are set in the API server environment; enabling it performs the official token exchange
> and never falls back to scraping. Reading your own mailbox and importing a report you downloaded by hand does not
> touch the OTA systems in a way their terms restrict. The account-ban risks come from **automating the extranets**
> (bots, headless logins, scrapers, unofficial APIs), **sharing login credentials**, or **overloading the sites** — none
> of which the platform does. Our own API rate limits, file-size limits and mailbox limits are listed below.

---

## 1. What the platform actually does (and does not do)

| Activity | Done by the platform? | Notes |
|---|---|---|
| Log in to Booking.com Extranet / Expedia Partner Central automatically | **No** — never | No OTA credentials exist in the repository, `.env`, database or logs. Staff log in manually in their own browser |
| Scrape, crawl or headless-browse OTA pages | **No** | The blueprint and codebase forbid it; iCal is export-only, no outbound URL fetching |
| Call OTA APIs without partnership | **No** — never | Connectivity / supply APIs require an approved partner account; new Booking.com providers are paused |
| Optional Partner API mode | Only when you enable it | `PUT /api/v1/channels/{code}/api-partner` → 422 `PARTNER_CREDENTIALS_MISSING` unless the partner credentials exist in the server env; `POST /channels/{code}/sync` then performs the official **token exchange only** (no booking data is pushed or pulled by the check; token never stored/logged) |
| Import a reservations CSV exported by staff | Yes | `POST /api/v1/imports/{bookingcom|expedia|airbnb|agoda|accor|ezee}/preview|commit` and the dashboard Channel imports tab |
| Parse OTA notification emails | Yes | All six channels detected by sender/body — dashboard (paste/upload), `data/inbox`, IMAP mailbox (`IMAP_URL`) or the automation endpoint (`/api/v1/automation/inbox/ota` + per-channel aliases) |
| Send guest emails | Yes | Transactional only (confirmation, cancellation, internal ops alerts) via `SMTP_URL`; no marketing emails |
| Outbound webhooks | Yes | To the operator's own n8n (`http://127.0.0.1:5678` locally); booking events only |

The only time the real Booking.com account was opened during the project was a **manual test in a temporary browser
profile** (with the operator completing the login and verification codes); the profile and script were deleted and no
credentials were stored. That is not something to repeat routinely: **do not automate the extranet login**.

---

## 2. Booking.com limits

### 2.1 Connectivity APIs (approved Connectivity Partners only — not single properties)

Published per-provider limits (developers.booking.com/connectivity/docs):

| Endpoint(s) | Max calls / minute |
|---|---|
| All endpoints | 10,000 |
| `/xml/reservationssummary` | 700 |
| `/ota/OTA_HotelDescriptiveContentNotif` · `OTA_HotelInvNotif` · `OTA_HotelProductNotif` · `OTA_HotelSummaryNotif` | 75 each |
| `/ota/OTA_HotelDescriptiveInfo` | 100 |
| Photos API (`POST pending_photos`) | 100 |
| Property Profile API (`PUT photo`) | 150 |
| All Request-to-Book (RtB) endpoints | 200 (warnings from 170) |

- **Report API** (payout reports): 10 requests/minute.
- **Historical Reservations API**: 250 requests per provider and property in a **rolling 24 h window** (not midnight-reset).
- **Demand API** (affiliate travel inventory, different product): sandbox 50 req/min, production limits set per partner.
- Exceeding a limit returns **HTTP 429 Too Many Requests**; Booking.com reserves the right to change limits or impose
  account-specific limits without notice. Recommended handling: exponential backoff, capped retries, spread bulk work.
- **Availability for this property:** Booking.com's connectivity portal says it is **pausing integrations with new
  connectivity providers until further notice**, and its documentation states there is no self-serve API for managing a
  single property. This is why the platform works in manual mode.

### 2.2 Extranet reports (what we use)

- The **Reservations → Download** report (and Finance → Reservation statements / payout reports) is a normal partner
  feature. Booking.com does not publish a row limit for the reservations download; the extranet may restrict the date
  range or result size depending on the account. Practical guidance: choose a date range, use **CSV**, and if an export
  is too large split it by calendar year/month and import each file (re-import is idempotent by booking number).
- The platform accepts CSV files up to **2,000,000 characters** (HTTP body 4 MB per route) — larger exports should be
  split by date range.
- Nothing is fetched from Booking.com by the platform: the operator downloads the file in the browser and uploads it.

---

## 3. Expedia limits

- **Expedia Group Lodging Supply GraphQL API** (connectivity providers only): **50 transactions per second (TPS)** per
  partner as a request-based limit, plus operation-based limits; rate-limit errors return **HTTP 200 with
  `RATE_LIMIT_EXCEEDED`**. Reservation retrieval covers **465 days in the past up to 500 days in the future**, page size
  25. If reservation notifications cannot be delivered, Expedia falls back to **email or fax** for modifications /
  cancellations — which is why email tracking matters.
- **Rapid API** (shopping/booking APIs): per-minute and daily capacities with HTTP **429**, `Rate-Limit-Minute-*` and
  `Rate-Limit-Day-*` headers; Expedia says to wait at least 5 minutes after a 429 before retrying corrected traffic.
  Daily limits reduce per-minute capacity rather than blocking bookings outright.
- **Partner Central**: no public API for a single property. The Reservations page lets you filter by date range /
  status (confirmed, unconfirmed, cancelled, arriving) and **download the list** as a report — that is what the
  platform imports. No public row limit is documented; split by date range when large.
- **Availability for this property:** Expedia Lodging APIs require the partner / connectivity programme and API licence
  agreement, so the property uses manual mode here too. Expedia also accepts a vetted third-party connectivity provider
  if the operator later wants live sync.

---

## 3b. Airbnb, Agoda, Accor and Yanolja/eZee — API access & limits

None of these OTAs offers a self-serve API key to an individual property; all four expose their APIs to approved
partners only. The facts below are recorded in `apps/api/src/lib/ota-channels.ts` and shown in the dashboard's
**Partner API** dialog.

| OTA | Partner API programme | Auth / endpoint (verified from official docs) | Partner requirements | Published limits |
|---|---|---|---|---|
| **Airbnb** | Airbnb API (software partner programme), REST/JSON + OAuth2 | OAuth2 client issued per approved partner; endpoints are partner-issued (`AIRBNB_API_TOKEN_URL`, `AIRBNB_API_BASE_URL`) | Approved Airbnb software partner (property management / channel management). No self-serve API keys. | Per partner agreement (not public) |
| **Agoda** | Agoda Direct Supply / YCS API, XML & JSON | OAuth 2.0 client credentials (`POST https://supply.agoda.com/token-based-authentication/v2/exchange`, form-encoded) → Bearer token valid **1 h**, IP whitelist in YCS; API-key URL auth is cut off **end of 2026** | Tech partner onboarding + certification (`GetProduct`, `SetAriV2`, `GetBookingList`, `GetBookingDetails`) and a pilot on live properties | **Per Client ID:** 100 requests/hour (90 successful) and 2,100/day (2,000 successful). **Per IP:** 220/hour, 4,400/day. Over-limit blocks access until the rolling window clears |
| **Accor** | Accor Hotel Interface Hub, REST/JSON | Partner credentials issued by Accor; integration host `https://dev-api.accor.com` (production per agreement) | Referenced as an Accor “Hotel Interface” Partner; Accor point of contact opens a ticket per hotel | Per partnership agreement (not published) |
| **Yanolja / eZee** | Yanolja Cloud Solution / eZee partner API, REST/JSON | Partner credentials issued by Yanolja Cloud Solution (eZee) | Partner agreement; API is a **paid add-on** arranged with the account manager | Per partnership agreement |

Extranet reports for these channels (downloaded by a human, imported via the Channel imports tab): Airbnb →
Reservations → Export (or its confirmation email); Agoda → YCS → Bookings → Export; Accor partner portal →
reservations report; eZee / Yanolja extranet → reservations export. All six channels share the same import parser
(header aliases for *Confirmation code / Booking ID / Booking reference / Reservation No.*, status words
`ok · confirmed · booked · reserved · modified · cancelled · no-show`) and the same email parser.

### 3c. Optional Partner API mode — how the platform gates it

| Step | Behaviour |
|---|---|
| Default | Every OTA channel is `connector_type = none`, account `pending_approval`, `settings.manualImport = true`; sync returns **409 CONNECTOR_NOT_APPROVED**. The dashboard shows a small *“not connected live — manual import & email only”* warning on the channel card and in the imports tab |
| Credentials | Read at request time from the **server environment only** (`BOOKING_COM_API_CLIENT_ID/SECRET`, `EXPEDIA_API_…`, `AIRBNB_API_…`, `AGODA_API_…`, `ACCOR_API_…`, `YANOLJA_EZEE_API_…`; plus `*_API_TOKEN_URL` / `*_API_BASE_URL` where the partner issues them). Never stored in the database, never returned by the API, never logged |
| Enabling | `PUT /api/v1/channels/{code}/api-partner { enabled: true, partnerId? }` requires `channels:write`; without complete env credentials it fails **422 PARTNER_CREDENTIALS_MISSING** and lists the missing variables. On success the account becomes `active`, connector `api`, and an audit row `channel.api_partner_enable` is written |
| Connection check | `POST /api/v1/channels/{code}/sync` performs the documented token exchange (Booking.com JSON machine-account exchange; Agoda and the others OAuth2 `client_credentials` form POST). Result recorded in `sync_jobs` (`partner_api_verify`), `channel_accounts.settings.apiPartner.lastCheck`, audit `channel.sync`; the access token is discarded |
| Disabling | `PUT … { enabled: false }` returns the channel to manual mode (`pending_approval`, `connector_type = none`, last error explains manual mode). Manual CSV/email import is never affected |
| What it does **not** do | It does not scrape the extranet, does not store OTA passwords, and does not push/pull reservation data without a certified partner adapter; full ARI/reservation sync still requires the partner programme's certification (Booking.com/Expedia/Agoda) or the channel manager the property is contracted with |

---

## 4. Mailbox & email limits (they matter for email capture and sending)

| Provider | Limit / rule | What to do |
|---|---|---|
| **Gmail / Google Workspace IMAP** | 2,500 MB IMAP download per day; 500 MB upload; up to **15 simultaneous IMAP connections**; no basic-auth passwords — use **Sign in with Google (OAuth)** or a 16-character **App Password** (requires 2-Step Verification; Workspace admins can disable IMAP or restrict clients to OAuth-only, and app-password clients then fail) | Use a dedicated mailbox, `imap.gmail.com:993` with an app password, or connect an n8n Gmail (OAuth) trigger to `/api/v1/automation/inbox/ota` |
| **Gmail SMTP sending** | ~500 recipients/day for personal Gmail (~2,000/day Workspace); 100 recipients per message | Transactional booking emails stay far below this; use a transactional relay (Brevo, Postmark, SES, Mailgun, own mail server…) for larger volume |
| **Outlook.com / Microsoft 365 IMAP** | OAuth2 / Modern Authentication required — **password LOGIN is not supported** | Use the n8n Outlook/Gmail trigger + automation endpoint, or a mailbox provider that allows app passwords |
| Generic SMTP relay | Per-provider daily/hourly rates | Retries in the worker honour `attempts² × 30 s` backoff, max 5 attempts |

The worker polls IMAP at most once per `IMAP_POLL_SECONDS` (default 120 s), fetches at most `IMAP_MAX_PER_POLL`
(default 20) UNSEEN messages per pass, only for senders matching the OTA domains in the registry (booking.com,
expedia.com / hotels.com, airbnb.com, agoda.com, accor.com / accorhotels.com, ezee.com / ezeetechnosys.com /
yanolja.com), and marks handled messages `\Seen` — so bandwidth use is minimal (a few kB per notification email).

---

## 5. Rate limits and file limits enforced by **our** platform

| Scope | Limit | Where |
|---|---|---|
| Global API | `RATE_LIMIT_MAX` (default 1,200) requests per `RATE_LIMIT_WINDOW` (default 1 minute) per IP; shared across instances with `RATE_LIMIT_STORE=postgres` | `app.ts`, `@fastify/rate-limit` (returns `x-ratelimit-*`, `retry-after`, `429 RATE_LIMITED`) |
| Import CSV preview | 60 / minute | `modules/imports/routes.ts` |
| Import CSV commit | 30 / minute | same |
| Import email preview / commit | 120 / minute · 60 / minute | same |
| Import email log | 240 / minute | same |
| Automation inbox endpoint | 600 / minute | `modules/automation/routes.ts` |
| Auth login / MFA | 30 / 15 minutes per IP + per-account lockout (5 failures → temporary lock) | `modules/auth/routes.ts` |
| Public booking endpoints | availability 240/min · quote 60/min · holds 30/10 min · bookings 20/10 min · lookup 20/15 min · cancel 20/10 min · contact 5/hour · iCal 60/min | `modules/public/routes.ts` |
| CSV upload | ≤ 2,000,000 characters (4 MB HTTP route limit) | contracts + imports routes |
| Email upload / automation | `raw` ≤ 400,000 characters (2 MB HTTP route limit) | contracts + imports/automation routes |
| Inbox folder / IMAP | 20 files per worker pass / 20 messages per poll, poll ≤ once per 120 s | `bookingcom-email-import.ts` |
| Outbound email | 20 messages per worker pass, 5 attempts with backoff | `worker-lib.ts` |

So **yes, there is a rate limit on both OTA import pipelines** (per-route, per-IP, in addition to the global limit),
and on the automation endpoint. The platform also limits what it *sends* so an accidental import loop (e.g. a mail
rule that re-delivers the same email) cannot hammer the API: repeated emails are deduplicated by Message-ID before any
booking work happens, and the IMAP poll interval bounds how often the mailbox is read.

---

## 6. Account-suspension / ban risk — what the terms say

**Booking.com Terms of Use** (booking.com/content/terms-of-use.html) — partners agree not to “damage, disable, impair,
and/or overburden the Booking.com systems”, “alter, disable, or circumvent any processes built into the Booking.com
systems”, “disclose, share or resell any login details”, or “grant access to the Booking.com systems to third parties
for commercial or any other reason without Booking.com's explicit written agreement”. Misuse of login credentials must
be reported immediately; non-compliance may lead to **suspension of access** and further legal steps.

**Booking.com platform terms** (booking.com/content/terms.html, A15.2–A15.3, updated 15 September 2025) — “you're not
allowed to access, monitor, copy, scrape/crawl, download, reproduce, or otherwise use anything on our Platform using any
robot, spider, scraper, other automated means, or automated assistants (including … those that operate by interacting
with or otherwise making use of your browser, such as AI-powered assistants)” without prior written permission;
Booking.com says it will **block** anyone suspected of unreasonable searches, using software to gather prices or
information, or stressing the platform.

**Expedia Group Partner Central agreement** (expediapartnercentral.com/supply/termsOfUse) — prohibited activities
include “access, monitor or copy any content or information in Partner Central using any robot, spider, scraper or
other automated means or any manual process for any purpose without our express written permission”, violating robot
exclusion headers, or taking any action that “imposes, or may impose … an unreasonable or disproportionately large
load on our infrastructure”. Account security: do not use anyone else's account, keep the password confidential, and
notify Expedia of unauthorised use. Expedia Group partner website terms (updated 22 July 2026) repeat the same
prohibitions.

### Risk matrix

| Scenario | Risk to the OTA account | Why | What the platform does |
|---|---|---|---|
| Staff export a reservations report from the extranet and upload the CSV | **None / normal use** | It is a built-in partner feature used at human pace | Import only; the platform never contacts the OTA |
| Reading OTA notification emails from the property mailbox (dashboard, `data/inbox`, IMAP) | **Very low** | It is the property's own mailbox; the OTA is not involved | IMAP searches only OTA sender domains from the registry, small volume, marks `\Seen` |
| Enabling Partner API mode with your own partner credentials | **None / expected** | You are an approved partner using the documented API and its published limits | Token exchange only when enabled; credentials stay in the server env; token never stored; disabling returns to manual mode |
| Forwarding notifications into n8n → automation endpoint | **Very low** | Same as above, via your own automation | Bearer-authenticated endpoint, dedupe by Message-ID |
| A staff member or vendor logs in to the extranet for a **one-off manual check** | Low if personal, no sharing | Normal partner access | Not automated; credentials never stored or shared by the platform |
| Automating the extranet login / headless browsers / scraping / unofficial APIs (“make it sync automatically by bot”) | **High — prohibited** | Violates Booking.com platform terms A15 and Expedia Partner Central prohibited activities; likely to trigger blocks, CAPTCHA, 2FA challenges and account suspension | Deliberately not implemented; do not add it. For true live sync use an official **approved connectivity provider** (Booking.com onboarding currently paused; Expedia partner programme / vetted provider) |
| Sharing one extranet login between several people or tools, or storing it in the PMS | **Medium–high** | Terms prohibit disclosing/sharing login details; shared sessions and abnormal login patterns trigger security suspensions | Only one administrator creates **staff** accounts in Lunja OS; OTA logins stay with the operator; use the Extranet's own user management for named staff |
| Repeatedly re-downloading huge reports or hammering the extranet | Low–medium | “Unreasonable load” clauses; extranet may throttle | Export a date range once (e.g. daily or weekly), split by year/month if large; imports are idempotent, so re-uploading the **same file** is safe and costs nothing at the OTA |
| Sending marketing emails to guests whose addresses came from OTA reservations | **High — prohibited** | Booking.com terms forbid unsolicited commercial emails to guests; consent rules (Law 09-08) too | Platform sends only transactional booking/cancellation emails; marketing consent is tracked separately and never pre-ticked |
| Mirroring/copying OTA content, prices, photos, reviews into the PMS for other purposes | Medium | Copying platform content is restricted | Only the property's own reservation data is imported |
| Using iCal export feeds | **None** | Ordinary feature | Read-only export from the platform; no URLs fetched |

**What to do now (recommended):** (1) **rotate the Booking.com password** shared in chat earlier and turn on 2FA;
(2) keep OTA logins in the operator's password manager with named users, not in the PMS or scripts; (3) use manual
exports at normal human frequency (daily/weekly); (4) configure email capture through a **dedicated mailbox** (Gmail
app password + 2FA, or an n8n OAuth trigger) — never forward OTA account credentials; (5) when live sync becomes a
priority, apply through an official connectivity provider instead of automating the extranet; (6) never send marketing
messages to OTA guest addresses without separate consent.

---

## 7. Sources (accessed 25 December 2026)

- Booking.com — Terms of Use (partner): https://www.booking.com/content/terms-of-use.html
- Booking.com — Terms and Conditions (platform, A15 automated access): https://www.booking.com/content/terms.html
- Booking.com — Connectivity APIs, rate limiting: https://developers.booking.com/connectivity/docs
- Booking.com — Historical Reservations API (250 req/day quota): https://developers.booking.com/connectivity/docs/historical-reservations-api/overview
- Booking.com — Report API rate limit (10/min) and payout reports: https://developers.booking.com/connectivity/docs/reconciliation-api/requesting-payout-report
- Booking.com — Connectivity Partner Programme notice (new providers paused): https://connectivity.booking.com/s/partnerprogramme
- Booking.com partner help — extranet usage / account suspension: https://partner.booking.com/en-gb/help/account-and-login/settings/logging-your-bookingcom-extranet
- Expedia Group — Partner Central terms / prohibited activities: https://www.expediapartnercentral.com/supply/termsOfUse
- Expedia Group — partner websites terms of use (July 2026): https://partner.expediagroup.com/en-us/partner-support/website-terms-of-use
- Expedia Group — Lodging Supply GraphQL API (50 TPS, reservation retrieval window): https://connectivityportal.expediagroup.com/documentation/expedia/booking_apis/reservations/intro
- Expedia Group — Rapid API rate limiting / common error responses: https://developers.expediagroup.com/rapid/lodging/shopping/rate-limiting · https://developers.expediagroup.com/rapid/lodging/reference/error-responses
- Gmail — bandwidth limits (2,500 MB IMAP/day): https://knowledge.workspace.google.com/admin/gmail/gmail-bandwidth-limits
- Gmail — app passwords / 15 simultaneous IMAP connections / OAuth transition: https://support.google.com/mail/answer/7126229 · https://knowledge.workspace.google.com/admin/sync/transition-from-less-secure-apps-to-oauth
- Microsoft — Outlook.com / Microsoft 365 IMAP requires OAuth2: https://support.microsoft.com/en-us/outlook/pop-imap-and-smtp-settings-for-outlook-com
- Booking.com — token-based authentication (machine account, 1 h JWT, 30 tokens/h): https://developers.booking.com/connectivity/docs/token-based-authentication
- Expedia Group — Lodging Supply APIs getting started & Connectivity Partner Program: https://connectivityportal.expediagroup.com/documentation/expedia/getting_started · https://developers.expediagroup.com/supply/lodging/cpp/overview
- Airbnb — software partners & channel-manager partners: https://www.airbnb.com/software-partners · https://www.airbnb.com/help/article/3304 · https://developer.airbnb.com/
- Agoda — OAuth authorization (v2 client credentials, rate limits, IP whitelist): https://developer.agoda.com/supply/docs/authentication-2025 · certification: https://developer.agoda.com/supply/docs/certification-3
- Accor — Hotel Interface Hub / partner onboarding: https://developer.accor.com/api-portfolio/hotel-interface/101 · https://developer.accor.com/blog/create-hotel-interface
- Yanolja / eZee — Yanolja Cloud Solution partner integrations: https://www.ezeetechnosys.com/

*This is an operational/technical summary, not legal advice; the full current terms of each platform govern.*
