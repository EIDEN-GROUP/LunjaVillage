# Lunja Platform — API & Module Contract (v1)

> **Status:** frozen contract for all build workstreams. The shared types live in `packages/contracts` — use them, do not redefine them.
> Base URL (local): `http://localhost:4000/api/v1`

This document is the single source of truth for every endpoint, payload and side effect. If code and this document disagree, fix the code (or raise it with the Lead before changing the contract).

---

## 0. Conventions (read first)

### 0.1 Envelopes

- **Success (single):** `{ "data": <payload> }`
- **Success (list):** `{ "data": [ ... ], "meta": { "total": 42, "page": 1, "pageSize": 50, ...extra } }`
- **Error:**
  ```json
  { "error": { "code": "SOLD_OUT", "message": "human readable", "details": {}, "requestId": "req_..." } }
  ```
- Use `ok(data)` / `ok(data, meta)` from `src/lib/http.ts`. Throw `AppError` (via `Errors.*`) for failures — the global error handler formats them.

### 0.2 Stable error codes

`VALIDATION_ERROR` (422) · `UNAUTHORIZED` (401) · `FORBIDDEN` (403) · `NOT_FOUND` (404) · `SOLD_OUT` (409) · `RESTRICTION_FAILED` (409, `details.reason`: `in_past|beyond_window|min_stay|max_stay|closed|closed_to_arrival|closed_to_departure`) · `OCCUPANCY_EXCEEDED` (422) · `PROMO_INVALID` (422) · `HOLD_EXPIRED` (410) · `NOT_CANCELLABLE` (409) · `INVALID_TRANSITION` (409) · `CONNECTOR_NOT_APPROVED` (409) · `OVERPAYMENT` (409) · `OVER_ALLOCATION` (409) · `UNIT_UNAVAILABLE` (409) · `INVOICE_EXISTS` (409) · `SHIFT_ALREADY_OPEN` (409) · `SELF_MODIFICATION` (409) · `CSRF_ORIGIN` (403) · `INVALID_CREDENTIALS` (401) · `INVALID_CODE` (401) · `ACCOUNT_LOCKED` (423) · `ACCOUNT_DISABLED` (403) · `RATE_LIMITED` (429)

### 0.3 Auth & CSRF

- Staff routes: cookie `lunja_session` (HttpOnly). `app.inject` tests: use `loginAs(app, 'gm')` and `call(app, 'POST', url, { as: session, body })` from `test/helpers.ts`.
- Every route MUST declare guards in options: `{ preHandler: [requireAuth, requirePermission('reservations:read')] }` (or `preHandler: requireAuth` when no specific permission). Handlers read `const user = sessionOf(request)` and scope everything by `user.property.id`.
- Unsafe cookie-authenticated requests need `Origin: http://localhost:5174` (the helper `call` adds it). Public endpoints need no auth; browser calls from `:5173` are allowed by CORS.
- **PII masking:** roles without `guests:pii` must never receive raw email/phone. Build guest contact via:
  ```ts
  const canPii = hasPermission(request, 'guests:pii');
  email: canPii ? row.email : null, emailMasked: maskEmail(row.email),
  phone: canPii ? row.phone : null, phoneMasked: maskPhone(row.phone),
  ```
  (`maskEmail`, `maskPhone` from `src/lib/crypto.ts`.)

### 0.4 Validation, audit, side effects

- Validate bodies with `parse(schema, request.body)` from `src/lib/http.ts` (Zod schemas in `@lunja/contracts`). Define small local Zod schemas for query strings.
- Every state-changing staff route writes an audit event **in the same transaction**:
  ```ts
  await writeAudit(tx, { propertyId, ...actorFromRequest(request), action: 'reservation.create', entityType: 'reservation', entityId: id, summary: 'Short human sentence', diff: diffOf(before, after) });
  ```
  Action naming: `reservation.create|update|cancel|no_show|check_in|check_out|assign_unit|payment|invoice`, `block.create|delete`, `unit_type.update`, `unit.update`, `rate_plan.create|update`, `rate_calendar.update`, `promotion.create|update`, `guest.update`, `housekeeping.task_create|task_update|unit_status`, `maintenance.create|update`, `folio.line_add`, `cash_shift.open|close`, `channel.sync|mock_inbound|listing_create|listing_update`, `settings.update`, `user.create|update`, `declarations.export`, `reports.export`, `contact.update`, `notifications.read`.
- Side effects (email, notifications, jobs) are enqueued **inside the same transaction** with `enqueueEmail(tx, …)`, `enqueueJob(tx, kind, payload, { runAt, dedupeKey })`, `notify(tx, …)` from `src/lib/notify.ts`.
- Money: integer **centimes** (`…Minor`). Dates: `'YYYY-MM-DD'` strings. Timestamps: ISO strings (`toIso()` / `toIsoOrNull()` from `src/lib/time.ts`). `pg` returns DATE as string and NUMERIC as number already.
- Property today: `todayInTz(user.property.timezone)` (default `Africa/Casablanca`).

### 0.5 Frozen shared libraries (`src/lib/*` — do not change behaviour; ask the Lead if a bug is found)

| File | Exports |
|---|---|
| `env.ts` | `env` (config, ports, connector flags, `allowedOrigins`) |
| `db/pool.ts` | `getPool`, `query`, `rows`, `one`, `tx`, `closePool`, `isUniqueViolation`, `isExclusionViolation` |
| `lib/errors.ts` | `AppError`, `Errors.*`, `isAppError` |
| `lib/crypto.ts` | `hashPassword`, `verifyPassword`, `randomToken`, `randomHex`, `sha256`, `maskEmail`, `maskPhone`, TOTP helpers |
| `lib/time.ts` | `addDays`, `daysBetween`, `eachDate`, `todayInTz`, `zonedTimeToUtc`, `zonedMidnightToUtc`, `toIso`, `toIsoOrNull`, `addMonthsClamped`, `formatDateTime`, `DAY_MS` |
| `lib/pricing.ts` | `loc(fr,en,ar)` → `LocalizedText`; `getPropertySettings`; `computePricing(db, input, settings?)` → `PriceBreakdown`; `computedPlanNightly`; `loadPricingUnitType`; `loadPricingRatePlan` |
| `lib/availability.ts` | `getTypeAvailability(db, {propertyId, unitTypeId, checkIn, checkOut, excludeReservationId?, excludeHoldId?})` → `{ unitTypeId, activeUnits, nights[], minAvailable }`; `lockInventory(db, unitTypeId)`; `findAssignableUnit`; `listAssignableUnits` |
| `lib/folio.ts` | `ensureFolio`, `postInitialFolio(db, input)`, `recalcReservationPayments(db, reservationId)`, `getFolioDetail(db, propertyId, reservationId)` → `Folio \| null`, `mapPaymentRow`, `nextInvoiceNumber(db, propertyId, series, year)` |
| `lib/audit.ts` | `writeAudit`, `diffOf`, `actorFromRequest` |
| `lib/notify.ts` | `notify(db, input)`, `enqueueEmail(db, input)`, `enqueueJob(db, kind, payload, opts)` |
| `lib/auth.ts` | `requireAuth`, `requirePermission(perm)`, `hasPermission`, `sessionOf(request)`, `createSession`, `revokeAllUserSessions`, `setSessionCookie`, `clearSessionCookie`, `SESSION_COOKIE` |
| `lib/http.ts` | `parse(schema, data)`, `ok(data, meta?)`, `pagination(query)`, `toCsv`, `sendCsv(reply, filename, headers, rows)`, `num` |

**Transactions & concurrency.** Anything that can consume, release or reassign inventory (hold, booking confirm, manual create, update dates/type/unit, cancel, no-show, check-in, check-out, assign-unit, block create, mock inbound) MUST run inside `tx(async (c) => { … })`, call `await lockInventory(c, unitTypeId)` **before** recomputing availability, and then act. If two unit types are involved in an update, lock them in sorted UUID order. `lockInventory` uses `pg_advisory_xact_lock` and is released at COMMIT/ROLLBACK.

**Shared SQL row shapes (snake_case in DB → camelCase DTO).** Useful columns: `reservations` (see `003_booking.sql`), `reservation_items`, `guests`, `unit_types`, `rate_plans`, `units`, `channels`, `folios`, `folio_lines`, `payments`, `invoices`, `housekeeping_tasks`, `maintenance_tickets`, `cash_shifts`, `sync_jobs`, `ical_feeds`, `notifications`, `notification_reads`, `contact_messages`, `audit_events`, `jobs`, `email_outbox`.

**DTO names** (in `packages/contracts/src/types.ts`, import from `@lunja/contracts`): `PublicProperty`, `PublicUnitType`, `PublicRatePlan`, `AvailabilityResponse`, `PlanOffer`, `Quote`, `PublicHold`, `PublicBooking`, `PublicBookingResult`, `ReservationSummary`, `ReservationDetail`, `GuestSummary`, `GuestDetail`, `UnitTypeAdmin`, `UnitAdmin`, `BlockRow`, `TypeAvailability`, `RatePlanAdmin`, `RateCalendarRow`, `RateCalendarCell`, `PromotionRow`, `ReservationCalendar`, `FrontDeskLists`, `GuestDeclarationRow`, `HousekeepingBoard`, `HousekeepingTask`, `HousekeepingUnitCard`, `MaintenanceTicket`, `Folio`, `Payment`, `InvoiceSummary`, `FinanceSummary`, `CashShift`, `ChannelRow`, `ChannelListing`, `SyncJob`, `WebhookEvent`, `IcalFeed`, `ReportSummary`, `OverviewData`, `UserAdmin`, `AuditEvent`, `NotificationRow`, `PropertySettingsAdmin`, `ContactMessageRow`, `SearchResults`.

If you need a response field not in a type, add an **optional** field to `types.ts` and note it in your hand-off.

---

## 1. Module `public` — Track A · `modules/public/routes.ts` (export `publicRoutes`)

No auth. Public reads must never expose guest PII, unit-level internals or internal notes.

| Method | Path | Body / Query | Returns (`data`) |
|---|---|---|---|
| GET | `/public/property` | — | `PublicProperty` (property + settings incl. legal texts fr/en/ar) |
| GET | `/public/unit-types` | — | `PublicUnitType[]` (active, ordered by sort_order; `unitCount` = active units) |
| GET | `/public/unit-types/:slug` | — | `PublicUnitType` (404) |
| GET | `/public/rate-plans` | — | `PublicRatePlan[]` (active, ordered) |
| GET | `/public/availability` | `check_in, check_out, adults, children?, promo_code?` | `AvailabilityResponse` |
| POST | `/public/quote` | `quoteInputSchema` | `Quote` |
| POST | `/public/holds` | `holdInputSchema` | 201 `PublicHold` (idempotent with `idempotencyKey`) |
| POST | `/public/bookings` | `createBookingSchema` | 201 `PublicBooking` (idempotent with `idempotencyKey`, and by `holdToken` replay) |
| GET | `/public/bookings/:publicToken` | — | `PublicBooking` |
| POST | `/public/bookings/lookup` | `{ reference: string, email: email }` | `{ publicToken: string }` (404 `NOT_FOUND` with generic message when reference+email do not match) |
| POST | `/public/bookings/:publicToken/cancel` | `publicCancelSchema` | `PublicBookingResult` → `{ booking, refund }` |
| POST | `/public/contact` | `contactSchema` | 201 `{ received: true }` |
| GET | `/public/ical/:token.ics` | — | `text/calendar` body (not enveloped) |

### 1.1 Availability (`GET /public/availability`)

Query schema: `{ check_in: isoDate, check_out: isoDate, adults: coerce int 1–12, children: coerce int 0–8 default 0, promo_code? }`. `check_out > check_in` else 422.
For every active unit type (with active plans):
1. `remaining` = `min(night.available)` from `getTypeAvailability` (0 if none).
2. For each active rate plan: try `computePricing(c, { propertyId, unitTypeId, ratePlanId, checkIn, checkOut, adults, children, rooms: 1, promoCode: validPromoOrNull, enforceWindow: true })`.
   - success → `PlanOffer { ratePlanId, code, name, description, mealPlan, refundable, cancellationHours, available: true, totalMinor, nightlyMinor, nightly, roomTotalMinor, discountMinor, vatMinor, touristTaxMinor }`.
   - `AppError` (`RESTRICTION_FAILED`, `OCCUPANCY_EXCEEDED`, `PROMO_INVALID`) → `available: false, reason: err.message, totalMinor: null, nightlyMinor: [], nightly: [], roomTotalMinor: 0, discountMinor: 0, vatMinor: 0, touristTaxMinor: 0`. (`PROMO_INVALID` → retry once without promo.)
3. If `remaining < 1`, every offer MUST be `available: false, reason: 'Sold out for these dates'` regardless of pricing.
4. `bestTotalMinor` = min `totalMinor` over available offers (or `null`). `available` = `remaining > 0 && some plan available`. `remaining ≤ 0` and pricing failed with occupancy → still false.
Top level: `{ checkIn, checkOut, nights, adults, children, currency, offers }` ordered by unit type `sort_order`.

### 1.2 Quote (`POST /public/quote`)

`parse(quoteInputSchema, body)` → `computePricing(..., enforceWindow: true, rooms from input)`. Map to `Quote` (`expiresAt = now + 15 min`, `promo: breakdown.promo ? {code, name} : null`, `cancellationPolicy` from breakdown). Throws mapped errors (409/422) automatically.

### 1.3 Holds (`POST /public/holds`)

`parse(holdInputSchema, body)`.
- **Idempotency:** when `idempotencyKey` is present, look up `idempotency_keys` scope `hold:<propertyId>`, key = `idempotencyKey`. If found, `reply.status(row.status_code).send(row.response)` (stored full envelope `{ data: PublicHold }`). Concurrency-safe: second identical request either waits or returns same hold — acceptable if created in same tx and key insert conflicts: on unique conflict, re-read & return stored response.
- **tx:** `lockInventory(c, unitTypeId)` → `settings = getPropertySettings(c, propertyId)` → `computePricing(c, {..., enforceWindow: true, rooms}, settings)` → `avail = getTypeAvailability(c, { propertyId, unitTypeId, checkIn, checkOut })`; if `avail.minAvailable < rooms` throw `Errors.soldOut()`.
- Insert `inventory_holds`: `token = randomToken(24)`, `expires_at = now + settings.holdTtlMinutes` minutes, guest fields from `input.guest`, `promo_code`, `currency`, `room_total_minor`, `discount_minor`, `vat_minor`, `tourist_tax_minor`, `total_minor = breakdown.totalMinor`, `price_snapshot = breakdown.priceSnapshot`, `idempotency_key`, `special_requests` (store inside `price_snapshot.specialRequests` since holds table has no column — or add column? **Use price_snapshot.specialRequests**).
- `enqueueJob(c, 'hold.expire', { holdId }, { dedupeKey: 'hold.expire:' + holdId, runAt: expiresAt })`; audit `hold.create` (actorType `guest`, actorEmail guest email, entity `inventory_hold`, summary `Hold created for <unit type code> <checkIn>→<checkOut>`); if idempotency key → store envelope in `idempotency_keys` (`INSERT … ON CONFLICT DO NOTHING`).
- Response 201 `{ data: PublicHold }` mapping columns (guest: firstName,lastName,email; nightly from `price_snapshot.nightly`; depositMinor from snapshot).

### 1.4 Confirm booking (`POST /public/bookings`)

`parse(createBookingSchema, body)`.
- **Idempotency:** scope `booking:<propertyId>` key = `idempotencyKey`; if found return stored response with its status code. If `holdToken` belongs to a hold with `status='converted'` and `reservation_id` → return that booking (200) — replay-safe.
- **tx:** `SELECT * FROM inventory_holds WHERE token = $1 FOR UPDATE` → 404 if none.
  - If `status === 'converted'` → load reservation → build `PublicBooking`, return 200.
  - If `status !== 'active'` or `expires_at <= now()` → if active & expired set `status='expired'`; throw `Errors.holdExpired()`.
  - `lockInventory(c, hold.unit_type_id)` → recompute `computePricing` from hold fields (unit type, plan, dates, adults, children, rooms, promoCode) with `enforceWindow: true`; catch `AppError` → rethrow (inventory may have changed). `avail = getTypeAvailability(c, { propertyId, unitTypeId, checkIn, checkOut, excludeHoldId: hold.id })`; if `avail.minAvailable < hold.rooms` → throw `Errors.soldOut()`.
  - Upsert guest: `SELECT id FROM guests WHERE property_id=$1 AND email=$2` (lowercased email) → update missing contact fields → else insert.
  - Insert reservation: `reference = 'LJ-' + checkIn.slice(0,4) + '-' + zeroPad(6, nextval('reservation_ref_seq'))`; `public_token = randomToken(24)`; `channel_id/channel_code = website channel`; `status = paymentMethod === 'bank_transfer' ? 'pending' : 'confirmed'`; `payment_status='unpaid'`; `source='website'`; `hold_id`; `idempotency_key`; `terms_accepted_at = now()`; `special_requests = input.specialRequests ?? hold.price_snapshot.specialRequests ?? null`; amounts from recomputed breakdown; `commission_minor = 0`; `declaration_status='pending'`; `created_by = NULL`.
  - Insert `reservation_items` (`active: true`, `unit_id: NULL`, nightly, room_total).
  - Status events: `null → pending` (reason `Booking created`, actorType `guest`), and if confirmed: `pending → confirmed` (reason `Payment at property selected`).
  - `UPDATE inventory_holds SET status='converted', reservation_id=$2 WHERE id=$1`.
  - `postInitialFolio(c, { propertyId, reservationId, checkIn, checkOut, nightly, ratePlanLabel: plan.nameEn, rooms, discountMinor, promoCode, vatMinor, vatRatePercent: snapshot.vatRatePercent, touristTaxMinor, adults, nights, postedBy: null })`.
  - If `breakdown.promo`: `UPDATE promotions SET used_count = used_count + 1 WHERE property_id=$1 AND code=$2`.
  - `enqueueEmail(c, { propertyId, to: guest.email, toName: full name, subject: 'Your booking at Lunja Village — ' + reference, bodyText: confirmation text (reference, dates, total, payment instructions depending on method, manage link `${env.appUrl}/booking/${public_token}`, hotel contacts, check-in/out times) })`.
  - `notify(c, { propertyId, roles: ['front_desk','reservations_manager','general_manager'], kind: 'booking', severity: 'success', title: 'New direct booking — ' + reference, body: guest name + ' · ' + unit type name + ' · ' + checkIn + ' → ' + checkOut, link: '/reservations/' + reservationId })`.
  - Audit `reservation.create` (actorType `guest`, actorEmail guest email, entity reservation, entityId, summary `Direct booking ${reference} (${paymentMethod})`).
  - Build `PublicBooking` via `getPublicBookingByToken` (see mapping) and store idempotency response if key. Respond 201 `{ data: PublicBooking }`.

**`PublicBooking` mapping** (used by GET, cancel, confirm): reservation + guest + unit_type + rate_plan + property/settings + latest completed payment method (for `paymentMethod`/`paymentMethodLabel` use contract labels). `nightly` from `price_snapshot.nightly` (date, priceMinor). `paidMinor = reservation.paid_minor`, `balanceMinor = total_minor − paid_minor`. `cancellationPolicy` from `price_snapshot.cancellationPolicy` (recompute if missing). `canCancel`: `status === 'pending'` → true; `status === 'confirmed'` → `refundable && now <= freeCancelBefore`; otherwise false. `cancelBlockedReason`: e.g. `'Non-refundable rate'` / `'Free cancellation period has passed'` / `'Stay already started'` / `null`. `hotel`: name, phone, email, addressLine, city, checkInTime, checkOutTime.

### 1.4b Lookup (`POST /public/bookings/lookup`)

Body (local Zod schema): `{ reference: z.string().trim().min(4).max(40), email: z.string().trim().toLowerCase().email() }`. Rate-limit friendly (no auth). Query: `SELECT r.public_token FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.property_id = $1 AND upper(r.reference) = upper($2) AND lower(g.email) = lower($3) AND r.public_token IS NOT NULL LIMIT 1`. Found → `{ data: { publicToken } }`. Not found → `Errors.notFound('Booking')` with message `'No booking matches that reference and email address'` (404). Never reveal whether the reference exists.

### 1.5 Cancel (`POST /public/bookings/:publicToken/cancel`)

`parse(publicCancelSchema, body)` → tx: `SELECT … FROM reservations WHERE public_token=$1 AND property_id=$2 FOR UPDATE` → 404.
- `cancelled` → return existing booking (idempotent, `refund: null`).
- `checked_in|checked_out|no_show` → `Errors.notCancellable('This booking can no longer be cancelled online. Please contact the hotel.', { hotelEmail, hotelPhone })`.
- `pending` → allowed (free).
- `confirmed` → allowed only if rate plan `refundable` AND `now <= checkInInstant − cancellationHours` where `checkInInstant = zonedTimeToUtc(check_in, settings.checkInTime, settings.timezone)`. Otherwise `Errors.notCancellable(reason, { hotelEmail, hotelPhone, freeCancelBefore, refundable })` with reason `'Non-refundable rate — please contact the hotel'` or `'The free cancellation period has passed — please contact the hotel'`.
- On success: `lockInventory(c, unit_type_id)`; update reservation `status='cancelled'`, `cancelled_at=now()`, `cancel_reason = input.reason ?? 'Cancelled online by guest'`; `UPDATE reservation_items SET active=false WHERE reservation_id=$1`; status event `confirmed|pending → cancelled` (actorType `guest`, reason = cancel_reason); refund: compute net paid from completed payments; if `netPaid > 0` insert refund payment (direction `refund`, method = method of latest payment, amount = netPaid, reference `RF-…`, status completed, notes `Refund on free cancellation`), then `recalcReservationPayments`. Add folio adjustment line `−`? Not required for free cancel. Audit `reservation.cancel` (actorType `guest`, actorEmail guest email), `notify` roles `['front_desk','reservations_manager']` kind `booking` severity `warning` title `Booking cancelled online — <reference>`, `enqueueEmail` cancellation confirmation to guest. Respond `{ data: { booking, refund: netPaid > 0 ? { amountMinor: netPaid, status: 'recorded' } : null } }`.

### 1.6 iCal export (`GET /public/ical/:token.ics`)

Look up `ical_feeds` where `token=$1 AND active AND direction='export'` → 404 `text/plain` `Calendar not found`.
Build `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Lunja Village//PMS//EN\r\nCALSCALE:GREGORIAN\r\nX-WR-CALNAME:Lunja Village availability\r\n` + events + `END:VCALENDAR\r\n`.
Events: consuming reservation items (`status IN ('pending','confirmed','checked_in')`) with `check_out >= today-90 AND check_in <= today+365`, optionally filtered by `ical_feeds.unit_type_id`; UID `res-<reservation_id>@lunjavillage.local`, `DTSTAMP` UTC, `DTSTART;VALUE=DATE:YYYYMMDD`, `DTEND;VALUE=DATE:YYYYMMDD` (exclusive), `SUMMARY:Booked — Lunja Village` (**no guest names, no references**), `STATUS:CONFIRMED`. Also `availability_blocks` overlapping the window: UID `block-<id>@lunjavillage.local`, `SUMMARY:Unavailable — <kind>`. `reply.header('Content-Type','text/calendar; charset=utf-8').header('Cache-Control','no-store').send(ics)`.

### 1.7 Contact (`POST /public/contact`)

`parse(contactSchema, body)` → upsert-free insert into `contact_messages` → `notify` roles `['general_manager','reservations_manager']` kind `info`, title `New enquiry — <topic>`, body first 140 chars, link `/contact-messages` → audit `contact.create` actorType `guest`, actorEmail. Return 201 `{ data: { received: true } }`.

---

## 2. Module `reservations` — Track A · `modules/reservations/routes.ts` (`reservationsRoutes`)

Helper to build `ReservationSummary` (SQL join guests, unit_types, rate_plans, units, channels; alias guest columns `g_first_name`, etc.). Implement `getReservationDetail(c, propertyId, id, canPii)` used by GET/POST/PATCH/actions.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/reservations` | `reservations:read` | Query: `status` (csv), `channel` (code csv), `paymentStatus`, `unitTypeId`, `search` (ref/guest/email/phone ilike), `from`,`to` + `dateType=stay\|created` (default stay on check_in), `page`,`pageSize` (≤100), `sort=created_desc\|checkin_asc`. Return `ReservationSummary[]` newest first + meta `{ total, page, pageSize }`. |
| POST | `/reservations` | `reservations:write` | Body `reservationCreateSchema` (camelCase). 201 `ReservationDetail`. |
| GET | `/reservations/calendar` | `reservations:read` | Query `from`,`to` (default today → today+13; max 45 days). → `ReservationCalendar`. |
| GET | `/reservations/:id` | `reservations:read` | → `ReservationDetail` (404 if other property). |
| PATCH | `/reservations/:id` | `reservations:write` | Body `reservationUpdateSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/cancel` | `reservations:cancel` | Body `reservationCancelSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/no-show` | `reservations:write` | Body `reasonSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/check-in` | `frontdesk:write` | Body `checkInSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/check-out` | `frontdesk:write` | Body `checkOutSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/assign-unit` | `reservations:write` | Body `assignUnitSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/payments` | `finance:write` | Body `paymentInputSchema`. → `ReservationDetail`. |
| POST | `/reservations/:id/invoice` | `finance:write` | No body. 201 `InvoiceSummary`. |

**Create (manual / front desk).** tx: `channel = SELECT * FROM channels WHERE code=$1 AND active` (404). `lockInventory(c, unitTypeId)`; `settings = getPropertySettings`; `breakdown = computePricing(c, {..., enforceWindow:false, promoCode})` (promo invalid → 422).
- **Rate override:** if `overrideTotalMinor != null` → require `overrideReason` (else 422); replace `roomTotalMinor = overrideTotalMinor`, `discountMinor = 0`, `promo = null`, `vatMinor = round(overrideTotalMinor × vatRate/100)`, `totalMinor = overrideTotalMinor + vatMinor + touristTaxMinor`; keep `priceSnapshot.override = { totalMinor: overrideTotalMinor, reason, by: user.id }` and update snapshot numbers accordingly.
- Availability: `avail = getTypeAvailability(c, { propertyId, unitTypeId, checkIn, checkOut })`; `avail.minAvailable < rooms` → `Errors.soldOut()`.
- Unit: if `unitId` given → must be in `listAssignableUnits(...)` (active, right type, no overlap/block) else `Errors.conflict('UNIT_UNAVAILABLE', …)`.
- Guest: upsert by email (update names/phone/country/language, never clear existing data); set `marketingConsent` & `notes` on insert (and marketingConsent only if true → set true).
- Reservation row: `reference` from sequence, `public_token NULL`, channel + `channel_code`, `external_ref`, `source = ['ota','connector'].includes(channel.kind) ? 'channel' : 'dashboard'`, `status = input.status`, `commission_minor = ['ota','connector'].includes(kind) ? round(total × commission_percent/100) : 0`, `unit_id`, `terms_accepted_at NULL`, `declaration_status 'pending'`, `created_by = user.id`, `created_at now()`. Duplicate `(channel_id, external_ref)` → catch unique violation → `Errors.conflict('DUPLICATE_EXTERNAL_REF', 'This channel reference already exists')`.
- Item (`active: true`), events (`null→pending` 'Reservation created'; if confirmed `pending→confirmed` 'Confirmed by staff'), `postInitialFolio(postedBy: user.id)`.
- Payment: if `amountPaidMinor > 0 && paymentMethod` → insert completed payment (method, reference `paymentReference`, recorded_by user, `cash_shift_id` = open cash shift when method `cash`), then `recalcReservationPayments`.
- Promo `used_count + 1` when applied. Audit with diff/before-after summary. Notify front desk + housekeeping if arrival today (optional). Return 201 detail.

**PATCH rules.** Load reservation FOR UPDATE. `pending/confirmed` → everything editable. `checked_in` → only `unitId`, `specialRequests`, `internalNotes`, `adults`, `children` (no date/type/plan changes → 409 `INVALID_TRANSITION`). `checked_out/cancelled/no_show` → only notes (else 409).
- If `unitTypeId|ratePlanId|checkIn|checkOut|adults|children|promoCode` present: lock old & new type (sorted); compute new pricing with merged values (`enforceWindow:false`, exclude nothing); if dates or type changed → availability check for new type/range **excluding self** (`excludeReservationId: id`) must allow `rooms` (use existing quantity); if the reservation already has a `unit_id`: keep it only if type unchanged AND unit is in `listAssignableUnits({..., excludeReservationId: id})`; otherwise set `unit_id = NULL` (release). Update reservation fields, item fields (`unit_type_id, unit_id, rate_plan_id, check_in, check_out, nightly, room_total_minor, quantity=rooms`), amounts. **Folio refresh:** delete auto-posted lines (`kind IN ('room','vat','tourist_tax')` OR (`kind='adjustment'` AND (`description LIKE 'Promotion %'` OR `description = 'Discount'`))) then `postInitialFolio` again (keeps manual extra/pos lines). If promo changed adjust used_count? (skip decrement; increment new promo if any). `recalcReservationPayments`. Status event is **not** required (status unchanged); audit `reservation.update` with before/after summary.
- If `unitId` provided: validate assignable (excluding self) → update reservation & item.
- Return detail.

**Cancel (staff).** tx: lock reservation FOR UPDATE; if `cancelled` → return detail; if `checked_out` or `no_show` → 409 `INVALID_TRANSITION`. `lockInventory(type)`. Penalty: `pending` → 0; `waivePenalty` → 0; plan non-refundable → `round(total × penalty_percent/100)` (100% → full stay); refundable → if `now > freeCancelBefore` → `round(total × penalty_percent/100)` else 0. Compute net paid. Refund: explicit `refundAmountMinor` (must be ≤ netPaid) else `max(0, netPaid − penalty)`. Update reservation (`status cancelled, cancelled_at, cancelled_by=user.id, cancel_reason=reason`), item `active=false`, event, refund payment if > 0 (method of latest payment or 'bank_transfer', reference `RF-…`), `recalcReservationPayments`, folio adjustment line `Cancellation fee — <reason>` when penalty > 0, audit, notify front desk/reservations manager, email guest if email exists. Return detail.

**No-show (staff).** Only from `pending|confirmed` (else 409). tx: lock, `lockInventory`, `status='no_show'`, item `active=false`, event confirmed→no_show (reason ?? 'Guest did not arrive'), audit, notify front desk. Return detail.

**Check-in.** Body `{ unitId?, idVerified, notes? }`. Require `status === 'confirmed'` (else 409 `INVALID_TRANSITION`). Date rule: `checkIn <= today` (property tz) else 409 `Errors.conflict('TOO_EARLY', 'Check-in is only possible on or after the arrival date')`. tx: lockInventory; resolve unit: `unitId` input → validate; else existing `reservation.unit_id` if assignable (still valid) else `findAssignableUnit(..., excludeReservationId: id)`; none → 409 `Errors.conflict('NO_UNIT_AVAILABLE', 'No unit of this type is currently assignable.')`. Verify unit active & type match. Update reservation (`status checked_in, checked_in_at now(), checked_in_by user.id, unit_id`) & item `unit_id`; event confirmed→checked_in with reason notes or `Checked in`; audit. Also if guest `document` info not set, leave. Return detail.

**Check-out.** Require `status === 'checked_in'`. tx: lockInventory; `status='checked_out', checked_out_at=now(), checked_out_by`; event checked_in→checked_out; if scheduled `check_out > today` → `UPDATE reservation_items SET active=false` (releases remaining nights); unit (if any) → `housekeeping_status='dirty'`; create `housekeeping_tasks` row (unit, `departure_clean`, `high`, due today, reservation_id, notes 'Departure clean after check-out') if no open task for that unit due today; close folio (`status='closed', closed_at=now()`); audit; notify housekeeping supervisor role (`kind 'housekeeping'`, severity 'info', title `Departure clean needed — <unit code>`, link '/housekeeping'); return detail.

**Assign unit.** Validate unit in listAssignableUnits(exclude self) → update reservations.unit_id + reservation_items.unit_id → audit → detail.

**Record payment.** tx: load reservation FOR UPDATE; reject if `cancelled` (409 `INVALID_TRANSITION`). Compute netPaid (completed payments) & totals. If direction `payment`: `amount > max(0, total − netPaid)` → 409 `OVERPAYMENT`. If `refund`: `amount > netPaid` → 409 `OVERPAYMENT` (or validation). Insert payment (folio_id via folio lookup, currency = reservation.currency, status 'completed', received_at now(), recorded_by user, `cash_shift_id = method==='cash' && direction==='payment' ? (SELECT id FROM cash_shifts WHERE property_id=$1 AND status='open' ORDER BY opened_at DESC LIMIT 1) : NULL`). `recalcReservationPayments`. Audit `reservation.payment`. Notify finance role only on refunds? optional. Return detail.

**Invoice.** tx: load reservation + guest + folio lines (fallback: build from snapshot). If an `issued` invoice already exists for the reservation → 409 `Errors.conflict('INVOICE_EXISTS', 'An invoice has already been issued for this reservation', { invoiceId, invoiceNumber })`. Year = today tz year (or check_out year). `nextInvoiceNumber(c, propertyId, settings.invoice_series, year)`. Lines: all folio lines `{ description, quantity, unitPriceMinor, amountMinor }`; if no folio lines use snapshot lines. Insert invoice: subtotal = room_total, discount, vat, tourist_tax, total, paid = reservation.paid_minor, customer fields from guest (name, address join, email, country), `legal_footer = settings.invoice_footer`, `issued_by = user.id`, status issued. Also if folio open, keep open. Audit `reservation.invoice`. Return 201 `InvoiceSummary`.

**Calendar.** `ReservationCalendar`: dates = eachDate(from, to+1). For each active unit type: per date → reservations overlapping date with status IN `('pending','confirmed','checked_in','checked_out')` (chips: id, reference, guestName, status, paymentStatus, channelCode, checkIn, checkOut) — exclude cancelled & no_show. `sold` = sum rooms of items with status in consuming statuses (`pending,confirmed,checked_in`) covering date; for **past dates** count `checked_out` stays too (use status IN ('pending','confirmed','checked_in','checked_out')) so history shows occupancy. Simpler & consistent: `sold` = chips that are not... use statuses `pending, confirmed, checked_in, checked_out` for occupancy; `arrivals` = count chips with checkIn = date; `departures` = count chips with checkOut = date; `occupancyPercent = round(sold / activeUnits × 100)`. Totals row across types: sold sum, totalUnits = sum activeUnits, occupancyPercent, arrivals/departures sums.

**`ReservationDetail` extras:** `availableUnits` from `listAssignableUnits` for the stay; `canCheckIn = status==='confirmed' && checkIn <= today`; `canCheckOut = status==='checked_in'`; `canCancel = ['pending','confirmed','checked_in'].includes(status)`; `folio = getFolioDetail(...)`; `payments` all payments for reservation (with `recordedByName`); `invoices` issued/cancelled rows; `priceSnapshot`; `statusEvents` ordered created_at asc with actor name (`COALESCE(u.full_name,'System')` or based on actor_type: system→'System', guest→'Guest', connector→'Connector').

---

## 3. Module `inventory` — Track A · `modules/inventory/routes.ts` (`inventoryRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/unit-types` | `inventory:read` | `UnitTypeAdmin[]` (all, ordered) |
| PATCH | `/unit-types/:id` | `inventory:write` | `UnitTypeAdmin` · body `unitTypeUpdateSchema` |
| GET | `/units` | `inventory:read` | `UnitAdmin[]` + meta — query `unitTypeId, status, housekeepingStatus, zoneId, search, page, pageSize` (default 100, max 300) |
| PATCH | `/units/:id` | `inventory:write` | `UnitAdmin` · body `unitUpdateSchema` |
| GET | `/zones` | `inventory:read` | `{ id, code, name, kind, buildings: { id, code, name }[] }[]` |
| GET | `/blocks` | `inventory:read` | `BlockRow[]` (default `end_date >= today`; query `from,to,unitTypeId, includePast=true`) |
| POST | `/blocks` | `inventory:write` | 201 `BlockRow` · body `blockCreateSchema` |
| DELETE | `/blocks/:id` | `inventory:write` | `{ released: true }` |
| GET | `/availability` | `inventory:read` | query `unitTypeId?, from, to` (≤62 days) → `TypeAvailability[]` (one per type or just the requested one). `totalUnits` = active units |

**`UnitTypeAdmin` counts** (per type): `unitsTotal` = all units; `unitsActive` = status `active`; `unitsOutOfOrder` = status `<> 'active'`; `unitsBlockedNow` = active units with a unit-level block covering today. Name/desc fields mapped via `loc()`. `currency` = property currency.
**`UnitAdmin`**: join unit type (`unit_type_code`, names), zone name, building name; `currentStay` = item/reservation overlapping today with status IN ('pending','confirmed','checked_in') and `unit_id = u.id` (reservationId, reference, guestName `first last`, checkIn, checkOut, status) or null; `upcomingBlock` = earliest block with unit_id = u.id and end_date > today (id, startDate, endDate, kind, reason) or null.
**POST /blocks:** validate unit (if given) belongs to property & `unit_type_id`; then in tx: `lockInventory(c, unit_type_id)`; estimate effect on availability for [startDate, endDate): compute current availability `av = getTypeAvailability(c, {...})`; `reduces = unitId ? (unit active ? 1 : 0) : 1`; if `reduces && av.minAvailable < 1` → 409 `Errors.conflict('OVER_ALLOCATION', 'This block would conflict with existing reservations or holds', { date: night with min })`. Insert block (`created_by`, source 'dashboard'), audit `block.create`, return mapped `BlockRow` (join names).
**DELETE /blocks/:id:** delete, audit `block.delete`, return `{ released: true }`.
**PATCH /units/:id:** update `status`, `housekeepingStatus`, `notesInternal`, `viewName`, `floor`; audit `unit.update`; return `UnitAdmin`.
**GET /availability:** for each requested type call `getTypeAvailability` with property tz; map nights; `totalUnits` = activeUnits; `code`, `name`.

---

## 4. Module `rates` — Track A · `modules/rates/routes.ts` (`ratesRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/rates/plans` | `rates:read` | `RatePlanAdmin[]` (ordered by sort_order) |
| POST | `/rates/plans` | `rates:write` | 201 `RatePlanAdmin` · `ratePlanCreateSchema` |
| PATCH | `/rates/plans/:id` | `rates:write` | `RatePlanAdmin` · `ratePlanUpdateSchema` |
| GET | `/rates/calendar` | `rates:read` | query `unitTypeId, ratePlanId, from, to` (required; `to − from ≤ 62` days) → `RateCalendarRow[]` (single row for the combination; 404 if type/plan not found) |
| PUT | `/rates/calendar` | `rates:write` | `rateCalendarSetSchema` → `{ updated: number }` |
| GET | `/promotions` | `rates:read` | `PromotionRow[]` |
| POST | `/promotions` | `rates:write` | 201 `PromotionRow` · `promotionInputSchema` |
| PATCH | `/promotions/:id` | `rates:write` | `PromotionRow` · `promotionInputSchema.partial()` |

**Calendar cell:** for each date in [from, to] (inclusive): `computedPriceMinor = computedPlanNightly(unitType, plan)`; override row → `priceMinor = row.price_minor`, `isOverride = true`, flags from row; else `priceMinor = computedPriceMinor`, `isOverride=false`, `closed=false`, `minStay=null`, `maxStay=null`, closedToArrival/Departure=false.
**PUT /rates/calendar:** tx: if `reset` → `DELETE FROM rate_calendar WHERE unit_type_id=$1 AND rate_plan_id=$2 AND stay_date BETWEEN $3 AND $4`; else for each date: upsert with merge semantics (`price = input.priceMinor ?? existing.price_minor ?? computedPlanNightly`; `closed = input.closed ?? existing.closed ?? false`; `min_stay = input.minStay !== undefined ? input.minStay : existing.min_stay`; same for max_stay; CTA/CTD `?? existing ?? false`), `updated_by = user.id`. Audit `rate_calendar.update` with summary + diff (`{unitTypeId, ratePlanId, dateFrom, dateTo, reset, priceMinor…}`). Return `{ updated: n }`.
**Promotions:** POST validates `discountValue ≤ 100` for percent; unique code violation → 409 DUPLICATE. Defaults validFrom/validTo null, maxUses null.

---

## 5. Module `guests` — Track A · `modules/guests/routes.ts` (`guestsRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/guests` | `guests:read` | query `search, vip, marketingConsent, page, pageSize` (50 default, max 100) → `GuestSummary[]` + meta; `stays` = count reservations not cancelled, `totalSpentMinor` = sum(total_minor) of checked_out reservations, `lastStayCheckIn` = max check_in; order by created_at desc |
| GET | `/guests/:id` | `guests:read` | `GuestDetail` (with `reservations: GuestHistoryRow[]` desc) |
| PATCH | `/guests/:id` | `guests:write` | `GuestDetail` — local Zod schema: `firstName?, lastName?, email?, phone?, country?, city?, addressLine?, postalCode?, preferredLanguage?, marketingConsent?, vip?, notes?, documentType?, documentNumber?, documentNationality?, documentExpiresOn?` |

Masking per §0.3 (`email/phone` null without `guests:pii`; `emailMasked/phoneMasked` always). For `documentNumber`: store only masked (`'••••' + last 4`) in `document_number_masked`; never store raw or log it. Changing email to an existing guest's email → 409 DUPLICATE. Audit `guest.update` with diff (excluding documentNumber). `marketingConsent` must never be inferred from a booking — only changed explicitly here.

---

## 6. Module `overview` — Track B · `modules/overview/routes.ts` (`overviewRoutes`)

**GET `/overview?from&to`** (`overview:read`) → `OverviewData`. Period default `from = today − 29`, `to = today` (inclusive stay dates; clamp `to − from ≤ 92` days). Currency from property.

Metrics (room revenue definition everywhere = `room_total_minor − discount_minor`):
- `occupancyPercent` (today) = round(100 × soldNights(today) / activeUnits), where soldNights(d) = Σ quantity of active items with reservation status IN ('pending','confirmed','checked_in') covering d.
- `adrMinor` = roomRevenue(period) / roomNightsSold(period) (stays with `check_in` in period, status IN ('confirmed','checked_in','checked_out','pending')); `revparMinor` = roomRevenue / (activeUnits × days in period). Round to integers.
- `roomRevenueMinor` = Σ room revenue for arrivals (check_in) in period (statuses above). `collectedMinor` = Σ completed payments (`payment` − `refund`) with `received_at >= from 00:00 UTC` and `< (to + 1 day) 00:00 UTC` (use property tz dates → construct with `zonedMidnightToUtc(from, tz)` / `zonedMidnightToUtc(addDays(to,1), tz)`). `outstandingMinor` = Σ (total_minor − paid_minor) over statuses ('pending','confirmed','checked_in') where paid < total.
- Counts: `arrivalsToday` (check_in = today, status IN pending,confirmed), `departuresToday` (check_out = today, status IN confirmed,checked_in), `inHouseToday` (status checked_in, check_in ≤ today < check_out), `confirmedFuture` (confirmed, check_in > today), `cancelledPeriod` (status cancelled, cancelled_at::date between from and to in property tz — `(cancelled_at AT TIME ZONE tz)::date`), `noShowPeriod` (status no_show, check_in in period), `unpaidCount` (status IN confirmed,checked_in AND paid_minor < total_minor), `housekeepingPending` (tasks due_date = today, status IN pending,in_progress), `maintenanceOpen` (tickets status IN open,in_progress).
- `revenueSeries`: one point per day in period (if period > 60 days, return last 60): `revenueMinor` = Σ room revenue of reservations with check_in = day, statuses above; `occupancyPercent` = round(100 × soldNights(day)/activeUnits).
- `channelMix`: reservations with check_in in period, status IN ('pending','confirmed','checked_in','checked_out') → group by channel (`channels.name`): `{ channelCode, channelName, bookings, revenueMinor }` sorted revenue desc.
- `arrivalsList`: `ReservationSummary[]` for today's arrivals (check_in = today, status IN pending,confirmed,checked_in) → reuse mapper from reservations module if exported (`export { mapReservationSummary }` from `modules/reservations/service.ts`), else SQL.
- `departuresList`: check_out = today, status IN confirmed,checked_in.
- `housekeeping`: counts of units by housekeeping_status → `{ dirty, inProgress, clean, inspected, outOfService }` (inProgress = 'in_progress'; outOfService = 'out_of_service'; do_not_disturb ignored).
- `outstandingList`: top 6 reservations with balance due, status IN pending,confirmed,checked_in ordered by check_in asc.
- `alerts`: array of `AlertItem`: unpaidCount>0 → `{kind:'payment', severity:'warning', title:`${unpaidCount} reservations with an outstanding balance`, body:`${formatMAD(outstandingMinor)} to collect`, link:'/finance'}`; urgent/high open tickets → `{kind:'maintenance', severity:'critical'|'warning', title, body, link:'/maintenance'}` (max 2); pending_approval channel accounts → one `info` alert ("N distribution channels are not connected — manual mode only", link '/distribution'); mock channel stale (last_sync_at older than 45 min) → warning alert; dirty units > 0 → info alert `{title: 'N units waiting to be cleaned', link:'/housekeeping'}`. Keep ≤ 6 alerts, critical first.
- `propertyName`, `date`.

---

## 7. Module `frontdesk` — Track B · `modules/frontdesk/routes.ts` (`frontdeskRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/frontdesk/arrivals?date` | `frontdesk:read` | `ReservationSummary[]` — check_in = date AND status IN ('pending','confirmed','checked_in') order check_in, guest name |
| GET | `/frontdesk/in-house?date` | `frontdesk:read` | `ReservationSummary[]` — status='checked_in' AND check_in ≤ date AND check_out > date |
| GET | `/frontdesk/departures?date` | `frontdesk:read` | `ReservationSummary[]` — check_out = date AND status IN ('confirmed','checked_in','checked_out') |
| GET | `/frontdesk/declarations?date` | `frontdesk:read` | `GuestDeclarationRow[]` — reservations with status IN ('confirmed','checked_in','checked_out') AND check_in ≤ date AND check_out > date (or check_in = date), ordered by check_in; `guestName`, `nationality = COALESCE(g.document_nationality, g.country)`, `documentType`, `documentNumberMasked`, `declarationStatus`, `unitTypeCode` |
| GET | `/frontdesk/declarations/export?date` | `frontdesk:read` | CSV via `sendCsv(reply, 'guest-declarations-<date>.csv', headers, rows)` (headers: Reference, Guest, Nationality, Document type, Document number, Check-in, Check-out, Adults, Children, Unit type, Status). After building: mark those reservations with `declaration_status='pending'` → `'exported'`; audit `declarations.export` summary `Guest declaration export for <date> (<n> rows)` |
| GET | `/frontdesk/lists?date` | `frontdesk:read` | `FrontDeskLists` convenience (arrivals, inHouse, departures in one call) |

Default `date` = today (property tz). Query param validated as isoDate.

---

## 8. Module `housekeeping` — Track B · `modules/housekeeping/routes.ts` (`housekeepingRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/housekeeping/board?date` | `housekeeping:read` | `HousekeepingBoard` |
| GET | `/housekeeping/tasks?date&status&assignedTo&unitId` | `housekeeping:read` | `HousekeepingTask[]` (default due_date = date) |
| POST | `/housekeeping/tasks` | `housekeeping:write` | 201 `HousekeepingTask` · `housekeepingTaskCreateSchema` |
| PATCH | `/housekeeping/tasks/:id` | `housekeeping:write` | `HousekeepingTask` · `housekeepingTaskUpdateSchema` |
| PATCH | `/housekeeping/units/:unitId` | `housekeeping:write` | local body `{ housekeepingStatus: enum HOUSEKEEPING_STATUSES }` → `{ unitId, housekeepingStatus }`; audit `housekeeping.unit_status` |

**Board:** `units`: all units of the property (join type name, zone name) — `activeTask` = latest task for unit with status IN ('pending','in_progress') and due_date = date (if none, latest pending with due_date ≤ date); `arrivalToday` = `first_name + ' ' + last_name` of a reservation with unit_id = unit, status IN ('confirmed','pending','checked_in'), check_in = date (null otherwise); `departureToday` same for check_out = date, status IN ('checked_in','confirmed'); `stayoverToday` = exists reservation checked_in with unit_id = unit, check_in < date, check_out > date.
`tasks`: all tasks due_date = date ordered by priority (urgent>high>normal>low), created_at. Map task: `unitCode`, `unitTypeName`, `assignedToName` (users join), `reservationReference`.
`staff`: users with role IN ('housekeeper','housekeeping_supervisor') (join via user_property_roles) → `{ id, fullName }`.
**PATCH task:** validate transition: pending→in_progress|done|cancelled; in_progress→done|cancelled; done→inspected|in_progress; inspected→(terminal, allow cancel? no); cancellations allowed from pending/in_progress. On in_progress → `started_at = COALESCE(started_at, now())`, unit `housekeeping_status='in_progress'`. On done → `completed_at = now()`, unit `'clean'`. On inspected → `inspected_by = user.id, inspected_at = now()`, unit `'inspected'`. Update assignee/priority/notes if provided. Audit `housekeeping.task_update`. Return mapped task. Invalid transition → 409 `INVALID_TRANSITION`.
**POST task:** verify unit belongs to property; insert (`created_by`, created_at now, due_date default today); audit; return mapped task.

---

## 9. Module `maintenance` — Track B · `modules/maintenance/routes.ts` (`maintenanceRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/maintenance/tickets?status&priority&category&unitId&search` | `maintenance:read` | `MaintenanceTicket[]` — order: open first (`status IN ('open','in_progress')` first), then priority CASE urgent..low, then created_at desc |
| POST | `/maintenance/tickets` | `maintenance:write` | 201 `MaintenanceTicket` · `maintenanceCreateSchema` (reported_by = user.id; audit `maintenance.create`; if priority high/urgent → `notify` roles ['maintenance_manager','general_manager'] kind 'maintenance' severity 'warning' title `New <priority> ticket — <title>`, link '/maintenance') |
| PATCH | `/maintenance/tickets/:id` | `maintenance:write` | `MaintenanceTicket` · `maintenanceUpdateSchema` |

**PATCH rules:** status transitions open→in_progress|resolved|closed; in_progress→resolved|closed; resolved→closed|in_progress; closed→open (reopen). Update `assigned_to`, `priority`, `cost_minor`, `due_date`, `resolution_notes`. When moving to `resolved` or `closed`: `resolved_at = COALESCE(resolved_at, now())`. If `blockInventory === true` and `unitId` present and no `block_id` yet: require `blockEndDate` and `blockEndDate > today` (422 otherwise); tx: `lockInventory` for the unit's type; insert `availability_blocks` (`unit_id, unit_type_id, start_date: today, end_date: blockEndDate, kind: 'out_of_order'|'maintenance' (use 'maintenance' when category hvac/plumbing/electrical/furniture, else 'out_of_order'), reason: title, source: 'maintenance', maintenance_ticket_id: ticket.id, created_by: user.id`), update ticket `block_id`, set unit `status='out_of_order'` (or 'maintenance'); audit; notify front_desk + reservations_manager (warning: unit removed from sale). Return mapped ticket. Mapped ticket joins unit code, unit type name, reporter/assignee names.

---

## 10. Module `finance` — Track B · `modules/finance/routes.ts` (`financeRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/finance/folios/:reservationId` | `finance:read` | `Folio \| null` (`getFolioDetail`; 404 if reservation not in property) |
| POST | `/finance/folios/:reservationId/lines` | `finance:write` | `Folio` · `folioLineInputSchema` |
| GET | `/finance/payments?from&to&method&direction&search&page&pageSize` | `finance:read` | `Payment[]` + meta — `received_at` in [from, to+1) property tz; join reservation reference + guest name + recorder name; order received_at desc |
| GET | `/finance/invoices?status&search&page&pageSize` | `finance:read` | `InvoiceSummary[]` + meta (join reservation reference, guest name; order issued_at desc) |
| POST | `/finance/invoices/:id/cancel` | `finance:write` | local body `{ reason: string (min 2) }` → sets status cancelled + reason; audit `invoice.cancel`; returns `InvoiceSummary` |
| GET | `/finance/cash-shifts` | `finance:read` | `CashShift[]` (open first, then closed_at desc; join user names; paymentsCount/paymentsTotalMinor = completed payments where cash_shift_id = shift.id) |
| POST | `/finance/cash-shifts` | `finance:write` | 201 `CashShift` · `cashShiftOpenSchema`; if open shift exists → 409 `SHIFT_ALREADY_OPEN`; audit |
| POST | `/finance/cash-shifts/:id/close` | `finance:write` | `CashShift` · `cashShiftCloseSchema`; must be open; `expected = opening_float + Σ completed cash payments (direction payment, shift id) − Σ completed cash refunds (shift id)`; `difference = counted − expected`; audit |
| GET | `/finance/summary?from&to` | `finance:read` | `FinanceSummary` |

**Add folio line:** load reservation (must exist, not cancelled → 409). tx: `ensureFolio`; insert line (`kind, description, quantity, unit_price_minor, amount_minor = quantity × unitPrice, posted_by = user.id`); if kind IN ('extra','pos','adjustment') → `UPDATE reservations SET extras_minor = extras_minor + amount, total_minor = total_minor + amount, updated_at = now()` → `recalcReservationPayments`; audit `folio.line_add`; return `getFolioDetail`. (Negative adjustments reduce total; reject if resulting total < paid → 409 `OVERPAYMENT`-like `NEGATIVE_BALANCE`? keep simple: reject if new total < 0 → 422.)

**FinanceSummary** (period default today−29 → today): `roomRevenueMinor` = Σ (room_total − discount) for reservations with `check_in` in period and status IN ('confirmed','checked_in','checked_out','pending'); `collectedMinor` = net completed payments received in period; `refundsMinor` = Σ completed refunds in period; `outstandingMinor` & `outstandingCount` = Σ / count of (total − paid) over pending/confirmed/checked_in with paid < total; `openFolios` = count folios status open; `paymentsByMethod` = group completed payments in period by method with net total (`payment − refund`) and count → `{ method, totalMinor, count }`; `recentPayments` = latest 8 payments in period (Payment with names); `invoicesIssued` & `invoicesTotalMinor` = count/sum issued invoices with issued_at in period (not cancelled).

**InvoiceSummary mapping:** `invoiceNumber, series, number, reservationId, reservationReference, guestName, issuedAt, issuedByName, currency, subtotalMinor, discountMinor, vatMinor, touristTaxMinor, totalMinor, paidMinor, status, customerName, customerAddress, customerEmail, customerCountry, lines, legalFooter`.

---

## 11. Module `reports` — Track B · `modules/reports/routes.ts` (`reportsRoutes`)

**GET `/reports/summary?from&to`** (`reports:read`) → `ReportSummary`. Period default today−29 → today, inclusive; max 366 days. Use property tz for date bucketing (`(ts AT TIME ZONE tz)::date`).

Definitions (also returned in `definitions` map):
- Stay cohort for revenue = reservations with `status <> 'cancelled' AND status <> 'no_show'`.
- `roomNightsSold` = total nights within [from, to] across stays of the cohort (`check_in ≤ to AND check_out > from`): Σ (`min(check_out, to+1) − max(check_in, from)`).
- `roomNightsAvailable` = activeUnits × daysInPeriod. `occupancyPercent` = round(100 × sold/available). `roomRevenueMinor` = Σ (room_total − discount) of cohort stays with `check_in` in period. `adrMinor` = round(roomRevenue / roomNightsSold) (0 if none). `revparMinor` = round(roomRevenue / roomNightsAvailable). `totalRevenueMinor` = Σ total_minor of the same stays.
- `collectedMinor` = net completed payments received in period; `outstandingMinor` = Σ (total − paid) over pending/confirmed/checked_in where paid < total.
- `bookings` = count reservations with created_at::date (property tz) in period (any status). `cancelled` = count status cancelled with cancelled_at date in period. `noShows` = count status no_show with check_in in period. `cancellationPercent` = round(100 × cancelled / GREATEST(bookings,1)).
- `avgLeadTimeDays` = avg(`check_in − created_at::date`) for bookings created in period (round 1 decimal). `avgLengthOfStay` = avg(`nights`) for cohort stays with check_in in period (round 1 decimal).
- `revenueByChannel`: cohort stays with check_in in period grouped by channel: bookings, roomNights (Σ nights), roomRevenueMinor, commissionMinor (Σ commission), netRevenueMinor = roomRevenue − commission, sharePercent = round(1 decimal of roomRevenue share). Sorted by roomRevenue desc.
- `revenueByUnitType`: group by unit type (cohort check_in in period): bookings, roomNights, roomRevenueMinor, adrMinor. 
- `revenueByRatePlan`: group by rate plan: bookings, revenueMinor (roomRevenue).
- `daily`: each date in period: occupancyPercent (sold nights covering date / activeUnits × 100, cohort statuses including checked_out: use status IN ('pending','confirmed','checked_in','checked_out')), roomRevenueMinor (Σ (room_total − discount)/nights for cohort stays covering date, rounded per stay), arrivals (cohort check_in = date), departures (cohort check_out = date).
- `generatedAt = now ISO`, `currency`, `period`.

**GET `/reports/export?report&from&to`** (`reports:export`) → `sendCsv`. `report` ∈ `reservations|revenue|occupancy|channels`.
- reservations: `Reference, Status, Payment status, Channel, Guest, Unit type, Check-in, Check-out, Nights, Adults, Children, Total, Paid, Balance, Currency, Created` — reservations with check_in in period (all statuses), order check_in.
- revenue: `Date, Arrivals, Departures, Room nights sold, Occupancy %, Room revenue, ADR, RevPAR` — one row per date (from daily; ADR = daily roomRevenue / sold nights; RevPAR = daily roomRevenue / activeUnits).
- occupancy: `Date, Unit type, Units, Sold, Occupancy %, Arrivals, Departures` — per date × type for cohort stays covering each date (arrivals/departures by check_in/check_out per type).
- channels: `Channel, Bookings, Room nights, Room revenue, Commission, Net revenue, Share %`.
Write audit `reports.export` (summary `Exported <report> CSV for <from> → <to>`) and return CSV with filename `lunja-<report>-<from>-<to>.csv`.

---

## 12. Module `channels` — Track B · `modules/channels/routes.ts` (`channelsRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/channels` | `channels:read` | `ChannelRow[]` (ordered by channels.sort_order). OTA rows include `ota: ChannelOtaInfo` — slug, exportPath, email sample fields, sender domains and `ota.api`: partner-only API metadata (`network, protocol, auth, docsUrl, baseUrl, tokenUrl, requirements, rateLimits, notes, requiredEnv, missingEnv, credentialsConfigured, enabled, partnerId, enabledAt, lastCheck`); non-OTA rows have `ota: null` |
| PUT | `/channels/:code/api-partner` | `channels:write` | Optional Partner API mode. Body `{ enabled: boolean, partnerId?: string \| null }`. OTA channels only (else 400 `NOT_AN_OTA_CHANNEL`). Enabling requires partner credentials in the server environment → else 422 `PARTNER_CREDENTIALS_MISSING` with `details.missingEnv / requiredEnv / docsUrl`; on success `connector_type='api'`, account `active`, audit `channel.api_partner_enable`. Disabling returns `connector_type='none'`, account `pending_approval`, manual-mode `lastError`, audit `channel.api_partner_disable`. Returns the updated `ChannelRow` |
| POST | `/channels/:code/sync` | `channels:write` | 201 `SyncJob`; mock connector → simulated job `mock_sync`; channel in Partner API mode → performs the documented token exchange and records `partner_api_verify` (`status: succeeded` or `failed` with `lastError`, `result { mode: 'partner_api', tokenObtained, latencyMs, expiresInSeconds }`, updates `settings.apiPartner.lastCheck` / `last_error` / `last_sync_at`); any other connector → 409 `CONNECTOR_NOT_APPROVED`; unknown channel 404 |
| POST | `/channels/:code/mock-inbound` | `channels:write` | 201 `ReservationDetail` (+meta `{ duplicate: false }`) or 200 (existing, meta `{ duplicate: true }`) · body `mockInboundSchema` |
| GET | `/channels/listings?channelCode` | `channels:read` | `ChannelListing[]` (ordered channel sort, unit type sort) |
| POST | `/channels/listings` | `channels:write` | 201 `ChannelListing` · `listingCreateSchema`; audit |
| PATCH | `/channels/listings/:id` | `channels:write` | `ChannelListing` · `listingUpdateSchema`; audit |

**`ChannelRow`:** `id, code, name, kind, commissionPercent, connectorType, active, accountStatus (channel_accounts.status, default 'not_connected'), lastSyncAt, lastError, health, listingsCount, reservationsCount, configFlag`. `health`: accountStatus `mock` → `'mock'` (unless `last_sync_at` older than 45 minutes → `'stale'`); `active` & account active → `'healthy'`; `pending_approval` → `'pending'`; `error` → `'error'`; else `'disabled'`. `reservationsCount` = count reservations with channel_code. `configFlag = env.connectors[code]` when defined (else undefined).
**POST sync (mock only):** connector_type must be `'mock'` and `env.connectors[code]` true; tx: insert `sync_jobs` (direction inbound, operation 'mock_sync', status 'succeeded', payload `{mode:'mock'}`, result `{ pulled: 0, pushedAvailability: <active unit types>, pushedRates: <active types × active plans>, mode: 'mock', note: 'Simulated sync — no external system contacted' }`, attempts 1, started_at/finished_at now), update channel_accounts `last_sync_at = now(), last_error = NULL`; audit `channel.sync`; return mapped `SyncJob` 201.
**POST mock-inbound:** channel by code must exist & `connector_type === 'mock'` and kind 'connector' (else 409 `CONNECTOR_NOT_APPROVED`). `externalRef = input.externalRef ?? 'MOC-' + random 6 digits`. Check existing reservation `(channel_id, external_ref)` → if exists return 200 detail with meta `{ duplicate: true }` (no new webhook row). tx: `lockInventory`; `computePricing` (enforceWindow false, no promo); availability check (`minAvailable < 1` → 409 `SOLD_OUT` — mock bookings are rejected here only to keep the test dataset consistent; real connectors would never reject); upsert guest by email; insert reservation (`status 'confirmed'`, `source 'channel'`, `channel_id`, `channel_code`, `external_ref`, `commission_minor = round(total × commission_percent/100)`, `created_by NULL`, `price_snapshot.importedFrom = {provider: channel.code, externalRef}`), item active, events null→pending ('Imported from <channel>') + pending→confirmed, folio, payment `ota_collect` full total (completed, reference externalRef, recorded_by NULL) + `recalcReservationPayments`, promo none. Insert `webhook_inbox` row (provider channel.code, event_id externalRef, payload_hash sha256(JSON payload), payload, status 'processed', processed_at now). audit `channel.mock_inbound` actorType 'connector', actorEmail channel.code, entity reservation. `notify` front_desk role kind 'booking' severity 'info' title `New booking from <channel name> — <reference>`. Return 201 detail.
**Listings mapping** fields per `ChannelListing` (join channel code/name + unit type name).

---

## 13. Module `integrations` — Track B · `modules/integrations/routes.ts` (`integrationsRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/integrations/jobs?channelCode&status&limit` | `channels:read` | `SyncJob[]` (limit default 50, max 200; order created_at desc) |
| POST | `/integrations/jobs/:id/retry` | `channels:write` | new `SyncJob` (201). Original must be failed/skipped → else 409 `INVALID_TRANSITION`. Channel must be mock connector → else 409 `CONNECTOR_NOT_APPROVED`. For mock: insert a new succeeded job (`operation = original.operation`, result `{retriedFrom: original.id, mode:'mock'}`), update channel_accounts last_sync_at, audit `sync.retry`. |
| GET | `/integrations/webhooks?limit` | `channels:read` | `WebhookEvent[]` (limit default 50; order received_at desc) |
| GET | `/integrations/ical` | `channels:read` | `IcalFeed[]` (join unit type name, channel code; `url = env.apiUrl + '/api/v1/public/ical/' + token + '.ics'`) |
| POST | `/integrations/ical` | `channels:write` | 201 `IcalFeed` · `icalCreateSchema` (token = randomHex(20), direction 'export', created_by user.id; audit) |
| PATCH | `/integrations/ical/:id` | `channels:write` | local body `{ active: boolean }` → `IcalFeed`; audit |

---

## 14. Module `notifications` — Track B · `modules/notifications/routes.ts` (`notificationsRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/notifications?unread=true&limit=30` | `notifications:read` | `NotificationRow[]` + meta `{ unread: number }` |
| PATCH | `/notifications/:id/read` | `notifications:read` | `{ read: true }` |
| POST | `/notifications/read-all` | `notifications:read` | `{ updated: number }` |
| GET | `/contact-messages?status&page&pageSize` | `overview:read` | `ContactMessageRow[]` + meta, newest first |
| PATCH | `/contact-messages/:id` | `reservations:write` | local body `{ status: 'new'\|'in_progress'\|'resolved'\|'spam' }` → `ContactMessageRow` (`handled_at = now()` when resolved/spam); audit `contact.update` |

**Visibility:** notification visible to user if `property_id = property` AND (`user_id = user.id` OR (`user_id IS NULL` AND (`cardinality(audience_roles) = 0` OR `audience_roles && user.roles`))). `readAt` from LEFT JOIN `notification_reads` on `(notification_id, user_id)`. `unread` = count of visible rows without read. `limit` default 30 max 100. `PATCH :id/read` → verify visibility (404 otherwise) → `INSERT INTO notification_reads … ON CONFLICT DO NOTHING`. `read-all` → insert for every visible unread notification; return count.

---

## 15. Module `users` — Track B · `modules/users/routes.ts` (`usersRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/users` | `users:manage` | `UserAdmin[]` (roles via join for this property; ordered full name) |
| POST | `/users` | `users:manage` | 201 `UserAdmin` · `userCreateSchema` (hash password with `hashPassword`; assign roles for user's property; duplicate email → 409 `DUPLICATE`; audit `user.create`) |
| PATCH | `/users/:id` | `users:manage` | `UserAdmin` · `userUpdateSchema`. Self-protection: cannot change own `status` to disabled or own `roleCodes` → 409 `SELF_MODIFICATION`. On `status: 'disabled'` or `newPassword` → `revokeAllUserSessions(c, id)`. Replace roles (delete + insert for property). Audit `user.update` (never include password hash). |
| GET | `/roles` | `requireAuth` | `{ code, name, description, permissions: Permission[], usersCount }[]` |

`UserAdmin`: `id, email, fullName, phone, status, roles: RoleCode[], roleLabels: string[], lastLoginAt, mfaEnabled, createdAt`. `roleLabels` from `ROLE_LABELS`.

---

## 16. Module `settings` — Track B · `modules/settings/routes.ts` (`settingsRoutes`)

| Method | Path | Permission | Returns |
|---|---|---|---|
| GET | `/settings/property` | `settings:manage` | `PropertySettingsAdmin` |
| PATCH | `/settings/property` | `settings:manage` | body `{ property?: propertyUpdateSchema, settings?: settingsUpdateSchema }` (both optional) → validate with local `z.object(...)`; tx: update `properties` (incl. check_in_time? NO — check-in/out live in property_settings, ignore those two keys from propertyUpdateSchema) and `property_settings`; audit `settings.update` with `diffOf`; return `PropertySettingsAdmin` |

`PropertySettingsAdmin` exactly as in types (property block + settings block with all columns camelCased; `mfaEnforcedRoles` as string[]; `cardGatewayEnabled` = `settings.card_gateway_enabled && env.paymentsCardEnabled`).

---

## 17. Module `audit` — Track B · `modules/audit/routes.ts` (`auditRoutes`)

**GET `/audit?action&entityType&actor&from&to&search&page&pageSize`** (`audit:read`) → `AuditEvent[]` + meta `{ total, page, pageSize }`. Order `created_at DESC, id DESC`. Filters: `action` prefix match (`action ILIKE $n || '%'`), `entityType`, `actor` ilike on actor_email, `from`/`to` on created_at::date in property tz, `search` ilike summary/action/actor_email/entity_id. pageSize default 50 max 200 (allow 500 for exports if requested by frontend: cap 200).

---

## 18. Module `search` — Track B · `modules/search/routes.ts` (`searchRoutes`)

**GET `/search?q=`** (`search:use`) → `SearchResults`. `q` trimmed; if length < 2 return `{ reservations: [], guests: [], units: [], tickets: [] }`. `reservations`: limit 6 where reference ILIKE, or guest first/last/email/phone ILIKE, order created_at desc → `ReservationSummary[]` (masked). `guests`: limit 6 by name/email/phone → `GuestSummary[]` (masked). `units`: limit 5 by code ILIKE → `{ id, code, unitTypeName, status }`. `tickets`: limit 4 by title ILIKE → `{ id, title, status }`.

---

## 19. Worker — Track B · `apps/api/src/worker.ts` (export helpers from `modules/integrations/worker.ts` or similar)

Shared codebase, own process (`pnpm --filter @lunja/api dev:worker`). Uses `getPool()` and raw SQL; logs `[worker] …` with `console.log`.

**Queue claim (loop every `env.workerPollMs`):**
```sql
UPDATE jobs SET status='running', locked_at=now(), locked_by=$1, attempts=attempts+1
WHERE id = (SELECT id FROM jobs WHERE status='pending' AND run_at <= now() ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING id, kind, payload, attempts, max_attempts
```
Process up to 10 jobs per poll. On success → `status='done', finished_at=now(), last_error=NULL`. On error → if `attempts >= max_attempts` → `status='failed', finished_at=now(), last_error`; else `status='pending', run_at = now() + (attempts * attempts * 5 seconds), last_error`.

**Scheduled tick (every `env.workerTickSeconds`):** `enqueueJob(pool, kind, {}, { dedupeKey: kind })` for `hold.expire`, `reservation.expire_pending`, `housekeeping.plan`, `channel.sync`. (Implement with a `setInterval` + one immediate run at startup.)

**Handlers:**
- `hold.expire`: `UPDATE inventory_holds SET status='expired' WHERE status='active' AND expires_at <= now() RETURNING id` → log count.
- `reservation.expire_pending`: pending reservations with `created_at < now() - make_interval(hours => settings.pending_booking_ttl_hours)` → for each in tx: `lockInventory`, re-check status pending, set `status='cancelled'`, `cancel_reason='Payment window expired'`, `cancelled_at=now()`, item `active=false`, status event pending→cancelled (actorType 'system', reason), refund any net paid automatically (payment refund completed) + recalc, audit `reservation.expire` actorType system, notify front_desk (warning, title `Pending booking expired — <reference>`). Log count.
- `email.send`: select queued `email_outbox` limit 20 order created_at; for each write `data/outbox/<id>.eml` containing `From: ${env.emailFrom}\r\nTo: …\r\nSubject: …\r\nDate: …\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n<body>`; update `status='sent', sent_at=now(), attempts=attempts+1`; on failure `status='failed', attempts+1, last_error`. (SMTP is out of scope; driver `outbox` writes files — mention in log.)
- `housekeeping.plan`: tomorrow = today+1 (tz); find checked_in/confirmed reservations with `check_out = tomorrow AND unit_id IS NOT NULL` where no task exists for that unit with `task_type='departure_clean' AND due_date = tomorrow AND status IN ('pending','in_progress')` → insert task priority 'normal', due tomorrow, created_by NULL, notes `Auto-planned for departure <reference>`. Notify housekeeping_supervisor if created > 0.
- `channel.sync`: for each `channel_accounts` joined channels where `status='mock'` → insert `sync_jobs` (direction inbound, operation 'scheduled_sync', status 'succeeded', payload `{mode:'mock'}`, result `{ pulled: 0, mode: 'mock' }`, attempts 1, started/finished now) and update account `last_sync_at=now(), last_error=NULL`.
- Unknown kind → mark done with log (forward compatible).

**Jobs added after the initial contract** (see §19b, §19d, §19e, §19f): `webhook.deliver`, `webhook.prune` (once per UTC day), `allocation.monitor` (hourly), `email.inbox.process` (every tick, processes `data/inbox`). Recurring tick dedupe keys: plain `kind` for most, `webhook.prune:<YYYY-MM-DD>`, `allocation.monitor:<YYYY-MM-DDTHH>`. `email.send` flushes the outbound `email_outbox` (`.eml` files), unrelated to the inbound Booking.com inbox.

**Exports for tests:** `runWorkerOnce(pool: Pool, workerId?: string): Promise<{ processed: number }>`; `runJob(kind, payload): Promise<void>` or `handleJob(pool, job)`; `runScheduledTick(pool): Promise<void>`. Tests must be able to execute handlers deterministically without timers. `worker.ts` main: loop with `setTimeout`, handles SIGINT/SIGTERM, imports `env` for paths (`env.storagePath/outbox`).

---

## 19b. Module `webhooks` — outbound automation (n8n) · `modules/webhooks/routes.ts` (`webhooksRoutes`)

Permissions: `channels:read` for GETs, `channels:write` for mutations. All responses use the standard `{ data }` envelope.

| Method | Path | Body / Query | Returns (`data`) |
|---|---|---|---|
| GET | `/webhooks/events` | — | `{ events: string[] }` (catalogue: `reservation.created`, `reservation.updated`, `reservation.cancelled`, `reservation.checked_in`, `reservation.checked_out`, `reservation.no_show`, `payment.recorded`, `webhook.test`) |
| GET | `/webhooks/endpoints` | — | `WebhookEndpoint[]` (with `secretMasked`, `deliveredCount`, `pendingCount`, `failedCount`) |
| POST | `/webhooks/endpoints` | `webhookEndpointCreateSchema` `{ name, url, events[], description?, active? }` | 201 `WebhookEndpointCreated` — includes raw `secret` (`whsec_…`) **once** |

**Webhook URL validation** (`checkWebhookTarget`, applied to POST and PATCH): `http://` or `https://` only, no credentials in the URL; plain `http://` only for loopback hosts (`localhost`, `127.0.0.1`, `[::1]`); metadata/instance hostnames (`metadata.google.internal`, `metadata.goog`, `instance-data`, `metadata`), link-local (`169.254.0.0/16`, `fe80::/10`), unspecified (`0.0.0.0/8`, `::`) and CGNAT (`100.64.0.0/10`) addresses are always rejected; loopback/RFC1918/ULA are rejected when `WEBHOOK_ALLOW_PRIVATE_NETWORKS=false`. The hostname is resolved and every address checked; hostnames that do not resolve are rejected. Rejection: `400 WEBHOOK_URL_BLOCKED` with `{ reason }`.
| PATCH | `/webhooks/endpoints/:id` | `webhookEndpointUpdateSchema` | `WebhookEndpoint` |
| DELETE | `/webhooks/endpoints/:id` | — | `{ deleted: true }` (cascades deliveries) |
| POST | `/webhooks/endpoints/:id/test` | — | 201 `WebhookDelivery` (`eventType: webhook.test`, `maxAttempts: 3`) |
| GET | `/webhooks/deliveries` | `status?`, `endpointId?`, `eventType?`, `limit?` (≤200, default 50) | `WebhookDelivery[]` + `meta.total` (newest first) |
| POST | `/webhooks/deliveries/:id/retry` | — | `WebhookDelivery` reset to `pending` (`attempts = 0`, due now); 409 `INVALID_TRANSITION` if already succeeded |

**Emitter (`lib/webhooks.ts`):** mutations call `emitWebhookEvent(tx, { propertyId, eventType, data })` in the same transaction. One `webhook_deliveries` row per active endpoint where `'*' = ANY(events) OR eventType = ANY(events)`, then `enqueueJob('webhook.deliver')`. Payload envelope: `{ id: "evt_<uuid>", type, createdAt, property: { code, name, currency, timezone }, data }`. Reservation events use `getReservationEventData` → `{ reservation: { id, reference, status, paymentStatus, source, channelCode, externalRef, promoCode, checkIn, checkOut, nights, adults, children, rooms, unitType { code, slug, name }, ratePlan { code, name, mealPlan }, unit, guest { firstName, lastName, fullName, email, phone, country, preferredLanguage }, currency, roomTotalMinor, discountMinor, vatMinor, touristTaxMinor, extrasMinor, totalMinor, paidMinor, balanceMinor, commissionMinor, specialRequests, internalNotes, checkedInAt, checkedOutAt, cancelledAt, cancelReason, createdAt, updatedAt }, …extra }` — extras: `payment { direction, method, amountMinor, reference, notes }` for `payment.recorded`; `reason`, `refundMinor`, `actor` for cancellations; `penaltyMinor`, `refundMinor`, `waived` for staff cancellations.

**Delivery (worker `webhook.deliver` → `deliverWebhooks(pool)`):** claim due pending deliveries (endpoint active) with `FOR UPDATE SKIP LOCKED` and a 10-minute lease (`next_attempt_at`), re-validate the endpoint URL with `checkWebhookTarget` (unsafe target → immediate permanent failure `Blocked webhook target: …`, no request made, no retries), then `POST` JSON with headers `X-Lunja-Event`, `X-Lunja-Event-Id`, `X-Lunja-Delivery`, `X-Lunja-Timestamp`, `X-Lunja-Signature: sha256=<HMAC_SHA256(secret, timestamp + "." + rawBody)>`, `X-Lunja-Token: hex(HMAC_SHA256(secret, "lunja.webhook.token.v1"))` (derived verification token — never the signing secret), `User-Agent: Lunja-Webhooks/1.0`; timeout `WEBHOOK_DELIVERY_TIMEOUT_MS` (8000 ms); `redirect: 'manual'` (3xx counts as failure, redirects are never followed); response body is cancelled, never buffered. 2xx → `succeeded` (+ endpoint `last_success_at`). Otherwise → pending with backoff `attempts² × 15 s` (capped 1 h) and a delayed retry job (`webhook.deliver:retry:<deliveryId>:<nextAttempt>`, fresh timestamp/signature per retry); after `max_attempts` (6, 3 for test events) → `failed`, endpoint `last_failure_at`/`last_error`, notification to roles `integration_admin` + `general_manager`, audit `webhook.delivery_failed`. Manual retry resets `attempts = 0`.

**Retention:** worker job `webhook.prune` (scheduled at most once per UTC day, dedupe key `webhook.prune:<YYYY-MM-DD>`) deletes `succeeded`/`failed` deliveries older than `WEBHOOK_RETENTION_DAYS` (default 90, `0` disables), max 5 000 per pass. `pending` deliveries are never pruned.

**Consumer verification (Node.js, raw body):**
```js
import crypto from 'node:crypto';
const ts = req.headers['x-lunja-timestamp'];
if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return res.writeHead(400).end(); // replay window
const expected = crypto.createHmac('sha256', SIGNING_SECRET).update(`${ts}.${rawBody}`).digest('hex');
const given = String(req.headers['x-lunja-signature'] ?? '').replace(/^sha256=/, '');
if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return res.writeHead(401).end();
// idempotency: remember req.headers['x-lunja-event-id'] for at least the retry window (≈ 48 h)
```

**Delivery semantics:** at-least-once (a crash after the receiver answered but before bookkeeping can redeliver). Deduplicate on `X-Lunja-Event-Id`; the envelope `id` equals `X-Lunja-Event-Id`.

Events emitted by the platform: public booking confirm, manual create, mock inbound → `reservation.created`; PATCH reservation → `reservation.updated`; public cancel, staff cancel, pending-booking expiry → `reservation.cancelled`; check-in → `reservation.checked_in`; check-out → `reservation.checked_out`; no-show → `reservation.no_show`; payment/refund → `payment.recorded`.

## 19c. Module `imports` — Booking.com manual-mode importer · `modules/imports/routes.ts` (`importsRoutes`)

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/imports/bookingcom/preview` | `{ csv, mapping?, defaultUnitTypeId?, defaultRatePlanId? }` | `BookingComImportPreview` |
| POST | `/imports/bookingcom/commit` | `{ csv, mapping?, defaultUnitTypeId, defaultRatePlanId, skipInvalid? (default true) }` | `BookingComImportResult` |

- **Auth**: staff session + `reservations:write` (GM, Reservations Manager, Front Desk). Origin CSRF applies. CSV ≤ 2 · 10⁶ chars (`VALIDATION_ERROR` otherwise); fewer than 2 non-empty rows → `400 EMPTY_IMPORT`; missing Booking.com channel in the registry → `400 CHANNEL_MISSING`.
- **Mapping**: keys are the 16 importer fields (`bookingNumber*`, `status`, `guestName`, `email`, `phone`, `checkIn*`, `checkOut*`, `roomType`, `ratePlan`, `adults`, `children`, `rooms`, `total`, `currency`, `commission`, `bookedAt`), values are 0-based column indexes or `-1`. Omitted keys (or fields absent from a supplied mapping) fall back to the auto-suggested alias mapping. Preview echoes the resolved `mapping`; send it back to commit the exact same mapping.
- **Parsing** (`lib/bookingcom-import.ts`): delimiter auto-detected (`,` `;` tab); BOM stripped; quoted cells and embedded newlines supported; dates ISO or day-first `DD/MM/YYYY` / `DD.MM.YYYY` / `DD-MM-YYYY` (2-digit years → 2000+); money accepts European (`MAD 4.380,00`) and US (`4,380.00`) grouping, currency symbols and parenthesis negatives, stored as centimes.
- **Status mapping**: empty/`ok`/`confirmed`/`new`/`modified`/`booked` → `confirmed`; `cancelled` → `cancelled`; `no show` → `no_show`; `pending`/`awaiting` → `pending`; anything else is a row error.
- **Room type resolution**: (1) exact `channel_listings.external_room_name` (case-insensitive) for the `booking_com` channel → (2) name heuristics (apartment/studio + sea/ocean vs pool vs garden in FR/EN: `BUNG-SEA`, `BUNG-POOL`, `BUNG-GDN`, `APT-SEA`, `APT-GDN`) → (3) `defaultUnitTypeId`. **Rate plan resolution**: code match, then keywords non-refundable → `NONREF`, half board → `HB`, breakfast → `BB`, flexible/room-only → `FLEX`, then `defaultRatePlanId`.
- **Row analysis** (`BookingComPreviewRow`): `line` (file line, header = 1), parsed fields, `mappedStatus`, `duplicate` (same `external_ref` already exists for the channel), `issues[]` (booking number / status / dates / unit type / rate plan / negative total / duplicate inside the file), `warnings[]` (missing guest name, missing total, currency differing from property currency, cancellation sync of an existing booking, missing booking date), mapped unit type/plan names. `BookingComImportPreview` includes `columns`, `delimiter`, `totalRows`, `validRows` (new, no issues), `duplicateRows`, `errorRows`, `warningRows`, `fields[]`, `mapping`, defaults, `rows` (first 60), `truncated`.
- **Commit** (`BookingComImportResult { total, imported, duplicates, failed, overbooked, results[] }`, each row `{ line, bookingNumber, status: imported|duplicate|error, mappedStatus?, reservationId?, reference?, overbooked?, message? }`):
  - New row (status `confirmed`/`pending`/`cancelled`/`no_show`): locks inventory (`pg_advisory_xact_lock`), computes pricing (restrictions do **not** block an incoming OTA booking; falls back to base × plan modifier), uses file total/commission when present (nightly lines re-based so room + VAT + tourist tax = file total; `price_snapshot.imported` records file values), upserts guest by e-mail, allocates reference `LJ-<year>-<seq>`, creates reservation (`channel_code = 'booking_com'`, `source = 'import'`, `unit_id` NULL), `reservation_items` (inactive for cancelled/no-show), status event, folio lines via `postInitialFolio` (empty closed folio for cancelled/no-show), recalculates payment status, writes audit `reservation.import`.
  - **Overbooking**: if `getTypeAvailability(...).minAvailable < rooms` the row is still imported and flagged (`overbooked: true`, note prefix `OVERBOOKING`, critical notification `Overbooking risk — Booking.com <n>` to reservations manager / GM / front desk); nothing is rejected.
  - **Duplicate**: skipped with a message; exception — if the file says `cancelled` or `no_show` and the existing local reservation is `pending`/`confirmed`/`checked_in`, the reservation is transitioned (inventory released, items deactivated, status event, audit `reservation.import_status_sync`), counted as `imported`, and emits `reservation.cancelled` / `reservation.no_show`.
  - Each row runs in its own transaction; a row failure is reported in `results` without aborting the file. Batch summary: notification + audit `import.bookingcom` (when `imported > 0 || failed > 0`).
  - Webhook events: `reservation.created` (confirmed/pending) or `reservation.cancelled` / `reservation.no_show`, data extras `{ actor, source: 'booking_com_import', bookingNumber, overbooked }`.
- **Dashboard**: Distribution → *Import Booking.com* tab (`ImportsTab`): file picker / paste via sample generator, default unit type + rate plan, 16 field selects, preview table with status/guest/stay/room→mapped/amount/checks columns, commit button, result table linking to `/reservations/:id`.

## 19d. Module `automation` — machine-to-machine endpoints · `modules/automation/routes.ts` (`automationRoutes`)

No staff session, no cookies, no CSRF. Every route requires `Authorization: Bearer <AUTOMATION_TOKEN>` (env, default `lunja-local-automation-token`; compared with `timingSafeEqualString`); missing/wrong scheme or token → `401 UNAUTHORIZED`.

| Method | Path | Query | Response |
|---|---|---|---|
| GET | `/automation/ping` | — | `{ ok: true, service: "lunja-automation", time }` |
| GET | `/automation/briefing` | `date?` (`YYYY-MM-DD`, default today in property timezone; invalid → `422 VALIDATION_ERROR`) | Daily briefing (below) |

**Briefing response** (`{ data: … }`):
- `date`, `generatedAt`, `property { code, name, timezone, currency }`.
- `summary { arrivals, departures, inHouse, occupancyPercent, unpaidCount, unpaidTotalMinor, housekeepingPending, dirtyUnits, inProgressUnits, maintenanceOpen, urgentTickets }`.
  - arrivals: status `pending|confirmed|checked_in` with `check_in = date`; departures: status `confirmed|checked_in|checked_out` with `check_out = date`; `inHouse`: `checked_in` staying over `date`; `occupancyPercent = round(soldTonight / activeUnits × 100)` where `soldTonight` sums active `reservation_items.quantity` for `pending|confirmed|checked_in` covering `date`; unpaid = `total_minor > paid_minor` among active statuses; housekeeping pending = tasks due ≤ date in `pending|in_progress`; dirty/in-progress = unit `housekeeping_status`; maintenance counts open + urgent `open|in_progress`.
- `arrivalsList[] { reference, guestName, unitType (LocalizedText), nights, adults, children, status, paymentStatus, balanceMinor, unitAssigned, unitCode }`; `departuresList[] { reference, guestName, unitType, status, paymentStatus, balanceMinor }`.
- `alerts[]`: unpaid balance line (count + amount), urgent maintenance tickets, units waiting to be cleaned, and overbooking-risk reservations in `[date, date+7)`.
- `lookahead { until, overbookingRisk }` — reservations overlapping a **per-night** oversold `(unit_type, night)` (Σ active item quantity for `pending|confirmed|checked_in` nights vs active units of the type); `0` when every night fits.

## 19e. Module `allocations` — Operating Model B (channel pools) · `modules/allocations/routes.ts` (`allocationsRoutes`)

Operating Model B from the Team Guide. An `allocation_days` row switches one `(unit_type, stay_date)` to **allocated mode**; nights without a row stay in **shared** mode (the legacy behaviour). The two methods are never mixed on the same category-date.

**Pools (anchors):** the direct family (`channels.kind IN ('direct','manual')` — website, front desk, phone) shares ONE pool anchored on the direct website channel; every other channel (OTAs, connectors) owns its pool. Pools are stored in `channel_allocations(property_id, unit_type_id, channel_id, stay_date, allocated, version)`. `unallocated = sellable − Σ allocated` stays unsold. **Pool consumption** = active reservation items in `pending|confirmed|checked_in` whose `reservations.channel_code` belongs to the pool's member codes + active non-expired holds (direct pool only).

**Channel-scoped availability** (`getTypeAvailability(..., { channelCode })`): on an allocated night `available(d) = max(0, min(global available(d), allocated(d) − pool consumption(d)))`; a channel without a pool row has 0 (stop-sell); omitting `channelCode` keeps global availability (inventory grid/reports). Wired into: public website availability/holds/bookings (`website`), staff manual create/update (`channelCode` of the reservation), mock OTA inbound (`mock_ota`), Booking.com importer (`booking_com` — still imports over-pool bookings and flags them overbooked). Nights outside a plan behave exactly as before.

**Pace levels** (`poolLevel`, thresholds from `allocation_settings`, defaults 70 / 85 / 95): `usage = consumed / allocated × 100`; `normal` < warn; `warning` ≥ warn (alert only: "Pool filling fast"); `suggest` ≥ suggest ("Transfer suggested"); `critical` ≥ critical ("consider stop-sell or an urgent transfer"); `stop_sell` when `allocated = 0` (alert mentions over-allocation if `consumed > 0`).

Permissions: `allocations:read` (GETs), `allocations:write` (plan, settings, propose), `allocations:approve` (approve / reject). `general_manager`: all; `reservations_manager`: read/write/approve; `integration_admin`: read/write; `owner`: read/approve; `auditor`: read. Transfers with `quantity > largeTransferThreshold` can only be approved by a `general_manager` or `owner` (403 otherwise).

| Method | Path | Body / Query | Returns (`data`) |
|---|---|---|---|
| GET | `/allocations/board` | `from?`, `to?` (default today → +14 nights, max 62), `unitTypeId?` | `AllocationBoard { from, to, settings, channels[], days[{ date, types[{ unitTypeId, unitTypeCode, unitTypeName, date, mode 'shared'|'allocated', activeUnits, blocked, sellable, allocatedTotal, unallocated, overAllocated, directSafetyStock, dayVersion, pools[{ channelId, channelCode, channelName, isDirect, disconnected, allocated, booked, held, consumed, free, transferable, usagePercent, level, alert, version }] }] }] }` |
| GET | `/allocations/settings` | — | `AllocationSettings { transfersEnabled, largeTransferThreshold, directSafetyStock, warnPercent, suggestPercent, criticalPercent, updatedAt }` (row auto-created with defaults) |
| PATCH | `/allocations/settings` | any of the settings fields | Updated `AllocationSettings`; 422 if `warn > suggest` or `suggest > critical`; audit `allocation.settings_updated` |
| PUT | `/allocations/plan` | `{ unitTypeId, from, to, pools[{ channelCode, units }], directSafetyStock? }` (range ≤ 180 nights; member codes resolve to their anchor and merge) | `AllocationPlanResult { unitTypeId, from, to, days, pools[], unallocatedPerNight, directSafetyStock }`; `409 ALLOCATION_EXCEEDS_CAPACITY` with `{ date, sellable, requested, dates[] }` if Σ pools > sellable (active units − blocks) on any night; switches the range to allocated mode, replaces the pools, bumps `allocation_days.version`, audit `allocation.plan_set` |
| DELETE | `/allocations/plan` | `{ unitTypeId, from, to }` | `{ unitTypeId, from, to, days, removedAllocations }` — deletes `allocation_days` (cascades pools); those nights revert to shared; audit `allocation.plan_disabled` |
| GET | `/allocations/suggestions` | `from?`, `to?` (max 62), `unitTypeId?` | `AllocationSuggestion[]` — for each allocated night/pool at `suggest`/`critical` with `consumed > 0`, the donor pool with the most `transferable` units (never disconnected, never the hot pool); `quantity = min(donor.transferable, max(1, ceil(consumed × 100 / suggestPercent) − allocated))`; `message` |
| GET | `/allocations/transfers` | `status?` (`proposed|applied|rejected|cancelled`), `limit?` (≤ 200, default 50) | `AllocationTransfer[]` (newest first) with `unitTypeCode/Name`, `from/toChannelCode/Name`, `startDate`, `endDate`, `nights`, `quantity`, `status`, `note`, `reason`, `calculation`, `applied[]`, `requiresManagerApproval`, creator/approver/rejecter names and timestamps |
| POST | `/allocations/transfers` | `{ unitTypeId, fromChannelCode, toChannelCode, startDate, endDate, quantity (1–10000), note? }` | 201 `AllocationTransfer` (`status: proposed`). Validation: pools must differ (member codes resolve to the anchor → same direct pool is rejected 422), range must be fully in allocated mode (`409 ALLOCATION_NOT_ENABLED` with `{ missingDates }`), kill switch (`409 TRANSFERS_PAUSED`), disconnected channel (`409 CHANNEL_DISCONNECTED`), free units < quantity (`409 INSUFFICIENT_FREE_POOL` with `{ maxMove, calculation }`). `calculation.nights[] = { date, fromAllocated, fromConsumed, fromSafety, fromFree, toAllocated }`; `minFree` = minimum `fromFree`. Free = allocated − pool consumption − (direct ? day direct safety stock : 0). Audit `allocation.transfer_proposed`, notification to reservations manager / GM / owner |
| POST | `/allocations/transfers/:id/approve` | `{ quantity?, startDate?, endDate?, fromChannelCode?, toChannelCode?, note? }` (optional edits) | `AllocationTransfer` (`status: applied`, `applied[]` per-night before/after + versions). Under `lockInventory`: kill switch, big-transfer role check (403), disconnected channels, re-evaluate free units (`409 ALLOCATION_STALE` with `{ maxMove, calculation }` if pools changed — nothing applied; transfer stays `proposed`), decrement source pool (guarded `allocated >= qty`), upsert/increment destination pool (both `version + 1`), bump `allocation_days.version`, store `applied`, audit `allocation.transfer_approved`, notification. 409 `INVALID_TRANSITION` if already decided. |
| POST | `/allocations/transfers/:id/reject` | `{ reason? }` | `AllocationTransfer` (`status: rejected`, reason, rejecter); allowed even while paused; audit `allocation.transfer_rejected` |

**Worker job `allocation.monitor`** (recurring, dedupe key `allocation.monitor:<YYYY-MM-DDTHH>` → at most hourly): scans today → +7 nights, and for every allocated `suggest`/`critical` pool of a connected channel creates a notification (roles reservations_manager, general_manager, owner, integration_admin; severity warning/critical; link `/allocation?date=…&type=…`; body includes usage, stop-sell advice and the donor pool with spare units). Deduplicated per pool/day (an existing notification with the same link+title in the last 20 h suppresses it). Never modifies pools or transfers.

**Automation briefing** (`GET /api/v1/automation/briefing`): summary adds `allocationSuggestPools` and `allocationCriticalPools` (next 7 nights); a critical pool adds an alert line.

**Dashboard**: `apps/dashboard/src/pages/Allocation.tsx` at `/allocation` (Revenue nav group, permission `allocations:read`): board with date navigation, pool tables, level badges/bars, plan modal (pools + direct safety stock + revert to shared), suggestions with "Propose transfer", transfers table with approve (quantity edit) / reject modals, kill-switch toggle, threshold policy form. Query params `?date=YYYY-MM-DD&type=<unitTypeId>` pre-select a night and filter a category.

## 19f. Module `imports` — Booking.com email tracking · `modules/imports/routes.ts` + `modules/automation/routes.ts`

Booking.com does not expose a live API to single properties, so the platform learns about new, modified and cancelled bookings from Booking.com notification emails as well as from the Extranet CSV report. Email intake parses the raw RFC 5322 message (or plain pasted text / `{ from, subject, text }`) with no external service, then reuses the CSV importer so every safeguard stays identical.

**Parser (`lib/bookingcom-email.ts` → `parseBookingComEmail(raw)`):**
- Headers unfolded; MIME `multipart/*` walked up to 5 levels; `text/plain` preferred, `text/html` converted to text (entities, `<br>`, block tags); `base64` and `quoted-printable` bodies decoded with charset (`utf-8`, `iso-8859-1`/`windows-1252`); RFC 2047 encoded words (`=?UTF-8?B?…?=`, `…?Q?…?=`) decoded in `From`/`Subject`.
- Fields: `messageId` (`Message-ID` header without angle brackets, else `sha256:<hash(subject + "\n" + text)>` so header-less pastes dedupe), `from`, `subject`, `date`, `kind`, `status`, `bookingNumber`, `guestName`, `email`, `phone`, `checkIn`, `checkOut`, `roomType`, `ratePlan`, `adults` (default 2), `children` (0), `rooms` (1), `totalMinor`, `commissionMinor`, `currency`, `recognized`, `issues[]`.
- `kind`: `cancellation` when the subject contains cancel/annul/storn/… or the body says “has been cancelled / a été annulée / …”; `modification` when the subject says modified/changed/updated (treated as a confirmed booking for import); `confirmation` for “new booking confirmed / booking confirmed / nouvelle réservation / …” or when a Booking.com sender + booking number + both dates are present; otherwise `unknown` (422 on commit).
- `status`: `cancelled` | `confirmed` | `unknown`.
- Booking number: `Booking number/ID/Confirmation number …`, spaced digits (`4829 1736 54`), French `Réservation n° …` / `numéro de réservation`, or `booking 4829173654`.
- Dates: ISO, `DD/MM/YYYY`, `DD.MM.YYYY`, `DD-MM-YYYY`, and month-name formats in English or French (`12 January 2027`, `Sunday, 12 January 2027`, `January 12, 2027`, `12 janvier 2027`, `15 Dec. 2027`). Money: European and US formats plus currency symbols; currency detected from the amount or the text (`MAD`, `EUR`, `USD`, `GBP`, `CHF`).
- `issues[]` (blocking): not a Booking.com email, booking number missing, kind unknown, check-in/check-out missing or out of order (cancellations need only the booking number).
- `buildCsvFromBookingEmail(parsed)` turns the parsed fields into the 16-column CSV row + explicit field mapping consumed by `previewBookingComImport` / `commitBookingComImport`.

**Endpoints (staff session + `reservations:write`, body limit 2 MB, `raw` ≤ 400 000 chars):**

| Method | Path | Body | Returns (`data`) |
|---|---|---|---|
| POST | `/imports/bookingcom/email/preview` | `{ raw, defaultUnitTypeId?, defaultRatePlanId? }` | `BookingComEmailPreview { parsed, kind, mappedUnitTypeName, mappedRatePlanName, duplicate, existing{id,reference,status}|null, ready, issues[], warnings[], alreadyProcessed, message }` — no writes |
| POST | `/imports/bookingcom/email/commit` | same | `BookingComEmailImportOutcome { ok, alreadyProcessed, status: processed|duplicate|failed, importStatus: imported|duplicate|error|null, kind, bookingNumber, reservationId, reference, overbooked, message, parsed }` |
| GET | `/imports/bookingcom/emails?limit=` | `limit` 1–100 (default 25) | `EmailImportRecord[]` (newest first; `id, messageId, source api|inbox|automation, fromEmail, subject, kind, bookingNumber, status processed|duplicate|failed|ignored, importStatus, reservationId, reference, message, createdAt, createdByName`) — permission `reservations:read` |
| POST | `/automation/inbox/bookingcom` | bearer token (no session). `{ raw }` **or** `{ from?, subject?, text }` (combined into a raw message), optional `defaultUnitTypeId` / `defaultRatePlanId`; `raw` or `text` required | Same `BookingComEmailImportOutcome`; actor = system (`automation@lunja.local`, `created_by = NULL`) |

**Commit behaviour (`lib/bookingcom-email-import.ts`):**
- Unusable email → `422 EMAIL_NOT_RECOGNIZED` with `details: { issues, parsed }`; nothing logged.
- Dedupe: `email_imports` unique on `(property_id, message_id)` (partial index where `message_id IS NOT NULL`). A message already seen returns `alreadyProcessed: true` with the previous outcome (no new row). A new message for an existing booking is logged as `duplicate`.
- **Confirmation / modification** → `commitBookingComImport` with `source: 'email'` (same logic as the CSV importer: mapping via `channel_listings` / heuristics / defaults, file total & commission, folio lines, audit `reservation.import` + `import.bookingcom`, overbooking tolerated + critical notification, `reservation.created` webhook with `source: 'booking_com_import'`, `via: 'email'`). Default unit type = first active category by `sort_order`, default rate plan = `flex` (or first active), unless overridden in the body. Outcome status = `processed` (imported), `duplicate` (already imported) or `failed` (error). Note: date/guest changes from a modification email are not auto-applied to an existing booking (reported as duplicate); use the CSV report for changes.
- **Cancellation** → does not need dates. Looks up the reservation by channel `booking_com` + `external_ref = bookingNumber` under `FOR UPDATE`, locks inventory, sets `status='cancelled'`, `cancel_reason='Cancelled at Booking.com (email notification)'`, deactivates items, writes a status event (actor type `user` or `system`), audit `reservation.import_status_sync`, emits `reservation.cancelled` (`source: 'booking_com_email'`) and notifies front desk / reservations manager / GM. Unknown booking number → outcome `{ ok: false, status: 'failed', message: 'No reservation matches Booking.com booking number …' }` logged as `failed`; already cancelled / checked-out → `duplicate`. Re-sending the same email → `alreadyProcessed`.
- Every handled email is stored in `email_imports` (migration `008_email_imports.sql`): `message_id, source, from_email, subject, kind, booking_number, status, import_status, reservation_id, reference, message, parsed jsonb, created_by, created_at`.

**Unattended paths:**
- **Watched inbox folder (worker job `email.inbox.process`, recurring on every worker tick):** `processEmailInbox(pool, dir?)` reads `data/inbox/*.eml|*.txt` (max 20 per pass, sorted), ignores non-Booking.com mail, imports Booking.com notifications with the system actor (`system@lunja.local`), and moves each file to `data/inbox/processed`, `data/inbox/failed` or `data/inbox/ignored` with a `<name>.<ts>.result.json` sidecar. The worker creates the folders; the API also ensures `data/inbox` exists at boot.
- **n8n / mail automation:** an n8n Gmail/IMAP trigger can POST the message to `/api/v1/automation/inbox/bookingcom` with `Authorization: Bearer <AUTOMATION_TOKEN>` (body `{ raw }` or `{ from, subject, text }`). No n8n credentials are preconfigured locally; the endpoint is documented and tested.
- **Dashboard:** Distribution → *Import Booking.com* → **Or track a Booking.com email**: load a `.eml` file or paste the email, *Analyse email* (preview of kind, booking number, guest, stay, mapped category & rate plan, total, issues/warnings, readiness), then *Import this booking* / *Apply cancellation*; below it a *Recent email imports* log (type, booking number, result, reference link, source, who).

## 19g. Multi-OTA imports (Booking.com + Expedia), SMTP/IMAP, metrics & health

**Expedia import parity** — the same modules serve both channels (`Booking.com` and `Expedia`) under two route slugs:
`/imports/{slug}/*` for all six OTA slugs — `bookingcom`, `expedia`, `airbnb`, `agoda`, `accor`, `ezee` (all in `modules/imports/routes.ts`; `ezee` maps to channel `yanolja_ezee`):

| Method | Path | Notes |
|---|---|---|
| POST | `/imports/:slug/preview` · `/imports/:slug/commit` | `:slug` ∈ `bookingcom` (`booking_com`), `expedia`, `airbnb`, `agoda`, `accor`, `ezee` (`yanolja_ezee`). Same `BookingComImport*` schemas/DTOs. Header aliases cover all channels: `Reservation ID`, `Itinerary number/id`, `Confirmation code`, `Booking ID`, `Reservation No.`, `Booking reference`, `Room description`, `Room name`, `Rate plan`, `Primary guest`, `Traveler name`; statuses `ok` / `confirmed` / `Booked` / `Reserved` / `Modified` → confirmed, `cancelled`, `no show`; channel commission from the registry is used when the file has none. Reservation rows get `channel_code = slug's channel`, `external_ref` = the channel booking number; `price_snapshot.imported = { source: '<channel>_csv', channel, … }`; audit `import.bookingcom` / `import.<channel>`; webhook extra `source: '<channel>_import'`. `preview.fields` labels the booking-number field per channel (`Reservation ID` Expedia, `Confirmation code` Airbnb, `Booking ID` Agoda, `Booking reference` Accor, `Reservation No.` eZee). |
| POST | `/imports/:slug/email/preview` · `/imports/:slug/email/commit` | Any channel route accepts any OTA email: the parser auto-detects the channel (`parsed.channel` ∈ `booking_com`, `expedia`, `airbnb`, `agoda`, `accor`, `yanolja_ezee` from sender domains/body). `email_imports.channel_code` stores it; cancellation uses the matching channel and cancels with reason `Cancelled at <label> (email notification)`. |
| GET | `/imports/:slug/emails?limit=` | Email log filtered by channel code (record includes `channelCode` ∈ the six OTA codes and `source`: `api`, `inbox`, `automation`, `imap`). |
| POST | `/automation/inbox/ota` + per-channel aliases `/automation/inbox/{bookingcom\|expedia\|airbnb\|agoda\|accor\|ezee}` | Bearer `AUTOMATION_TOKEN`; body `{ raw }` or `{ from?, subject?, text }`; channel detected from the email (all six OTAs). |

**Optional Partner API mode.** `PUT /channels/:code/api-partner` is the only way to turn on live API status; it is
partner-gated and requires server-side credentials (`{BOOKING_COM|EXPEDIA|AIRBNB|AGODA|ACCOR|YANOLJA_EZEE}_API_CLIENT_ID`
and `…_API_CLIENT_SECRET`, plus `…_API_TOKEN_URL` where the partner issues the token endpoint). `POST /channels/:code/sync`
performs the documented token exchange only (Booking.com JSON `client_id/client_secret` → token; OAuth2
`client_credentials` form POST for the others) and never stores the token. See `docs/OTA_LIMITS_AND_BAN_RISK.md` §3b–3c
for the verified API facts and limits of every channel.

**Limits (why the integration is manual by default).** OTA APIs are only for approved partners / connectivity
providers (not single properties). Published limits: Booking.com Connectivity APIs — 10,000 calls/min in
total, `/xml/reservationssummary` 700/min, Read-to-Book endpoints 200/min (warnings from 170), Report API 10/min,
Historical Reservations API 250 requests/provider/property per rolling day; Expedia Lodging Supply GraphQL — 50 TPS
per partner plus per-operation limits (HTTP 200 `RATE_LIMIT_EXCEEDED`), shopping APIs use per-minute + daily capacities
(HTTP 429 + `Rate-Limit-*-Remaining/-Reset` headers, backoff ≥ 5 min). Extranet report downloads: choose a date range
and download; no public row limit is documented — split by year/month if a file exceeds our 2 MB / 400 000-character
limit or the extranet restricts the range, and re-import (idempotent).

**Outbound email (SMTP)** — worker `email.send` → `flushEmailOutbox(pool, opts?)`: `EMAIL_DRIVER=outbox` writes
`data/outbox/<id>.eml` (RFC 5322, multipart text+HTML); `EMAIL_DRIVER=smtp` sends through `SMTP_URL`
(`smtps://` implicit TLS on 465, `smtp://` with required STARTTLS on 587; plaintext only for loopback or
`SMTP_ALLOW_PLAINTEXT=true`; `AUTH PLAIN`/`AUTH LOGIN`). Failures retry with `attempts² × 30 s` backoff (max 5),
then `status='failed'` + `last_error`. `email_outbox.next_attempt_at` schedules retries. Optional `ALERT_EMAIL` receives
ops-monitor alerts as internal emails.

**Inbound email (IMAP)** — worker job `email.imap.poll` (enqueued at most once per `IMAP_POLL_SECONDS`, default 120 s,
only when `IMAP_URL` is set; `lib/imap.ts`): `LOGIN`, `SELECT <IMAP_MAILBOX>`, `UID SEARCH UNSEEN FROM "booking.com" /
"expedia.com" / "expedia"`, `UID FETCH <uid> (BODY.PEEK[])`, archive through `importBookingComEmail(..., source:'imap')`,
`UID STORE <uid> +FLAGS (\Seen)` for handled messages; transient errors stay unseen for retry; other mail is untouched.

**Ops endpoints (root level, not under `/api/v1`)**
- `GET /healthz` → `{ status: "ok"|"degraded", service, version, env, uptimeSeconds, time, checks: { database: "up"|"down"|"unknown", worker: { lastSeenAt, ageSeconds, stale } } }` (`stale` when no heartbeat for > 180 s). Always HTTP 200.
- `GET /readyz` → `{ status: "ready", db: "up" }` or 503.
- `GET /metrics` → Prometheus text (`text/plain; version=0.0.4`): `lunja_api_uptime_seconds`, `lunja_api_requests_total`, `lunja_api_errors_5xx_total`, `process_resident_memory_bytes`, `process_heap_used_bytes`, `lunja_db_pool_{total,idle,waiting}`, `lunja_jobs{status}`, `lunja_webhook_deliveries_failed`, `lunja_email_outbox{status}`, `lunja_worker_heartbeat_age_seconds`, `http_requests_total{method,route,status}`, `http_request_duration_seconds` histogram (buckets 5 ms … 10 s). If `METRICS_TOKEN` is set, requires `Authorization: Bearer <METRICS_TOKEN>` (401 otherwise).

**Worker jobs added in this phase:** `email.imap.poll` (IMAP capture, time-bucket dedupe), `ops.monitor` (hourly:
failed/stuck jobs, failed webhook deliveries, failed outbound emails, worker heartbeat missing/stale → notification +
audit `system.alert` + optional alert email, de-duplicated per title for 12 h; prunes expired `rate_limit_counters`).
`recordHeartbeat` upserts `worker_heartbeats('worker', now(), { workerId, pid })` on every scheduled tick.

**Rate limiting** — global `RATE_LIMIT_MAX` (1200) per `RATE_LIMIT_WINDOW` (1 minute) per IP; `RATE_LIMIT_STORE=postgres`
uses `PgRateLimitStore` (table `rate_limit_counters(key, count, expires_at)`, atomic fixed-window upsert, per-route
child namespaces) so multiple API instances share counters; default `memory`. Per-route limits: auth login/MFA 30/15 min,
public holds 30/10 min, bookings 20/10 min, lookup 20/15 min, cancel 20/10 min, contact 5/h, quote 60/min, availability
240/min, iCal 60/min, automation 600/min; imports: CSV preview 60/min, CSV commit 30/min, email preview 120/min,
email commit 60/min, email log 240/min. Complete OTA/mailbox limits and the account-suspension risk analysis:
`docs/OTA_LIMITS_AND_BAN_RISK.md`. Responses include `x-ratelimit-limit/remaining/reset` and `retry-after`.

**Auth across subdomains** — `COOKIE_DOMAIN` adds the `Domain` attribute to the session cookie (e.g. `.lunjavillage.com`);
`LOGIN_URL` is added to allowed CORS/CSRF origins. Dashboard build vars `VITE_LOGIN_URL` / `VITE_DASHBOARD_URL` switch
the sign-in flow to the login portal with a validated `?returnTo=` parameter.

## 20. Front-end contracts (Track C website, Track D dashboard)

- Both apps fetch through `src/lib/api.ts` — implement:
  ```ts
  export class ApiError extends Error { code: string; status: number; details?: unknown }
  export async function api<T>(path: string, opts?: { method?: string; body?: unknown; query?: Record<string, string | number | boolean | undefined | null> }): Promise<T> // returns parsed `.data`; throws ApiError (parsed from `.error`); sends credentials: 'include' on dashboard; never sends Origin manually (browser does).
  ```
  URL prefix `/api/v1` (Vite proxies to `:4000`). For dashboard unsafe methods, browser Origin (`http://localhost:5174`) satisfies CSRF.
- Website public flows use only `/public/*`. Dashboard uses `/auth/*` and staff routes.
- Dashboard must handle `403` (hide/disable + explanation), `409` codes (toast with server message), `422 VALIDATION_ERROR` details, `401` (redirect `/login`), `429`.
- Listed DTO shapes in `@lunja/contracts` are authoritative for UI rendering.

---

## 21. Test requirements (every Track A/B workstream writes tests in `apps/api/test/`)

Use `test/helpers.ts` (`getTestApp`, `resetTestDatabase`, `loginAs`, `call`, `json`, `dayOffset`, `countRows`, `closeTestApp`). Files run sequentially against the real `lunja_village_test` database. **Reset DB at the start of each test (`beforeEach` or once per file with care) and close the app in `afterAll`.**

Track A must cover (file suggestion `test/booking.test.ts`, `test/inventory_rates.test.ts`):
- Search → quote → hold → confirm happy path (public), booking visible in `GET /reservations` and `GET /reservations/:id`, folio lines total equals `total_minor`.
- Two parallel confirms for the last unit (fixture with `units: 1`): exactly one 201, the other 409 `SOLD_OUT`; DB never exceeds capacity. Use `Promise.all` of two `app.inject` calls (Fastify handles concurrent requests; PostgreSQL serialises via advisory lock).
- Idempotent replay: same `idempotencyKey` on holds and on bookings returns the same hold/reservation (count stays 1); replaying `POST /bookings` with the same `holdToken` returns same reference.
- Hold expiry: insert hold with past `expires_at` (or `holdTtlMinutes` small via SQL update) → availability restored; confirm → 410 `HOLD_EXPIRED`; worker handler expiry (optional in Track B).
- Date math: stay A `today+1 → today+3`, stay B `today+3 → today+5` on 1-unit type both succeed.
- Block reduces availability (create out-of-order block → `SOLD_OUT`), deleting block restores.
- Price snapshot: change rate calendar after booking → reservation totals unchanged.
- Cancel via public token: refundable ≥ 48h → cancelled, nights re-sellable, refund payment recorded; non-refundable → 409 `NOT_CANCELLABLE`.
- RBAC/PII: housekeeper POST `/reservations` → 403; housekeeper GET `/guests` → 200 with `email === null` and `emailMasked` non-null; GM sees raw email.
- CSRF: cookie-auth POST without Origin → 403 `CSRF_ORIGIN`.
- Manual booking with assign unit + check-in/out transitions (front desk) quick coverage.

Track B must cover (`test/operations.test.ts`, `test/finance_reports.test.ts`):
- Front desk lists; check-in assigns unit; check-out creates housekeeping task, closes folio; housekeeping task transitions update unit status; maintenance resolve with block reduces availability.
- Payment → invoice numbering sequential (FAC-YYYY-000001, 000002); overpayment rejected; refund flow.
- Cash shift open/close variance; second open rejected.
- Reports summary sanity (non-zero KPIs after fixture bookings) and CSV export returns `text/csv` with header row.
- Mock inbound idempotent by externalRef (second call → duplicate true, count 1); sync on non-mock channel → 409 `CONNECTOR_NOT_APPROVED`; iCal export contains `BEGIN:VCALENDAR` and no guest name.
- Worker: `runScheduledTick` enqueues, `runWorkerOnce` processes `hold.expire`, `email.send` writes `.eml` file (check `data/outbox`), `reservation.expire_pending` cancels stale pending booking and releases inventory, `housekeeping.plan` creates departure tasks.
- Notifications visibility (broadcast by role; read state per user).
- Users: create/disable/revoke sessions; self-modification blocked; settings update audit written; audit list readable by auditor but forbidden to housekeeper; search returns reservation & guest.

---

## 22. Hand-off checklist per workstream

1. All endpoints in your modules implemented exactly as above (status codes, names, DTO fields).
2. `pnpm --filter @lunja/api typecheck` (or website/dashboard) passes with **zero errors**.
3. Your tests pass: `pnpm --filter @lunja/api exec vitest run test/<yours>.test.ts` (needs PostgreSQL running; the Lead already created the DB & role).
4. No edits outside your module directory / app directory (plus `contracts` optional-field additions and your test files). Do **not** edit `app.ts`, `lib/*`, migrations, seed, or another module's files.
5. Final message: list endpoints implemented, files touched, tests run & result, any deviation or open question.
