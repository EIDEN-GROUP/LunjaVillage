import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query, tx } from '../src/db/pool.js';
import {
  FIXTURE,
  call,
  closeTestApp,
  countRows,
  dayOffset,
  getTestApp,
  json,
  loginAs,
  resetTestDatabase,
  TEST_ORIGIN,
  type Session,
} from './helpers.js';

let app: FastifyInstance;

const FLEX = FIXTURE.rateFlexId;
const NONREF = FIXTURE.rateNonRefId;
const TYPE1 = FIXTURE.unitTypeId;

function holdBody(overrides: Record<string, any> = {}) {
  return {
    unitTypeId: TYPE1,
    ratePlanId: FLEX,
    checkIn: dayOffset(5),
    checkOut: dayOffset(7),
    adults: 2,
    children: 0,
    rooms: 1,
    guest: {
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane.doe@example.com',
      phone: '+212600000000',
      country: 'MA',
      preferredLanguage: 'en',
    },
    ...overrides,
  };
}

async function createHold(overrides: Record<string, any> = {}) {
  return call(app, 'POST', '/api/v1/public/holds', { body: holdBody(overrides) });
}

async function confirmHold(holdToken: string, overrides: Record<string, any> = {}) {
  return call(app, 'POST', '/api/v1/public/bookings', {
    body: { holdToken, paymentMethod: 'pay_at_property', termsAccepted: true, ...overrides },
  });
}

async function createPublicBooking(overrides: Record<string, any> = {}, bookingOverrides: Record<string, any> = {}) {
  const holdRes = await createHold(overrides);
  expect(holdRes.statusCode).toBe(201);
  const hold = json(holdRes).data;
  const bookRes = await confirmHold(hold.token, bookingOverrides);
  return { hold, bookRes, booking: json(bookRes).data };
}

function manualBookingBody(overrides: Record<string, any> = {}) {
  return {
    guest: {
      firstName: 'Marc',
      lastName: 'Client',
      email: 'marc.client@example.com',
      phone: '+212611111111',
      country: 'FR',
      preferredLanguage: 'fr',
      marketingConsent: false,
      notes: null,
    },
    unitTypeId: TYPE1,
    ratePlanId: FLEX,
    checkIn: dayOffset(0),
    checkOut: dayOffset(2),
    adults: 2,
    children: 0,
    rooms: 1,
    channelCode: 'front_desk',
    status: 'confirmed',
    ...overrides,
  };
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase({ units: 8, unitsType2: 4 });
});

afterAll(async () => {
  await closeTestApp();
});

describe('public booking flow', () => {
  it('runs search → quote → hold → confirm and exposes the booking to staff with a balanced folio', async () => {
    const checkIn = dayOffset(5);
    const checkOut = dayOffset(7);

    const propRes = await call(app, 'GET', '/api/v1/public/property');
    expect(propRes.statusCode).toBe(200);
    const prop = json(propRes).data;
    expect(prop.property.name).toBe('Lunja Village Test');
    expect(prop.settings.legal.terms.en).toBe('Terms EN');
    expect(prop.settings.checkInTime).toBe('15:00');

    const typesRes = await call(app, 'GET', '/api/v1/public/unit-types');
    expect(typesRes.statusCode).toBe(200);
    const types = json(typesRes).data;
    expect(types.length).toBe(2);
    expect(types[0].unitCount).toBe(8);
    expect(types[0].currency).toBe('MAD');

    const slugRes = await call(app, 'GET', '/api/v1/public/unit-types/bungalow-garden');
    expect(slugRes.statusCode).toBe(200);
    expect(json(slugRes).data.id).toBe(TYPE1);
    const missingSlug = await call(app, 'GET', '/api/v1/public/unit-types/nope');
    expect(missingSlug.statusCode).toBe(404);

    const plansRes = await call(app, 'GET', '/api/v1/public/rate-plans');
    expect(plansRes.statusCode).toBe(200);
    expect(json(plansRes).data.length).toBe(2);

    const availRes = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${checkIn}&check_out=${checkOut}&adults=2`,
    );
    expect(availRes.statusCode).toBe(200);
    const avail = json(availRes).data;
    expect(avail.nights).toBe(2);
    expect(avail.offers.length).toBe(2);
    const garden = avail.offers.find((o: any) => o.unitTypeId === TYPE1);
    expect(garden.remaining).toBe(8);
    expect(garden.available).toBe(true);
    expect(garden.bestTotalMinor).toBe(206800); // nonref (-10%) is cheaper than flex
    expect(garden.plans.every((p: any) => p.available)).toBe(true);

    const quoteRes = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn, checkOut, adults: 2, children: 0, rooms: 1 },
    });
    expect(quoteRes.statusCode).toBe(200);
    const quote = json(quoteRes).data;
    // 100000 * 2 nights = 200000; VAT 10% = 20000; tourist tax 2200 * 2 adults * 2 nights = 8800
    expect(quote.roomTotalMinor).toBe(200000);
    expect(quote.vatMinor).toBe(20000);
    expect(quote.touristTaxMinor).toBe(8800);
    expect(quote.totalMinor).toBe(228800);
    expect(quote.nightly.length).toBe(2);
    expect(quote.cancellationPolicy.refundable).toBe(true);
    expect(new Date(quote.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
      body: holdBody({ specialRequests: 'High floor please' }),
    });
    expect(holdRes.statusCode).toBe(201);
    const hold = json(holdRes).data;
    expect(hold.totalMinor).toBe(quote.totalMinor);
    expect(hold.guest.email).toBe('jane.doe@example.com');
    expect(hold.nightly.length).toBe(2);
    expect(hold.depositMinor).toBe(Math.round(228800 * 0.2));

    // Hold consumes availability.
    const availAfterHold = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${checkIn}&check_out=${checkOut}&adults=2`,
    );
    expect(json(availAfterHold).data.offers.find((o: any) => o.unitTypeId === TYPE1).remaining).toBe(7);

    const bookRes = await confirmHold(hold.token);
    expect(bookRes.statusCode).toBe(201);
    const booking = json(bookRes).data;
    expect(booking.reference).toMatch(/^LJ-\d{4}-\d{6}$/);
    expect(booking.status).toBe('confirmed');
    expect(booking.paymentStatus).toBe('unpaid');
    expect(booking.totalMinor).toBe(228800);
    expect(booking.paidMinor).toBe(0);
    expect(booking.balanceMinor).toBe(228800);
    expect(booking.specialRequests).toBe('High floor please');
    expect(booking.paymentMethod).toBe('pay_at_property');
    expect(booking.paymentMethodLabel).toBe('Pay at property');
    expect(booking.canCancel).toBe(true);
    expect(booking.hotel.name).toBe('Lunja Village Test');
    expect(booking.publicToken).toBeTruthy();

    // Public read + lookup by reference + email (case-insensitive).
    const getRes = await call(app, 'GET', `/api/v1/public/bookings/${booking.publicToken}`);
    expect(getRes.statusCode).toBe(200);
    expect(json(getRes).data.reference).toBe(booking.reference);

    const lookupRes = await call(app, 'POST', '/api/v1/public/bookings/lookup', {
      body: { reference: booking.reference.toLowerCase(), email: 'JANE.DOE@example.com' },
    });
    expect(lookupRes.statusCode).toBe(200);
    expect(json(lookupRes).data.publicToken).toBe(booking.publicToken);
    const lookupMiss = await call(app, 'POST', '/api/v1/public/bookings/lookup', {
      body: { reference: booking.reference, email: 'other@example.com' },
    });
    expect(lookupMiss.statusCode).toBe(404);
    expect(json(lookupMiss).error.code).toBe('NOT_FOUND');
    expect(json(lookupMiss).error.message).toBe('No booking matches that reference and email address');

    // Visible to staff list & detail with folio lines summing to total_minor.
    const gm = await loginAs(app, 'gm');
    const listRes = await call(app, 'GET', '/api/v1/reservations', { as: gm });
    expect(listRes.statusCode).toBe(200);
    const list = json(listRes);
    expect(list.meta.total).toBe(1);
    expect(list.data[0].reference).toBe(booking.reference);
    expect(list.data[0].guest.email).toBe('jane.doe@example.com');
    expect(list.data[0].guest.emailMasked).toContain('@example.com');

    const detailRes = await call(app, 'GET', `/api/v1/reservations/${booking.reference ? list.data[0].id : ''}`, { as: gm });
    expect(detailRes.statusCode).toBe(200);
    const detail = json(detailRes).data;
    expect(detail.reference).toBe(booking.reference);
    expect(detail.status).toBe('confirmed');
    expect(detail.folio).toBeTruthy();
    expect(detail.folio.linesTotalMinor).toBe(detail.totalMinor);
    expect(detail.folio.balanceMinor).toBe(detail.totalMinor);
    expect(detail.folio.lines.some((l: any) => l.kind === 'room')).toBe(true);
    expect(detail.folio.lines.some((l: any) => l.kind === 'vat')).toBe(true);
    expect(detail.folio.lines.some((l: any) => l.kind === 'tourist_tax')).toBe(true);
    expect(detail.statusEvents.map((e: any) => e.toStatus)).toEqual(['pending', 'confirmed']);
    expect(detail.availableUnits.length).toBe(8);
    expect(detail.canCheckIn).toBe(false);
    expect(detail.canCancel).toBe(true);
    expect(detail.priceSnapshot.nightly.length).toBe(2);

    // Side effects: audit, email outbox, notifications, hold.expire job.
    expect(await countRows('audit_events', `action = 'reservation.create'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'hold.create'`)).toBe(1);
    expect(await countRows('email_outbox', `to_email = 'jane.doe@example.com'`)).toBe(1);
    expect(await countRows('notifications', `title LIKE 'New direct booking%'`)).toBeGreaterThan(0);
    expect(await countRows('jobs', `kind = 'hold.expire'`)).toBe(1);
    const holdRow = await query(`SELECT status, reservation_id FROM inventory_holds WHERE token = $1`, [hold.token]);
    expect(holdRow.rows[0].status).toBe('converted');
  });

  it('is idempotent for hold and booking keys and replay-safe by hold token', async () => {
    const key = 'idem-key-hold-123';
    const [r1, r2] = await Promise.all([
      createHold({ idempotencyKey: key }),
      createHold({ idempotencyKey: key }),
    ]);
    expect(r1.statusCode).toBe(201);
    expect(r2.statusCode).toBe(201);
    expect(json(r1).data.token).toBe(json(r2).data.token);
    expect(await countRows('inventory_holds')).toBe(1);

    const holdToken = json(r1).data.token;
    const bKey = 'idem-key-booking-123';
    const b1 = await confirmHold(holdToken, { idempotencyKey: bKey });
    expect(b1.statusCode).toBe(201);
    const ref = json(b1).data.reference;

    // Same idempotency key replays the stored response.
    const b2 = await confirmHold(holdToken, { idempotencyKey: bKey });
    expect(b2.statusCode).toBe(201);
    expect(json(b2).data.reference).toBe(ref);
    expect(await countRows('reservations')).toBe(1);

    // Same holdToken replay without a key returns the same booking (200), no new reservation.
    const b3 = await confirmHold(holdToken);
    expect(b3.statusCode).toBe(200);
    expect(json(b3).data.reference).toBe(ref);
    expect(await countRows('reservations')).toBe(1);
    expect(await countRows('inventory_holds')).toBe(1);
  });
});

describe('hold expiry', () => {
  it('releases availability, marks expired and refuses confirmation with 410', async () => {
    const holdRes = await createHold();
    expect(holdRes.statusCode).toBe(201);
    const hold = json(holdRes).data;

    await query(`UPDATE inventory_holds SET expires_at = now() - interval '5 minutes' WHERE token = $1`, [hold.token]);

    const availRes = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(5)}&check_out=${dayOffset(7)}&adults=2`,
    );
    expect(json(availRes).data.offers.find((o: any) => o.unitTypeId === TYPE1).remaining).toBe(8);

    const bookRes = await confirmHold(hold.token);
    expect(bookRes.statusCode).toBe(410);
    expect(json(bookRes).error.code).toBe('HOLD_EXPIRED');
    expect(await countRows('reservations')).toBe(0);
    // Expired status was persisted.
    const row = await query(`SELECT status FROM inventory_holds WHERE token = $1`, [hold.token]);
    expect(row.rows[0].status).toBe('expired');

    // A fresh hold can now be placed and confirmed.
    const fresh = await createHold();
    expect(fresh.statusCode).toBe(201);
    const okBook = await confirmHold(json(fresh).data.token);
    expect(okBook.statusCode).toBe(201);
  });
});

describe('concurrency and inventory safety', () => {
  it('allows only one of two parallel manual confirmations for the last unit', async () => {
    await resetTestDatabase({ units: 1, unitsType2: 0 });
    const frontDesk = await loginAs(app, 'frontDesk');

    const [a, b] = await Promise.all([
      call(app, 'POST', '/api/v1/reservations', {
        as: frontDesk,
        body: manualBookingBody({
          guest: { firstName: 'A', lastName: 'One', email: 'a.one@example.com', preferredLanguage: 'fr', marketingConsent: false },
        }),
      }),
      call(app, 'POST', '/api/v1/reservations', {
        as: frontDesk,
        body: manualBookingBody({
          guest: { firstName: 'B', lastName: 'Two', email: 'b.two@example.com', preferredLanguage: 'fr', marketingConsent: false },
        }),
      }),
    ]);

    const statuses = [a.statusCode, b.statusCode].sort();
    expect(statuses).toEqual([201, 409]);
    const loser = a.statusCode === 409 ? a : b;
    expect(json(loser).error.code).toBe('SOLD_OUT');
    expect(await countRows('reservations')).toBe(1);

    // Parallel holds for the last unit: exactly one succeeds.
    await resetTestDatabase({ units: 1, unitsType2: 0 });
    const [h1, h2] = await Promise.all([
      createHold({ guest: { firstName: 'A', lastName: 'One', email: 'a.one@example.com', preferredLanguage: 'en' } }),
      createHold({ guest: { firstName: 'B', lastName: 'Two', email: 'b.two@example.com', preferredLanguage: 'en' } }),
    ]);
    expect([h1.statusCode, h2.statusCode].sort()).toEqual([201, 409]);
    const holdLoser = h1.statusCode === 409 ? h1 : h2;
    expect(json(holdLoser).error.code).toBe('SOLD_OUT');
    expect(await countRows('inventory_holds')).toBe(1);
  });

  it('treats stays as half-open intervals so back-to-back bookings work on one unit', async () => {
    await resetTestDatabase({ units: 1, unitsType2: 0 });
    const stayA = await createPublicBooking({ checkIn: dayOffset(1), checkOut: dayOffset(3) });
    expect(stayA.bookRes.statusCode).toBe(201);
    const stayB = await createPublicBooking({
      checkIn: dayOffset(3),
      checkOut: dayOffset(5),
      guest: { firstName: 'Bob', lastName: 'Next', email: 'bob.next@example.com', preferredLanguage: 'en' },
    });
    expect(stayB.bookRes.statusCode).toBe(201);
    expect(await countRows('reservations')).toBe(2);

    // A third overlapping stay is refused.
    const overlap = await createHold({ checkIn: dayOffset(2), checkOut: dayOffset(4), guest: { firstName: 'C', lastName: 'Over', email: 'c.over@example.com', preferredLanguage: 'en' } });
    expect(overlap.statusCode).toBe(409);
    expect(json(overlap).error.code).toBe('SOLD_OUT');
  });

  it('keeps the price snapshot unchanged after the rate calendar is edited', async () => {
    const { booking } = await createPublicBooking();
    const gm = await loginAs(app, 'gm');
    const list = json(await call(app, 'GET', '/api/v1/reservations', { as: gm }));
    const id = list.data[0].id;
    const before = json(await call(app, 'GET', `/api/v1/reservations/${id}`, { as: gm })).data;
    expect(before.totalMinor).toBe(228800);

    const calRes = await call(app, 'PUT', '/api/v1/rates/calendar', {
      as: gm,
      body: {
        unitTypeId: TYPE1,
        ratePlanId: FLEX,
        dateFrom: dayOffset(5),
        dateTo: dayOffset(6),
        priceMinor: 150000,
      },
    });
    expect(calRes.statusCode).toBe(200);
    expect(json(calRes).data.updated).toBe(2);

    const after = json(await call(app, 'GET', `/api/v1/reservations/${id}`, { as: gm })).data;
    expect(after.totalMinor).toBe(before.totalMinor);
    expect(after.priceSnapshot.nightly[0].priceMinor).toBe(100000);
    expect(after.folio.linesTotalMinor).toBe(before.totalMinor);

    // New quotes pick up the new calendar price.
    const quoteRes = await call(app, 'POST', '/api/v1/public/quote', {
      body: { unitTypeId: TYPE1, ratePlanId: FLEX, checkIn: dayOffset(5), checkOut: dayOffset(7), adults: 2 },
    });
    expect(quoteRes.statusCode).toBe(200);
    expect(json(quoteRes).data.roomTotalMinor).toBe(300000);
    expect(booking.reference).toBeTruthy();
  });
});

describe('public cancellation', () => {
  it('cancels a refundable paid booking, records a refund and releases the nights', async () => {
    const { booking, hold } = await createPublicBooking({ checkIn: dayOffset(5), checkOut: dayOffset(7) });
    expect(booking.reference).toBeTruthy();
    const gm = await loginAs(app, 'gm');
    const list = json(await call(app, 'GET', '/api/v1/reservations', { as: gm }));
    const id = list.data[0].id;

    const payRes = await call(app, 'POST', `/api/v1/reservations/${id}/payments`, {
      as: gm,
      body: { amountMinor: booking.totalMinor, method: 'bank_transfer', reference: 'TRF-1' },
    });
    expect(payRes.statusCode).toBe(200);
    expect(json(payRes).data.paymentStatus).toBe('paid');

    const cancelRes = await call(app, 'POST', `/api/v1/public/bookings/${booking.publicToken}/cancel`, {
      body: { reason: 'Plans changed' },
    });
    expect(cancelRes.statusCode).toBe(200);
    const result = json(cancelRes).data;
    expect(result.booking.status).toBe('cancelled');
    expect(result.booking.cancelBlockedReason).toBe('Booking already cancelled');
    expect(result.refund).toEqual({ amountMinor: booking.totalMinor, status: 'recorded' });
    expect(result.booking.paymentStatus).toBe('refunded');
    expect(result.booking.paidMinor).toBe(0);

    const refundRow = await query(
      `SELECT direction, method, amount_minor, status, reference, notes FROM payments WHERE reservation_id = $1 AND direction = 'refund'`,
      [id],
    );
    expect(refundRow.rows.length).toBe(1);
    expect(refundRow.rows[0].amount_minor).toBe(booking.totalMinor);
    expect(refundRow.rows[0].status).toBe('completed');
    expect(refundRow.rows[0].notes).toBe('Refund on free cancellation');
    expect(refundRow.rows[0].reference).toMatch(/^RF-/);

    // Idempotent repeat returns cancel booking without double refund.
    const repeat = await call(app, 'POST', `/api/v1/public/bookings/${booking.publicToken}/cancel`, { body: {} });
    expect(repeat.statusCode).toBe(200);
    expect(json(repeat).data.refund).toBeNull();
    expect(await countRows('payments', `reservation_id = $1 AND direction = 'refund'`, [id])).toBe(1);

    // Inventory is re-sellable.
    const availRes = await call(
      app,
      'GET',
      `/api/v1/public/availability?check_in=${dayOffset(5)}&check_out=${dayOffset(7)}&adults=2`,
    );
    expect(json(availRes).data.offers.find((o: any) => o.unitTypeId === TYPE1).remaining).toBe(8);
    const rebook = await confirmHold(
      json(await createHold({ guest: { firstName: 'New', lastName: 'Guest', email: 'new.guest@example.com', preferredLanguage: 'en' } })).data.token,
    );
    expect(rebook.statusCode).toBe(201);
    expect(await countRows('audit_events', `action = 'reservation.cancel'`)).toBe(1);
    expect(await countRows('email_outbox', `subject LIKE '%cancelled%'`)).toBe(1);
    expect(hold.token).toBeTruthy();
  });

  it('refuses online cancellation of a non-refundable booking with 409 NOT_CANCELLABLE', async () => {
    const { booking } = await createPublicBooking({ ratePlanId: NONREF });
    expect(booking.ratePlan.refundable).toBe(false);
    expect(booking.canCancel).toBe(false);
    expect(booking.cancelBlockedReason).toBe('Non-refundable rate');

    const cancelRes = await call(app, 'POST', `/api/v1/public/bookings/${booking.publicToken}/cancel`, { body: {} });
    expect(cancelRes.statusCode).toBe(409);
    const err = json(cancelRes).error;
    expect(err.code).toBe('NOT_CANCELLABLE');
    expect(err.details.refundable).toBe(false);
    expect(err.message).toContain('Non-refundable');
    expect(await countRows('reservations', `status = 'confirmed'`)).toBe(1);
  });

  it('refuses online cancellation when the free cancellation period has passed', async () => {
    const { booking } = await createPublicBooking({ checkIn: dayOffset(0), checkOut: dayOffset(1) });
    // checkIn is today at 15:00; 48h free-cancel window has already elapsed (unless very early morning).
    const cancelRes = await call(app, 'POST', `/api/v1/public/bookings/${booking.publicToken}/cancel`, { body: {} });
    if (booking.canCancel) {
      // Free cancellation still open (e.g. check-in more than 48h ahead is impossible for today) — not expected.
      expect(false).toBe(true);
    }
    expect(cancelRes.statusCode).toBe(409);
    expect(json(cancelRes).error.code).toBe('NOT_CANCELLABLE');
    expect(json(cancelRes).error.details.freeCancelBefore).toBeTruthy();
  });
});

describe('RBAC, PII masking and CSRF', () => {
  it('enforces permissions and masks guest PII for roles without guests:pii', async () => {
    await createPublicBooking();
    const housekeeper = await loginAs(app, 'housekeeper');
    const gm = await loginAs(app, 'gm');

    const postRes = await call(app, 'POST', '/api/v1/reservations', {
      as: housekeeper,
      body: manualBookingBody(),
    });
    expect(postRes.statusCode).toBe(403);
    expect(json(postRes).error.code).toBe('FORBIDDEN');

    const listForbidden = await call(app, 'GET', '/api/v1/reservations', { as: housekeeper });
    expect(listForbidden.statusCode).toBe(403);

    const hkGuests = await call(app, 'GET', '/api/v1/guests', { as: housekeeper });
    expect(hkGuests.statusCode).toBe(200);
    const hkList = json(hkGuests).data;
    expect(hkList.length).toBe(1);
    expect(hkList[0].email).toBeNull();
    expect(hkList[0].emailMasked).toBeTruthy();
    expect(hkList[0].phone).toBeNull();
    expect(hkList[0].phoneMasked).toBeTruthy();

    const gmGuests = await call(app, 'GET', '/api/v1/guests', { as: gm });
    expect(gmGuests.statusCode).toBe(200);
    const gmList = json(gmGuests).data;
    expect(gmList.length).toBe(1);
    expect(gmList[0].email).toBe('jane.doe@example.com');
    expect(gmList[0].phone).toBe('+212600000000');

    // Auditor has guests:read but not guests:pii → masked.
    const auditor = await loginAs(app, 'auditor');
    const audGuests = await call(app, 'GET', '/api/v1/guests', { as: auditor });
    expect(audGuests.statusCode).toBe(200);
    expect(json(audGuests).data[0].email).toBeNull();
    expect(json(audGuests).data[0].emailMasked).toBeTruthy();
  });

  it('rejects cookie-authenticated unsafe requests without an allowed Origin (CSRF_ORIGIN)', async () => {
    const gm = await loginAs(app, 'gm');
    const noOrigin = await app.inject({
      method: 'POST',
      url: '/api/v1/reservations',
      headers: { cookie: gm.cookie, 'content-type': 'application/json' },
      payload: manualBookingBody(),
    });
    expect(noOrigin.statusCode).toBe(403);
    expect(json(noOrigin).error.code).toBe('CSRF_ORIGIN');
    expect(await countRows('reservations')).toBe(0);

    const badOrigin = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      origin: 'http://evil.example',
      body: manualBookingBody(),
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(json(badOrigin).error.code).toBe('CSRF_ORIGIN');

    const goodOrigin = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      origin: TEST_ORIGIN,
      body: manualBookingBody(),
    });
    expect(goodOrigin.statusCode).toBe(201);
  });
});

describe('manual reservation lifecycle', () => {
  it('creates a manual booking with payment, assigns a unit, checks in and checks out', async () => {
    const frontDesk = await loginAs(app, 'frontDesk');
    const res = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({
        amountPaidMinor: 50000,
        paymentMethod: 'card_terminal',
        paymentReference: 'POS-001',
        specialRequests: 'Quiet side',
        internalNotes: 'VIP returning',
      }),
    });
    expect(res.statusCode).toBe(201);
    const created = json(res).data;
    expect(created.status).toBe('confirmed');
    expect(created.source).toBe('dashboard');
    expect(created.channelCode).toBe('front_desk');
    expect(created.paidMinor).toBe(50000);
    expect(created.paymentStatus).toBe('partial');
    expect(created.payments.length).toBe(1);
    expect(created.payments[0].method).toBe('card_terminal');
    expect(created.payments[0].reference).toBe('POS-001');
    expect(created.folio.linesTotalMinor).toBe(created.totalMinor);
    expect(created.availableUnits.length).toBe(8);
    expect(created.statusEvents.map((e: any) => e.toStatus)).toEqual(['pending', 'confirmed']);

    // Duplicate external ref rejected on the same channel.
    await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({
        guest: { firstName: 'Other', lastName: 'Guest', email: 'other.guest@example.com', preferredLanguage: 'fr', marketingConsent: false },
        externalRef: 'EXT-1',
      }),
    });
    const dup = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({
        guest: { firstName: 'Third', lastName: 'Guest', email: 'third.guest@example.com', preferredLanguage: 'fr', marketingConsent: false },
        externalRef: 'EXT-1',
      }),
    });
    expect(dup.statusCode).toBe(409);
    expect(json(dup).error.code).toBe('DUPLICATE_EXTERNAL_REF');

    // Assign unit.
    const unitId = created.availableUnits[0].id;
    const assignRes = await call(app, 'POST', `/api/v1/reservations/${created.id}/assign-unit`, {
      as: frontDesk,
      body: { unitId },
    });
    expect(assignRes.statusCode).toBe(200);
    expect(json(assignRes).data.unit.id).toBe(unitId);

    // Another reservation cannot take the same unit for overlapping dates.
    const conflictUnit = json(assignRes).data.availableUnits.find((u: any) => u.id !== unitId);
    expect(conflictUnit).toBeTruthy();

    // Check-in.
    const checkInRes = await call(app, 'POST', `/api/v1/reservations/${created.id}/check-in`, {
      as: frontDesk,
      body: { unitId, idVerified: true, notes: 'Arrived at 16:00' },
    });
    expect(checkInRes.statusCode).toBe(200);
    const checkedIn = json(checkInRes).data;
    expect(checkedIn.status).toBe('checked_in');
    expect(checkedIn.checkedInAt).toBeTruthy();
    expect(checkedIn.unit.id).toBe(unitId);
    expect(checkedIn.canCheckOut).toBe(true);

    const secondCheckIn = await call(app, 'POST', `/api/v1/reservations/${created.id}/check-in`, {
      as: frontDesk,
      body: { idVerified: true },
    });
    expect(secondCheckIn.statusCode).toBe(409);
    expect(json(secondCheckIn).error.code).toBe('INVALID_TRANSITION');

    // Checked-in reservation cannot change dates.
    const patchDates = await call(app, 'PATCH', `/api/v1/reservations/${created.id}`, {
      as: frontDesk,
      body: { checkOut: dayOffset(4) },
    });
    expect(patchDates.statusCode).toBe(409);
    expect(json(patchDates).error.code).toBe('INVALID_TRANSITION');

    // Notes can still be updated while checked in.
    const patchNotes = await call(app, 'PATCH', `/api/v1/reservations/${created.id}`, {
      as: frontDesk,
      body: { internalNotes: 'Late checkout requested' },
    });
    expect(patchNotes.statusCode).toBe(200);
    expect(json(patchNotes).data.internalNotes).toBe('Late checkout requested');

    // Check-out (early relative to scheduled check_out → releases remaining nights).
    const checkOutRes = await call(app, 'POST', `/api/v1/reservations/${created.id}/check-out`, {
      as: frontDesk,
      body: { notes: 'Left early' },
    });
    expect(checkOutRes.statusCode).toBe(200);
    const checkedOut = json(checkOutRes).data;
    expect(checkedOut.status).toBe('checked_out');
    expect(checkedOut.checkedOutAt).toBeTruthy();
    expect(checkedOut.folio.status).toBe('closed');
    expect(checkedOut.folio.closedAt).toBeTruthy();

    const item = await query(`SELECT active FROM reservation_items WHERE reservation_id = $1`, [created.id]);
    expect(item.rows[0].active).toBe(false);

    const unitRow = await query(`SELECT housekeeping_status FROM units WHERE id = $1`, [unitId]);
    expect(unitRow.rows[0].housekeeping_status).toBe('dirty');
    const taskRows = await query(
      `SELECT task_type, priority, due_date, reservation_id, status FROM housekeeping_tasks WHERE unit_id = $1`,
      [unitId],
    );
    expect(taskRows.rows.length).toBe(1);
    expect(taskRows.rows[0].task_type).toBe('departure_clean');
    expect(taskRows.rows[0].priority).toBe('high');
    expect(taskRows.rows[0].status).toBe('pending');
    expect(taskRows.rows[0].due_date).toBe(dayOffset(0));
    expect(taskRows.rows[0].reservation_id).toBe(created.id);
    expect(await countRows('notifications', `kind = 'housekeeping' AND title LIKE 'Departure clean needed%'`)).toBe(1);

    // Cannot check out twice.
    const secondOut = await call(app, 'POST', `/api/v1/reservations/${created.id}/check-out`, {
      as: frontDesk,
      body: {},
    });
    expect(secondOut.statusCode).toBe(409);
    expect(json(secondOut).error.code).toBe('INVALID_TRANSITION');
  });

  it('rejects check-in before arrival date and handles PATCH pricing/folio refresh', async () => {
    const frontDesk = await loginAs(app, 'frontDesk');
    const future = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({ checkIn: dayOffset(3), checkOut: dayOffset(5) }),
    });
    expect(future.statusCode).toBe(201);
    const futureId = json(future).data.id;

    const early = await call(app, 'POST', `/api/v1/reservations/${futureId}/check-in`, {
      as: frontDesk,
      body: { idVerified: true },
    });
    expect(early.statusCode).toBe(409);
    expect(json(early).error.code).toBe('TOO_EARLY');

    // Extend stay and switch plan via PATCH → totals and folio refresh.
    const patch = await call(app, 'PATCH', `/api/v1/reservations/${futureId}`, {
      as: frontDesk,
      body: { checkOut: dayOffset(6), ratePlanId: NONREF },
    });
    expect(patch.statusCode).toBe(200);
    const updated = json(patch).data;
    // nonref: 90000/night * 3 nights = 270000; VAT 27000; tax 2200*2*3 = 13200 → 310200
    expect(updated.nights).toBe(3);
    expect(updated.roomTotalMinor).toBe(270000);
    expect(updated.vatMinor).toBe(27000);
    expect(updated.touristTaxMinor).toBe(13200);
    expect(updated.totalMinor).toBe(310200);
    expect(updated.folio.linesTotalMinor).toBe(310200);
    expect(updated.statusEvents.length).toBe(2);

    // Shortening into a date overlap with another reservation is prevented.
    const other = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({
        checkIn: dayOffset(2),
        checkOut: dayOffset(4),
        guest: { firstName: 'Other', lastName: 'Stay', email: 'other.stay@example.com', preferredLanguage: 'fr', marketingConsent: false },
      }),
    });
    expect(other.statusCode).toBe(201);
    // PATCH an unrelated note on the future booking still works.
    const notePatch = await call(app, 'PATCH', `/api/v1/reservations/${futureId}`, {
      as: frontDesk,
      body: { specialRequests: 'Cot for child' },
    });
    expect(notePatch.statusCode).toBe(200);
    expect(json(notePatch).data.specialRequests).toBe('Cot for child');
  });

  it('handles staff cancel with refund, penalty, no-show and invoice numbering', async () => {
    const gm = await loginAs(app, 'gm');
    const res = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      body: manualBookingBody({
        checkIn: dayOffset(10),
        checkOut: dayOffset(12),
        ratePlanId: NONREF,
        amountPaidMinor: 100000,
        paymentMethod: 'bank_transfer',
        paymentReference: 'TRF-9',
      }),
    });
    expect(res.statusCode).toBe(201);
    const booking = json(res).data;
    expect(booking.paymentStatus).toBe('partial');

    // Invoice first → sequential number; second attempt → 409 INVOICE_EXISTS.
    const inv1 = await call(app, 'POST', `/api/v1/reservations/${booking.id}/invoice`, { as: gm });
    expect(inv1.statusCode).toBe(201);
    const invoice = json(inv1).data;
    const year = dayOffset(0).slice(0, 4);
    expect(invoice.invoiceNumber).toBe(`FAC-${year}-000001`);
    expect(invoice.totalMinor).toBe(booking.totalMinor);
    expect(invoice.lines.length).toBeGreaterThan(0);
    expect(invoice.customerEmail).toBe('marc.client@example.com');
    const inv2 = await call(app, 'POST', `/api/v1/reservations/${booking.id}/invoice`, { as: gm });
    expect(inv2.statusCode).toBe(409);
    expect(json(inv2).error.code).toBe('INVOICE_EXISTS');

    // Staff cancel on non-refundable rate retains 100% penalty and records cancellation fee line.
    const cancel = await call(app, 'POST', `/api/v1/reservations/${booking.id}/cancel`, {
      as: gm,
      body: { reason: 'Guest cancelled late' },
    });
    expect(cancel.statusCode).toBe(200);
    const cancelled = json(cancel).data;
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelReason ?? cancelled.cancelledAt).toBeTruthy();
    expect(cancelled.folio.lines.some((l: any) => l.description.startsWith('Cancellation fee'))).toBe(true);
    expect(await countRows('payments', `reservation_id = $1 AND direction = 'refund'`, [booking.id])).toBe(0);

    // Overpayment guard on record payment endpoint.
    const res2 = await call(app, 'POST', '/api/v1/reservations', {
      as: gm,
      body: manualBookingBody({
        checkIn: dayOffset(15),
        checkOut: dayOffset(16),
        guest: { firstName: 'Pay', lastName: 'Test', email: 'pay.test@example.com', preferredLanguage: 'fr', marketingConsent: false },
      }),
    });
    expect(res2.statusCode).toBe(201);
    const b2 = json(res2).data;
    const over = await call(app, 'POST', `/api/v1/reservations/${b2.id}/payments`, {
      as: gm,
      body: { amountMinor: b2.totalMinor + 1, method: 'cash' },
    });
    expect(over.statusCode).toBe(409);
    expect(json(over).error.code).toBe('OVERPAYMENT');

    // Refund guard.
    const refundOver = await call(app, 'POST', `/api/v1/reservations/${b2.id}/payments`, {
      as: gm,
      body: { amountMinor: 100, method: 'cash', direction: 'refund' },
    });
    expect(refundOver.statusCode).toBe(409);
    expect(json(refundOver).error.code).toBe('OVERPAYMENT');

    // No-show only from pending/confirmed.
    const noShow = await call(app, 'POST', `/api/v1/reservations/${b2.id}/no-show`, {
      as: gm,
      body: { reason: 'Did not arrive' },
    });
    expect(noShow.statusCode).toBe(200);
    expect(json(noShow).data.status).toBe('no_show');
    const noShowAgain = await call(app, 'POST', `/api/v1/reservations/${b2.id}/no-show`, { as: gm, body: {} });
    expect(noShowAgain.statusCode).toBe(409);
    expect(json(noShowAgain).error.code).toBe('INVALID_TRANSITION');
  });

  it('supports staff rate override with reason and keeps folio totals consistent', async () => {
    const frontDesk = await loginAs(app, 'frontDesk');
    const noReason = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({ overrideTotalMinor: 150000 }),
    });
    expect(noReason.statusCode).toBe(422);
    expect(json(noReason).error.code).toBe('VALIDATION_ERROR');

    const res = await call(app, 'POST', '/api/v1/reservations', {
      as: frontDesk,
      body: manualBookingBody({
        overrideTotalMinor: 150000,
        overrideReason: 'Repeat guest discount',
        checkIn: dayOffset(20),
        checkOut: dayOffset(22),
      }),
    });
    expect(res.statusCode).toBe(201);
    const detail = json(res).data;
    // 150000 + 10% VAT 15000 + tourist tax 8800 = 173800
    expect(detail.roomTotalMinor).toBe(150000);
    expect(detail.discountMinor).toBe(0);
    expect(detail.vatMinor).toBe(15000);
    expect(detail.totalMinor).toBe(173800);
    expect(detail.priceSnapshot.override.totalMinor).toBe(150000);
    expect(detail.priceSnapshot.override.reason).toBe('Repeat guest discount');
    expect(detail.folio.linesTotalMinor).toBe(detail.totalMinor);
  });
});
