import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { env } from '../src/env.js';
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
  type Session,
} from './helpers.js';

let app: FastifyInstance;
let gm: Session;
let frontDesk: Session;
let hkSup: Session;
let housekeeper: Session;
let maintenance: Session;
let finance: Session;
let integrations: Session;
let auditor: Session;

async function bookDirect(checkIn = dayOffset(0), checkOut = dayOffset(2), paymentMethod: 'pay_at_property' | 'bank_transfer' = 'pay_at_property') {
  const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
    body: {
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      guest: { firstName: 'Jane', lastName: 'Doe', email: `jane.${Date.now()}@example.com`, phone: '+212600000000', country: 'MA', preferredLanguage: 'en' },
    },
  });
  expect(holdRes.statusCode).toBe(201);
  const hold = json(holdRes).data;
  const res = await call(app, 'POST', '/api/v1/public/bookings', {
    body: { holdToken: hold.token, paymentMethod, termsAccepted: true },
  });
  expect([200, 201]).toContain(res.statusCode);
  return json(res).data as { reference: string; publicToken: string; status: string } & Record<string, any>;
}

async function reservationIdByReference(reference: string): Promise<string> {
  const row = (await query(`SELECT id FROM reservations WHERE reference = $1`, [reference])).rows[0];
  return row.id as string;
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
  frontDesk = await loginAs(app, 'frontDesk');
  hkSup = await loginAs(app, 'housekeepingSup');
  housekeeper = await loginAs(app, 'housekeeper');
  maintenance = await loginAs(app, 'maintenance');
  finance = await loginAs(app, 'finance');
  integrations = await loginAs(app, 'integrations');
  auditor = await loginAs(app, 'auditor');
});

afterAll(async () => {
  await closeTestApp();
});

describe('front desk → housekeeping → check-out lifecycle', () => {
  it('check-in assigns a unit, check-out creates a departure task, closes the folio and marks the unit dirty', async () => {
    const booking = await bookDirect(dayOffset(0), dayOffset(2));
    const id = await reservationIdByReference(booking.reference);

    const lists = json(await call(app, 'GET', `/api/v1/frontdesk/lists?date=${dayOffset(0)}`, { as: frontDesk })).data;
    expect(lists.arrivals.some((r: any) => r.id === id)).toBe(true);
    expect(lists.inHouse).toHaveLength(0);

    // housekeeper cannot check guests in
    const forbidden = await call(app, 'POST', `/api/v1/reservations/${id}/check-in`, { as: housekeeper, body: { idVerified: true } });
    expect(forbidden.statusCode).toBe(403);

    const checkIn = await call(app, 'POST', `/api/v1/reservations/${id}/check-in`, { as: frontDesk, body: { idVerified: true } });
    expect(checkIn.statusCode).toBe(200);
    const detail = json(checkIn).data;
    expect(detail.status).toBe('checked_in');
    expect(detail.unit).toBeTruthy();
    expect(detail.checkedInAt).toBeTruthy();

    const inHouse = json(await call(app, 'GET', `/api/v1/frontdesk/in-house?date=${dayOffset(0)}`, { as: frontDesk })).data;
    expect(inHouse.some((r: any) => r.id === id)).toBe(true);

    // checking in twice is rejected
    const again = await call(app, 'POST', `/api/v1/reservations/${id}/check-in`, { as: frontDesk, body: { idVerified: true } });
    expect(again.statusCode).toBe(409);
    expect(json(again).error.code).toBe('INVALID_TRANSITION');

    const checkOut = await call(app, 'POST', `/api/v1/reservations/${id}/check-out`, { as: frontDesk, body: {} });
    expect(checkOut.statusCode).toBe(200);
    const out = json(checkOut).data;
    expect(out.status).toBe('checked_out');
    expect(out.folio.status).toBe('closed');

    const unitCode = detail.unit.code as string;
    const unitRow = (await query(`SELECT housekeeping_status FROM units WHERE code = $1`, [unitCode])).rows[0];
    expect(unitRow.housekeeping_status).toBe('dirty');

    const tasks = json(await call(app, 'GET', `/api/v1/housekeeping/tasks?date=${dayOffset(0)}`, { as: housekeeper })).data;
    const task = tasks.find((t: any) => t.unitCode === unitCode && t.taskType === 'departure_clean');
    expect(task).toBeTruthy();
    expect(task.status).toBe('pending');

    // worker flow: pending → in_progress → done → inspected
    const start = await call(app, 'PATCH', `/api/v1/housekeeping/tasks/${task.id}`, { as: housekeeper, body: { status: 'in_progress' } });
    expect(start.statusCode).toBe(200);
    expect(json(start).data.status).toBe('in_progress');
    expect((await query(`SELECT housekeeping_status FROM units WHERE code = $1`, [unitCode])).rows[0].housekeeping_status).toBe('in_progress');

    const done = await call(app, 'PATCH', `/api/v1/housekeeping/tasks/${task.id}`, { as: housekeeper, body: { status: 'done' } });
    expect(done.statusCode).toBe(200);
    expect((await query(`SELECT housekeeping_status FROM units WHERE code = $1`, [unitCode])).rows[0].housekeeping_status).toBe('clean');

    const inspected = await call(app, 'PATCH', `/api/v1/housekeeping/tasks/${task.id}`, { as: hkSup, body: { status: 'inspected' } });
    expect(inspected.statusCode).toBe(200);
    expect(json(inspected).data.status).toBe('inspected');
    expect((await query(`SELECT housekeeping_status FROM units WHERE code = $1`, [unitCode])).rows[0].housekeeping_status).toBe('inspected');

    // terminal state cannot go back
    const bad = await call(app, 'PATCH', `/api/v1/housekeeping/tasks/${task.id}`, { as: hkSup, body: { status: 'done' } });
    expect(bad.statusCode).toBe(409);
  });

  it('housekeeping board lists units with cleanliness and the housekeeper can update a unit status directly', async () => {
    const boardRes = await call(app, 'GET', `/api/v1/housekeeping/board?date=${dayOffset(0)}`, { as: housekeeper });
    expect(boardRes.statusCode).toBe(200);
    const board = json(boardRes).data;
    expect(board.units.length).toBe(12);
    const unit = board.units[0];

    const upd = await call(app, 'PATCH', `/api/v1/housekeeping/units/${unit.unitId}`, { as: housekeeper, body: { housekeepingStatus: 'dirty' } });
    expect(upd.statusCode).toBe(200);
    expect((await query(`SELECT housekeeping_status FROM units WHERE id = $1`, [unit.unitId])).rows[0].housekeeping_status).toBe('dirty');
  });
});

describe('maintenance and out-of-order inventory', () => {
  it('resolving a ticket with blockInventory removes the unit from sale and marks it out of order', async () => {
    const unit = (await query(`SELECT id, unit_type_id FROM units WHERE code = 'B-G-001'`)).rows[0];

    // housekeeper lacks maintenance:write
    const denied = await call(app, 'POST', '/api/v1/maintenance/tickets', {
      as: housekeeper,
      body: { unitId: unit.id, title: 'Broken lamp', category: 'electrical', priority: 'normal' },
    });
    expect(denied.statusCode).toBe(403);

    const createdRes = await call(app, 'POST', '/api/v1/maintenance/tickets', {
      as: maintenance,
      body: { unitId: unit.id, title: 'Water leak under sink', description: 'Guest reported leak', category: 'plumbing', priority: 'urgent' },
    });
    expect(createdRes.statusCode).toBe(201);
    const ticket = json(createdRes).data;
    expect(ticket.status).toBe('open');
    expect(ticket.unitCode).toBe('B-G-001');

    // high/urgent tickets create a notification for maintenance manager
    const notifs = json(await call(app, 'GET', '/api/v1/notifications', { as: maintenance })).data;
    expect(notifs.some((n: any) => String(n.title).includes('Water leak under sink'))).toBe(true);

    const resolve = await call(app, 'PATCH', `/api/v1/maintenance/tickets/${ticket.id}`, {
      as: maintenance,
      body: { status: 'resolved', resolutionNotes: 'Pipe replaced', costMinor: 45000, blockInventory: true, blockEndDate: dayOffset(4) },
    });
    expect(resolve.statusCode).toBe(200);
    const resolved = json(resolve).data;
    expect(resolved.status).toBe('resolved');
    expect(resolved.blockId).toBeTruthy();
    expect(resolved.resolvedAt).toBeTruthy();

    expect(await countRows('availability_blocks', 'unit_id = $1', [unit.id])).toBe(1);
    expect((await query(`SELECT status FROM units WHERE id = $1`, [unit.id])).rows[0].status).toBe('out_of_order');

    const units = json(await call(app, 'GET', '/api/v1/units?status=out_of_order', { as: gm })).data;
    expect(units.some((u: any) => u.id === unit.id)).toBe(true);
  });
});

describe('distribution adapters (mock only)', () => {
  it('channels expose honest health status and non-mock sync is refused', async () => {
    const channels = json(await call(app, 'GET', '/api/v1/channels', { as: integrations })).data;
    const byCode = Object.fromEntries(channels.map((c: any) => [c.code, c]));
    expect(byCode.mock_ota.health).toBe('mock');
    expect(byCode.website.health).toBe('healthy');

    const blocked = await call(app, 'POST', '/api/v1/channels/website/sync', { as: integrations });
    expect(blocked.statusCode).toBe(409);
    expect(json(blocked).error.code).toBe('CONNECTOR_NOT_APPROVED');

    const synced = await call(app, 'POST', '/api/v1/channels/mock_ota/sync', { as: integrations });
    expect(synced.statusCode).toBe(201);
    expect(json(synced).data.status).toBe('succeeded');
    expect(json(synced).data.operation).toBe('mock_sync');

    const jobs = json(await call(app, 'GET', '/api/v1/integrations/jobs', { as: integrations })).data;
    expect(jobs.some((j: any) => j.operation === 'mock_sync')).toBe(true);
  });

  it('mock inbound booking is idempotent by external reference and records OTA commission + payment', async () => {
    const body = {
      channelCode: 'mock_ota',
      externalRef: 'MOC-TEST-001',
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn: dayOffset(3),
      checkOut: dayOffset(5),
      adults: 2,
      children: 0,
      guestFirstName: 'Omar',
      guestLastName: 'Mock',
      guestEmail: 'omar.mock@example.test',
    };
    const first = await call(app, 'POST', '/api/v1/channels/mock_ota/mock-inbound', { as: integrations, body });
    expect(first.statusCode).toBe(201);
    const created = json(first).data;
    expect(created.channelCode).toBe('mock_ota');
    expect(created.source).toBe('channel');
    expect(created.externalRef).toBe('MOC-TEST-001');
    expect(created.status).toBe('confirmed');
    expect(created.paymentStatus).toBe('paid');
    expect(created.commissionMinor).toBeGreaterThan(0);

    const second = await call(app, 'POST', '/api/v1/channels/mock_ota/mock-inbound', { as: integrations, body });
    expect(second.statusCode).toBe(200);
    expect(json(second).meta.duplicate).toBe(true);
    expect(json(second).data.id).toBe(created.id);
    expect(await countRows('reservations', `external_ref = 'MOC-TEST-001'`)).toBe(1);
    expect(await countRows('webhook_inbox', `provider = 'mock_ota'`)).toBe(1);

    // non-mock channel refused
    const refused = await call(app, 'POST', '/api/v1/channels/front_desk/mock-inbound', { as: integrations, body });
    expect(refused.statusCode).toBe(409);
    expect(json(refused).error.code).toBe('CONNECTOR_NOT_APPROVED');
  });

  it('listing mapping can be listed, created and deactivated; iCal export never leaks guest data', async () => {
    const listings = json(await call(app, 'GET', '/api/v1/channels/listings?channelCode=mock_ota', { as: integrations })).data;
    expect(listings.length).toBe(1);
    expect(listings[0].externalRoomName).toBe('Garden bungalow (mock)');

    const createdRes = await call(app, 'POST', '/api/v1/channels/listings', {
      as: integrations,
      body: { channelCode: 'mock_ota', unitTypeId: FIXTURE.unitTypeId2, externalRoomName: 'Pool bungalow (mock)', externalListingId: 'MOCK-2' },
    });
    expect(createdRes.statusCode).toBe(201);
    const created = json(createdRes).data;
    const patched = await call(app, 'PATCH', `/api/v1/channels/listings/${created.id}`, { as: integrations, body: { active: false } });
    expect(patched.statusCode).toBe(200);
    expect(json(patched).data.active).toBe(false);

    // iCal feed + no guest data
    await bookDirect(dayOffset(1), dayOffset(3));
    const ics = await call(app, 'GET', '/api/v1/public/ical/test-ical-token-1234567890.ics');
    expect(ics.statusCode).toBe(200);
    expect(ics.headers['content-type']).toContain('text/calendar');
    expect(ics.body).toContain('BEGIN:VCALENDAR');
    expect(ics.body).toContain('BEGIN:VEVENT');
    expect(ics.body).toContain('DTSTART;VALUE=DATE:');
    expect(ics.body).not.toContain('Jane');
    expect(ics.body).not.toContain('Doe');

    const feeds = json(await call(app, 'GET', '/api/v1/integrations/ical', { as: integrations })).data;
    expect(feeds[0].url).toContain('/api/v1/public/ical/test-ical-token-1234567890.ics');
  });
});

describe('notifications, contact messages, users, settings, audit, search', () => {
  it('broadcast notifications are visible by role and read state is per user', async () => {
    await bookDirect(dayOffset(0), dayOffset(1));
    const fdList = json(await call(app, 'GET', '/api/v1/notifications', { as: frontDesk }));
    const bookingNotif = fdList.data.find((n: any) => n.kind === 'booking');
    expect(bookingNotif).toBeTruthy();
    expect(fdList.meta.unread).toBeGreaterThan(0);

    const hkList = json(await call(app, 'GET', '/api/v1/notifications', { as: housekeeper })).data;
    expect(hkList.some((n: any) => n.kind === 'booking')).toBe(false);

    const read = await call(app, 'PATCH', `/api/v1/notifications/${bookingNotif.id}/read`, { as: frontDesk });
    expect(read.statusCode).toBe(200);
    const after = json(await call(app, 'GET', '/api/v1/notifications', { as: frontDesk })).data;
    expect(after.find((n: any) => n.id === bookingNotif.id).readAt).toBeTruthy();

    const all = await call(app, 'POST', '/api/v1/notifications/read-all', { as: frontDesk });
    expect(all.statusCode).toBe(200);
    const unreadAfter = json(await call(app, 'GET', '/api/v1/notifications?unread=true', { as: frontDesk })).data;
    expect(unreadAfter).toHaveLength(0);
  });

  it('contact enquiries reach staff and can be worked through statuses', async () => {
    const contact = await call(app, 'POST', '/api/v1/public/contact', {
      body: { name: 'Amina Test', email: 'amina@example.test', topic: 'wedding', message: 'We would like a wedding proposal for 80 guests next spring.', locale: 'en' },
    });
    expect(contact.statusCode).toBe(201);

    const msgs = json(await call(app, 'GET', '/api/v1/contact-messages', { as: gm })).data;
    expect(msgs).toHaveLength(1);
    expect(msgs[0].status).toBe('new');

    const housekeeperList = await call(app, 'GET', '/api/v1/contact-messages', { as: housekeeper });
    expect(housekeeperList.statusCode).toBe(403);

    const upd = await call(app, 'PATCH', `/api/v1/contact-messages/${msgs[0].id}`, { as: frontDesk, body: { status: 'resolved' } });
    expect(upd.statusCode).toBe(200);
    expect(json(upd).data.status).toBe('resolved');
    expect(json(upd).data.handledAt).toBeTruthy();
  });

  it('users can be created, sign in, and disabling revokes sessions; self-modification is blocked', async () => {
    const created = await call(app, 'POST', '/api/v1/users', {
      as: gm,
      body: { email: 'new.auditor@lunja.local', fullName: 'New Auditor', password: 'StrongPass!2026', roleCodes: ['auditor'] },
    });
    expect(created.statusCode).toBe(201);
    const user = json(created).data;
    expect(user.roles).toEqual(['auditor']);

    const login = await call(app, 'POST', '/api/v1/auth/login', {
      origin: 'http://localhost:5174',
      body: { email: 'new.auditor@lunja.local', password: 'StrongPass!2026' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    const me = await call(app, 'GET', '/api/v1/auth/me', { headers: { cookie } });
    expect(json(me).data.user.email).toBe('new.auditor@lunja.local');

    const disabled = await call(app, 'PATCH', `/api/v1/users/${user.id}`, { as: gm, body: { status: 'disabled' } });
    expect(disabled.statusCode).toBe(200);
    const meAfter = await call(app, 'GET', '/api/v1/auth/me', { headers: { cookie } });
    expect(meAfter.statusCode).toBe(401);

    const self = await call(app, 'PATCH', `/api/v1/users/${FIXTURE.gmId}`, { as: gm, body: { status: 'disabled' } });
    expect(self.statusCode).toBe(409);
    expect(json(self).error.code).toBe('SELF_MODIFICATION');

    const roles = await call(app, 'GET', '/api/v1/roles', { as: gm });
    expect(roles.statusCode).toBe(200);
    expect(json(roles).data.length).toBe(10);
    expect(Array.isArray(json(roles).data[0].permissions)).toBe(true);
  });

  it('property settings update is permission-gated and audited; audit log and search respect permissions', async () => {
    const denied = await call(app, 'PATCH', '/api/v1/settings/property', { as: frontDesk, body: { settings: { holdTtlMinutes: 30 } } });
    expect(denied.statusCode).toBe(403);

    const upd = await call(app, 'PATCH', '/api/v1/settings/property', { as: gm, body: { settings: { holdTtlMinutes: 30 } } });
    expect(upd.statusCode).toBe(200);
    expect(json(upd).data.settings.holdTtlMinutes).toBe(30);

    const audit = json(await call(app, 'GET', '/api/v1/audit?action=settings.update', { as: auditor }));
    expect(audit.data.length).toBeGreaterThanOrEqual(1);
    expect(audit.data[0].action).toBe('settings.update');

    const auditDenied = await call(app, 'GET', '/api/v1/audit', { as: housekeeper });
    expect(auditDenied.statusCode).toBe(403);

    await bookDirect(dayOffset(2), dayOffset(4));
    const search = json(await call(app, 'GET', '/api/v1/search?q=Jane', { as: frontDesk })).data;
    expect(search.reservations.length + search.guests.length).toBeGreaterThan(0);

    const short = json(await call(app, 'GET', '/api/v1/search?q=J', { as: frontDesk })).data;
    expect(short.reservations).toHaveLength(0);
    expect(short.guests).toHaveLength(0);

    // guest mask check via search as auditor (no guests:pii)
    const masked = json(await call(app, 'GET', '/api/v1/search?q=Jane', { as: auditor })).data;
    const guest = masked.guests[0];
    if (guest) {
      expect(guest.email).toBeNull();
      expect(guest.emailMasked).toContain('@example.com');
    }
  });
});

// Keep fs/path/env imports used even if email tests move to the worker spec.
void fs;
void path;
void env;
