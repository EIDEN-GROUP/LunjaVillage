# Lunja Village platform — documentation index

Everything written about the platform lives in this folder (plus the README at the repository root and the
architecture blueprint in `research/`).

| Document | What it covers | Read it when |
|---|---|---|
| [`../README.md`](../README.md) | Product overview, quick start, feature tour, scripts, verification record, scope & limits | First. Getting the app running or understanding what exists |
| [`PROJECT_HISTORY.md`](PROJECT_HISTORY.md) | The full story from the first research folder to today: every phase, feature, bug, decision, test run and verification | You want the complete history of what was done and why, with all details |
| [`API_CONTRACT.md`](API_CONTRACT.md) | Every endpoint, permission, DTO, side effect, worker job and test requirement — including webhooks (§19b), automation (§19d), allocation pools (§19e) and Booking.com email tracking (§19f) | Integrating, extending or testing the API |
| [`OPERATIONS.md`](OPERATIONS.md) | Processes and ports, first-time setup & bootstrap, configuration reference, backups/restore drill, worker jobs, everyday procedures (imports, email tracking, allocation, n8n), troubleshooting, production deployment shape | Running and operating the platform day to day |
| [`SECURITY.md`](SECURITY.md) | Threat model, implemented controls, verification table, the **25 Dec 2026 security audit** (dependency/advisory review, findings & fixes, residual risks) and the hardening backlog | Reviewing security or preparing production |
| [`COMPLIANCE.md`](COMPLIANCE.md) | Morocco: Law 80-14 guest declarations, Law 09-08 / CNDP data protection, VAT 10 %, tourist tax, payments — which duties are software-supported and which stay with the operator | Before loading real guest data |
| [`DECISIONS.md`](DECISIONS.md) | Architecture decision records (ADR 001–031) and the business decisions left open on purpose | Wondering “why is it built this way?” |
| [`OTA_LIMITS_AND_BAN_RISK.md`](OTA_LIMITS_AND_BAN_RISK.md) | Rate limits, partner API access and partner requirements for Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee; optional Partner API gating; mailbox limits; our own import rate limits; account-suspension risk analysis with a safe-use checklist | Connecting or importing from any OTA, enabling Partner API, or worried about account bans |
| [`../research/Lunja_Platform_Blueprint.html`](../research/Lunja_Platform_Blueprint.html) | Research synthesis, live site audit, architecture diagrams, data model, flows, role/screen matrix, roadmap, open decisions (with the Model B addendum) | You want the original analysis and blueprint |
| [`../deploy/README.md`](../deploy/README.md) | Single-VM production deployment: Caddyfile, systemd units, environment, bootstrap, release & backup checklist | Deploying to a server |

## Documents for specific questions

- **“How does the system learn about Booking.com bookings?”** → README §2.5 (CSV importer) and §2.7 (email
  tracking), `API_CONTRACT.md` §19c and §19f, `OPERATIONS.md` §6 (procedures, troubleshooting).
- **“How do channel allocation pools / transfers work?”** → README §2.6, `API_CONTRACT.md` §19e, `OPERATIONS.md`
  §5–6, `DECISIONS.md` ADR 023.
- **“How do webhooks and the n8n workflows work?”** → README §2.4, `API_CONTRACT.md` §19b and §19d, `OPERATIONS.md`
  §5, `SECURITY.md` “Outbound webhooks”.
- **“What runs in the background?”** → `OPERATIONS.md` §5 (worker jobs table) and `docs/PROJECT_HISTORY.md` §3.5.
- **“How are outbound emails and automated OTA email capture configured?”** → README §2.9, `OPERATIONS.md` §3/§5/§6
  (`EMAIL_DRIVER`, `SMTP_URL`, `IMAP_URL`, `email.imap.poll`, `ops.monitor`), `SECURITY.md` “Enterprise operations”.
- **“How do Expedia imports work?”** → README §2.9, `API_CONTRACT.md` §19g, `OPERATIONS.md` §6.
- **“How do the website / dashboard / login subdomains fit together?”** → README §2.9, `deploy/Caddyfile`,
  `deploy/README.md` (env `LOGIN_URL`, `COOKIE_DOMAIN`, build vars `VITE_LOGIN_URL`, `VITE_DASHBOARD_URL`).
- **“How is the platform monitored?”** → README §2.9, `OPERATIONS.md` §5/§6/§8 (`/healthz`, `/metrics`, worker heartbeat,
  `ops.monitor`, `ALERT_EMAIL`), `SECURITY.md`.
- **“Is CI/CD active?”** → No: templates in `ci/github-actions/` are inactive until copied to `.github/workflows/`
  (`ci/README.md`); `scripts/deploy.sh` can be run manually.
- **“What are the OTA limits / partner API rules and can the account get banned?”** → `OTA_LIMITS_AND_BAN_RISK.md`.
- **“How does the optional Partner API mode work and how do I enable it?”** → `OPERATIONS.md` §6 (*Optional Partner API mode*), `API_CONTRACT.md` §12 (`PUT /channels/:code/api-partner`, `/channels/:code/sync`), `OTA_LIMITS_AND_BAN_RISK.md` §3b–3c.
- **“Was the platform security-audited and what was fixed?”** → `SECURITY.md` §3b (25 Dec 2026 audit: dependency advisories, DoS in the e-mail parser, TOTP encryption, webhook/SSRF defaults, Caddy CSP/API proxy, residual risks).
- **“How do I use the dashboard / the tutorial / the assistant?”** → `README.md` §2.2 (*Tutorial & assistant*), `SECURITY.md` (client-side guide, no data access), `DECISIONS.md` ADR 027–028.
- **“How do I keep everything running in the background on my Mac / open the dashboard via Tailscale (tailnet or public Funnel)?”** → `OPERATIONS.md` §1 (*Background services on macOS & Tailscale dashboard domain*), README scripts table, `SECURITY.md` (public Funnel hardening & risks), `DECISIONS.md` ADR 030–031.
- **“What was built, in what order, and what broke along the way?”** → `PROJECT_HISTORY.md` (timeline in §1, bug
  table in §11, current state in §12).
- **“Is it ready for real guests?”** → README “Scope & limits”, `COMPLIANCE.md`, `SECURITY.md` §4 (backlog),
  `PROJECT_HISTORY.md` §13 (open items & operator responsibilities).
