# Lunja Village — Hotel PMS, Booking Engine & Operations Platform

> **Project specification and implementation blueprint**  
> **Research snapshot:** 22 December 2026  
> **Initial property:** Lunja Village, Imi Ouaddar / Taghazout, Morocco  
> **Delivery principle:** build and own the software; use open-source/self-hosted components; do not introduce paid PMS, Channel Manager, API proxy, or SaaS dependencies.

---

## 1. Executive summary

Build an independent, self-hosted hotel management platform for Lunja Village. The product combines:

1. **PMS (Property Management System):** accommodation inventory, reservations, front desk, check-in/check-out, housekeeping, maintenance, guest profiles, folios, payments and reporting.
2. **Direct booking engine:** public, multilingual booking website/widget connected to the platform's own inventory, prices, policies and reservation engine.
3. **Channel Manager foundation:** a connector framework for OTA distribution. Official production integrations are activated only after the relevant OTA authorizes the software and confirms in writing that access, certification, onboarding and ongoing connectivity can be provided at zero cost.
4. **Resort operations:** optional modules for restaurant/POS, activities, events, staff tasks and management reporting.
5. **Management dashboard:** one permission-controlled view of bookings, occupancy, arrivals/departures, revenue, inventory, housekeeping, operational alerts and integration health.

The platform must work as a complete standalone system even if no OTA approves an API integration. Direct bookings and internal operations must not depend on Booking.com, Airbnb, Agoda, Expedia, Accor, Yanolja or another external vendor.

### 1.1 Non-negotiable project rules

- **Free/open-source software only.** No paid PMS, paid Channel Manager, paid database, paid authentication SaaS, paid workflow service, paid API proxy or paid analytics SaaS.
- **Self-hosted by default.** Application, database, background worker, cache, object storage and monitoring should run on infrastructure controlled by the project owner.
- **No hidden paid dependency.** Every new dependency must be checked for licence, self-hostability, usage limits and mandatory paid features.
- **No fake API connectivity.** A connector is not “integrated” until an official provider has granted production access and end-to-end tests pass.
- **No scraping or browser automation of OTA extranets.** Do not imitate a human user, reuse staff cookies, reverse-engineer private endpoints, or bypass provider terms.
- **No guest-data use in development.** Use synthetic/test data until security and legal approvals are complete.
- **No storing card numbers or CVV.** Use cash, bank transfer, pay-at-property, or an approved payment provider's hosted/tokenized checkout. A real payment provider may charge transaction fees even where its API is free.
- **Protect current hotel operations.** Do not remove or replace the existing booking link until the new system is validated, authorized by management and ready for a controlled cutover.
- **Property/operator authorization first.** Confirm who owns the property, who operates it, who owns the OTA listings, who is the legal data controller and who can authorize integrations.

### 1.2 What “fully free” can realistically mean

The software licence and application stack can be free. That does **not** guarantee zero total operating cost. A domain, server electricity/hosting, backups, network, payment processing, SMS/WhatsApp, email delivery, legal advice, external certification, OTA connectivity and staff time may create costs. This project must not assume these are free.

The strict cost target is:

> **No paid third-party software subscription and no paid API/connectivity fee.** Any unavoidable infrastructure or transaction costs must be identified, approved separately and never hidden in the architecture.

If the business requires absolutely zero spend of any kind, production hosting, custom domain, online card processing and some official OTA integrations cannot be guaranteed.

---

## 2. Property profile — Lunja Village

### 2.1 Publicly verifiable information

| Field | Current public information | Source / note |
|---|---|---|
| Property | Lunja Village / Lunja Village Taghazout | Official property and Madaëf pages |
| Address | Route d'Essaouira, Imi Ouaddar, 80750 Taghazout, Morocco | Accor property listing |
| Area | 38.5 hectares | Madaëf and Lunja public descriptions |
| Distance context | Approximately 30 km / 19 miles from Agadir | Lunja and Accor public descriptions |
| Public property code | `C477` on Accor's property page | Accor listing; verify with the operator before using in any integration |
| Chalets / cottages | 104 | Madaëf / Lunja descriptions |
| Hotel apartments | 180 | Madaëf / Lunja descriptions |
| Hotel suites | 210 also appears on Madaëf / Lunja pages | Conflicts with the current Accor inventory summary; do not treat as confirmed additional stock |
| Accor inventory summary | 284 apartments: 104 bungalows/chalets + 180 residential apartments | Accor property page |
| Pools | 3 mentioned on Accor listing | Confirm operational status and which are guest facilities |
| Food & beverage | Accor listing mentions 1 restaurant, 2 snack bars and 2 lounge bars | Confirm current outlets and operating hours |
| Sports | 1 sports ground mentioned by Accor | Confirm types and availability |
| Conference facilities | Madaëf describes conference centre capacity of 700; Accor lists 2 meeting rooms and up to 400 seats | Material discrepancy; obtain signed/approved event inventory |

**Critical inventory discrepancy:** the official Madaëf and Lunja pages describe 104 chalets, 180 hotel apartments **and** 210 hotel suites. Accor's current property summary describes 284 apartments, comprising 104 bungalows and 180 residential apartments. The 210 suites figure may be overlapping, legacy, differently classified or erroneous. It must not be added to the other figures or loaded as sellable inventory without written confirmation from management.

**Implementation rule:** create a flexible inventory model that supports any number of buildings, accommodation classes, physical units and saleable inventory pools. Load exact counts and unit IDs only after a physical inventory audit and written approval.

### 2.2 Existing public digital footprint

| Surface | What is visible | Project implication |
|---|---|---|
| Official website | `https://lunjavillage.com/` | Existing public marketing site; preserve its SEO, content and brand continuity |
| “Réservez maintenant” | The current official CTA redirects to `https://live.ipms247.com/booking/book-rooms-lunjavillagemadaef` | Existing third-party booking engine is in use; do not assume its contract, PMS, Channel Manager or API subscription status |
| Accor listing | `https://all.accor.com/hotel/C477/index.en.shtml` | Accor distribution/listing relationship exists; confirm the operational CRS/PMS and permissions with the operator |
| OTA listings | Booking.com, Airbnb, Agoda and Expedia-related public listings have been found in research | Verify the exact property/listing IDs, legal owner, inventory ownership and whether each listing belongs to the hotel or an individual apartment host |

A public listing or an apartment located inside the resort does **not** prove that the hotel manages or owns that accommodation. Do not import, control, synchronize or advertise a listing unless the relevant owner/operator has authorized it.

### 2.3 Information that must be collected from management

- Approved property name, legal entity, address, licence/classification and official contacts.
- Complete accommodation register: building/zone, floor, unit number, type, occupancy, bedrooms, bed configuration, facilities, accessibility and operating status.
- Whether the 210 “hotel suites” are a separate category or included in another count.
- Which units are controlled by the hotel operator and which are individually owned or privately managed.
- Any owner-use blocks, management agreements, exclusive operating periods or revenue-sharing rules.
- Current room-type and rate-plan inventory in every sales channel.
- Current PMS, CRS, booking engine, POS and channel connectivity contracts and account owners.
- Who controls the Accor C477 property record and the OTA extranet accounts.
- Existing reservations and future bookings that must be migrated or preserved during cutover.
- Approved policies: check-in/out, deposits, cancellation, no-show, children, pets, taxes, meal plans, extra guests and refunds.
- Approved hotel brand assets, photography, copy, translations and terms.

---

## 3. Goals, non-goals and success measures

### 3.1 Goals

- One authoritative internal reservation and inventory database.
- No accidental sale of the same unit or inventory more than once.
- Staff can run core hotel operations without a vendor PMS.
- Guests can search, price and reserve directly through the official website.
- The property can export all its own reservations, guest data and financial records in documented formats.
- Every important action is attributable to a user or integration and stored in an audit log.
- OTA integrations are isolated adapters and can be enabled/disabled independently.
- Management can compare direct and OTA performance once legitimate channel data is available.
- The platform can support additional properties later without a redesign.

### 3.2 Non-goals for the first release

- Rebuilding an OTA marketplace.
- Creating a new payment processor, card vault or banking system.
- Scraping OTA websites or automating OTA extranet logins.
- Assuming access to Booking.com, Airbnb, Agoda, Expedia or Accor APIs without written approval.
- Replacing Accor-mandated systems before the operator approves the change.
- Full accounting/ERP replacement.
- Biometric access control or sensitive identity recognition.
- AI deciding prices or making guest eligibility decisions without human review.

### 3.3 Success measures

- All approved physical units and accommodation types reconciled against the signed inventory register.
- 100% of active internal reservations have a source, status, dates, guest count and inventory allocation.
- No duplicate confirmed reservation for the same sellable unit/date range.
- Availability and price calculations are deterministic and auditable.
- A direct booking can be created, paid/marked as payable, confirmed, modified, cancelled and refunded/adjusted according to policy.
- Staff can complete arrivals, departures, housekeeping and maintenance workflows.
- Each integration shows its status, last successful sync, last error and last reconciliation.
- Daily database backup and tested restore procedure.
- No critical or high severity security findings before live guest data is enabled.

---

## 4. Product modules

### 4.1 Management overview

Show operational KPIs with date and filter context:

- Occupancy percentage.
- Available / occupied / blocked / out-of-order units.
- Arrivals, departures, in-house guests and expected arrivals.
- Confirmed bookings, cancellations, no-shows and modifications.
- Gross room revenue, net room revenue and collected payments (keep separate).
- ADR (Average Daily Rate) and RevPAR (Revenue per Available Room), with definitions visible.
- Revenue by source/channel, unit type, rate plan and stay date.
- Booking lead time and length of stay.
- Housekeeping backlog and rooms waiting for inspection.
- Maintenance incidents affecting sellable inventory.
- Unpaid balances, failed deposits and refunds awaiting action.
- Connector health and reservations awaiting manual reconciliation.

Filters: property, date range, booking creation date vs stay date, unit type, channel, rate plan and booking status.

### 4.2 Reservation management

- Reservation inbox across all connected sources and internal direct bookings.
- Calendar / room-plan views: day, week, month and timeline.
- Search by booking reference, guest name, email, phone, unit, channel and date.
- Create a manual/front-desk reservation.
- Update guest count, dates, assigned unit, notes and approved rate adjustments.
- Amend/cancel/no-show workflows with reasons and audit trail.
- Record deposits, balances, payments, refunds and payment references.
- Store channel confirmation IDs separately from the platform's own reservation ID.
- Track reservation status history and synchronization status.
- Support split stays, room moves and linked reservations where operationally approved.
- Support group bookings / room blocks as a later feature.

Suggested reservation lifecycle:

`INQUIRY → QUOTED → HOLD → PENDING_PAYMENT → CONFIRMED → CHECKED_IN → CHECKED_OUT`

Alternative terminal or exception states:

`EXPIRED`, `CANCELLED`, `NO_SHOW`, `REJECTED`, `WAITLISTED`.

Do not treat a quote or temporary hold as a confirmed reservation. State transitions must be controlled by server-side rules.

### 4.3 Accommodation and inventory

Separate the **type** of accommodation from a **physical unit** and from the **inventory pool** sold on a channel.

Examples:

- Property: Lunja Village.
- Zone: Chalet area.
- Building: Chalet block / named building.
- Unit type: Two-bedroom chalet.
- Physical unit: CH-023.
- Rate plan: Flexible breakfast included.
- Channel product: Booking.com room/rate ID (once approved).
- Inventory pool: five equivalent units sold under a pooled room category.

Features:

- Building/zone/floor/unit hierarchy.
- Unit type, room configuration, guest capacity, bed configuration and amenities.
- Photos and approved guest-facing descriptions.
- Accessibility attributes.
- Unit status: active, inactive, owner use, maintenance, out of order, renovation, inspection.
- Operational notes that are not exposed to guests.
- Physical-unit assignment or pooled inventory allocation.
- Unit-to-channel listing mapping with effective dates.
- Owner/management agreement metadata where relevant.
- Inventory restrictions by date and rate plan.

### 4.4 Rates and revenue rules

- Base rate by unit type and rate plan.
- Seasonal and date-range pricing.
- Weekend and weekday rules.
- Occupancy-based price adjustments (optional, transparent and bounded).
- Minimum/maximum length of stay.
- Closed to arrival / closed to departure.
- Advance booking window.
- Child/extra guest charges.
- Meal plan, package and add-on pricing.
- Cancellation and refund policies.
- Non-refundable / flexible rate plans.
- Promotions and discount codes.
- Channel-specific price overrides only where legally and contractually allowed.
- Taxes and fees displayed separately and consistently.
- Rate audit history showing who changed what, when and why.

Do not launch automated dynamic pricing in the MVP. Start with manually managed, approved rate plans and a clear audit trail.

### 4.5 Direct booking engine

A mobile-first booking experience embedded in or linked from `lunjavillage.com`.

Guest flow:

1. Choose arrival/departure dates.
2. Choose adults, children and child ages where required.
3. Search available accommodation types.
4. Compare room/unit features, occupancy, photos, policies and total price.
5. Select rate plan and optional extras.
6. Enter guest/contact details.
7. Accept the booking terms and privacy information.
8. Pay using an enabled method or select an approved pay-at-property / bank-transfer option.
9. Receive booking reference and confirmation/next steps.
10. Manage the reservation using a secure, expiring link or verified guest login.

Requirements:

- Arabic (RTL), French and English support. Start with approved French/English content if translations are not ready; do not publish machine-translated legal copy without review.
- Currency in MAD by default. Other currencies may be display-only until payment and accounting rules are confirmed.
- Transparent total price, taxes, fees, cancellation rules and payment timing before confirmation.
- Accessible labels, keyboard navigation, good contrast and responsive layouts.
- Search-engine-friendly property/accommodation pages and structured data only where truthful.
- Rate and availability must come from the same authoritative service used by the staff dashboard.
- A quote must be revalidated before a booking hold is created.
- Never reveal unit-level private operational information.

### 4.6 Guest profiles and CRM

- Guest profile and deduplication by carefully normalized contact information.
- Name, preferred language, contact details and communication preferences.
- Guest stay history and linked reservations.
- Guest requests, service notes and complaint history with role-based visibility.
- Marketing consent separate from operational booking notices.
- Identity-document metadata and restricted document storage, only if legally required and approved.
- Guest export, correction and deletion/retention workflows where applicable.

Do not use passport/CIN values as general search keys or expose them to broad staff roles.

### 4.7 Front desk

- Expected arrivals and departures.
- Check-in readiness and room assignment.
- Guest identity verification workflow.
- Individual accommodation bulletin workflow and required tele-declaration support, subject to official procedures and approvals.
- Deposit / outstanding balance confirmation.
- Key handover notes and guest instructions.
- Early check-in / late checkout approval and fee rules.
- Room move, extension and departure workflows.
- Printed/PDF documents where approved.

### 4.8 Housekeeping

- Room status: clean, dirty, in progress, inspected, do not disturb, out of service.
- Daily room assignment by staff member/team.
- Priorities for arrivals, stayovers and departures.
- Linen / amenity checklist if management requests it.
- Issue reporting with photos, restricted access and timestamps.
- Inspection sign-off.
- Offline-friendly mobile layout if practical.

### 4.9 Maintenance and asset management

- Maintenance ticket linked to a unit or resort asset.
- Category, urgency, description, images, assigned technician, due date and status.
- Preventive maintenance calendar.
- Unit out-of-order block that immediately affects availability.
- Parts/material notes and cost fields.
- Completion verification.
- Audit trail of who made a unit sellable again.

### 4.10 Folios, payments and billing

- Reservation folio with room charges, taxes, extras, restaurant/POS charges, adjustments and payments.
- Payment method: cash, bank transfer, payment provider reference, card terminal reference, other approved method.
- Deposit, balance, refund, chargeback/exception and reconciliation statuses.
- Receipt and invoice numbering under a management-approved series.
- Separate gross, tax, net and collected amounts.
- Daily cash close and cashier shift reconciliation.
- OTA gross reservation value, commission and net settlement recorded separately when supported by authorized statements/API data.

**Payment security:** never store PAN, CVV, magnetic-stripe data or raw card credentials. A free-to-use API does not mean acquiring or card-processing is free. Keep online card payments disabled until a compliant provider and its fees are approved. The platform must also work with cash, bank transfer or pay-at-property where the hotel's policy allows it.

### 4.11 Resort extensions (later phases)

- Restaurant and bar POS.
- Charge approved POS transactions to a guest folio.
- Activities, excursions, sports, aquapark or other bookable experiences.
- Conference rooms, events, group enquiries, quotations and deposits.
- Staff shifts, assignments and operational checklists.
- Inventory / stock for consumables and F&B if requested.
- Review and reputation monitoring, only through approved APIs or manual staff workflows.

Do not assume all services or facilities are currently operating merely because they appear in a public description.

---

## 5. Architecture

### 5.1 High-level design

Start with a **modular monolith**, not microservices. One well-structured backend and one relational database are easier to secure, deploy, back up and maintain for one property. The background worker can be a separate process using the same codebase.

```mermaid
flowchart TB
  Guest[Guest / Website] --> Web[Next.js Public Booking UI]
  Staff[Hotel Staff] --> Admin[Next.js Admin Dashboard]
  Web --> API[Application API / Modular Monolith]
  Admin --> API
  API --> PG[(PostgreSQL)]
  API --> Cache[(Redis - optional)]
  API --> Worker[Background Worker]
  Worker --> PG
  Worker --> Notify[In-app / email adapter]
  API --> Storage[Local or self-hosted object storage]
  API --> Connectors[Integration Adapter Layer]
  Connectors -. approved production APIs only .-> OTA[OTA / CRS APIs]
  Connectors -. optional iCal, limited and delayed .-> Calendar[iCal feeds]
  API --> Audit[Append-only Audit Events]
  Audit --> PG
```

### 5.2 Suggested free/open-source stack

| Layer | Suggested technology | Notes |
|---|---|---|
| Language | TypeScript | Shared types and validation |
| Web UI | Next.js + React | Public website and staff dashboard |
| UI styling | Tailwind CSS + accessible component primitives | Keep design system owned in repository |
| API | Fastify or NestJS | Choose one; avoid parallel frameworks |
| Database | PostgreSQL | Authoritative booking and inventory database |
| ORM/query layer | Prisma or Drizzle | Choose one and standardize migrations |
| Validation | Zod | Validate API inputs and outputs |
| Authentication | Better Auth or a self-hosted equivalent | Verify current licence and security posture before adoption |
| Jobs | BullMQ | Requires Redis; use only for async jobs and retries |
| Cache/queue | Redis or Valkey | Optional for MVP; PostgreSQL can handle initial workload |
| Realtime | Server-Sent Events or WebSockets | Use for reservation/room status updates; always persist events in DB |
| File storage | Local filesystem for initial dev; self-hosted S3-compatible MinIO only if its current licence and deployment model fit | Back up separately; no public guest documents |
| Reverse proxy | Nginx or Caddy | HTTPS and request limits |
| Containers | Docker Engine / Compose | No hosted container platform dependency |
| Monitoring | Prometheus + Grafana | Self-hosted; protect dashboards |
| Error tracking | Self-hosted Sentry-compatible option or structured logs | Avoid paid cloud error tracking |
| Testing | Vitest, Playwright, Supertest | Include race/concurrency and permission tests |
| CI | GitHub Actions free tier or self-hosted runner | Check current limits; pipeline must remain runnable locally |

All component choices are proposals, not permanent commitments. Before adding a dependency, check current licensing, maintenance activity, known vulnerabilities, production restrictions and whether the needed feature requires a paid plan.

### 5.3 Deployment principles

- Deploy on an EIDEN/property-controlled server or another explicitly approved server.
- Keep production, staging and local development isolated.
- Do not use the same database for unrelated products or tenants.
- Store secrets outside Git and outside the frontend build.
- Use HTTPS only for public traffic.
- Put PostgreSQL on a private network, not directly on the public internet.
- Restrict SSH and admin endpoints; use MFA for privileged accounts.
- Run database migrations in a controlled release step.
- Back up the database and uploaded files independently.
- Encrypt backups and test restoration.
- Add health checks and alert on failed backups, queue backlogs and repeated connector errors.
- Document recovery procedures and the person responsible for each system.

### 5.4 Environment variables

An `.env.example` should contain **names and dummy values only**, never real credentials.

```dotenv
NODE_ENV=development
APP_URL=http://localhost:3000
API_URL=http://localhost:3000/api
DATABASE_URL=postgresql://app:change-me@localhost:5432/lunja_dev
REDIS_URL=redis://localhost:6379
SESSION_SECRET=replace-with-a-long-random-secret
ENCRYPTION_KEY=replace-with-a-managed-secret
STORAGE_DRIVER=local
STORAGE_PATH=./data/uploads
DEFAULT_LOCALE=fr
SUPPORTED_LOCALES=fr,en,ar
DEFAULT_CURRENCY=MAD
PROPERTY_TIMEZONE=Africa/Casablanca

# OTA connectors remain disabled until official production approval.
CONNECTOR_BOOKING_COM_ENABLED=false
CONNECTOR_AIRBNB_ENABLED=false
CONNECTOR_AGODA_ENABLED=false
CONNECTOR_EXPEDIA_ENABLED=false
CONNECTOR_ACCOR_ENABLED=false
CONNECTOR_ICAL_ENABLED=false
```

Do not put actual secrets into this README, issue trackers, screenshots, frontend environment variables or chat messages.

---

## 6. Domain model and database design

### 6.1 Data modelling rules

- Use UUIDs (or another stable non-sequential ID) for internal primary identifiers.
- Keep provider IDs in separate nullable mapping columns/tables; never use an OTA ID as the internal primary key.
- Store timestamps in UTC; render using the property timezone `Africa/Casablanca`.
- Store money as integer minor units where appropriate or exact `NUMERIC`, never binary floating point.
- Store ISO currency codes (`MAD`, `EUR`, etc.).
- Date-only stay dates should be SQL `DATE`; timestamps should be `TIMESTAMPTZ`.
- Keep guest PII out of logs and analytics events.
- Separate reservation status from payment status, housekeeping status and connector sync status.
- Store all important state changes as auditable events.
- Use soft deletion only where it is appropriate; retention/legal deletion must be handled by explicit policy, not indefinite soft-delete.

### 6.2 Core entities

| Entity / table | Purpose | Important fields (indicative) |
|---|---|---|
| `organizations` | EIDEN/product operator or client organization | `id`, `name`, `legal_name`, `status` |
| `properties` | A hotel/resort | `id`, `organization_id`, `name`, `address`, `timezone`, `currency`, `status` |
| `property_settings` | Policy and operational configuration | `property_id`, `check_in_time`, `check_out_time`, locale, tax config |
| `users` | Staff / system users | identity, email, password hash/provider subject, status |
| `roles` / `permissions` | RBAC model | scoped role and permission definitions |
| `user_property_roles` | User-to-property assignment | `user_id`, `property_id`, `role_id` |
| `zones` / `buildings` | Physical property hierarchy | property, parent, code, name |
| `unit_types` | Saleable accommodation type | capacity, configuration, description, amenities |
| `units` | Physical accommodation unit | unit code, type, building, operational status |
| `inventory_pools` | Pooled equivalent inventory | unit type, pool size, allocation rules |
| `unit_ownership_records` | Unit ownership/management metadata | owner reference, agreement dates, authorized operator |
| `channels` | OTA/direct/manual source definitions | code, name, connector type, status |
| `channel_accounts` | Authorized channel account config | channel, property, status, encrypted secret reference |
| `channel_listings` | External listing/property/room/rate mapping | external IDs, unit/pool mapping, effective dates |
| `rate_plans` | Flexible/non-refundable etc. | code, cancellation terms, meal plan, payment terms |
| `rate_calendar` | Date-based prices/restrictions | unit type, rate plan, date, amount, rules |
| `availability_blocks` | Maintenance, owner use, admin blocks | unit/pool, date range, reason, source |
| `guests` | Guest profile | name, contacts, language, consent flags |
| `guest_documents` | Restricted identity document metadata | storage key, type, issuer/country if needed, access log, retention date |
| `reservations` | Booking aggregate | internal ref, source, dates, status, totals, currency |
| `reservation_items` | Accommodation / service lines | unit type, unit/pool allocation, quantity, dates, guests |
| `reservation_guests` | Guest-to-reservation roles | primary, adult, child, occupant |
| `reservation_status_events` | Reservation state history | from/to, reason, actor, timestamp |
| `inventory_holds` | Temporary checkout/quote holds | inventory key, date range, expiry, token |
| `payments` | Payment records/references | amount, currency, type, status, provider reference |
| `refunds` | Refund records | payment, amount, reason, state |
| `folios` / `folio_lines` | Guest account and charge lines | reservation, charge type, tax, amount |
| `invoices` | Invoice metadata and line items | series, number, date, amounts, legal fields |
| `housekeeping_tasks` | Cleaning workflow | unit, priority, assigned user, status |
| `maintenance_tickets` | Repairs and asset issues | unit/asset, priority, state, evidence |
| `assets` | Resort equipment/facilities | code, location, maintenance interval |
| `pos_outlets` / `pos_orders` | Later F&B extension | outlet, order, guest folio link |
| `activities` / `activity_bookings` | Later experiences module | activity, capacity, timeslot, booking |
| `events` / `event_bookings` | Later conference/events module | room, date/time, capacities, quotation |
| `webhook_inbox` | External event deduplication | provider, event ID, payload hash, state |
| `sync_jobs` | Connector job tracking | connector, operation, retry, error code |
| `audit_events` | Security/operational audit | actor, action, entity, before/after diff, IP metadata where lawful |
| `notifications` | In-app messages | recipient, template, status |

### 6.3 Physical unit vs pooled inventory

This distinction is essential for Lunja.

**Physical-unit inventory:** one listing/reservation maps to a known unit (for example, chalet CH-023). The system must prevent overlapping stays for that unit.

**Pooled inventory:** a category has a limited number of equivalent units (for example, six equivalent two-bedroom apartments) and the exact unit is assigned later. The system must decrement the pool for each stay date and allocate a physical unit before the operational deadline.

Do not mix these allocation modes implicitly. Every unit type/pool must declare its allocation strategy.

### 6.4 Reservation and availability invariants

- A confirmed reservation must consume inventory for every night in `[check_in, check_out)`.
- Check-out date is exclusive for room-night calculations.
- A hold has an expiry and cannot consume stock indefinitely.
- A confirmed reservation must never exceed unit capacity or pool capacity.
- Unit blocks and out-of-order periods must count against availability.
- A cancelled/expired hold must release inventory exactly once.
- Replayed events must not create duplicate bookings or duplicate payment lines.
- A reservation's money snapshot should preserve the accepted rate/taxes even if the live rate changes later.
- The platform must use a database transaction and locking/constraint strategy when allocating the final unit.
- External channel reservations must be imported idempotently using `(provider, external_reservation_id)` uniqueness.

Recommended implementation: transactional allocation service using PostgreSQL row locks or an equivalent concurrency-safe mechanism; test two guests trying to book the last unit at exactly the same time. Consider PostgreSQL exclusion constraints for non-overlapping physical-unit stays, with a clear design for cancelled states and date ranges.

---

## 7. Internal API and backend modules

Use versioned JSON APIs, e.g. `/api/v1/...`. Validate every request and response. Return consistent errors with a machine-readable error code and a trace/request ID.

Suggested module boundaries:

- `auth`: login, logout, sessions, MFA, password reset, account recovery.
- `organizations`: organization and property tenancy.
- `properties`: property profile and configuration.
- `inventory`: unit types, units, blocks, pools and availability.
- `rates`: rate plans, calendars, rules, taxes and promotions.
- `booking`: search, quote, hold, confirm, modify and cancel.
- `reservations`: reservation management and lifecycle.
- `guests`: guest profiles, consent and restricted records.
- `frontdesk`: arrivals, departures, check-in and check-out.
- `housekeeping`: tasks and status.
- `maintenance`: tickets, assets and out-of-order inventory.
- `folios`: charges, payments, receipts, adjustments and refunds.
- `invoices`: invoice numbering and document rendering.
- `channels`: connector registry, mapping and health.
- `integrations`: webhook intake, sync jobs, retry and reconciliation.
- `reports`: read-optimized management views.
- `audit`: immutable operational/security event history.

Example public/internal endpoints (final endpoint naming can change, but semantics should remain):

```text
GET    /api/v1/public/search
POST   /api/v1/public/quotes
POST   /api/v1/public/holds
POST   /api/v1/public/bookings
GET    /api/v1/public/bookings/:publicToken
POST   /api/v1/public/bookings/:publicToken/cancel-request

GET    /api/v1/reservations
POST   /api/v1/reservations
GET    /api/v1/reservations/:id
PATCH  /api/v1/reservations/:id
POST   /api/v1/reservations/:id/confirm
POST   /api/v1/reservations/:id/cancel
POST   /api/v1/reservations/:id/check-in
POST   /api/v1/reservations/:id/check-out

GET    /api/v1/inventory/calendar
POST   /api/v1/inventory/blocks
GET    /api/v1/rates/calendar
POST   /api/v1/rates/calendar

GET    /api/v1/housekeeping/tasks
POST   /api/v1/housekeeping/tasks
PATCH  /api/v1/housekeeping/tasks/:id
POST   /api/v1/maintenance/tickets

GET    /api/v1/channels
GET    /api/v1/channels/:id/health
POST   /api/v1/integrations/webhooks/:connector
GET    /api/v1/integrations/jobs
POST   /api/v1/integrations/jobs/:id/retry
```

Do not make any public endpoint accept an OTA credential or a raw payment card number.

---

## 8. Channel Manager and OTA integrations

### 8.1 Core design principle

The internal PMS must be the source of truth for the property's authorized inventory, rates and reservation operations. Each OTA connector is an adapter that translates provider-specific concepts into the platform's canonical model.

Do **not** hard-code provider-specific logic into reservation or availability services.

Each connector should implement an interface similar to:

```ts
interface ChannelConnector {
  validateCredentials(): Promise<ConnectorHealth>;
  fetchListings(): Promise<ExternalListing[]>;
  fetchReservations(cursor?: string): Promise<ReservationImportResult>;
  pushAvailability?(changes: AvailabilityChange[]): Promise<SyncResult>;
  pushRates?(changes: RateChange[]): Promise<SyncResult>;
  pushRestrictions?(changes: RestrictionChange[]): Promise<SyncResult>;
  acknowledgeReservation?(externalId: string): Promise<void>;
  healthCheck(): Promise<ConnectorHealth>;
}
```

The interface is illustrative. Use provider-specific capability flags because not every OTA exposes identical functions or supports every write/read operation.

### 8.2 Research snapshot: provider-by-provider

| Provider | Official route / current finding | Free-only status | Implementation decision |
|---|---|---|---|
| Booking.com | Connectivity Partner APIs support rates, availability and reservations. The public Connectivity Portal currently says onboarding of new connectivity providers is paused until further notice. Individual properties cannot connect directly; Booking.com directs properties to an existing Channel Manager. | No new-provider production approval currently available through the normal public path. Do not assume an exception or zero fee. | Build a mock/test adapter only. Apply/ask for an exception only if Booking.com confirms in writing. Never scrape Extranet. |
| Airbnb | Airbnb works with recognized software partners. Its official API terms are organization-level terms; partner access and scopes are controlled. Official iCal calendar import/export exists, but refresh is approximately every 3 hours and calendar feeds do not provide a complete reservation/rate/inventory API. | No public, guaranteed, zero-fee production API entitlement verified. iCal is a free but limited workaround. | Build connector abstraction and iCal import/export for selected units; clearly label delayed sync. Apply through official software-partner/partner channels. |
| Agoda | Agoda Supply developer portal says first-time connectivity providers should submit its new-partner questionnaire. Agoda reviews submissions and gives no guaranteed onboarding timeline. APIs are intended for connectivity partners managing ARI and reservations. | Submission is available; free production connectivity is not guaranteed by the public onboarding page. | Submit the partner questionnaire and ask for written zero-cost conditions before implementation. Build mock adapter meanwhile. |
| Expedia Group | Expedia's connectivity hub accepts inquiries from PMS/Channel Manager/CRS providers. It describes contact, PCI/licence review, technical consultation, development/testing/soft launch, then go-live. It says individual properties cannot connect directly. | No guaranteed zero-fee integration or certification. Commercial/API licence and PCI requirements need written clarification. | Submit one technology-provider inquiry only after the demo is mature; ask if a Lunja-only private deployment qualifies and whether all costs can be zero. |
| Accor | Accor Developer Portal offers free API registration/test keys. Its API terms state APIs are free subject to limits; use beyond limits can require express consent and may involve additional terms/charges. The public Availability Hub is primarily an offer/availability search surface and must not be confused with an Accor hotel PMS/channel write API. Production requires Accor validation/certification. | Public developer APIs may be free, but they do not automatically grant access to push C477's room inventory or bookings. No free supply-side PMS integration is confirmed. | Register for free test APIs and investigate only the exact scopes needed. Obtain operator and Accor written confirmation before calling this a live channel integration. |
| Yanolja Cloud Solution / IPMS247 | Lunja's official website currently redirects its reservation CTA to an IPMS247 booking engine. YCS provides a sandbox, but its current docs state that the YCS API is a paid add-on for live YCS PMS properties. | Production API does not meet the zero-fee rule unless YCS gives written no-cost access. | Do not make YCS API a required dependency. Do not assume the existing engine equals an active, accessible YCS API subscription. |

**Important:** public API access, sandbox credentials, provider certification, access to a hotel's supply data, and live OTA distribution are five different things. A free developer key may allow product/catalog/offer search but not reservation write access for Lunja.

### 8.3 Official provider URLs

- Booking.com Connectivity Portal: <https://connect.booking.com/>
- Booking.com Connectivity API documentation: <https://developers.booking.com/connectivity/docs>
- Booking.com going-live requirements: <https://developers.booking.com/connectivity/docs/going_live>
- Airbnb Software Partners: <https://www.airbnb.com/software-partners>
- Airbnb API Terms: <https://www.airbnb.co.uk/help/article/3418>
- Airbnb calendar synchronization: <https://www.airbnb.com/help/article/99>
- Agoda Supply Developer Hub: <https://developer.agoda.com/supply>
- Agoda tech partner onboarding: <https://developer.agoda.com/supply/docs/how-to-become-a-partner>
- Expedia Group Lodging Connectivity Hub: <https://developers.expediagroup.com/supply/lodging>
- Accor Developer Portal: <https://developer.accor.com/>
- Accor API Terms: <https://developer.accor.com/terms_of_service>
- Accor API portfolio: <https://developer.accor.com/api-portfolio>
- YCS API overview: <https://developers.yanoljacloudsolution.com/docs/about-ycs-api>
- YCS API subscription pricing/access process: <https://developers.yanoljacloudsolution.com/docs/request-a-subscription>

### 8.4 Zero-fee partner application policy

For every provider, EIDEN/the authorized applicant should explicitly ask for:

1. Eligibility of a privately developed PMS/Channel Manager.
2. Eligibility of a single-property deployment for Lunja Village.
3. Eligibility of a multi-property-capable product where the first customer is Lunja.
4. API sandbox access and test property access.
5. API production credentials and all data scopes needed.
6. Certification requirements and any annual/recurring test requirements.
7. Onboarding, integration, certification, API, connectivity and support fees.
8. Minimum property count, room count, volume or commercial requirements.
9. PCI/PII/security requirements and audit obligations.
10. SLA, rate limits, webhook limits and support response times.
11. Whether the property owner/operator must sign a separate authorization.
12. Whether the provider permits EIDEN to operate/maintain the connector for Lunja.

**Acceptance rule:** no provider integration is marked “approved” until the zero-fee condition is confirmed in writing, the contract/terms are reviewed and the provider issues production credentials. If any required component has a fee, leave that connector disabled.

### 8.5 iCalendar fallback

Airbnb and some other booking platforms support iCal feeds. The platform may provide:

- Import of external `.ics` feeds.
- Export of availability blocks and confirmed reservation date blocks.
- Polling and feed refresh logs.
- Source URL encryption and restricted admin access.
- Duplicate event handling using UID/DTSTAMP and source identity.

Limitations:

- Calendar sync is not a complete reservation API.
- It does not reliably carry full guest details, pricing, payment, rate restrictions or modification semantics.
- Airbnb states synced calendars update every three hours; refresh can be delayed and the source platform controls refresh frequency.
- iCal is unsuitable as the only double-booking control for high-volume shared inventory.

Use iCal only on explicitly mapped listings and only after a documented risk acceptance. For unconnected OTAs, keep a manual operating procedure: staff enter the reservation into the PMS immediately and update affected channel calendars in the OTA's authorized interface. Consider limiting allotment or closing inventory if the team cannot safely maintain manual updates.

### 8.6 Connector reliability requirements

- Each external event must be authenticated and signature-verified where supported.
- Store raw payloads only as long as needed and redact PII in debug views/logs.
- Deduplicate webhook and polling imports using provider event/reservation IDs.
- Use idempotency keys for outbound operations where supported.
- Retry transient failures with exponential backoff and jitter.
- Do not retry permanent validation/auth errors indefinitely.
- Use provider cursors, timestamps or sequence numbers correctly.
- Reconcile bookings and inventory periodically where provider terms/API allow it.
- Track last successful import/export, queue age, last error, next retry and manual intervention state.
- Send an alert for failed bookings, stale availability, credential expiry and repeated rate limits.
- Never silently mark a connector healthy if the last sync is stale.
- Provide a kill switch to disable writes immediately.

---

## 9. Direct booking and availability logic

### 9.1 Search and quote

For a requested date range and guest count:

1. Validate dates and occupancy.
2. Load applicable unit types/rate plans.
3. Exclude inactive, blocked and out-of-order inventory.
4. Calculate physical-unit conflicts or pooled inventory capacity for every night.
5. Apply occupancy, child, tax, discount and cancellation rules.
6. Return an itemized quote with expiry time.
7. Revalidate before creating a hold or confirming a booking.

### 9.2 Safe booking process

```mermaid
sequenceDiagram
  participant G as Guest
  participant W as Booking Website
  participant A as Booking API
  participant D as PostgreSQL
  G->>W: Search dates and guests
  W->>A: Request quote
  A->>D: Read rates and availability
  D-->>A: Available options
  A-->>W: Quote with expiry
  G->>W: Select option and continue
  W->>A: Create hold (idempotency key)
  A->>D: Begin transaction + lock inventory
  A->>D: Revalidate availability and create hold
  D-->>A: Hold created or sold out
  A-->>W: Hold result
  G->>W: Confirm details / payment choice
  W->>A: Confirm booking
  A->>D: Commit reservation + inventory consumption
  A-->>W: Confirmation reference
```

### 9.3 Booking reliability

- Use an idempotency key on quote-to-hold and confirm requests.
- A repeated confirm request must return the same booking, not create a duplicate.
- Holds must expire and release inventory in a reliable scheduled job.
- Ensure the final booking and inventory consumption happen in one transaction.
- Never trust the price from a browser; calculate the total server-side.
- Never rely on a client-side disabled button to prevent double submission.
- Store a price breakdown snapshot on the confirmed reservation.
- Use a unique public booking token with high entropy and limited scope.
- Send confirmation only after the transaction commits.

---

## 10. Security requirements

### 10.1 Authentication and authorization

- Staff accounts are individually assigned; no shared reception login.
- Role-based access control with property-level scoping.
- MFA mandatory for super-admin, manager, finance and integration-admin accounts.
- Secure session cookies: `HttpOnly`, `Secure`, appropriate `SameSite`, short-lived session and server-side revocation.
- Rate-limit login, password reset, public booking and guest lookup endpoints.
- Passwords hashed with Argon2id (or a current, reviewed password hashing scheme).
- Protect against IDOR: every record lookup checks property/tenant scope and permission.
- Restrict bulk guest export and document download.
- Revoke sessions and secrets immediately when staff leave or access changes.

### 10.2 Secrets and integrations

- Store secrets in server environment/secret manager, never source control.
- Encrypt provider credentials at rest using authenticated encryption and a key held separately from the database.
- Rotate keys and document rotation procedure.
- Never send secrets to browser code or logs.
- Separate sandbox and production credentials.
- Use separate accounts/credentials per property and provider where possible.
- Keep a credential-owner and expiry register.
- Log only secret metadata (provider, credential reference, rotation date), not secret values.

### 10.3 Application security

- TLS for all external traffic.
- Secure headers and strict Content Security Policy where practical.
- CSRF protections for cookie-authenticated state-changing requests.
- SQL injection protection through parameterized queries/ORM.
- XSS escaping and safe rich-text rendering.
- Upload validation, file size limits, MIME sniffing and malware scanning where available.
- SSRF protections for URL-based imports (especially iCal URLs): block private/link-local/metadata IP ranges, DNS rebinding and unsafe redirects.
- Webhook signature validation and request timestamp/replay protections.
- Audit critical administrative actions.
- Dependency scanning and security patch process.
- Regular restore drills and vulnerability review.

### 10.4 Privacy-by-design

- Collect only information required for booking, accommodation operations or legal reporting.
- Separate operational messages from marketing consent.
- Set retention periods per data category.
- Restrict passport/CIN and identity document access to staff who need it.
- Avoid placing identity documents in ordinary application logs or public object paths.
- Record access to sensitive guest documents.
- Provide procedures to correct guest details and handle data subject requests.
- Keep test data synthetic and anonymized.

---

## 11. Morocco legal and operational considerations

> This section is a software requirements summary, not legal advice. The property operator must validate applicability with Moroccan counsel and the relevant authorities before production use.

### 11.1 Tourism accommodation registration — Law 80-14

Morocco's Law 80-14 includes requirements concerning the daily declaration of arrivals and accommodation guests. Articles 36–38 address electronic tele-declaration, identity document production, an individual accommodation bulletin and retention/availability of the bulletins.

The implementing Decree No. 2-15-865 describes tele-declaration after arrivals/departures and includes registration/authentication requirements for the official system. Do not assume that building a custom PMS automatically provides a legal tele-declaration connection. Obtain the current official procedure, technical specification, credentials and authority approval from the operator/competent services.

Software requirements:

- Check-in workflow that can capture the legally required data.
- Individual accommodation bulletin generation/recording if required.
- Secure export or integration workflow for official tele-declaration, only by an approved method.
- Operational queue showing guests whose declarations are pending, submitted, failed or reconciled.
- One-year bulletin retention requirement as described in Article 38, subject to counsel confirming current applicability and any other retention obligations.
- Fallback procedure if the official declaration service is unavailable.
- Restrict access and keep a log of declarations and corrections.

Official sources:

- Law 80-14 PDF: <https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n%C2%B080-14-Fr.pdf>
- Decree 2-15-865 (tele-declaration): <https://mtaess.gov.ma/wp-content/uploads/2024/09/Decret-n%C2%B02-15-865-teledeclaration.pdf>

### 11.2 Personal data — Law 09-08 and CNDP

Guest names, contact details, identity information, stay records and payment-related references are personal data. Law 09-08 and CNDP procedures must be reviewed before live data are loaded.

The project must determine:

- Which legal entity is the data controller (property owner/operator, EIDEN or another entity).
- Whether EIDEN is a processor/service provider and what written data-processing agreement is required.
- Whether the relevant processing requires prior declaration or authorization.
- Which purposes, categories of data, recipients and retention periods are involved.
- Whether data are hosted or accessed outside Morocco.
- Whether international transfer authorization/notification is required.
- How access, rectification, opposition and other applicable rights will be supported.

CNDP states that the F118 international-transfer request depends on the underlying processing having been declared/authorized as required. Do not select a foreign cloud location or expose guest data to an external AI/service provider without a documented legal assessment.

Official sources:

- CNDP Law 09-08: <https://www.cndp.ma/wp-content/uploads/2023/11/Loi-09-08-Fr.pdf>
- CNDP processing notification: <https://www.cndp.ma/notifier-un-traitement/>
- CNDP international data transfer: <https://www.cndp.ma/transfert-de-donnees-a-letranger/>

### 11.3 Payments and invoicing

- Confirm the hotel's legal invoice requirements, numbering series, tax treatment, tourist taxes, deposit rules and refund rules with the accountant.
- Do not invent tax rates or invoice fields.
- Support manual payment records and reconciliation independently from a card gateway.
- If online card payment is enabled, use a compliant acquiring/PSP provider and its hosted or tokenized flow. Transaction fees may remain even if the integration code is free.
- Never store full card data or CVV.

### 11.4 Unit ownership and operating rights

Because public OTA listings can refer to individually managed apartments, confirm the property owner's and hotel's right to sell, allocate and synchronize every unit. Obtain copies/metadata of the relevant management agreements and permitted operating dates. Do not include an individual owner's private listing in the hotel's central inventory without authorization.

---

## 12. Roles and permissions

Suggested role templates (customizable per property):

| Role | Main access |
|---|---|
| Platform super admin | Platform configuration, tenants and technical operations; no routine access to guest documents by default |
| Property owner / asset manager | Approved property-level financial and operational overview; restricted guest PII |
| General manager | All property operations and reports |
| Reservations manager | Rates, bookings, channel mapping and reservation changes |
| Front desk | Arrivals, departures, guest profiles and folios within assigned property |
| Revenue manager | Rate plans, restrictions, occupancy and channel performance |
| Housekeeping supervisor | Room statuses, cleaning assignments and inspections |
| Housekeeper | Assigned task list and limited unit details |
| Maintenance manager | Maintenance tickets and out-of-order unit workflow |
| Finance / cashier | Payments, folios, invoices, refunds and cash close |
| F&B staff | POS and approved guest folio charges only |
| Integration administrator | Connector configuration and sync health; secret values hidden after creation |
| Auditor / read-only | Approved read-only reports and audit records |

Permission checks must happen server-side. Hiding a button in the UI is not authorization.

---

## 13. UI / UX direction

### 13.1 General design principles

- Premium, calm hospitality interface rather than a generic admin template.
- Clear operational density: staff should be able to scan a room plan quickly.
- Desktop-first for reception/management, responsive for housekeeping on mobile.
- Clear status colors with text/icons as well as color; never communicate status by color alone.
- Fast global search and keyboard-accessible actions.
- Consistent date and currency formatting.
- Confirm destructive or financially material actions.
- Avoid overly complex screens; split daily operations from configuration.

### 13.2 Navigation proposal

```text
Overview
Reservations
  - Reservation inbox
  - Calendar / room plan
  - Group bookings (later)
Inventory
  - Buildings & zones
  - Accommodation types
  - Physical units
  - Availability blocks
Rates & Offers
  - Rate plans
  - Rate calendar
  - Promotions
Guests
Front Desk
  - Arrivals
  - In-house
  - Departures
Housekeeping
Maintenance
Finance
  - Folios
  - Payments
  - Refunds
  - Invoices
  - Cash close
Distribution
  - Channels
  - Listing mappings
  - Sync activity
  - Connector health
Resort Services (later)
Reports
Settings
  - Property profile
  - Users & roles
  - Policies
  - Taxes
  - Integrations
  - Audit log
```

### 13.3 Key screens to design before implementation

1. Executive dashboard.
2. Reservation inbox and detailed reservation drawer/page.
3. Room plan calendar.
4. Accommodation type and physical unit management.
5. Rate calendar.
6. Guest profile.
7. Front desk arrivals/departures.
8. Housekeeping board.
9. Maintenance ticket queue.
10. Folio/payment/invoice view.
11. Channel connection list and listing mapping.
12. Sync logs/reconciliation dashboard.
13. Public booking search/results/checkout/confirmation.
14. Role and permission editor.

---

## 14. Reporting and analytics

Define metrics before coding so numbers are consistent across dashboard and exports.

| Metric | Definition / decision |
|---|---|
| Occupancy | Occupied sellable room-nights divided by available sellable room-nights; define treatment of complimentary/owner-use/out-of-order units |
| ADR | Room revenue divided by rooms sold; specify whether taxes and packages are excluded |
| RevPAR | Room revenue divided by available room-nights; align definition with the hotel's accounting practice |
| Gross booking value | Total accepted booking value before channel commission/refunds, using an explicit inclusion rule |
| Net room revenue | Revenue after defined discounts/refunds/commissions, avoiding mixed accounting definitions |
| Cancellation rate | Cancelled bookings divided by a defined booking cohort; distinguish cancellation date from stay date |
| Lead time | Booking-created date to check-in date |
| Length of stay | Nights between check-in and check-out |
| Channel share | Reservation or revenue share by source, with channel attribution rules |
| Direct conversion | Confirmed direct bookings / qualified direct booking sessions, if privacy-compliant analytics exists |
| Housekeeping productivity | Completed tasks by type/shift with quality context, not a simplistic staff ranking |

Reports:

- Daily arrivals/departures/in-house.
- Occupancy forecast by date and unit type.
- Revenue by stay date and booking-created date.
- Source/channel performance.
- Rate plan performance.
- Cancellation/no-show and refund report.
- Payment collection and cash reconciliation.
- Outstanding balances.
- Unit downtime and maintenance impact.
- Housekeeping workload and completion.
- Event/restaurant reports when those modules are active.

Export CSV/XLSX/PDF only within user permissions. Every report must show filters, timezone, generated timestamp and metric definitions.

---

## 15. Development phases and delivery plan

### Phase 0 — Discovery and authorization (must happen first)

- [ ] Identify the legal owner and day-to-day operator.
- [ ] Confirm whether EIDEN is vendor, operator, co-developer or product owner.
- [ ] Confirm the Accor relationship and any mandated technology stack.
- [ ] Inventory every physical accommodation unit.
- [ ] Resolve 104 + 180 + 210 vs 284 discrepancy.
- [ ] Obtain ownership/management rights for each unit and channel listing.
- [ ] Obtain current PMS/CRS/booking-engine/channel-account information.
- [ ] Export/migrate current and future reservations through authorized methods.
- [ ] Confirm policies, taxes, payments, invoice requirements and legal processes.
- [ ] Conduct CNDP/data residency/legal assessment.
- [ ] Confirm hosting and backup budget/constraints.

**Exit criterion:** signed discovery document and approved inventory register. No production development should encode assumed room counts or ownership rights.

### Phase 1 — Foundation

- [ ] Repository, CI and environment configuration.
- [ ] Authentication, MFA and role/property scoping.
- [ ] PostgreSQL schema and migration framework.
- [ ] Audit event framework.
- [ ] Property settings, locales, currency and timezone.
- [ ] Buildings, zones, unit types and physical units.
- [ ] Synthetic seed dataset.
- [ ] Backup and restore automation.
- [ ] Security baseline and dependency scanning.

**Exit criterion:** staff can log in securely and manage a fully synthetic property inventory.

### Phase 2 — Core PMS

- [ ] Reservation search and manual booking.
- [ ] Availability calculation and concurrency-safe allocation.
- [ ] Reservation lifecycle, amendments and cancellation.
- [ ] Room calendar / room plan.
- [ ] Rate plans and seasonal rate calendar.
- [ ] Guest profiles and data minimization.
- [ ] Front desk arrivals/departures.
- [ ] Housekeeping workflow.
- [ ] Maintenance tickets / out-of-order inventory.
- [ ] Folios, payment records and cash close.
- [ ] Management dashboard and core reports.

**Exit criterion:** hotel staff can run a complete synthetic operational day without an OTA or vendor API.

### Phase 3 — Direct booking engine

- [ ] Search and availability widget.
- [ ] Accommodation detail pages.
- [ ] Price quote and tax/policy display.
- [ ] Temporary inventory hold.
- [ ] Booking confirmation and secure reservation lookup.
- [ ] Guest emails/in-app notifications through an approved free/self-hosted route.
- [ ] Accessibility and multilingual review.
- [ ] SEO, consent and privacy pages.
- [ ] Load, concurrency and payment-flow tests.

**Exit criterion:** test guest can complete a direct booking end-to-end without external paid booking software.

### Phase 4 — Controlled property pilot

- [ ] Import only approved inventory and active reservations.
- [ ] Create staff accounts and training.
- [ ] Run in parallel with the current process for an agreed pilot period.
- [ ] Reconcile daily reservations, availability and cash.
- [ ] Test backup restore and incident procedures.
- [ ] Get written approval for cutover from management/operator.
- [ ] Switch website booking CTA only after acceptance.

**Exit criterion:** signed user acceptance and cutover plan; rollback remains possible.

### Phase 5 — OTA partner applications and connectors

- [ ] Complete a stable, multi-property-capable Channel Manager demo.
- [ ] Prepare company and product profile.
- [ ] Prepare architecture, security and privacy pack.
- [ ] Prepare test/demo property with synthetic data.
- [ ] Submit Agoda partner application.
- [ ] Submit Expedia technology-provider inquiry.
- [ ] Contact Airbnb software-partner team.
- [ ] Register for Accor public developer APIs and identify exact available scopes.
- [ ] Monitor Booking.com connectivity onboarding pause.
- [ ] Obtain written zero-fee approval and production credentials before enabling any live connector.
- [ ] Build certification tests against the provider's current requirements.

**Exit criterion:** provider-specific approval, zero-fee confirmation, signed terms, passed test suite and controlled beta. If any condition fails, keep connector disabled.

### Phase 6 — Resort extensions

- [ ] Restaurant/bar POS.
- [ ] Guest folio charging.
- [ ] Activities and experience bookings.
- [ ] Events/conference booking and quotations.
- [ ] Advanced revenue forecasting.
- [ ] Review/reputation workflows.
- [ ] Additional property support if commercially approved.

---

## 16. Testing and acceptance criteria

### 16.1 Inventory and booking

- Two concurrent users attempt to book the last unit: exactly one can confirm.
- Holds expire and release inventory even if the guest closes the browser.
- A repeated request with the same idempotency key never creates a duplicate.
- A cancelled booking releases inventory exactly once.
- A date range ending on a checkout date does not consume the checkout night.
- Owner-use, out-of-order and maintenance blocks reduce sellable availability.
- Pooled inventory decrements by quantity for every night.
- Physical unit assignments cannot overlap.
- Changing a public rate does not rewrite an already-confirmed price snapshot.

### 16.2 Permissions and privacy

- Front desk cannot access system secrets or unrestricted finance reports.
- Housekeeping cannot access guest passport files or payment details.
- A user from another property cannot access this property's records by changing IDs.
- Guest documents are inaccessible through predictable/public URLs.
- Sensitive document access is logged.
- Marketing consent is not inferred from a booking.
- Logs contain no passwords, API keys, card data or full identity documents.

### 16.3 Integration testing

- Webhook signature failures are rejected.
- Duplicate webhook delivery is idempotent.
- Out-of-order events do not roll back a newer reservation state.
- Provider rate limits are respected.
- Credential expiration is detected and alerted.
- A failed push shows an explicit error and does not silently claim success.
- Reconciliation identifies source/PMS availability differences.
- Connector kill switch stops outbound writes immediately.

### 16.4 Operational resilience

- A database backup can be restored in a clean environment.
- Application can start after a server reboot.
- Job worker can resume pending jobs safely.
- A failed notification does not undo a confirmed reservation.
- A temporary OTA outage does not prevent direct/internal bookings.
- An application deployment can be rolled back.

---

## 17. Free-only policy and cost register

### 17.1 Allowed by default

- Open-source self-hosted libraries/frameworks with acceptable licences.
- PostgreSQL and self-hosted infrastructure.
- Self-hosted observability and backups.
- Provider sandboxes that are explicitly free.
- Official public APIs whose terms confirm no fees for the exact intended scope.
- Manual operational procedures while approvals are pending.

### 17.2 Not allowed without written approval

- Paid PMS, CRS or Channel Manager subscriptions.
- Paid API plans or production add-ons.
- Paid OTA connectivity or certification fees.
- Paid hosted database/authentication/storage/monitoring/SMS/WhatsApp/email services.
- Paid AI APIs or AI-based third-party services.
- Payment gateway fees or transaction charges (these must be separately approved by the business; do not claim card processing is free).
- Proprietary packages requiring a paid licence for production.

### 17.3 Cost register

Maintain this table in the project and update before each release:

| Item | Vendor/product | Licence / fee | Recurring? | Required? | Decision |
|---|---|---:|---|---|---|
| Web framework | Next.js | Free/open source | No | Yes | Allowed after licence check |
| API framework | Fastify/NestJS | Free/open source | No | Yes | Choose one |
| Database | PostgreSQL | Free/open source | No | Yes | Allowed |
| Queue/cache | Redis/Valkey | Verify current licence/version | Potential infrastructure | Optional | Choose a compliant version |
| Hosting | Approved server | Not necessarily free | Yes | Yes for production | Must be budgeted/approved |
| Domain/DNS | Approved domain | Not necessarily free | Often annual | Public site | Existing domain may be reused with authorization |
| YCS production API | Yanolja | Paid add-on per current docs | Yes/contract | No | Not allowed under strict zero-fee policy |
| Accor APIs | Accor Developer Portal | API terms say free subject to limits/approval | No stated API fee | Optional | Allowed only for relevant authorized scopes |
| Booking.com API | Booking.com | No new connectivity provider onboarding at snapshot | Unknown | Optional | Blocked pending provider acceptance |
| Airbnb API | Airbnb | No public guaranteed zero-fee production terms verified | Unknown | Optional | Pending written approval |
| Agoda API | Agoda | Onboarding by partner review; price not publicly guaranteed | Unknown | Optional | Pending written approval |
| Expedia API | Expedia Group | License/PCI review; no guaranteed zero-fee terms | Unknown | Optional | Pending written approval |
| Online card processing | Approved PSP | Transaction fees likely | Per transaction | Optional | Do not enable until approved |
| SMS / WhatsApp | Provider | Usually usage-priced | Usage | No | Disabled by default |

### 17.4 Free does not mean insecure or unsupported

Never choose an obscure “free API key” site, credential-sharing marketplace, unofficial proxy or leaked key. Provider credentials must come directly from the official provider and belong to the authorized company/account. If a free integration requires bypassing terms, it is not an acceptable integration.

---

## 18. Operational procedures

### 18.1 Daily opening

- Review arrivals/departures and unassigned rooms.
- Check inventory blocks, maintenance and out-of-order status.
- Review payment/deposit exceptions.
- Review failed imports/sync jobs if connectors are active.
- Confirm housekeeping assignments.

### 18.2 During the day

- Enter every phone/walk-in/OTA booking promptly.
- Confirm guest identity through authorized procedures.
- Record rate overrides with a reason and approving user.
- Ensure every cancellation/modification is reflected in the PMS and, where enabled, the channel.
- Report maintenance that affects sellable inventory immediately.

### 18.3 Daily closing

- Reconcile arrivals, departures and in-house guest list.
- Check required guest declarations and resolve failed submissions.
- Reconcile cash, transfers, card terminal references and folios.
- Review no-shows, cancellations and refunds.
- Review connector discrepancies and stale availability.
- Verify backup completion.

### 18.4 OTA manual-mode SOP

Until a channel is officially connected:

1. Staff receive the booking in the OTA's authorized notification/extranet.
2. Staff create the reservation in the internal PMS immediately, selecting the exact source and external confirmation ID.
3. The PMS recalculates internal availability.
4. Staff update other active channel calendars using their authorized tools, where policy permits.
5. A second staff member or shift lead verifies high-risk inventory changes.
6. Record each action and time in the audit log.
7. If staff cannot guarantee timely updates, reduce that channel's inventory or pause sales there through the authorized channel interface.

Manual mode is a temporary risk-controlled workflow, not equivalent to real-time Channel Manager connectivity.

---

## 19. Documentation and repository layout

Suggested repository structure:

```text
lunja-platform/
├── README.md
├── CONTRIBUTING.md
├── SECURITY.md
├── LICENSE
├── .env.example
├── docker-compose.yml
├── apps/
│   ├── web/                   # public booking site + admin dashboard
│   ├── api/                   # API / modular monolith
│   └── worker/                # background jobs
├── packages/
│   ├── database/              # schema, migrations, seed scripts
│   ├── contracts/             # shared API schemas and types
│   ├── ui/                    # shared design system
│   ├── config/                # lint, tsconfig and app config
│   └── integrations/          # connector interfaces and adapters
│       ├── core/
│       ├── booking-com/
│       ├── airbnb/
│       ├── agoda/
│       ├── expedia/
│       ├── accor/
│       └── ical/
├── docs/
│   ├── product-requirements.md
│   ├── property-inventory-register.md
│   ├── system-architecture.md
│   ├── database-model.md
│   ├── api-reference.md
│   ├── ota-partner-approval.md
│   ├── security-and-privacy.md
│   ├── morocco-compliance.md
│   ├── backup-and-recovery.md
│   ├── deployment-runbook.md
│   └── staff-user-guide/
├── infra/
│   ├── docker/
│   ├── nginx/
│   ├── backups/
│   └── monitoring/
└── tests/
    ├── integration/
    ├── e2e/
    ├── concurrency/
    └── security/
```

### 19.1 Required engineering documents

- Architecture Decision Records (ADRs) for major choices.
- Database ERD and migration policy.
- Internal API OpenAPI specification.
- Provider connector capability matrix.
- Data-flow map and privacy inventory.
- Threat model and security runbook.
- Deployment and rollback instructions.
- Backup/restore drill record.
- Staff training material.
- OTA approval evidence and provider terms version/date.

---

## 20. Open decisions and blockers

These are not assumptions to silently fill in. Assign an owner and resolve them during discovery.

| ID | Decision / question | Why it matters | Owner | Status |
|---|---|---|---|---|
| D-01 | Who legally owns and operates Lunja Village today? | Determines who can authorize development, data processing and OTA integrations | Management | Open |
| D-02 | Is EIDEN the product owner, operator, contractor or all-in-one technology provider? | Determines IP, credential ownership, support and contracts | EIDEN + management | Open |
| D-03 | Which PMS/CRS is authoritative under the current hotel operation? | Avoids conflicting reservations/inventory systems | Operator / IT | Open |
| D-04 | Does the IPMS247 booking engine remain under contract and who administers it? | Safe migration and current booking data | Operator / IT | Open |
| D-05 | What does 210 Hotel Suites represent relative to 104 chalets + 180 apartments? | Prevents incorrect stock and overbooking | Operations | Open |
| D-06 | How many physical units are active and sellable? | Inventory baseline | Operations | Open |
| D-07 | Which OTA accounts/listings belong to hotel-controlled inventory? | Legal right to synchronize and sell | Management | Open |
| D-08 | Which provider applications can be submitted by the property vs EIDEN? | Correct applicant and contract signatory | Legal / management | Open |
| D-09 | Will providers approve private Lunja-only connectors? | Determines feasibility of direct channel integrations | EIDEN | Open |
| D-10 | Can every integration, certification and ongoing fee be zero? | Strict cost constraint | EIDEN + providers | Open |
| D-11 | What online payment methods can be used without a new paid service? | Payment flow and checkout design | Finance | Open |
| D-12 | Who is the Moroccan data controller and where may data be hosted? | CNDP and international transfer compliance | Legal / management | Open |
| D-13 | What is the official tele-declaration technical procedure? | Lawful check-in workflow | Management / authority liaison | Open |
| D-14 | Which invoice/tax rules and series apply? | Finance and legal correctness | Accountant | Open |
| D-15 | What are the current conference-room count/capacity and F&B facilities? | Correct resort modules and guest-facing content | Operations | Open |
| D-16 | What hosting server/domain is approved and funded? | Production reliability and data control | EIDEN + management | Open |

---

## 21. Initial project backlog

### Must-have before any real guest data

- [ ] Written project authorization and ownership model.
- [ ] Property inventory register signed off.
- [ ] Legal/CNDP assessment and data processing responsibilities.
- [ ] Security baseline, RBAC and MFA.
- [ ] Private database network and encrypted backup.
- [ ] Audit logging and access review.
- [ ] Retention policy and restricted identity-document workflow.

### MVP implementation backlog

- [ ] Create repository and CI pipeline.
- [ ] Build design tokens and layout system.
- [ ] Implement user authentication and property-scoped roles.
- [ ] Implement property, zone, building and unit-type management.
- [ ] Implement physical units and pooled inventory.
- [ ] Implement rate plans and rate calendar.
- [ ] Implement availability engine.
- [ ] Implement concurrent booking hold/confirmation.
- [ ] Implement reservation lifecycle and audit history.
- [ ] Implement guest profiles.
- [ ] Implement staff dashboard and reservation calendar.
- [ ] Implement front desk check-in/out.
- [ ] Implement housekeeping and maintenance.
- [ ] Implement folios and manual payment records.
- [ ] Implement public booking search/quote/hold/confirm.
- [ ] Implement reports and CSV export.
- [ ] Implement backup/restore and monitoring.
- [ ] Run concurrency, security and end-to-end tests.

### Channel Manager backlog (disabled until approval)

- [ ] Define canonical channel model and adapter interface.
- [ ] Build mock provider adapter for test data.
- [ ] Build connector health, sync log and reconciliation UI.
- [ ] Build idempotent webhook inbox and retry framework.
- [ ] Build iCal import/export as a clearly labelled limited capability.
- [ ] Submit Agoda questionnaire.
- [ ] Contact Expedia connectivity team.
- [ ] Contact Airbnb software-partner team.
- [ ] Register Accor developer app for test use and map relevant API scopes.
- [ ] Monitor Booking.com new-provider onboarding status.
- [ ] Record provider responses and zero-fee conditions.
- [ ] Implement only approved provider APIs.

---

## 22. Go-live checklist

### Business and operations

- [ ] Management signed off the platform and operator responsibilities.
- [ ] Inventory register reconciled to every physical unit.
- [ ] Existing bookings are migrated or otherwise accounted for.
- [ ] Rates, taxes, policies and cancellation rules are approved.
- [ ] Staff roles and accounts are provisioned.
- [ ] Reception, housekeeping and finance trained.
- [ ] Manual fallback and rollback plan is documented.

### Technical

- [ ] Production secrets generated and stored securely.
- [ ] TLS and DNS verified.
- [ ] Database not publicly exposed.
- [ ] MFA enforced for privileged roles.
- [ ] Backups encrypted and restore tested.
- [ ] Monitoring and alerts configured.
- [ ] Security review completed.
- [ ] Concurrency and load tests passed.
- [ ] Audit logs and retention jobs tested.
- [ ] Error handling and notification failures tested.

### Legal and data protection

- [ ] Controller/processor roles confirmed.
- [ ] CNDP formalities completed as applicable.
- [ ] International data transfer assessed/authorized as applicable.
- [ ] Guest privacy notice and booking terms approved.
- [ ] Identity document access and retention validated.
- [ ] Tele-declaration workflow approved by the operator/authority liaison.
- [ ] Payment and invoice procedure approved by accountant/legal counsel.

### Booking and distribution

- [ ] Public booking quote matches dashboard rate calculation.
- [ ] Search and booking tests cover all unit types.
- [ ] Booking confirmation and cancellation work.
- [ ] Existing booking CTA is switched only after acceptance.
- [ ] Every live OTA connector has written approval and production credentials.
- [ ] Zero-fee terms confirmed for each enabled connector.
- [ ] Connector test/certification and beta completed.
- [ ] Manual fallback remains documented.

---

## 23. Final implementation recommendation

Build **Lunja's standalone PMS and direct booking engine first**. It must own its internal inventory, reservation states, guest operations and reports. Keep Channel Manager functionality as a modular layer, but leave all provider connectors disabled until there is explicit official authorization and a written confirmation that the full integration is free.

The safest sequence is:

1. Resolve legal ownership, operator, current technology and physical inventory.
2. Build the self-hosted standalone PMS with synthetic data.
3. Build the direct booking engine against the same inventory service.
4. Pilot internally without changing the existing public booking flow.
5. Complete legal/security review and obtain operational sign-off.
6. Apply for OTA connectivity and accept only genuinely zero-fee integrations.
7. Enable each provider independently after certification and controlled beta.

This approach ensures the project is never blocked by an OTA rejecting an API application, pausing onboarding or requesting payment. Lunja can still use the platform for its own direct reservations and daily operations.

---

## 24. Research sources

The following official/public sources were reviewed for the property profile, existing booking path, OTA API access and Moroccan compliance. Provider policies can change; check the live documentation again before applying or shipping an integration.

### Lunja Village and property information

- [Lunja Village official website](https://lunjavillage.com/)
- [Madaëf — Lunja Village (English)](https://madaef.ma/assets/lunja-village-2/)
- [Madaëf — Lunja Village (French)](https://madaef.ma/fr/assets/lunja-village/)
- [Accor — Lunja Village Taghazout, property C477](https://all.accor.com/hotel/C477/index.en.shtml)
- [Current IPMS247 booking engine reached from the official “Réservez maintenant” link](https://live.ipms247.com/booking/book-rooms-lunjavillagemadaef)

### Booking.com

- [Booking.com Connectivity Portal](https://connect.booking.com/)
- [Connectivity API overview](https://developers.booking.com/connectivity/docs)
- [Booking.com going-live requirements](https://developers.booking.com/connectivity/docs/going_live)

### Airbnb

- [Airbnb Software Partners](https://www.airbnb.com/software-partners)
- [Airbnb API Terms of Service](https://www.airbnb.co.uk/help/article/3418)
- [Airbnb calendar synchronization help](https://www.airbnb.com/help/article/99)

### Agoda

- [Agoda Supply Developer Hub](https://developer.agoda.com/supply)
- [How to become an Agoda Tech Partner](https://developer.agoda.com/supply/docs/how-to-become-a-partner)
- [Agoda API overview](https://developer.agoda.com/supply/reference/overview)

### Expedia Group

- [Expedia Group Lodging Connectivity Hub](https://developers.expediagroup.com/supply/lodging)
- [Expedia Group Connectivity Partner Program](https://developers.expediagroup.com/supply/lodging/cpp/overview)

### Accor

- [Accor Developer Portal](https://developer.accor.com/)
- [Accor API Portfolio](https://developer.accor.com/api-portfolio)
- [Accor API Terms of Service](https://developer.accor.com/terms_of_service)
- [Accor Availability Hub API description](https://developer.accor.com/api-portfolio/domain-offers/api-description-36)
- [Accor Accommodation API usage](https://developer.accor.com/api-portfolio/accommodations/how-use-it)

### Yanolja Cloud Solution / IPMS247

- [YCS API overview](https://developers.yanoljacloudsolution.com/docs/about-ycs-api)
- [YCS API integration process](https://developers.yanoljacloudsolution.com/docs/how-it-works)
- [YCS API subscription process and paid add-on notice](https://developers.yanoljacloudsolution.com/docs/request-a-subscription)
- [YCS API quickstart](https://developers.yanoljacloudsolution.com/docs/quickstart)
- [YCS API rate limits](https://developers.yanoljacloudsolution.com/docs/errors-and-rate-limits)

### Morocco legal / data protection

- [Morocco Law 80-14 — tourist accommodation establishments](https://mtaess.gov.ma/wp-content/uploads/2025/06/Loi-n%C2%B080-14-Fr.pdf)
- [Decree No. 2-15-865 — guest tele-declaration](https://mtaess.gov.ma/wp-content/uploads/2024/09/Decret-n%C2%B02-15-865-teledeclaration.pdf)
- [Morocco Law 09-08 — personal data protection](https://www.cndp.ma/wp-content/uploads/2023/11/Loi-09-08-Fr.pdf)
- [CNDP — processing notification](https://www.cndp.ma/notifier-un-traitement/)
- [CNDP — international data transfers](https://www.cndp.ma/transfert-de-donnees-a-letranger/)

---

## 25. Change log

| Date | Change |
|---|---|
| 2026-12-22 | Initial project README created from the current Lunja public property pages, official OTA/provider developer documentation and Moroccan legal sources. |

> **Document owner:** EIDEN Group (proposed; legal/product ownership must be formally confirmed).  
> **Status:** Discovery and technical specification. Not yet approved for production guest data or live OTA writes.
