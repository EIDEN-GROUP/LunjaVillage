import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { env } from '../src/env.js';
import {
  FIXTURE,
  call,
  closeTestApp,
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

function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

/** Create a confirmed direct booking for [checkIn, checkOut) in the first unit type through the public flow. */
async function directBooking(checkIn: string, checkOut: string, email: string): Promise<{ reference: string; id: string }> {
  const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
    body: {
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      guest: { firstName: 'Briefing', lastName: 'Guest', email },
    },
  });
  expect(holdRes.statusCode).toBe(201);
  const hold = json(holdRes).data;
  const booked = await call(app, 'POST', '/api/v1/public/bookings', {
    body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true },
  });
  expect(booked.statusCode).toBe(201);
  const data = json(booked).data;
  return { reference: data.reference, id: data.id };
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
});

afterAll(async () => {
  await closeTestApp();
});

describe('automation API — token authentication', () => {
  it('rejects missing, malformed and wrong bearer tokens with 401 on every automation route', async () => {
    const urls = ['/api/v1/automation/ping', '/api/v1/automation/briefing'];
    for (const url of urls) {
      expect((await call(app, 'GET', url)).statusCode).toBe(401);
      expect((await call(app, 'GET', url, { headers: { authorization: 'Bearer wrong-token' } })).statusCode).toBe(401);
      expect((await call(app, 'GET', url, { headers: { authorization: `Basic ${env.automationToken}` } })).statusCode).toBe(401);
      expect((await call(app, 'GET', url, { headers: { authorization: `Bearer ${env.automationToken}x` } })).statusCode).toBe(401);
      const unauth = await call(app, 'GET', url);
      expect(json(unauth).error.code).toBe('UNAUTHORIZED');
    }
    // A staff session cookie is NOT accepted by automation routes (machine-only bearer auth).
    expect((await call(app, 'GET', '/api/v1/automation/briefing', { as: gm })).statusCode).toBe(401);
    expect((await call(app, 'GET', '/api/v1/automation/ping', { as: gm })).statusCode).toBe(401);
  });

  it('accepts the configured bearer token on /automation/ping', async () => {
    const res = await call(app, 'GET', '/api/v1/automation/ping', { headers: auth(env.automationToken) });
    expect(res.statusCode).toBe(200);
    const data = json(res).data;
    expect(data.ok).toBe(true);
    expect(data.service).toBe('lunja-automation');
    expect(new Date(data.time).toString()).not.toBe('Invalid Date');
  });
});

describe('automation API — daily operations briefing', () => {
  it('returns a well-formed, zeroed briefing on an empty property and validates the date parameter', async () => {
    const res = await call(app, 'GET', '/api/v1/automation/briefing', { headers: auth(env.automationToken) });
    expect(res.statusCode).toBe(200);
    const b = json(res).data;
    expect(b.date).toBe(dayOffset(0));
    expect(b.property).toMatchObject({ code: 'LUNJA', currency: 'MAD', timezone: 'Africa/Casablanca' });
    expect(b.summary).toEqual({
      arrivals: 0,
      departures: 0,
      inHouse: 0,
      occupancyPercent: 0,
      unpaidCount: 0,
      unpaidTotalMinor: 0,
      housekeepingPending: 0,
      dirtyUnits: 0,
      inProgressUnits: 0,
      maintenanceOpen: 0,
      urgentTickets: 0,
      allocationSuggestPools: 0,
      allocationCriticalPools: 0,
    });
    expect(b.arrivalsList).toEqual([]);
    expect(b.departuresList).toEqual([]);
    expect(b.alerts).toEqual([]);
    expect(b.lookahead).toEqual({ until: dayOffset(7), overbookingRisk: 0 });

    const bad = await call(app, 'GET', '/api/v1/automation/briefing?date=23-12-2026', { headers: auth(env.automationToken) });
    expect(bad.statusCode).toBe(422);
    expect(json(bad).error.code).toBe('VALIDATION_ERROR');

    // Explicit date override is honoured.
    const tomorrow = await call(app, 'GET', `/api/v1/automation/briefing?date=${dayOffset(1)}`, { headers: auth(env.automationToken) });
    expect(tomorrow.statusCode).toBe(200);
    expect(json(tomorrow).data.date).toBe(dayOffset(1));
  });

  it('reports arrivals, departures, occupancy, unpaid balance and alerts from live data', async () => {
    const today = dayOffset(0);
    const tomorrow = dayOffset(1);
    const booking = await directBooking(today, tomorrow, 'briefing.guest@example.test');

    // Today: arrival (confirmed), in-house = 0 (not checked in yet), sold tonight = 1.
    const todayRes = await call(app, 'GET', '/api/v1/automation/briefing', { headers: auth(env.automationToken) });
    expect(todayRes.statusCode).toBe(200);
    const t = json(todayRes).data;
    expect(t.date).toBe(today);
    expect(t.summary.arrivals).toBe(1);
    expect(t.summary.inHouse).toBe(0);
    const activeUnits = Number((await getDb().query(`SELECT count(*)::int AS n FROM units WHERE property_id = $1 AND status = 'active'`, [FIXTURE.propertyId])).rows[0].n);
    expect(activeUnits).toBeGreaterThan(1);
    expect(t.summary.occupancyPercent).toBe(Math.round((1 / activeUnits) * 100));
    expect(t.summary.unpaidCount).toBe(1);
    expect(t.summary.unpaidTotalMinor).toBeGreaterThan(0);

    expect(t.arrivalsList).toHaveLength(1);
    const arr = t.arrivalsList[0];
    expect(arr).toMatchObject({
      reference: booking.reference,
      guestName: 'Briefing Guest',
      nights: 1,
      adults: 2,
      children: 0,
      status: 'confirmed',
      paymentStatus: 'unpaid',
      unitAssigned: false,
      unitCode: null,
    });
    expect(arr.balanceMinor).toBe(t.summary.unpaidTotalMinor);
    expect(arr.unitType.en).toBe('Garden bungalow');

    // Unpaid balance produces an alert; no overbooking yet.
    expect(t.alerts.join(' ')).toMatch(/1 reservation\(s\) with an outstanding balance/);
    expect(t.alerts.join(' ')).not.toMatch(/overbooking risk/);
    expect(t.lookahead.overbookingRisk).toBe(0);

    // Tomorrow: the booking is a departure and no longer counted in tonight's occupancy.
    const tomRes = await call(app, 'GET', `/api/v1/automation/briefing?date=${tomorrow}`, { headers: auth(env.automationToken) });
    const tm = json(tomRes).data;
    expect(tm.summary.arrivals).toBe(0);
    expect(tm.summary.departures).toBe(1);
    expect(tm.summary.occupancyPercent).toBe(0);
    expect(tm.departuresList[0]).toMatchObject({ reference: booking.reference, guestName: 'Briefing Guest', status: 'confirmed' });
    expect(tm.departuresList[0].balanceMinor).toBeGreaterThan(0);
  });

  it('flags an overbooking risk when a night is oversold (integration with the Booking.com importer)', async () => {
    await resetTestDatabase({ units: 1, unitsType2: 1 });
    gm = await loginAs(app, 'gm');
    const today = dayOffset(0);
    const tomorrow = dayOffset(1);

    // The direct booking takes the only garden bungalow for tonight.
    await directBooking(today, tomorrow, 'direct.overbook@example.test');

    // Import a Booking.com booking for the same type and dates: saved, not rejected, flagged overbooked.
    const csv = [
      'Booking number;Status;Guest name;Check-in;Check-out;Room type;Rate plan;Adults;Total price;Currency',
      `OC-90001;ok;Overbook Guest;${today};${tomorrow};Bungalow-Garden View;Flexible;2;2,800.00;MAD`,
    ].join('\n');
    const imported = await call(app, 'POST', '/api/v1/imports/bookingcom/commit', {
      as: gm,
      body: { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(imported.statusCode).toBe(200);
    expect(json(imported).data.overbooked).toBe(1);

    const res = await call(app, 'GET', '/api/v1/automation/briefing', { headers: auth(env.automationToken) });
    expect(res.statusCode).toBe(200);
    const b = json(res).data;
    expect(b.summary.arrivals).toBe(2);
    // 2 sold tonight / 2 active units = 100 %.
    expect(b.summary.occupancyPercent).toBe(100);
    expect(b.lookahead.overbookingRisk).toBe(2);
    expect(b.alerts.join(' ')).toMatch(/2 reservation\(s\) flagged as overbooking risk in the next 7 days/);
  });
});
