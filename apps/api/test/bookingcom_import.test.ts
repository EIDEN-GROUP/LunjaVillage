import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { parseCsv, parseFlexibleDate, parseMoneyToMinor } from '../src/lib/bookingcom-import.js';
import { getTypeAvailability } from '../src/lib/availability.js';
import {
  FIXTURE,
  call,
  closeTestApp,
  countRows,
  dayOffset,
  getDb,
  getTestApp,
  json,
  loginAs,
  resetTestDatabase,
  type Session,
} from './helpers.js';

let app: FastifyInstance;
let gm: Session;
let housekeeper: Session;
let integrations: Session;

/** DD/MM/YYYY (European day-first format, as exported by Booking.com in FR locales). */
function toEu(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const HEADER = 'Booking number;Booked on;Status;Guest name;Guest e-mail;Guest phone;Check-in;Check-out;Room type;Rate plan;Adults;Children;Rooms;Total price;Currency;Commission';

function csvRow(cells: (string | number)[]): string {
  return cells
    .map((c) => {
      const s = String(c);
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(';');
}

function sampleCsv(): { csv: string; d1: string; d2: string; d3: string; d4: string } {
  const d1 = dayOffset(40);
  const d2 = dayOffset(44);
  const d3 = dayOffset(50);
  const d4 = dayOffset(56);
  const rows = [
    HEADER,
    // mapped through channel_listings ("Bungalow-Garden View" → BUNG-GDN); European amount "MAD 4.380,00"; day-first dates
    csvRow(['4829173654', '2026-11-28 10:42:00', 'ok', 'Claire Martin', 'claire.martin@example.test', '+33 6 12 34 56 78', toEu(d1), toEu(dayOffset(43)), 'Bungalow-Garden View', 'Breakfast included', 2, 1, 1, 'MAD 4.380,00', 'MAD', '657,00']),
    // heuristic mapping ("pool" → BUNG-POOL); rate plan by keyword (non-refundable → nonref); US amount
    csvRow(['4829173655', '2026-11-30 16:05:00', 'confirmed', 'Youssef El Amrani', 'youssef.elamrani@example.test', '+212 6 61 22 33 44', d2, dayOffset(46), 'Bungalow with pool view', 'Non-refundable', 2, 0, 1, '3,560.00', 'MAD', '534.00']),
    // cancelled row; room type "Apartment sea view" is not in the fixture → default unit type
    csvRow(['4829173656', '2026-12-01 09:15:00', 'cancelled', 'Lena Hoffmann', 'lena.hoffmann@example.test', '+49 151 23456789', d3, dayOffset(54), 'Apartment sea view', 'Flexible', 2, 0, 1, '4,100.00', 'MAD', '0.00']),
    // invalid row: checkout before checkin + unknown status
    csvRow(['4829173657', '2026-12-02 11:20:00', 'weird-status', 'Broken Row', 'broken@example.test', '', d4, dayOffset(55), 'Bungalow-Garden View', 'Flexible', 2, 0, 1, '100.00', 'MAD', '']),
  ];
  return { csv: rows.join('\n'), d1, d2, d3, d4 };
}

function previewBody(csv: string, extra: Record<string, unknown> = {}) {
  return { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId, ...extra };
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
  housekeeper = await loginAs(app, 'housekeeper');
  integrations = await loginAs(app, 'integrations');
});

afterAll(async () => {
  await closeTestApp();
});

describe('Booking.com CSV parsing helpers', () => {
  it('parses money strings in European and US formats, dates day-first, and quoted CSV cells', () => {
    expect(parseMoneyToMinor('MAD 4,380.00')).toBe(438000);
    expect(parseMoneyToMinor('4.380,00 €')).toBe(438000);
    expect(parseMoneyToMinor('4 200,50')).toBe(420050);
    expect(parseMoneyToMinor('4200')).toBe(420000);
    expect(parseMoneyToMinor('1,234,567.89')).toBe(123456789);
    expect(parseMoneyToMinor('(120.00)')).toBe(-12000);
    expect(parseMoneyToMinor('')).toBeNull();

    expect(parseFlexibleDate('12/02/2027')).toBe('2027-02-12');
    expect(parseFlexibleDate('2027-02-12')).toBe('2027-02-12');
    expect(parseFlexibleDate('2027-02-12 10:42:00')).toBe('2027-02-12');
    expect(parseFlexibleDate('03.01.2027')).toBe('2027-01-03');
    expect(parseFlexibleDate('31/02/2027')).toBeNull();
    expect(parseFlexibleDate('not a date')).toBeNull();

    const parsed = parseCsv('A;B;C\n"x; y";"say ""hi""";"line1\nline2"\n');
    expect(parsed.delimiter).toBe(';');
    expect(parsed.rows).toEqual([
      ['A', 'B', 'C'],
      ['x; y', 'say "hi"', 'line1\nline2'],
    ]);
    const comma = parseCsv('"Claire Martin",MAD 4,380.00,ok\n');
    expect(comma.delimiter).toBe(',');
    expect(comma.rows[0]).toEqual(['Claire Martin', 'MAD 4', '380.00', 'ok']);
  });
});

describe('Booking.com reservations import — preview', () => {
  it('detects columns, suggests the mapping, maps room types/plans and flags invalid rows', async () => {
    const { csv, d1, d2, d3 } = sampleCsv();
    const res = await call(app, 'POST', '/api/v1/imports/bookingcom/preview', { as: gm, body: previewBody(csv) });
    expect(res.statusCode).toBe(200);
    const p = json(res).data;

    expect(p.delimiter).toBe(';');
    expect(p.columns).toHaveLength(16);
    expect(p.mapping).toMatchObject({
      bookingNumber: 0,
      bookedAt: 1,
      status: 2,
      guestName: 3,
      email: 4,
      phone: 5,
      checkIn: 6,
      checkOut: 7,
      roomType: 8,
      ratePlan: 9,
      adults: 10,
      children: 11,
      rooms: 12,
      total: 13,
      currency: 14,
      commission: 15,
    });
    expect(p.totalRows).toBe(4);
    expect(p.validRows).toBe(3);
    expect(p.errorRows).toBe(1);
    expect(p.duplicateRows).toBe(0);
    expect(p.fields.find((f: any) => f.key === 'bookingNumber')?.required).toBe(true);

    const [r1, r2, r3, r4] = p.rows;
    // row 1 — listing mapping + European amount + day-first date + breakfast keyword falls back to default plan
    expect(r1.bookingNumber).toBe('4829173654');
    expect(r1.mappedStatus).toBe('confirmed');
    expect(r1.checkIn).toBe(d1);
    expect(r1.checkOut).toBe(dayOffset(43));
    expect(r1.nights).toBe(3);
    expect(r1.totalMinor).toBe(438000);
    expect(r1.commissionMinor).toBe(65700);
    expect(r1.mappedUnitTypeId).toBe(FIXTURE.unitTypeId);
    expect(r1.mappedRatePlanId).toBe(FIXTURE.rateFlexId);
    expect(r1.issues).toEqual([]);

    // row 2 — heuristic "pool" → BUNG-POOL (type 2) and keyword "Non-refundable" → nonref plan
    expect(r2.mappedUnitTypeId).toBe(FIXTURE.unitTypeId2);
    expect(r2.mappedRatePlanId).toBe(FIXTURE.rateNonRefId);
    expect(r2.totalMinor).toBe(356000);
    expect(r2.adults).toBe(2);
    expect(r2.checkIn).toBe(d2);

    // row 3 — cancelled + unknown room name → default unit type; duplicate check uses booking number
    expect(r3.mappedStatus).toBe('cancelled');
    expect(r3.mappedUnitTypeId).toBe(FIXTURE.unitTypeId);
    expect(r3.checkIn).toBe(d3);

    // row 4 — issues
    expect(r4.issues.join(' ')).toMatch(/Unrecognised status/);
    expect(r4.issues.join(' ')).toMatch(/Check-out must be after check-in/);
  });

  it('respects a manual mapping override and reports duplicates from earlier imports', async () => {
    const { csv } = sampleCsv();
    // Custom header names the auto-mapper cannot know; supply an explicit mapping.
    const custom = ['Ref', 'Stat', 'Who', 'Arr', 'Dep', 'Amount', 'Room'].join(';') + '\n' + [
      ['BK-9001', 'ok', 'Manual Map', toEu(dayOffset(60)), toEu(dayOffset(62)), '2.500,00', 'Bungalow-Garden View'].join(';'),
      ['BK-9002', 'ok', 'Second Guest', toEu(dayOffset(61)), toEu(dayOffset(63)), '2.600,00', 'Bungalow-Garden View'].join(';'),
    ].join('\n');
    const mapping = { bookingNumber: 0, status: 1, guestName: 2, checkIn: 3, checkOut: 4, total: 5, roomType: 6 };
    const preview = json(await call(app, 'POST', '/api/v1/imports/bookingcom/preview', { as: gm, body: previewBody(custom, { mapping }) })).data;
    expect(preview.validRows).toBe(2);
    expect(preview.rows[0].mappedUnitTypeId).toBe(FIXTURE.unitTypeId);

    // commit once → 2 imported
    const first = json(await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: previewBody(custom, { mapping }) })).data;
    expect(first.imported).toBe(2);

    // preview again → both flagged as duplicates
    const after = json(await call(app, 'POST', '/api/v1/imports/bookingcom/preview', { as: gm, body: previewBody(custom, { mapping }) })).data;
    expect(after.duplicateRows).toBe(2);
    expect(after.rows[0].duplicate).toBe(true);
    expect(after.rows[0].mappedUnitTypeId).toBe(FIXTURE.unitTypeId);
    void csv;
  });
});

describe('Booking.com reservations import — commit', () => {
  it('creates reservations with file amounts, folios, guests, audit rows and n8n webhook events; re-import is idempotent', async () => {
    // A webhook endpoint subscribed to created/cancelled events (unreachable on purpose: we only check queueing)
    const hook = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: 'import events', url: 'http://127.0.0.1:9/hook', events: ['reservation.created', 'reservation.cancelled'] } });
    expect(hook.statusCode).toBe(201);

    const { csv, d1 } = sampleCsv();
    const res = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: previewBody(csv) });
    expect(res.statusCode).toBe(200);
    const result = json(res).data;
    expect(result.total).toBe(4);
    expect(result.imported).toBe(3);
    expect(result.failed).toBe(1);
    expect(result.duplicates).toBe(0);
    expect(result.overbooked).toBe(0);
    expect(result.results.find((r: any) => r.line === 5)).toMatchObject({ status: 'error', bookingNumber: '4829173657' });
    expect(result.results.filter((r: any) => r.status === 'imported')).toHaveLength(3);

    // ── reservation 1: confirmed, listing-mapped unit type, file total & commission ──
    const rows = (await query(`SELECT * FROM reservations WHERE channel_code = 'booking_com' ORDER BY external_ref`)).rows;
    expect(rows).toHaveLength(3);
    const r1 = rows.find((r) => r.external_ref === '4829173654')!;
    expect(r1.status).toBe('confirmed');
    expect(r1.source).toBe('import');
    expect(r1.unit_type_id).toBe(FIXTURE.unitTypeId);
    expect(r1.rate_plan_id).toBe(FIXTURE.rateFlexId);
    expect(r1.check_in).toBe(d1);
    expect(r1.check_out).toBe(dayOffset(43));
    expect(r1.nights).toBe(3);
    expect(Number(r1.adults)).toBe(2);
    expect(Number(r1.children)).toBe(1);
    expect(Number(r1.total_minor)).toBe(438000);
    expect(Number(r1.commission_minor)).toBe(65700);
    expect(Number(r1.paid_minor)).toBe(0);
    expect(r1.payment_status).toBe('unpaid');
    expect(r1.channel_id).toBe(FIXTURE.channelBookingComId);
    expect(r1.unit_id).toBeNull();
    expect(r1.internal_notes).toContain('Bungalow-Garden View');

    // guest created from the file, second import of the same guest reuses the profile
    const guest = (await query(`SELECT * FROM guests WHERE email = 'claire.martin@example.test'`)).rows[0];
    expect(guest.first_name).toBe('Claire');
    expect(guest.last_name).toBe('Martin');
    expect(guest.phone).toBe('+33 6 12 34 56 78');
    expect(guest.id).toBe(r1.guest_id);

    // folio lines posted from the snapshot (room + VAT + tourist tax = file total)
    const folio = (await query(`SELECT id FROM folios WHERE reservation_id = $1`, [r1.id])).rows[0];
    const lines = (await query(`SELECT kind, amount_minor FROM folio_lines WHERE folio_id = $1`, [folio.id])).rows;
    const sum = lines.reduce((s, l) => s + Number(l.amount_minor), 0);
    expect(sum).toBe(438000);
    expect(lines.filter((l) => l.kind === 'room')).toHaveLength(3);
    expect(lines.some((l) => l.kind === 'vat')).toBe(true);
    expect(lines.some((l) => l.kind === 'tourist_tax')).toBe(true);

    // ── reservation 2: heuristic mapping + non-refundable plan ──
    const r2 = rows.find((r) => r.external_ref === '4829173655')!;
    expect(r2.status).toBe('confirmed');
    expect(r2.unit_type_id).toBe(FIXTURE.unitTypeId2);
    expect(r2.rate_plan_id).toBe(FIXTURE.rateNonRefId);
    expect(Number(r2.total_minor)).toBe(356000);
    expect(Number(r2.commission_minor)).toBe(53400);
    expect(r2.room_total_minor).toBeGreaterThan(0);
    expect(r2.room_total_minor).toBeLessThan(r2.total_minor);

    // ── reservation 3: cancelled → no charges, item inactive, folio closed empty ──
    const r3 = rows.find((r) => r.external_ref === '4829173656')!;
    expect(r3.status).toBe('cancelled');
    expect(r3.cancel_reason).toContain('Cancelled at Booking.com');
    expect(r3.declaration_status).toBe('not_required');
    const item3 = (await query(`SELECT active FROM reservation_items WHERE reservation_id = $1`, [r3.id])).rows[0];
    expect(item3.active).toBe(false);
    const folio3 = (await query(`SELECT id, status FROM folios WHERE reservation_id = $1`, [r3.id])).rows[0];
    expect(folio3.status).toBe('closed');
    expect(await countRows('folio_lines', 'folio_id = $1', [folio3.id])).toBe(0);

    // audit rows + summary notification
    expect(await countRows('audit_events', `action = 'reservation.import'`)).toBe(3);
    expect(await countRows('audit_events', `action = 'import.bookingcom'`)).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Booking.com import: 3 imported%'`)).toBe(1);

    // n8n webhook deliveries queued in the same transactions: 2 created + 1 cancelled
    const deliveries = (await query(`SELECT event_type, status, payload FROM webhook_deliveries ORDER BY created_at`)).rows;
    expect(deliveries.map((d) => d.event_type).sort()).toEqual(['reservation.cancelled', 'reservation.created', 'reservation.created']);
    expect(deliveries.every((d) => d.status === 'pending')).toBe(true);
    const createdEvent = deliveries.find((d) => d.event_type === 'reservation.created' && d.payload.data.reservation.externalRef === '4829173654')!;
    expect(createdEvent.payload.data.reservation.channelCode).toBe('booking_com');
    expect(createdEvent.payload.data.source).toBe('booking_com_import');
    expect(createdEvent.payload.data.overbooked).toBe(false);
    expect(createdEvent.payload.data.reservation.totalMinor).toBe(438000);

    // availability reduced by the two confirmed imports (type1: 3-night stay; type2: 2-night stay)
    const av1 = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: d1, checkOut: dayOffset(43) });
    expect(av1.minAvailable).toBe(7); // 8 units − 1
    const av2 = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId2, checkIn: dayOffset(44), checkOut: dayOffset(46) });
    expect(av2.minAvailable).toBe(3); // 4 units − 1

    // ── idempotency: same file again → 3 duplicates, no new rows, no new webhook deliveries ──
    const again = json(await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: previewBody(csv) })).data;
    expect(again.imported).toBe(0);
    expect(again.duplicates).toBe(3);
    expect(again.failed).toBe(1);
    expect(await countRows('reservations', `channel_code = 'booking_com'`)).toBe(3);
    expect(await countRows('webhook_deliveries')).toBe(3);

    // ── status sync: re-import with the first booking now cancelled → local reservation is cancelled and inventory released ──
    const csv2 = csv.split('\n').map((line) => (line.includes('4829173654;2026-11-28') ? line.replace(';ok;', ';cancelled;') : line.replace(';ok;', ';ok;'))).join('\n');
    const sync = json(await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: previewBody(csv2) })).data;
    expect(sync.duplicates).toBe(2);
    expect(sync.results.find((r: any) => r.bookingNumber === '4829173654' && r.status === 'imported')).toBeTruthy();
    const r1After = (await query(`SELECT status, cancel_reason FROM reservations WHERE id = $1`, [r1.id])).rows[0];
    expect(r1After.status).toBe('cancelled');
    expect(r1After.cancel_reason).toContain('report sync');
    expect((await query(`SELECT active FROM reservation_items WHERE reservation_id = $1`, [r1.id])).rows[0].active).toBe(false);
    const av1After = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: d1, checkOut: dayOffset(43) });
    expect(av1After.minAvailable).toBe(8);
    expect(await countRows('reservation_status_events', `reservation_id = $1 AND to_status = 'cancelled' AND reason LIKE '%report%'`, [r1.id])).toBe(1);
    // one more webhook delivery (reservation.cancelled) was queued
    expect(await countRows('webhook_deliveries', `event_type = 'reservation.cancelled'`)).toBe(2);
  });

  it('never rejects an incoming booking: flags overbooking when no unit is available', async () => {
    // Fresh fixture with ONE unit per type
    await resetTestDatabase({ units: 1, unitsType2: 1 });
    gm = await loginAs(app, 'gm');
    integrations = await loginAs(app, 'integrations');
    const d1 = dayOffset(70);
    const d2 = dayOffset(72);

    // Direct booking takes the only garden bungalow for those dates
    const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: FIXTURE.unitTypeId,
        ratePlanId: FIXTURE.rateFlexId,
        checkIn: d1,
        checkOut: d2,
        adults: 2,
        children: 0,
        guest: { firstName: 'Direct', lastName: 'Guest', email: 'direct.guest@example.test' },
      },
    });
    const hold = json(holdRes).data;
    const booked = await call(app, 'POST', '/api/v1/public/bookings', { body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true } });
    expect(booked.statusCode).toBe(201);

    const csv = [
      HEADER,
      csvRow(['9000000001', '2026-12-10 12:00:00', 'ok', 'Overbook Guest', 'overbook.guest@example.test', '+212600000099', d1, d2, 'Bungalow-Garden View', 'Flexible', 2, 0, 1, '2,800.00', 'MAD', '420.00']),
    ].join('\n');

    const res = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: previewBody(csv) });
    expect(res.statusCode).toBe(200);
    const result = json(res).data;
    expect(result.imported).toBe(1);
    expect(result.overbooked).toBe(1);
    expect(result.results[0]).toMatchObject({ status: 'imported', overbooked: true, mappedStatus: 'confirmed' });

    const row = (await query(`SELECT id, status, unit_id, internal_notes, external_ref FROM reservations WHERE external_ref = '9000000001'`)).rows[0];
    expect(row).toBeTruthy();
    expect(row.status).toBe('confirmed'); // incoming OTA booking is saved, never rejected
    expect(row.unit_id).toBeNull();
    expect(row.internal_notes).toContain('OVERBOOKING');

    const notif = (await query(`SELECT title, severity, kind FROM notifications WHERE title LIKE 'Overbooking risk%'`)).rows;
    expect(notif).toHaveLength(1);
    expect(notif[0].severity).toBe('critical');
    expect(notif[0].title).toContain('9000000001');

    // the conflict is visible: availability shows 0 while two consuming bookings exist
    const av = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: d1, checkOut: d2 });
    expect(av.minAvailable).toBe(0);
    expect(await countRows('reservations', `unit_type_id = $1 AND status IN ('confirmed','pending','checked_in') AND check_in <= $2::date AND check_out > $2::date`, [FIXTURE.unitTypeId, d1])).toBe(2);
  });

  it('enforces permissions and validates input', async () => {
    const { csv } = sampleCsv();
    // housekeeping cannot import
    expect((await call(app, 'POST', '/api/v1/imports/bookingcom/preview', { as: housekeeper, body: previewBody(csv) })).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: housekeeper, body: previewBody(csv) })).statusCode).toBe(403);

    // empty / header-only file
    const empty = await call(app, 'POST', '/api/v1/imports/bookingcom/preview', { as: gm, body: previewBody('Booking number;Check-in\n') });
    expect(empty.statusCode).toBe(400);
    expect(json(empty).error.code).toBe('EMPTY_IMPORT');

    // commit without a default rate plan → validation error (Zod)
    const bad = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', { as: gm, body: { csv, defaultUnitTypeId: FIXTURE.unitTypeId } });
    expect(bad.statusCode).toBe(422);
    expect(json(bad).error.code).toBe('VALIDATION_ERROR');

    // mapping that points everything to -1 → every row fails gracefully, nothing imported
    const unmapped = json(await call(app, 'POST', '/api/v1/imports/bookingcom/commit', {
      as: gm,
      body: previewBody(csv, { mapping: { bookingNumber: -1, checkIn: -1, checkOut: -1, roomType: -1, ratePlan: -1, status: -1, guestName: -1, total: -1, email: -1, phone: -1, adults: -1, children: -1, rooms: -1, currency: -1, commission: -1, bookedAt: -1 } }),
    })).data;
    expect(unmapped.imported).toBe(0);
    expect(unmapped.failed).toBe(4);
    expect(unmapped.results[0].message).toMatch(/No column is mapped to the Booking.com booking number/);
  });
});
