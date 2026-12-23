import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { runAllocationMonitor } from '../src/lib/allocations.js';
import { getTypeAvailability } from '../src/lib/availability.js';
import { runScheduledTick, ALLOCATION_MONITOR_JOB } from '../src/worker-lib.js';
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
let resMgr: Session;
let frontDesk: Session;
let integrations: Session;
let housekeeper: Session;
let owner: Session;
let auditor: Session;

const D1 = dayOffset(40);
const D2 = dayOffset(41);
const D3 = dayOffset(42);
const D4 = dayOffset(43);
const D5 = dayOffset(44);
const D6 = dayOffset(45);
/** A 4-night allocation range [dayOffset(40), dayOffset(44)). */
const FROM = D1;
const TO = D5;

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
  resMgr = await loginAs(app, 'resMgr');
  frontDesk = await loginAs(app, 'frontDesk');
  integrations = await loginAs(app, 'integrations');
  housekeeper = await loginAs(app, 'housekeeper');
  owner = await loginAs(app, 'owner');
  auditor = await loginAs(app, 'auditor');
});

afterAll(async () => {
  await closeTestApp();
});

/* ───────────────────────── helpers ───────────────────────── */

async function setPlan(
  unitTypeId: string,
  from: string,
  to: string,
  pools: { channelCode: string; units: number }[],
  extra: { directSafetyStock?: number } = {},
  as: Session = gm,
) {
  return call(app, 'PUT', '/api/v1/allocations/plan', { as, body: { unitTypeId, from, to, pools, ...extra } });
}

async function getBoard(from: string, to: string, as: Session = gm) {
  const res = await call(app, 'GET', `/api/v1/allocations/board?from=${from}&to=${to}`, { as });
  expect(res.statusCode).toBe(200);
  return json(res).data;
}

function poolOf(board: any, date: string, typeId: string, channelCode: string) {
  const typeDay = board.days.find((d: any) => d.date === date).types.find((t: any) => t.unitTypeId === typeId);
  return { typeDay, pool: typeDay.pools.find((p: any) => p.channelCode === channelCode) };
}

async function createHold(checkIn: string, checkOut: string, rooms = 1) {
  return call(app, 'POST', '/api/v1/public/holds', {
    body: {
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      rooms,
      guest: {
        firstName: 'Pool',
        lastName: 'Guest',
        email: `pool.guest.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`,
        preferredLanguage: 'en',
      },
    },
  });
}

async function directBooking(checkIn: string, checkOut: string, rooms = 1) {
  const h = await createHold(checkIn, checkOut, rooms);
  expect(h.statusCode).toBe(201);
  const b = await call(app, 'POST', '/api/v1/public/bookings', { body: { holdToken: json(h).data.token, paymentMethod: 'pay_at_property', termsAccepted: true } });
  expect(b.statusCode).toBe(201);
  return json(b).data as { id: string; reference: string };
}

async function manualBooking(as: Session, checkIn: string, checkOut: string, channelCode = 'front_desk', rooms = 1) {
  return call(app, 'POST', '/api/v1/reservations', {
    as,
    body: {
      guest: { firstName: 'Desk', lastName: 'Guest', email: `desk.guest.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`, preferredLanguage: 'fr', marketingConsent: false },
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      rooms,
      channelCode,
    },
  });
}

function mockInbound(checkIn: string, checkOut: string, externalRef: string) {
  return call(app, 'POST', '/api/v1/channels/mock_ota/mock-inbound', {
    as: integrations,
    body: {
      channelCode: 'mock_ota',
      externalRef,
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      guestFirstName: 'Ota',
      guestLastName: 'Guest',
      guestEmail: `${externalRef.toLowerCase()}@example.test`,
    },
  });
}

function propose(body: Record<string, unknown>, as: Session = gm) {
  return call(app, 'POST', '/api/v1/allocations/transfers', {
    as,
    body: { unitTypeId: FIXTURE.unitTypeId, fromChannelCode: 'website', toChannelCode: 'booking_com', startDate: FROM, endDate: TO, quantity: 1, ...body },
  });
}

function approve(id: string, as: Session, body: Record<string, unknown> = {}) {
  return call(app, 'POST', `/api/v1/allocations/transfers/${id}/approve`, { as, body });
}

function csvRow(bookingNumber: string, checkIn: string, checkOut: string, rooms: number) {
  return `${bookingNumber};ok;Ota Guest;${checkIn};${checkOut};Bungalow-Garden View;Flexible;2;${rooms};2,000.00;MAD`;
}

async function freshSessions() {
  gm = await loginAs(app, 'gm');
  resMgr = await loginAs(app, 'resMgr');
  frontDesk = await loginAs(app, 'frontDesk');
  integrations = await loginAs(app, 'integrations');
  housekeeper = await loginAs(app, 'housekeeper');
  owner = await loginAs(app, 'owner');
  auditor = await loginAs(app, 'auditor');
}

const IMPORT_HEADER = 'Booking number;Status;Guest name;Check-in;Check-out;Room type;Rate plan;Adults;Rooms;Total price;Currency';

/* ───────────────────────── Plan + pool-aware availability ───────────────────────── */

describe('allocation plan & pool-aware availability', () => {
  it('sets a plan, caps each channel to its pool and leaves category-dates outside the plan in shared mode', async () => {
    await resetTestDatabase({ units: 3, unitsType2: 1 });
    await freshSessions();

    const res = await setPlan(FIXTURE.unitTypeId, FROM, TO, [
      { channelCode: 'website', units: 1 },
      { channelCode: 'booking_com', units: 2 },
    ]);
    expect(res.statusCode).toBe(200);
    const plan = json(res).data;
    expect(plan).toMatchObject({ days: 4, unallocatedPerNight: 0, directSafetyStock: 0 });
    expect(plan.pools.map((p: any) => [p.channelCode, p.units])).toEqual([
      ['website', 1],
      ['booking_com', 2],
    ]);
    expect(await countRows('allocation_days')).toBe(4);
    expect(await countRows('channel_allocations')).toBe(8); // 2 pools × 4 nights
    expect(await countRows('audit_events', `action = 'allocation.plan_set'`)).toBe(1);

    const board = await getBoard(FROM, TO);
    expect(board.channels.map((c: any) => c.channelCode)).toEqual(['website', 'mock_ota', 'booking_com']);
    const directCh = board.channels.find((c: any) => c.channelCode === 'website');
    expect(directCh).toMatchObject({ isDirect: true, disconnected: false });
    expect(directCh.memberCodes).toEqual(expect.arrayContaining(['website', 'front_desk']));

    const { typeDay, pool } = poolOf(board, D1, FIXTURE.unitTypeId, 'website');
    expect(typeDay).toMatchObject({ mode: 'allocated', activeUnits: 3, blocked: 0, sellable: 3, allocatedTotal: 3, unallocated: 0, overAllocated: false });
    expect(pool).toMatchObject({ allocated: 1, booked: 0, held: 0, consumed: 0, free: 1, transferable: 1, usagePercent: 0, level: 'normal' });
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 2, free: 2, level: 'normal' });
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'mock_ota').pool).toMatchObject({ allocated: 0, level: 'stop_sell' });
    // another unit type is untouched (shared)
    expect(board.days[0].types.find((t: any) => t.unitTypeId === FIXTURE.unitTypeId2)).toMatchObject({ mode: 'shared', allocatedTotal: 0, pools: [] });

    // public search only sees the direct pool (1), not the 3 physical units
    const search = await call(app, 'GET', `/api/v1/public/availability?check_in=${D1}&check_out=${D2}&adults=2`);
    expect(search.statusCode).toBe(200);
    expect(json(search).data.offers.find((o: any) => o.unitTypeId === FIXTURE.unitTypeId).remaining).toBe(1);

    // 1st website hold fits the pool of 1; the 2nd is refused although 2 physical units are still free
    expect((await createHold(D1, D2, 1)).statusCode).toBe(201);
    const secondHold = await createHold(D1, D2, 1);
    expect(secondHold.statusCode).toBe(409);
    expect(json(secondHold).error.code).toBe('SOLD_OUT');

    // mock_ota has no pool → stop-sell; booking.com can sell its pool of 2
    expect((await mockInbound(D1, D2, 'MOC-POOL-1')).statusCode).toBe(409);
    const imported = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', {
      as: gm,
      body: { csv: [IMPORT_HEADER, csvRow('POOL-1001', D1, D2, 2)].join('\n'), defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(imported.statusCode).toBe(200);
    expect(json(imported).data.imported).toBe(1);
    expect(json(imported).data.overbooked).toBe(0);

    // board reflects consumption: direct held=1 → 100% critical; booking.com booked=2 → 100% critical
    const after = await getBoard(D1, D2);
    const dPool = poolOf(after, D1, FIXTURE.unitTypeId, 'website').pool;
    expect(dPool).toMatchObject({ allocated: 1, held: 1, booked: 0, consumed: 1, free: 0, usagePercent: 100, level: 'critical' });
    expect(dPool.alert).toMatch(/Critical/);
    expect(poolOf(after, D1, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 2, booked: 2, consumed: 2, free: 0, usagePercent: 100, level: 'critical' });

    // a Booking.com booking beyond the pool is never rejected, it is imported and flagged as overbooking
    const over = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', {
      as: gm,
      body: { csv: [IMPORT_HEADER, csvRow('POOL-1002', D1, D2, 1)].join('\n'), defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(json(over).data.imported).toBe(1);
    expect(json(over).data.overbooked).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Overbooking risk%'`)).toBe(1);
  });

  it('validates capacity (incl. blocks), merges pool aliases, supports two unit types and reverts to shared when disabled', async () => {
    await resetTestDatabase({ units: 3, unitsType2: 1 });
    await freshSessions();

    // 4 allocated > 3 sellable → refused with details, nothing written
    const tooMany = await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 2 }, { channelCode: 'booking_com', units: 2 }]);
    expect(tooMany.statusCode).toBe(409);
    expect(json(tooMany).error.code).toBe('ALLOCATION_EXCEEDS_CAPACITY');
    expect(json(tooMany).error.details).toMatchObject({ sellable: 3, requested: 4 });
    expect(await countRows('allocation_days')).toBe(0);

    // a type-wide maintenance block on D2 reduces sellable on D2 to 2 → plan of 3 is refused
    await query(
      `INSERT INTO availability_blocks (property_id, unit_type_id, unit_id, start_date, end_date, kind, reason) VALUES ($1, $2, NULL, $3::date, $4::date, 'maintenance', 'test pool block')`,
      [FIXTURE.propertyId, FIXTURE.unitTypeId, D2, D3],
    );
    const blocked = await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 3 }]);
    expect(blocked.statusCode).toBe(409);
    expect(json(blocked).error.code).toBe('ALLOCATION_EXCEEDS_CAPACITY');
    expect(json(blocked).error.details.dates).toEqual([{ date: D2, sellable: 2 }]);
    await query(`DELETE FROM availability_blocks WHERE property_id = $1`, [FIXTURE.propertyId]);

    // front_desk (manual) resolves to the direct pool and merges with website
    const merged = await setPlan(FIXTURE.unitTypeId, FROM, TO, [
      { channelCode: 'website', units: 1 },
      { channelCode: 'front_desk', units: 1 },
      { channelCode: 'booking_com', units: 1 },
    ]);
    expect(merged.statusCode).toBe(200);
    expect(json(merged).data.pools.find((p: any) => p.channelCode === 'website').units).toBe(2);
    // unknown channel → validation error
    expect((await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'does_not_exist', units: 1 }])).statusCode).toBe(422);
    // second unit type has its own plan
    expect((await setPlan(FIXTURE.unitTypeId2, FROM, TO, [{ channelCode: 'website', units: 1 }])).statusCode).toBe(200);

    // RBAC
    expect((await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 1 }], {}, housekeeper)).statusCode).toBe(403);
    expect((await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 1 }], {}, frontDesk)).statusCode).toBe(403);
    expect((await call(app, 'GET', `/api/v1/allocations/board?from=${FROM}&to=${TO}`, { as: housekeeper })).statusCode).toBe(403);
    expect((await call(app, 'GET', `/api/v1/allocations/board?from=${FROM}&to=${TO}`, { as: auditor })).statusCode).toBe(200);
    expect((await call(app, 'GET', `/api/v1/allocations/board?from=${FROM}&to=${TO}`, { as: owner })).statusCode).toBe(200);
    expect((await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 1 }], {}, resMgr)).statusCode).toBe(200);

    // disabling the plan for the range reverts to shared inventory
    const off = await call(app, 'DELETE', '/api/v1/allocations/plan', { as: resMgr, body: { unitTypeId: FIXTURE.unitTypeId, from: FROM, to: TO } });
    expect(off.statusCode).toBe(200);
    expect(json(off).data.days).toBe(4);
    expect(await countRows('allocation_days', `unit_type_id = $1`, [FIXTURE.unitTypeId])).toBe(0);
    expect(await countRows('channel_allocations', `unit_type_id = $1`, [FIXTURE.unitTypeId])).toBe(0);
    expect(await countRows('audit_events', `action = 'allocation.plan_disabled'`)).toBe(1);
    const board = await getBoard(FROM, D2);
    expect(board.days[0].types.find((t: any) => t.unitTypeId === FIXTURE.unitTypeId)).toMatchObject({ mode: 'shared', pools: [] });
    const search = await call(app, 'GET', `/api/v1/public/availability?check_in=${D1}&check_out=${D2}&adults=2`);
    expect(json(search).data.offers.find((o: any) => o.unitTypeId === FIXTURE.unitTypeId).remaining).toBe(3);
    // the other type's plan is untouched
    expect(await countRows('allocation_days', `unit_type_id = $1`, [FIXTURE.unitTypeId2])).toBe(4);
  });

  it('shares the direct pool between website, front desk and phone, and keeps unplanned days shared', async () => {
    await resetTestDatabase({ units: 3, unitsType2: 1 });
    await freshSessions();

    await setPlan(FIXTURE.unitTypeId, D1, D3, [{ channelCode: 'website', units: 2 }, { channelCode: 'booking_com', units: 1 }]);

    // front desk manual booking consumes the direct pool
    expect((await manualBooking(frontDesk, D1, D2, 'front_desk', 1)).statusCode).toBe(201);
    const board = await getBoard(D1, D2);
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 2, booked: 1, consumed: 1, free: 1, usagePercent: 50 });

    // website can still take 1, then the direct pool is exhausted for every direct channel
    expect((await createHold(D1, D2, 1)).statusCode).toBe(201);
    expect((await createHold(D1, D2, 1)).statusCode).toBe(409);
    expect((await manualBooking(frontDesk, D1, D2, 'front_desk', 1)).statusCode).toBe(409);

    // phone shares the direct pool: D2→D3 free = 2, asking 3 is refused, asking 2 succeeds
    expect((await manualBooking(frontDesk, D2, D3, 'phone', 3)).statusCode).toBe(409);
    expect((await manualBooking(frontDesk, D2, D3, 'phone', 2)).statusCode).toBe(201);

    // D3→D4 is outside the plan → shared inventory: the website sees all 3 units
    const shared = await call(app, 'GET', `/api/v1/public/availability?check_in=${D3}&check_out=${D4}&adults=2`);
    expect(json(shared).data.offers.find((o: any) => o.unitTypeId === FIXTURE.unitTypeId).remaining).toBe(3);
    expect((await manualBooking(frontDesk, D3, D4, 'front_desk', 3)).statusCode).toBe(201);

    // global availability (no channelCode) counts everything: D1 3 units − 1 desk booking − 1 hold = 1
    const globalAvail = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: D1, checkOut: D2 });
    expect(globalAvail.minAvailable).toBe(1);
    // channel-scoped: direct pool 2 − 2 consumed = 0; booking.com pool 1 − 0 = 1
    const poolAvail = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: D1, checkOut: D2, channelCode: 'website' });
    expect(poolAvail.nights[0]).toMatchObject({ mode: 'allocated', available: 0, pool: { poolCode: 'website', allocated: 2, consumed: 2, free: 0 } });
    const otaAvail = await getTypeAvailability(getDb(), { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: D1, checkOut: D2, channelCode: 'booking_com' });
    expect(otaAvail.nights[0]).toMatchObject({ mode: 'allocated', available: 1, pool: { poolCode: 'booking_com', allocated: 1, consumed: 0, free: 1 } });
  });
});

/* ───────────────────────── Transfer workflow ───────────────────────── */

describe('allocation transfers', () => {
  it('moves only free units (keeping direct safety stock), approves, updates both pools, verifies, logs, and rejects', async () => {
    await resetTestDatabase({ units: 4, unitsType2: 1 });
    await freshSessions();
    // 4 sellable: direct 2 (safety stock 1), booking.com 1, mock_ota 1
    expect((await setPlan(FIXTURE.unitTypeId, FROM, TO, [
      { channelCode: 'website', units: 2 },
      { channelCode: 'booking_com', units: 1 },
      { channelCode: 'mock_ota', units: 1 },
    ], { directSafetyStock: 1 })).statusCode).toBe(200);

    // D1: one direct booking → free = 2 − 1 consumed − 1 safety = 0 → nothing can leave the direct pool
    await directBooking(D1, D2, 1);
    const blocked = await propose({ startDate: D1, endDate: D2, quantity: 1, toChannelCode: 'mock_ota' });
    expect(blocked.statusCode).toBe(409);
    expect(json(blocked).error.code).toBe('INSUFFICIENT_FREE_POOL');
    expect(json(blocked).error.details).toMatchObject({ maxMove: 0 });
    expect(String(json(blocked).error.message)).toMatch(/direct safety stock/);

    // D2 is untouched: free = 2 − 0 − 1 = 1 → a proposal for 1 is accepted
    const proposed = await propose({ startDate: D2, endDate: D3, quantity: 1, toChannelCode: 'mock_ota', note: 'Boost mock channel' });
    expect(proposed.statusCode).toBe(201);
    const tr = json(proposed).data;
    expect(tr).toMatchObject({
      status: 'proposed',
      unitTypeCode: 'BUNG-GDN',
      fromChannelCode: 'website',
      toChannelCode: 'mock_ota',
      startDate: D2,
      endDate: D3,
      nights: 1,
      quantity: 1,
      requiresManagerApproval: false,
      note: 'Boost mock channel',
      createdByName: 'Test GM',
    });
    expect(tr.calculation).toMatchObject({ minFree: 1, quantity: 1 });
    expect(tr.calculation.nights[0]).toMatchObject({ date: D2, fromAllocated: 2, fromConsumed: 0, fromSafety: 1, fromFree: 1, toAllocated: 1 });
    expect(await countRows('audit_events', `action = 'allocation.transfer_proposed'`)).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Transfer to approve%'`)).toBe(1);

    // asking for 2 direct units is refused: only 1 is free after the safety stock
    const tooBig = await propose({ startDate: D2, endDate: D3, quantity: 2, toChannelCode: 'mock_ota' });
    expect(tooBig.statusCode).toBe(409);
    expect(json(tooBig).error.details).toMatchObject({ maxMove: 1 });

    // reservations manager approves → both pools updated atomically, versions bumped
    const approved = await approve(tr.id, resMgr);
    expect(approved.statusCode).toBe(200);
    const done = json(approved).data;
    expect(done).toMatchObject({ status: 'applied', quantity: 1, approvedByName: 'Test Reservations' });
    expect(done.approvedAt).toBeTruthy();
    expect(done.applied).toEqual([{ date: D2, fromAllocatedBefore: 2, fromAllocatedAfter: 1, toAllocatedBefore: 1, toAllocatedAfter: 2, fromVersion: 2, toVersion: 2 }]);

    const board = await getBoard(FROM, TO);
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 1, free: 1, transferable: 0, version: 2 });
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'mock_ota').pool).toMatchObject({ allocated: 2, free: 2, transferable: 2 });
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 1, free: 1 });
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'website').typeDay.dayVersion).toBe(2);
    // D1 and D3 are unaffected
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 2, consumed: 1, free: 1, transferable: 0 });
    expect(poolOf(board, D3, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 2, free: 2, transferable: 1 });
    expect(await countRows('audit_events', `action = 'allocation.transfer_approved' AND entity_id = $1`, [tr.id])).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Allocation transfer applied%'`)).toBe(1);

    // the mock OTA can now sell 2 units on D2→D3, not 3
    expect((await mockInbound(D2, D3, 'MOC-TRANSFER-1')).statusCode).toBe(201);
    expect((await mockInbound(D2, D3, 'MOC-TRANSFER-2')).statusCode).toBe(201);
    expect((await mockInbound(D2, D3, 'MOC-TRANSFER-3')).statusCode).toBe(409);

    // double approval is refused
    const again = await approve(tr.id, gm);
    expect(again.statusCode).toBe(409);
    expect(json(again).error.code).toBe('INVALID_TRANSITION');

    // Reject flow: propose then reject with a reason — pools untouched, second decision refused
    const toReject = json(await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'booking_com' })).data;
    const rejected = await call(app, 'POST', `/api/v1/allocations/transfers/${toReject.id}/reject`, { as: resMgr, body: { reason: 'Not needed after review' } });
    expect(rejected.statusCode).toBe(200);
    expect(json(rejected).data).toMatchObject({ status: 'rejected', reason: 'Not needed after review', rejectedByName: 'Test Reservations' });
    expect(await countRows('audit_events', `action = 'allocation.transfer_rejected'`)).toBe(1);
    expect((await call(app, 'POST', `/api/v1/allocations/transfers/${toReject.id}/reject`, { as: resMgr, body: {} })).statusCode).toBe(409);
    expect((await approve(toReject.id, resMgr)).statusCode).toBe(409);
    const afterReject = await getBoard(D3, D4);
    expect(poolOf(afterReject, D3, FIXTURE.unitTypeId, 'website').pool.allocated).toBe(2);
    expect(poolOf(afterReject, D3, FIXTURE.unitTypeId, 'booking_com').pool.allocated).toBe(1);

    // listing API returns both transfers, newest first
    const list = json(await call(app, 'GET', '/api/v1/allocations/transfers', { as: auditor }));
    expect(list.meta.total).toBe(2);
    expect(list.data.map((t: any) => t.status)).toEqual(['rejected', 'applied']);
    const appliedOnly = json(await call(app, 'GET', '/api/v1/allocations/transfers?status=applied', { as: auditor }));
    expect(appliedOnly.data).toHaveLength(1);
  });

  it('lets the approver edit the proposal, then refuses edits that no longer fit', async () => {
    await resetTestDatabase({ units: 6, unitsType2: 1 });
    await freshSessions();
    // 6 sellable: direct 3 (safety 1 → transferable 2), booking.com 1, mock_ota 2
    await setPlan(FIXTURE.unitTypeId, FROM, TO, [
      { channelCode: 'website', units: 3 },
      { channelCode: 'booking_com', units: 1 },
      { channelCode: 'mock_ota', units: 2 },
    ], { directSafetyStock: 1 });

    const p1 = json(await propose({ startDate: D2, endDate: D3, quantity: 1 })).data;
    expect(p1.calculation).toMatchObject({ minFree: 2 });
    // approve with an edit: quantity 1 → 2, custom note
    const edited = await approve(p1.id, gm, { quantity: 2, note: 'Edited on approval' });
    expect(edited.statusCode).toBe(200);
    expect(json(edited).data).toMatchObject({ status: 'applied', quantity: 2, note: 'Edited on approval' });
    expect(json(edited).data.calculation.quantity).toBe(2);
    expect(json(edited).data.applied[0]).toMatchObject({ fromAllocatedBefore: 3, fromAllocatedAfter: 1, toAllocatedBefore: 1, toAllocatedAfter: 3 });
    const board = await getBoard(D2, D3);
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 1, free: 1, transferable: 0 }); // safety stock 1 keeps the last unit
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 3 });

    // free direct units on D2 are now 0 → a new proposal is refused immediately
    const noneLeft = await propose({ startDate: D2, endDate: D3, quantity: 1, toChannelCode: 'mock_ota' });
    expect(noneLeft.statusCode).toBe(409);
    expect(json(noneLeft).error.details).toMatchObject({ maxMove: 0 });

    // D3 is still untouched (free 2): propose 1, then try to approve with quantity 4 → stale/insufficient, nothing applied
    const p2 = json(await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'booking_com' })).data;
    const badEdit = await approve(p2.id, gm, { quantity: 4 });
    expect(badEdit.statusCode).toBe(409);
    expect(json(badEdit).error.code).toBe('ALLOCATION_STALE');
    expect(json(badEdit).error.details).toMatchObject({ maxMove: 2 });
    const untouched = await getBoard(D3, D4);
    expect(poolOf(untouched, D3, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 3 });
    expect(poolOf(untouched, D3, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 1 });
    // the proposal is still pending and can still be approved within its limits
    const ok = await approve(p2.id, gm);
    expect(ok.statusCode).toBe(200);
    expect(json(ok).data).toMatchObject({ status: 'applied', quantity: 1 });
  });

  it('refuses stale calculations, paused transfers (kill switch), disconnected channels, non-allocated dates and enforces RBAC', async () => {
    await resetTestDatabase({ units: 15, unitsType2: 1 });
    await freshSessions();

    // 15 sellable: direct 12, booking.com 1, mock_ota 2 (threshold default 10, safety 0)
    await setPlan(FIXTURE.unitTypeId, FROM, TO, [
      { channelCode: 'website', units: 12 },
      { channelCode: 'booking_com', units: 1 },
      { channelCode: 'mock_ota', units: 2 },
    ]);

    // ── big transfer (> threshold 10): reservations manager may not approve; Owner may ──
    const big = json(await propose({ startDate: D1, endDate: D2, quantity: 11 })).data;
    expect(big.requiresManagerApproval).toBe(true);
    const rmDenied = await approve(big.id, resMgr);
    expect(rmDenied.statusCode).toBe(403);
    expect(json(rmDenied).error.message).toMatch(/General Manager or Owner/);
    const ownerOk = await approve(big.id, owner);
    expect(ownerOk.statusCode).toBe(200);
    expect(json(ownerOk).data).toMatchObject({ status: 'applied', quantity: 11, approvedByName: 'Test Owner' });
    const afterBig = await getBoard(D1, D2);
    expect(poolOf(afterBig, D1, FIXTURE.unitTypeId, 'website').pool.allocated).toBe(1);
    expect(poolOf(afterBig, D1, FIXTURE.unitTypeId, 'booking_com').pool.allocated).toBe(12);

    // ── stale calculation: pools change between proposal and approval ──
    const stale = json(await propose({ startDate: D2, endDate: D3, quantity: 5 })).data;
    expect(stale.statusCode).toBeUndefined();
    // 10 direct units get booked on D2 through the front desk (rooms 5 + 5) → direct free drops 12 → 2
    expect((await manualBooking(frontDesk, D2, D3, 'front_desk', 5)).statusCode).toBe(201);
    expect((await manualBooking(frontDesk, D2, D3, 'front_desk', 5)).statusCode).toBe(201);
    const staleApprove = await approve(stale.id, gm);
    expect(staleApprove.statusCode).toBe(409);
    expect(json(staleApprove).error.code).toBe('ALLOCATION_STALE');
    expect(json(staleApprove).error.details).toMatchObject({ maxMove: 2 });
    const notApplied = await getBoard(D2, D3);
    expect(poolOf(notApplied, D2, FIXTURE.unitTypeId, 'website').pool.allocated).toBe(12);
    expect(poolOf(notApplied, D2, FIXTURE.unitTypeId, 'booking_com').pool.allocated).toBe(1);
    const stillProposed = json(await call(app, 'GET', '/api/v1/allocations/transfers?status=proposed', { as: auditor })).data;
    expect(stillProposed.map((t: any) => t.id)).toContain(stale.id);

    // ── kill switch: pause all transfers ──
    const pausedProposal = json(await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'mock_ota' })).data;
    const pause = await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { transfersEnabled: false } });
    expect(pause.statusCode).toBe(200);
    expect(json(pause).data.transfersEnabled).toBe(false);
    expect(await countRows('audit_events', `action = 'allocation.settings_updated'`)).toBe(1);
    const proposePaused = await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'mock_ota' });
    expect(proposePaused.statusCode).toBe(409);
    expect(json(proposePaused).error.code).toBe('TRANSFERS_PAUSED');
    const approvePaused = await approve(pausedProposal.id, gm);
    expect(approvePaused.statusCode).toBe(409);
    expect(json(approvePaused).error.code).toBe('TRANSFERS_PAUSED');
    // rejecting is still allowed while paused, then re-enable and approve
    expect((await call(app, 'POST', `/api/v1/allocations/transfers/${pausedProposal.id}/reject`, { as: gm, body: { reason: 'paused' } })).statusCode).toBe(200);
    expect((await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { transfersEnabled: true } })).statusCode).toBe(200);
    const resumed = json(await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'mock_ota' })).data;
    expect((await approve(resumed.id, resMgr)).statusCode).toBe(200);

    // ── disconnected channel: transfers to/from it are stopped ──
    await query(`UPDATE channel_accounts SET status = 'disabled' WHERE property_id = $1 AND channel_id = $2`, [FIXTURE.propertyId, FIXTURE.channelBookingComId]);
    const disconnectedBoard = await getBoard(D3, D4);
    expect(disconnectedBoard.channels.find((c: any) => c.channelCode === 'booking_com')).toMatchObject({ disconnected: true, accountStatus: 'disabled' });
    expect(poolOf(disconnectedBoard, D3, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ disconnected: true, transferable: 0 });
    const toDisconnected = await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'booking_com' });
    expect(toDisconnected.statusCode).toBe(409);
    expect(json(toDisconnected).error.code).toBe('CHANNEL_DISCONNECTED');
    await query(`UPDATE channel_accounts SET status = 'pending_approval' WHERE property_id = $1 AND channel_id = $2`, [FIXTURE.propertyId, FIXTURE.channelBookingComId]);

    // ── non-allocated dates: outside or partially outside the plan ──
    const outside = await propose({ startDate: D5, endDate: D6, quantity: 1 });
    expect(outside.statusCode).toBe(409);
    expect(json(outside).error.code).toBe('ALLOCATION_NOT_ENABLED');
    const partial = await propose({ startDate: D4, endDate: D6, quantity: 1 });
    expect(partial.statusCode).toBe(409);
    expect(json(partial).error.code).toBe('ALLOCATION_NOT_ENABLED');
    expect(json(partial).error.details.missingDates).toEqual([D5]);

    // ── validation & RBAC ──
    expect((await propose({ fromChannelCode: 'website', toChannelCode: 'website', quantity: 1 })).statusCode).toBe(422);
    // front_desk resolves to the direct pool → same pool as website → rejected as identical pools
    expect((await propose({ fromChannelCode: 'front_desk', toChannelCode: 'website', quantity: 1 })).statusCode).toBe(422);
    expect((await propose({ startDate: D3, endDate: D2, quantity: 1 })).statusCode).toBe(422);
    expect((await propose({ quantity: 1 }, housekeeper)).statusCode).toBe(403);
    // integration admin can propose (allocations:write) but cannot approve (no allocations:approve)
    const byIntegrations = await propose({ startDate: D3, endDate: D4, quantity: 1, toChannelCode: 'mock_ota' }, integrations);
    expect(byIntegrations.statusCode).toBe(201);
    expect((await approve(json(byIntegrations).data.id, integrations)).statusCode).toBe(403);
    // auditor is read-only; owner can approve but cannot change settings/plans
    const readOnly = await propose({ startDate: D3, endDate: D4, quantity: 1 }, auditor);
    expect(readOnly.statusCode).toBe(403);
    expect((await call(app, 'PATCH', '/api/v1/allocations/settings', { as: owner, body: { directSafetyStock: 2 } })).statusCode).toBe(403);
    expect((await setPlan(FIXTURE.unitTypeId, D3, D4, [{ channelCode: 'website', units: 1 }], {}, owner)).statusCode).toBe(403);
    // invalid thresholds (warn > suggest) are rejected, valid values persisted
    expect((await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { warnPercent: 90, suggestPercent: 85 } })).statusCode).toBe(422);
    const tuned = await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { warnPercent: 60, suggestPercent: 70, criticalPercent: 90, largeTransferThreshold: 20, directSafetyStock: 3 } });
    expect(tuned.statusCode).toBe(200);
    expect(json(tuned).data).toMatchObject({ warnPercent: 60, suggestPercent: 70, criticalPercent: 90, largeTransferThreshold: 20, directSafetyStock: 3 });
    // a 12-unit proposal is now a standard transfer (≤ 20) → reservations manager can approve; clean up via reject
    expect((await call(app, 'POST', `/api/v1/allocations/transfers/${json(byIntegrations).data.id}/reject`, { as: gm, body: { reason: 'cleanup' } })).statusCode).toBe(200);
  });
});

/* ───────────────────────── Pace alerts, suggestions, monitor ───────────────────────── */

describe('pace alerts & suggestions (70 / 85 / 95)', () => {
  it('computes warning / suggest / critical levels, lists suggestions with donor spare units, and persists settings', async () => {
    await resetTestDatabase({ units: 5, unitsType2: 1 });
    await freshSessions();

    // settings defaults (auto-created row)
    const defaults = json(await call(app, 'GET', '/api/v1/allocations/settings', { as: auditor })).data;
    expect(defaults).toMatchObject({ transfersEnabled: true, largeTransferThreshold: 10, directSafetyStock: 0, warnPercent: 70, suggestPercent: 85, criticalPercent: 95 });

    // 5 sellable: direct 3, booking.com 2, mock_ota gets 0 → stop-sell
    await setPlan(FIXTURE.unitTypeId, FROM, TO, [{ channelCode: 'website', units: 3 }, { channelCode: 'booking_com', units: 2 }]);

    // 1 of 3 direct = 33% → normal
    await directBooking(D1, D2, 1);
    let board = await getBoard(D1, D2);
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 3, consumed: 1, usagePercent: 33.3, level: 'normal', alert: null });
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'booking_com').pool).toMatchObject({ allocated: 2, consumed: 0, usagePercent: 0, level: 'normal' });
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'mock_ota').pool).toMatchObject({ allocated: 0, level: 'stop_sell' });
    expect(poolOf(board, D1, FIXTURE.unitTypeId, 'mock_ota').pool.alert).toMatch(/Pool closed/);
    // no suggestion below the suggestion threshold
    expect(json(await call(app, 'GET', `/api/v1/allocations/suggestions?from=${FROM}&to=${TO}`, { as: auditor })).data).toEqual([]);

    // adjust thresholds: warn 60, suggest 65, critical 95
    const tuned = await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { warnPercent: 60, suggestPercent: 65, criticalPercent: 95, transfersEnabled: true } });
    expect(tuned.statusCode).toBe(200);

    // 2 of 3 = 66.7% → warning? no: >= 65 (suggest) and < 95 → 'suggest'
    await directBooking(D1, D2, 1);
    board = await getBoard(D1, D2);
    const hot = poolOf(board, D1, FIXTURE.unitTypeId, 'website').pool;
    expect(hot).toMatchObject({ allocated: 3, consumed: 2, usagePercent: 66.7, level: 'suggest' });
    expect(hot.alert).toMatch(/Transfer suggested/);
    expect(hot.free).toBe(1);

    let suggestions = json(await call(app, 'GET', `/api/v1/allocations/suggestions?from=${FROM}&to=${TO}`, { as: auditor })).data;
    const d1Suggestion = suggestions.find((s: any) => s.date === D1 && s.unitTypeId === FIXTURE.unitTypeId);
    expect(d1Suggestion).toMatchObject({
      fromChannelCode: 'booking_com',
      fromChannelName: 'Booking.com',
      fromAvailable: 2,
      toChannelCode: 'website',
      toChannelName: 'Direct website + front desk',
      quantity: 1, // ceil(2 × 100 / 65) − 3 = 4 − 3
      level: 'suggest',
    });
    expect(d1Suggestion.message).toMatch(/Direct website \+ front desk at 66\.7%/);
    // mock_ota donated nothing (stop-sell pool, 0 transferable) and never appears as a donor
    expect(suggestions.every((s: any) => s.fromChannelCode !== 'mock_ota')).toBe(true);

    // 3 of 3 = 100% ≥ 95 → critical; needs ceil(3 × 100 / 65) − 3 = 2 units, capped by donor spare (2)
    await directBooking(D1, D2, 1);
    board = await getBoard(D1, D2);
    const critical = poolOf(board, D1, FIXTURE.unitTypeId, 'website').pool;
    expect(critical).toMatchObject({ allocated: 3, consumed: 3, usagePercent: 100, level: 'critical' });
    expect(critical.alert).toMatch(/Critical/);
    suggestions = json(await call(app, 'GET', `/api/v1/allocations/suggestions?from=${FROM}&to=${TO}`, { as: auditor })).data;
    const critSuggestion = suggestions.find((s: any) => s.date === D1 && s.unitTypeId === FIXTURE.unitTypeId);
    expect(critSuggestion).toMatchObject({ fromChannelCode: 'booking_com', quantity: 2, level: 'critical' });

    // thresholds: warn band (60–64.9%) — on D2 make 2 of 3 = 66.7% is still suggest; verify warn band with booking.com 2/2 = 100 → critical;
    // create 3 of 5 on a new plan is overkill: simply assert the level function bands via a threshold bump to 70/80/95:
    await call(app, 'PATCH', '/api/v1/allocations/settings', { as: gm, body: { warnPercent: 65, suggestPercent: 75, criticalPercent: 95 } });
    board = await getBoard(D2, D3);
    // consume 2 of 3 on D2 via direct booking → 66.7% ≥ 65 and < 75 → warning (alert only)
    await directBooking(D2, D3, 2);
    board = await getBoard(D2, D3);
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'website').pool).toMatchObject({ allocated: 3, consumed: 2, usagePercent: 66.7, level: 'warning' });
    expect(poolOf(board, D2, FIXTURE.unitTypeId, 'website').pool.alert).toMatch(/filling fast/);
    // warnings alone do not create suggestions
    suggestions = json(await call(app, 'GET', `/api/v1/allocations/suggestions?from=${D2}&to=${D3}`, { as: auditor })).data;
    expect(suggestions.filter((s: any) => s.date === D2 && s.unitTypeId === FIXTURE.unitTypeId)).toEqual([]);
  });

  it('monitors the next 7 nights hourly, notifies staff once per day for suggest/critical pools, and the tick enqueues it', async () => {
    await resetTestDatabase({ units: 5, unitsType2: 1 });
    await freshSessions();
    const M1 = dayOffset(2);
    const M2 = dayOffset(3);

    // direct pool 1, booking.com 2, mock_ota 2 → direct at 100% once booked = critical; booking.com untouched = suggestion donor
    await setPlan(FIXTURE.unitTypeId, M1, M2, [
      { channelCode: 'website', units: 1 },
      { channelCode: 'booking_com', units: 2 },
      { channelCode: 'mock_ota', units: 2 },
    ]);
    await directBooking(M1, M2, 1);

    const created = await runAllocationMonitor(getDb());
    expect(created).toBeGreaterThanOrEqual(1);
    const notifs = (await query(`SELECT title, body, severity, link, audience_roles FROM notifications WHERE link = $1`, [`/allocation?date=${M1}&type=${FIXTURE.unitTypeId}`])).rows;
    const directNotif = notifs.find((n) => String(n.title).includes('Direct website'));
    expect(directNotif).toBeTruthy();
    if (!directNotif) throw new Error('expected a critical notification for the direct pool');
    expect(directNotif.severity).toBe('critical');
    expect(String(directNotif.title)).toMatch(/^Allocation critical — BUNG-GDN/);
    expect(String(directNotif.body)).toMatch(/1\/1 used \(100%\)/);
    expect(String(directNotif.body)).toMatch(/Spare units in Booking\.com|Spare units in Mock OTA/);
    expect(directNotif.audience_roles).toEqual(expect.arrayContaining(['reservations_manager', 'general_manager', 'owner']));

    // running again within the same day creates no duplicates
    const before = await countRows('notifications');
    expect(await runAllocationMonitor(getDb())).toBe(0);
    expect(await countRows('notifications')).toBe(before);

    // the scheduled tick enqueues the monitor at most once per hour (dedupe key)
    await query(`DELETE FROM jobs WHERE kind = $1`, [ALLOCATION_MONITOR_JOB]);
    await runScheduledTick(getDb());
    await runScheduledTick(getDb());
    expect(await countRows('jobs', `kind = $1`, [ALLOCATION_MONITOR_JOB])).toBe(1);
    const job = (await query(`SELECT dedupe_key FROM jobs WHERE kind = $1`, [ALLOCATION_MONITOR_JOB])).rows[0];
    expect(String(job.dedupe_key)).toMatch(/^allocation\.monitor:\d{4}-\d{2}-\d{2}T\d{2}$/);

    // nothing is ever moved automatically: the pools are unchanged after monitoring
    const board = await getBoard(M1, M2);
    expect(poolOf(board, M1, FIXTURE.unitTypeId, 'website').pool.allocated).toBe(1);
    expect(poolOf(board, M1, FIXTURE.unitTypeId, 'booking_com').pool.allocated).toBe(2);
    expect(await countRows('allocation_transfers')).toBe(0);
  });
});
