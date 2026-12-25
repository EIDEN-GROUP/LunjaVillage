import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { env } from '../src/env.js';
import { parseBookingComEmail, parseDateFromText } from '../src/lib/bookingcom-email.js';
import { processEmailInbox } from '../src/lib/bookingcom-email-import.js';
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
let integrations: Session;
let housekeeper: Session;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "12 January 2027" — the English month-name format used by Booking.com notification emails. */
function enDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function base64(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64');
}

function confirmationEmail(opts: {
  messageId: string;
  bookingNumber: string;
  checkIn?: string;
  checkOut?: string;
  guest?: string;
  roomType?: string;
  ratePlan?: string;
  rooms?: number;
  adults?: number;
  children?: number;
  total?: string;
  currency?: string;
  subject?: string;
  htmlOnly?: boolean;
  encoding?: '8bit' | 'base64' | 'quoted-printable';
  datesAlreadyFormatted?: boolean;
}): string {
  const checkIn = opts.checkIn === undefined ? enDate(dayOffset(40)) : opts.checkIn;
  const checkOut = opts.checkOut === undefined ? enDate(dayOffset(43)) : opts.checkOut;
  const lines = [
    'Hello,',
    '',
    'You have a new booking at Lunja Village.',
    '',
    `Booking number: ${opts.bookingNumber}`,
    'PIN code: 4821',
    `Guest name: ${opts.guest ?? 'Claire Martin'}`,
    ...(checkIn ? [`Check-in: ${opts.datesAlreadyFormatted ? checkIn : `Sunday, ${checkIn}`}`] : []),
    ...(checkOut ? [`Check-out: ${checkOut}`] : []),
    `Room type: ${opts.roomType ?? 'Bungalow-Garden View'}`,
    `Rate plan: ${opts.ratePlan ?? 'Breakfast included'}`,
    `Rooms: ${opts.rooms ?? 1}`,
    `Adults: ${opts.adults ?? 2}`,
    `Children: ${opts.children ?? 1}`,
    ...(opts.total ? [`Total price: ${opts.total}`] : ['Total price: MAD 4,380.00']),
    ...(opts.currency ? [`Currency: ${opts.currency}`] : []),
    '',
    'Manage this booking in the extranet.',
  ];
  const body = lines.join('\n');
  let encodedBody = body;
  let cte = '8bit';
  let contentType = 'text/plain; charset=UTF-8';
  if (opts.htmlOnly) {
    contentType = 'text/html; charset=UTF-8';
    encodedBody = `<html><body><p>Hello,</p><p><b>Booking number: ${opts.bookingNumber}</b></p><p>Guest name: ${opts.guest ?? 'Claire Martin'}</p>${checkIn ? `<p>Check-in: ${checkIn}</p>` : ''}${checkOut ? `<p>Check-out: ${checkOut}</p>` : ''}<p>Room type: Bungalow-Garden View</p><p>Adults: 2&nbsp;·&nbsp;Rooms: 1</p><p>Total price: MAD 4,380.00</p></body></html>`;
  } else if (opts.encoding === 'base64') {
    cte = 'base64';
    encodedBody = base64(body).replace(/.{1,76}/g, '$&\n');
  } else if (opts.encoding === 'quoted-printable') {
    cte = 'quoted-printable';
    encodedBody = body.replace(/=$/g, '=3D').replace(/:/g, '=3A').replace(/ /g, '_').replace(/\n/g, '\n');
    // keep real spaces instead of underscores (underscore only means space in header Q-encoding)
    encodedBody = body.replace(/=/g, '=3D').replace(/:/g, '=3A').replace(/é/g, '=C3=A9').replace(/^(Manage.{30})/m, '$1=\n');
  }
  return [
    'From: Booking.com <noreply@booking.com>',
    'To: reservations@lunjavillage.com',
    `Subject: ${opts.subject ?? 'New booking confirmed - Lunja Village'}`,
    'Date: Mon, 5 Jan 2027 10:00:00 +0000',
    `Message-ID: <${opts.messageId}@booking.com>`,
    'MIME-Version: 1.0',
    `Content-Type: ${contentType}`,
    `Content-Transfer-Encoding: ${cte}`,
    '',
    encodedBody,
  ].join('\r\n');
}

function cancellationEmail(opts: { messageId: string; bookingNumber: string; subject?: string; guest?: string }): string {
  return [
    'From: Booking.com <noreply@booking.com>',
    'To: reservations@lunjavillage.com',
    `Subject: ${opts.subject ?? `Cancellation of booking ${opts.bookingNumber}`}`,
    `Message-ID: <${opts.messageId}@booking.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Hello,',
    '',
    `Booking number: ${opts.bookingNumber}`,
    `Guest name: ${opts.guest ?? 'Claire Martin'}`,
    'The guest cancelled this booking. The cancellation policy applies.',
  ].join('\r\n');
}

function emailBody(raw: string) {
  return { raw };
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
  integrations = await loginAs(app, 'integrations');
  housekeeper = await loginAs(app, 'housekeeper');
});

afterAll(async () => {
  await closeTestApp();
});

/* ───────────────────────── Parser ───────────────────────── */

describe('Booking.com email parser', () => {
  it('extracts every field of an English new-booking confirmation email', () => {
    const raw = confirmationEmail({ messageId: 'confirm-001', bookingNumber: '4829173654', total: 'MAD 4,380.00', currency: 'MAD' });
    const p = parseBookingComEmail(raw);
    expect(p.recognized).toBe(true);
    expect(p.kind).toBe('confirmation');
    expect(p.status).toBe('confirmed');
    expect(p.messageId).toBe('confirm-001@booking.com');
    expect(p.subject).toContain('New booking confirmed');
    expect(p.from).toContain('noreply@booking.com');
    expect(p.bookingNumber).toBe('4829173654');
    expect(p.guestName).toBe('Claire Martin');
    expect(p.checkIn).toBe(dayOffset(40));
    expect(p.checkOut).toBe(dayOffset(43));
    expect(p.roomType).toBe('Bungalow-Garden View');
    expect(p.ratePlan).toBe('Breakfast included');
    expect(p.rooms).toBe(1);
    expect(p.adults).toBe(2);
    expect(p.children).toBe(1);
    expect(p.totalMinor).toBe(438000);
    expect(p.currency).toBe('MAD');
    expect(p.issues).toEqual([]);
  });

  it('recognises cancellation emails (subject or body, English or French) without needing dates', () => {
    const english = cancellationEmail({ messageId: 'cancel-001', bookingNumber: '4829173654' });
    const p1 = parseBookingComEmail(english);
    expect(p1.kind).toBe('cancellation');
    expect(p1.status).toBe('cancelled');
    expect(p1.bookingNumber).toBe('4829173654');
    expect(p1.issues).toEqual([]);

    // French body-only pasted text (no RFC 822 headers) using "Réservation n° ..." and "a été annulée"
    const french = [
      'De : Booking.com <noreply@booking.com>',
      'Objet : Mise à jour de votre réservation',
      '',
      'Bonjour,',
      '',
      'Réservation n° 4829173654',
      'Client : Claire Martin',
      'La réservation a été annulée par le voyageur.',
    ].join('\n');
    const p2 = parseBookingComEmail(french);
    expect(p2.kind).toBe('cancellation');
    expect(p2.status).toBe('cancelled');
    expect(p2.bookingNumber).toBe('4829173654');
    expect(p2.guestName).toBe('Claire Martin');
    expect(p2.recognized).toBe(true);
  });

  it('decodes base64, quoted-printable, RFC 2047 subjects, HTML-only bodies and French month dates', () => {
    const b64 = confirmationEmail({ messageId: 'b64-1', bookingNumber: '7700000001', encoding: 'base64', subject: '=?UTF-8?B?TmV3IGJvb2tpbmcgYXQgTHVuamEgVmlsbGFnZQ==?=' });
    const p1 = parseBookingComEmail(b64);
    expect(p1.subject).toBe('New booking at Lunja Village');
    expect(p1.bookingNumber).toBe('7700000001');
    expect(p1.guestName).toBe('Claire Martin');
    expect(p1.totalMinor).toBe(438000);

    const qp = confirmationEmail({ messageId: 'qp-1', bookingNumber: '7700000002', encoding: 'quoted-printable' });
    const p2 = parseBookingComEmail(qp);
    expect(p2.bookingNumber).toBe('7700000002');
    expect(p2.kind).toBe('confirmation');
    expect(p2.checkIn).toBe(dayOffset(40));

    const html = confirmationEmail({ messageId: 'html-1', bookingNumber: '7700000003', htmlOnly: true, datesAlreadyFormatted: true });
    const p3 = parseBookingComEmail(html);
    expect(p3.bookingNumber).toBe('7700000003');
    expect(p3.guestName).toBe('Claire Martin');
    expect(p3.checkIn).toBe(dayOffset(40));
    expect(p3.adults).toBe(2);
    expect(p3.rooms).toBe(1);
    expect(p3.totalMinor).toBe(438000);

    // French month names + European money format
    expect(parseDateFromText('12 janvier 2027')).toBe('2027-01-12');
    expect(parseDateFromText('Check-in: 3 février 2027')).toBe('2027-02-03');
    expect(parseDateFromText('15 Dec. 2027')).toBe('2027-12-15');
    expect(parseDateFromText('Sunday, 12 January 2027')).toBe('2027-01-12');
    expect(parseDateFromText('January 12, 2027')).toBe('2027-01-12');
    expect(parseDateFromText('2027-03-04')).toBe('2027-03-04');
    expect(parseDateFromText('12/03/2027')).toBe('2027-03-12');
    expect(parseDateFromText('not a date')).toBe('');
  });

  it('flags missing dates / unknown senders instead of guessing', () => {
    const noDates = confirmationEmail({ messageId: 'nodates-1', bookingNumber: '7700000010', checkIn: '', checkOut: '' });
    const p1 = parseBookingComEmail(noDates);
    expect(p1.kind).toBe('confirmation');
    expect(p1.bookingNumber).toBe('7700000010');
    expect(p1.issues.join(' ')).toMatch(/Check-in date not found/);
    expect(p1.issues.join(' ')).toMatch(/Check-out date not found/);

    const spam = 'From: Someone <someone@example.com>\nSubject: Lunch tomorrow?\n\nThe usual place at noon?';
    const p2 = parseBookingComEmail(spam);
    expect(p2.recognized).toBe(false);
    expect(p2.bookingNumber).toBe('');
    expect(p2.issues.join(' ')).toMatch(/does not look like an OTA reservation notification email/i);
    // deterministic message id for header-less messages, so re-pasting the same email is deduplicated
    expect(p2.messageId).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(parseBookingComEmail(spam).messageId).toBe(p2.messageId);
  });
});

/* ───────────────────────── API: preview / commit ───────────────────────── */

describe('Booking.com email import API', () => {
  it('previews then imports a confirmation email; re-sending it is idempotent and emits the booking webhook', async () => {
    const hook = await call(app, 'POST', '/api/v1/webhooks/endpoints', {
      as: integrations,
      body: { name: 'email hook', url: 'http://127.0.0.1:9/hook', events: ['reservation.created', 'reservation.cancelled'] },
    });
    expect(hook.statusCode).toBe(201);

    const raw = confirmationEmail({ messageId: 'api-confirm-1', bookingNumber: '4829173654' });

    const previewRes = await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: gm, body: emailBody(raw) });
    expect(previewRes.statusCode).toBe(200);
    const pv = json(previewRes).data;
    expect(pv).toMatchObject({ kind: 'confirmation', duplicate: false, ready: true, alreadyProcessed: false, existing: null });
    expect(pv.parsed.bookingNumber).toBe('4829173654');
    expect(pv.parsed.checkIn).toBe(dayOffset(40));
    expect(pv.mappedUnitTypeName.en).toBe('Garden bungalow');
    expect(pv.mappedRatePlanName.en).toBe('Flexible');
    expect(pv.issues).toEqual([]);
    expect(await countRows('reservations')).toBe(0); // preview never writes reservations

    const commitRes = await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(raw) });
    expect(commitRes.statusCode).toBe(200);
    const out = json(commitRes).data;
    expect(out).toMatchObject({ ok: true, alreadyProcessed: false, status: 'processed', importStatus: 'imported', kind: 'confirmation', bookingNumber: '4829173654', overbooked: false });
    expect(out.reservationId).toBeTruthy();
    expect(out.reference).toMatch(/^LJ-\d{4}-\d{6}$/);

    const res = (await query(`SELECT * FROM reservations WHERE id = $1`, [out.reservationId])).rows[0];
    expect(res.channel_code).toBe('booking_com');
    expect(res.external_ref).toBe('4829173654');
    expect(res.status).toBe('confirmed');
    expect(res.source).toBe('import');
    expect(res.unit_type_id).toBe(FIXTURE.unitTypeId);
    expect(res.rate_plan_id).toBe(FIXTURE.rateFlexId);
    expect(res.check_in).toBe(dayOffset(40));
    expect(res.check_out).toBe(dayOffset(43));
    expect(Number(res.nights)).toBe(3);
    expect(Number(res.adults)).toBe(2);
    expect(Number(res.children)).toBe(1);
    expect(Number(res.total_minor)).toBe(438000);
    expect(res.created_by).toBe(FIXTURE.gmId);
    expect(res.price_snapshot.imported).toMatchObject({ source: 'booking_com_csv', via: 'email', bookingNumber: '4829173654' });

    const guest = (await query(`SELECT g.first_name, g.last_name FROM guests g WHERE g.id = $1`, [res.guest_id])).rows[0];
    expect(`${guest.first_name} ${guest.last_name}`).toBe('Claire Martin');

    // inventory reduced (8 garden bungalows in the fixture)
    const avail = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(40), checkOut: dayOffset(43) });
    expect(avail.minAvailable).toBe(7);

    // webhook queued, audit + email log written
    const deliveries = (await query(`SELECT event_type, status, payload FROM webhook_deliveries`)).rows;
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].event_type).toBe('reservation.created');
    expect(deliveries[0].payload.data.source).toBe('booking_com_import');
    expect(deliveries[0].payload.data.bookingNumber).toBe('4829173654');
    expect(await countRows('audit_events', `action = 'reservation.import'`)).toBe(1);
    const log = (await query(`SELECT * FROM email_imports`)).rows[0];
    expect(log).toMatchObject({ message_id: 'api-confirm-1@booking.com', source: 'api', kind: 'confirmation', booking_number: '4829173654', status: 'processed', import_status: 'imported', created_by: FIXTURE.gmId });
    expect(log.reservation_id).toBe(out.reservationId);

    // same email again → already processed, no new reservation
    const again = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(raw) })).data;
    expect(again).toMatchObject({ ok: true, alreadyProcessed: true, status: 'duplicate', bookingNumber: '4829173654' });
    expect(again.reservationId).toBe(out.reservationId);
    expect(await countRows('reservations')).toBe(1);
    expect(await countRows('webhook_deliveries')).toBe(1);

    // a different email (new Message-ID) for the same booking → duplicate, nothing created
    const forwarded = confirmationEmail({ messageId: 'api-confirm-2', bookingNumber: '4829173654' });
    const dup = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(forwarded) })).data;
    expect(dup).toMatchObject({ ok: true, alreadyProcessed: false, status: 'duplicate', importStatus: 'duplicate', reference: out.reference });
    expect(await countRows('reservations')).toBe(1);
    expect(await countRows('email_imports', `status = 'duplicate'`)).toBe(1);

    // preview of an already-handled message says so
    const pv2 = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: gm, body: emailBody(raw) })).data;
    expect(pv2.alreadyProcessed).toBe(true);
    expect(pv2.ready).toBe(false);
    expect(pv2.duplicate).toBe(true);

    // the log endpoint lists the handled emails (readable by roles with reservations:read)
    const logRes = await call(app, 'GET', '/api/v1/imports/bookingcom/emails', { as: gm });
    expect(logRes.statusCode).toBe(200);
    const rows = json(logRes).data;
    // one row per handled email: the imported confirmation + the duplicate notice (re-sending the same Message-ID is not logged again)
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: 'duplicate', bookingNumber: '4829173654', createdByName: 'Test GM' });
    expect(rows[1]).toMatchObject({ status: 'processed', bookingNumber: '4829173654', createdByName: 'Test GM' });
  });

  it('applies a cancellation email: cancels the local reservation, releases inventory, emits the webhook and notifies staff', async () => {
    const hook = await call(app, 'POST', '/api/v1/webhooks/endpoints', {
      as: integrations,
      body: { name: 'email hook cancel', url: 'http://127.0.0.1:9/hook', events: ['reservation.created', 'reservation.cancelled'] },
    });
    expect(hook.statusCode).toBe(201);
    const raw = confirmationEmail({ messageId: 'cancel-flow-confirm', bookingNumber: '5500000001' });
    const created = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(raw) })).data;
    expect(created.ok).toBe(true);
    const reservationId = created.reservationId as string;
    expect((await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(40), checkOut: dayOffset(43) })).minAvailable).toBe(7);

    const cancelRaw = cancellationEmail({ messageId: 'cancel-flow-1', bookingNumber: '5500000001' });
    const pv = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: gm, body: emailBody(cancelRaw) })).data;
    expect(pv).toMatchObject({ kind: 'cancellation', ready: true, duplicate: true });
    expect(pv.existing).toMatchObject({ id: reservationId, status: 'confirmed' });
    expect(pv.message).toMatch(/cancel reservation .*confirmed/);

    const out = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(cancelRaw) })).data;
    expect(out).toMatchObject({ ok: true, alreadyProcessed: false, status: 'processed', importStatus: 'imported', kind: 'cancellation', bookingNumber: '5500000001', reservationId });
    expect(out.message).toMatch(/cancelled/);

    const res = (await query(`SELECT status, cancel_reason, cancelled_at FROM reservations WHERE id = $1`, [reservationId])).rows[0];
    expect(res.status).toBe('cancelled');
    expect(res.cancel_reason).toContain('Booking.com');
    expect(res.cancelled_at).toBeTruthy();
    expect((await query(`SELECT active FROM reservation_items WHERE reservation_id = $1`, [reservationId])).rows[0].active).toBe(false);
    // inventory released
    expect((await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(40), checkOut: dayOffset(43) })).minAvailable).toBe(8);

    // webhook cancelled + notification + audit
    expect(await countRows('webhook_deliveries', `event_type = 'reservation.cancelled' AND payload->'data'->>'source' = 'booking_com_email'`)).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Booking.com cancellation%'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'reservation.import_status_sync' AND entity_id = $1`, [reservationId])).toBe(1);
    const log = (await query(`SELECT kind, status, import_status, reservation_id FROM email_imports WHERE message_id = 'cancel-flow-1@booking.com'`)).rows[0];
    expect(log).toMatchObject({ kind: 'cancellation', status: 'processed', import_status: 'imported', reservation_id: reservationId });

    // same cancellation email again → already processed
    const again = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(cancelRaw) })).data;
    expect(again).toMatchObject({ ok: true, alreadyProcessed: true, status: 'duplicate' });

    // another cancellation notice for the same cancelled booking → duplicate, nothing changed
    const second = cancellationEmail({ messageId: 'cancel-flow-2', bookingNumber: '5500000001' });
    const dup = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(second) })).data;
    expect(dup).toMatchObject({ ok: true, alreadyProcessed: false, status: 'duplicate' });
    expect(dup.message).toMatch(/already cancelled/);

    // cancellation for an unknown booking → failed outcome recorded in the log
    const unknown = cancellationEmail({ messageId: 'cancel-unknown-1', bookingNumber: '9999999999' });
    const pvUnknown = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: gm, body: emailBody(unknown) })).data;
    expect(pvUnknown.ready).toBe(false);
    expect(pvUnknown.message).toMatch(/No local reservation matches/);
    const failed = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(unknown) })).data;
    expect(failed).toMatchObject({ ok: false, alreadyProcessed: false, status: 'failed', importStatus: 'error' });
    expect(failed.message).toMatch(/No reservation matches Booking\.com booking number 9999999999/);
    expect(await countRows('email_imports', `message_id = 'cancel-unknown-1@booking.com' AND status = 'failed'`)).toBe(1);
  });

  it('rejects unusable emails, enforces RBAC and flags overbooking instead of rejecting an incoming booking', async () => {
    const spam = 'From: Someone <someone@example.com>\nSubject: Lunch\n\nAre we still on for lunch tomorrow?';
    const bad = await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(spam) });
    expect(bad.statusCode).toBe(422);
    expect(json(bad).error.code).toBe('EMAIL_NOT_RECOGNIZED');
    expect(json(bad).error.details.issues.join(' ')).toMatch(/does not look like an OTA reservation notification email/i);
    expect(await countRows('email_imports')).toBe(0);

    // looks like Booking.com but dates cannot be read → refused with the list of missing fields
    const noDates = confirmationEmail({ messageId: 'nodates-api', bookingNumber: '6600000001', checkIn: '', checkOut: '' });
    const badDates = await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(noDates) });
    expect(badDates.statusCode).toBe(422);
    expect(json(badDates).error.code).toBe('EMAIL_NOT_RECOGNIZED');
    expect(json(badDates).error.details.issues.join(' ')).toMatch(/Check-in date not found/);

    // RBAC: housekeeping cannot preview or import; validation on empty body
    expect((await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: housekeeper, body: emailBody(confirmationEmail({ messageId: 'rbac-1', bookingNumber: '6600000002' })) })).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: housekeeper, body: emailBody(confirmationEmail({ messageId: 'rbac-1', bookingNumber: '6600000002' })) })).statusCode).toBe(403);
    expect((await call(app, 'POST', '/api/v1/imports/bookingcom/email/preview', { as: gm, body: { raw: 'short' } })).statusCode).toBe(422);

    // Overbooking: fill the 8 garden bungalows with a direct booking, then import an email booking for 8 rooms
    const today = dayOffset(40);
    const hold = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: FIXTURE.unitTypeId, ratePlanId: FIXTURE.rateFlexId, checkIn: today, checkOut: dayOffset(43), adults: 2, children: 0, rooms: 5,
        guest: { firstName: 'Group', lastName: 'Direct', email: 'group.direct@example.test', preferredLanguage: 'en' },
      },
    });
    expect(hold.statusCode).toBe(201);
    const hold2 = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: FIXTURE.unitTypeId, ratePlanId: FIXTURE.rateFlexId, checkIn: today, checkOut: dayOffset(43), adults: 2, children: 0, rooms: 3,
        guest: { firstName: 'Group', lastName: 'Direct2', email: 'group.direct2@example.test', preferredLanguage: 'en' },
      },
    });
    expect(hold2.statusCode).toBe(201); // 8 of 8 held

    const overEmail = confirmationEmail({ messageId: 'over-1', bookingNumber: '6600000003', rooms: 1, total: 'MAD 3,200.00' });
    const over = json(await call(app, 'POST', '/api/v1/imports/bookingcom/email/commit', { as: gm, body: emailBody(overEmail) })).data;
    expect(over).toMatchObject({ ok: true, status: 'processed', importStatus: 'imported', overbooked: true });
    const row = (await query(`SELECT id, status, internal_notes FROM reservations WHERE external_ref = '6600000003'`)).rows[0];
    expect(row.status).toBe('confirmed');
    expect(row.internal_notes).toContain('OVERBOOKING');
    expect(await countRows('notifications', `title LIKE 'Overbooking risk%'`)).toBe(1);
  });

  it('exposes a token-protected automation endpoint for n8n (subject/from/text or raw email)', async () => {
    const from = 'Booking.com <noreply@booking.com>';
    const subject = 'New booking confirmed - Lunja Village';
    const text = [
      'Hello,', '', 'You have a new booking at Lunja Village.', '',
      'Booking number: 8800000001',
      'Guest name: Omar Automation',
      `Check-in: ${enDate(dayOffset(45))}`,
      `Check-out: ${enDate(dayOffset(48))}`,
      'Room type: Bungalow-Garden View',
      'Rooms: 1', 'Adults: 2', 'Children: 0', 'Total price: MAD 3,400.00',
    ].join('\n');

    // no token → 401
    expect((await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { body: { from, subject, text } })).statusCode).toBe(401);
    expect((await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { headers: { authorization: 'Bearer wrong' }, body: { from, subject, text } })).statusCode).toBe(401);

    const opts = { headers: { authorization: `Bearer ${env.automationToken}` } };
    const res = await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { ...opts, body: { from, subject, text } });
    expect(res.statusCode).toBe(200);
    const out = json(res).data;
    expect(out).toMatchObject({ ok: true, alreadyProcessed: false, status: 'processed', importStatus: 'imported', kind: 'confirmation', bookingNumber: '8800000001' });
    expect(out.parsed.guestName).toBe('Omar Automation');
    const row = (await query(`SELECT id, channel_code, external_ref, created_by, unit_type_id, total_minor FROM reservations WHERE external_ref = '8800000001'`)).rows[0];
    expect(row.channel_code).toBe('booking_com');
    expect(row.created_by).toBeNull(); // automated import = system actor
    expect(Number(row.total_minor)).toBe(340000);
    expect(await countRows('email_imports', `source = 'automation' AND status = 'processed'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'reservation.import' AND actor_type = 'system'`)).toBe(1);

    // same Gmail message re-sent → deduplicated by the derived message id
    const again = json(await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { ...opts, body: { from, subject, text } })).data;
    expect(again).toMatchObject({ ok: true, alreadyProcessed: true, status: 'duplicate' });
    expect(await countRows('reservations', `external_ref = '8800000001'`)).toBe(1);

    // raw email source works as well
    const raw = confirmationEmail({ messageId: 'automation-raw-1', bookingNumber: '8800000002' });
    const rawRes = await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { ...opts, body: { raw } });
    expect(rawRes.statusCode).toBe(200);
    expect(json(rawRes).data).toMatchObject({ ok: true, importStatus: 'imported', bookingNumber: '8800000002' });

    // body validation: neither raw nor text
    expect((await call(app, 'POST', '/api/v1/automation/inbox/bookingcom', { ...opts, body: { subject: 'x' } })).statusCode).toBe(422);
  });
});

/* ───────────────────────── Worker: watched inbox folder ───────────────────────── */

describe('Booking.com email inbox folder (worker job email.inbox.process)', () => {
  it('imports Booking.com emails dropped in the inbox folder, ignores other mail and archives each file with a result sidecar', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lunja-inbox-'));
    try {
      fs.writeFileSync(path.join(dir, '01-confirmation.eml'), confirmationEmail({ messageId: 'inbox-confirm-1', bookingNumber: '9900000001' }));
      fs.writeFileSync(path.join(dir, '02-spam.eml'), 'From: Friend <friend@example.com>\nSubject: Dinner\n\nSee you at eight.');
      fs.writeFileSync(path.join(dir, 'notes.txt'), 'shopping list'); // no headers / no booking → ignored
      fs.writeFileSync(path.join(dir, '03-other.txt'), 'From: Booking.com <noreply@booking.com>\nSubject: Cancellation of booking 123\n\nBooking number: 123\n'); // too short booking number → not importable

      const first = await processEmailInbox(getDb(), dir);
      expect(first.processed).toBe(1);
      expect(first.ignored).toBeGreaterThanOrEqual(2);
      // files moved out of the inbox root
      expect(fs.readdirSync(dir).filter((f) => /\.(eml|txt)$/i.test(f))).toHaveLength(0);

      const processedDir = path.join(dir, 'processed');
      const processedFiles = fs.readdirSync(processedDir);
      expect(processedFiles.filter((f) => f.endsWith('.eml'))).toHaveLength(1);
      const sidecar = JSON.parse(fs.readFileSync(path.join(processedDir, processedFiles.find((f) => f.endsWith('.result.json'))!), 'utf8'));
      expect(sidecar).toMatchObject({ status: 'processed', importStatus: 'imported', kind: 'confirmation', bookingNumber: '9900000001' });
      expect(sidecar.reference).toMatch(/^LJ-/);
      expect(fs.readdirSync(path.join(dir, 'ignored')).length).toBeGreaterThanOrEqual(2);

      const res = (await query(`SELECT r.*, g.first_name, g.last_name FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.external_ref = '9900000001'`)).rows[0];
      expect(res.channel_code).toBe('booking_com');
      expect(res.created_by).toBeNull();
      expect(`${res.first_name} ${res.last_name}`).toBe('Claire Martin');
      expect(await countRows('email_imports', `source = 'inbox' AND status = 'processed'`)).toBe(1);
      expect(await countRows('audit_events', `action = 'reservation.import' AND actor_type = 'system'`)).toBe(1);

      // nothing left to process on the next pass
      const second = await processEmailInbox(getDb(), dir);
      expect(second).toEqual({ processed: 0, failed: 0, ignored: 0 });

      // a cancellation dropped later in the inbox cancels the imported booking
      fs.writeFileSync(path.join(dir, '04-cancel.eml'), cancellationEmail({ messageId: 'inbox-cancel-1', bookingNumber: '9900000001' }));
      const third = await processEmailInbox(getDb(), dir);
      expect(third.processed).toBe(1);
      expect((await query(`SELECT status FROM reservations WHERE external_ref = '9900000001'`)).rows[0].status).toBe('cancelled');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('OTA e-mail parser — DoS resistance (linear-time scanners)', () => {
  it('handles 200 KB adversarial payloads (plain text, HTML tags, unclosed blocks, encoded words) in linear time', () => {
    const payloads = [
      'a'.repeat(200_000),
      '<'.repeat(200_000),
      '<!--'.repeat(40_000),
      '<style>'.repeat(28_000),
      '<script>'.repeat(25_000),
      '=?utf-8?B?'.repeat(20_000),
      'Content-Type: text/html\r\n\r\n' + '<p>'.repeat(60_000),
      'a@' + 'a.'.repeat(1_000) + '1 ' + 'x'.repeat(190_000),
    ];
    const started = performance.now();
    for (const raw of payloads) {
      const parsed = parseBookingComEmail(raw);
      expect(parsed.recognized).toBe(false);
    }
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
