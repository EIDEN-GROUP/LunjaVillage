import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { env } from '../src/env.js';
import { getTypeAvailability } from '../src/lib/availability.js';
import {
  expireHolds,
  flushEmailOutbox,
  handleJob,
  planHousekeeping,
  runScheduledTick,
  runWorkerOnce,
} from '../src/worker-lib.js';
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
let frontDesk: Session;
let finance: Session;
let housekeeper: Session;
let auditor: Session;

async function bookDirect(opts: { checkIn?: string; checkOut?: string; paymentMethod?: 'pay_at_property' | 'bank_transfer'; ref?: string } = {}) {
  const checkIn = opts.checkIn ?? dayOffset(0);
  const checkOut = opts.checkOut ?? dayOffset(2);
  const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
    body: {
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      guest: { firstName: 'Jane', lastName: 'Doe', email: `jane.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.com`, preferredLanguage: 'en' },
    },
  });
  if (holdRes.statusCode !== 201) throw new Error(`hold failed: ${holdRes.body}`);
  const hold = json(holdRes).data;
  const res = await call(app, 'POST', '/api/v1/public/bookings', {
    body: { holdToken: hold.token, paymentMethod: opts.paymentMethod ?? 'pay_at_property', termsAccepted: true },
  });
  if (![200, 201].includes(res.statusCode)) throw new Error(`booking failed: ${res.body}`);
  const booking = json(res).data;
  const row = (await query(`SELECT id FROM reservations WHERE reference = $1`, [booking.reference])).rows[0];
  return { ...booking, id: row.id as string };
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  frontDesk = await loginAs(app, 'frontDesk');
  finance = await loginAs(app, 'finance');
  housekeeper = await loginAs(app, 'housekeeper');
  auditor = await loginAs(app, 'auditor');
});

afterAll(async () => {
  await closeTestApp();
});

describe('payments, invoices, refunds and cash shifts', () => {
  it('records partial then full payments, rejects overpayment, and issues sequential invoices', async () => {
    const b1 = await bookDirect();
    const total: number = b1.totalMinor;

    // housekeeper cannot record payments
    const denied = await call(app, 'POST', `/api/v1/reservations/${b1.id}/payments`, { as: housekeeper, body: { amountMinor: 1000, method: 'cash' } });
    expect(denied.statusCode).toBe(403);

    const part = await call(app, 'POST', `/api/v1/reservations/${b1.id}/payments`, {
      as: finance,
      body: { amountMinor: Math.round(total / 2), method: 'cash', reference: 'CASH-001' },
    });
    expect(part.statusCode).toBe(200);
    expect(json(part).data.paymentStatus).toBe('partial');

    const over = await call(app, 'POST', `/api/v1/reservations/${b1.id}/payments`, {
      as: finance,
      body: { amountMinor: total, method: 'card_terminal' },
    });
    expect(over.statusCode).toBe(409);
    expect(json(over).error.code).toBe('OVERPAYMENT');

    const rest = await call(app, 'POST', `/api/v1/reservations/${b1.id}/payments`, {
      as: finance,
      body: { amountMinor: total - Math.round(total / 2), method: 'bank_transfer', reference: 'TRF-001' },
    });
    expect(rest.statusCode).toBe(200);
    const paid = json(rest).data;
    expect(paid.paymentStatus).toBe('paid');
    expect(paid.balanceMinor).toBe(0);
    expect(paid.payments.length).toBe(2);

    const inv = await call(app, 'POST', `/api/v1/reservations/${b1.id}/invoice`, { as: finance });
    expect(inv.statusCode).toBe(201);
    const invoice = json(inv).data;
    expect(invoice.invoiceNumber).toMatch(/^FAC-\d{4}-000001$/);
    expect(invoice.totalMinor).toBe(total);
    expect(invoice.paidMinor).toBe(total);
    expect(invoice.lines.length).toBeGreaterThan(0);

    const dup = await call(app, 'POST', `/api/v1/reservations/${b1.id}/invoice`, { as: finance });
    expect(dup.statusCode).toBe(409);
    expect(json(dup).error.code).toBe('INVOICE_EXISTS');

    // second booking gets the next number
    const b2 = await bookDirect();
    const inv2 = await call(app, 'POST', `/api/v1/reservations/${b2.id}/invoice`, { as: finance });
    expect(inv2.statusCode).toBe(201);
    expect(json(inv2).data.invoiceNumber).toMatch(/^FAC-\d{4}-000002$/);

    // refund flow
    const refund = await call(app, 'POST', `/api/v1/reservations/${b1.id}/payments`, {
      as: finance,
      body: { amountMinor: total, method: 'bank_transfer', direction: 'refund', reference: 'RF-001' },
    });
    expect(refund.statusCode).toBe(200);
    expect(json(refund).data.paymentStatus).toBe('refunded');
    expect(json(refund).data.balanceMinor).toBe(total);

    // invoices listing & cancel
    const list = json(await call(app, 'GET', '/api/v1/finance/invoices', { as: finance }));
    expect(list.meta.total).toBe(2);
    const cancel = await call(app, 'POST', `/api/v1/finance/invoices/${invoice.id}/cancel`, { as: finance, body: { reason: 'Issued in error' } });
    expect(cancel.statusCode).toBe(200);
    expect(json(cancel).data.status).toBe('cancelled');
  });

  it('cash shift lifecycle computes expected cash and variance', async () => {
    // second open blocked
    const open1 = await call(app, 'POST', '/api/v1/finance/cash-shifts', { as: finance, body: { openingFloatMinor: 50000 } });
    expect(open1.statusCode).toBe(201);
    const shift = json(open1).data;
    expect(shift.status).toBe('open');

    const open2 = await call(app, 'POST', '/api/v1/finance/cash-shifts', { as: finance, body: { openingFloatMinor: 10000 } });
    expect(open2.statusCode).toBe(409);
    expect(json(open2).error.code).toBe('SHIFT_ALREADY_OPEN');

    const b = await bookDirect();
    const pay = await call(app, 'POST', `/api/v1/reservations/${b.id}/payments`, { as: finance, body: { amountMinor: 20000, method: 'cash' } });
    expect(pay.statusCode).toBe(200);

    const counted = 50000 + 20000 + 1500;
    const close = await call(app, 'POST', `/api/v1/finance/cash-shifts/${shift.id}/close`, { as: finance, body: { countedCashMinor: counted, notes: 'Evening close' } });
    expect(close.statusCode).toBe(200);
    const closed = json(close).data;
    expect(closed.status).toBe('closed');
    expect(closed.expectedCashMinor).toBe(70000);
    expect(closed.countedCashMinor).toBe(counted);
    expect(closed.differenceMinor).toBe(1500);

    const shifts = json(await call(app, 'GET', '/api/v1/finance/cash-shifts', { as: finance })).data;
    expect(shifts).toHaveLength(1);
    expect(shifts[0].paymentsCount).toBeGreaterThanOrEqual(1);

    const summary = json(await call(app, 'GET', `/api/v1/finance/summary?from=${dayOffset(-7)}&to=${dayOffset(7)}`, { as: finance })).data;
    expect(summary.collectedMinor).toBe(20000);
    expect(summary.outstandingMinor).toBeGreaterThan(0);
    expect(summary.paymentsByMethod.some((m: any) => m.method === 'cash')).toBe(true);
  });

  it('extra folio lines update the reservation balance and are visible in the folio', async () => {
    const b = await bookDirect();
    const before: number = b.totalMinor;
    const line = await call(app, 'POST', `/api/v1/finance/folios/${b.id}/lines`, {
      as: finance,
      body: { kind: 'extra', description: 'Airport transfer', quantity: 1, unitPriceMinor: 30000 },
    });
    expect(line.statusCode).toBe(200);
    const folio = json(line).data;
    expect(folio.linesTotalMinor).toBe(before + 30000);
    expect(folio.balanceMinor).toBe(before + 30000);

    const res = (await query(`SELECT total_minor, extras_minor FROM reservations WHERE id = $1`, [b.id])).rows[0];
    expect(Number(res.total_minor)).toBe(before + 30000);
    expect(Number(res.extras_minor)).toBe(30000);

    const detail = json(await call(app, 'GET', `/api/v1/reservations/${b.id}`, { as: finance })).data;
    expect(detail.balanceMinor).toBe(before + 30000);
  });
});

describe('reports & overview', () => {
  it('summary KPIs and CSV exports reflect the fixture activity and respect permissions', async () => {
    const b = await bookDirect({ checkIn: dayOffset(0), checkOut: dayOffset(2) });
    const from = dayOffset(-3);
    const to = dayOffset(7);

    const res = await call(app, 'GET', `/api/v1/reports/summary?from=${from}&to=${to}`, { as: finance });
    expect(res.statusCode).toBe(200);
    const report = json(res).data;
    expect(report.kpis.bookings).toBeGreaterThanOrEqual(1);
    expect(report.kpis.roomRevenueMinor).toBeGreaterThan(0);
    expect(report.kpis.roomNightsSold).toBeGreaterThanOrEqual(2);
    expect(report.kpis.occupancyPercent).toBeGreaterThan(0);
    expect(report.kpis.adrMinor).toBeGreaterThan(0);
    expect(report.kpis.revparMinor).toBeGreaterThan(0);
    expect(report.daily).toHaveLength(11);
    expect(report.revenueByChannel.some((c: any) => c.channelCode === 'website')).toBe(true);
    expect(report.revenueByUnitType.length).toBeGreaterThanOrEqual(1);
    expect(report.definitions).toBeTruthy();

    // overview
    const ov = json(await call(app, 'GET', `/api/v1/overview?from=${from}&to=${to}`, { as: finance })).data;
    expect(ov.kpis.arrivalsToday).toBeGreaterThanOrEqual(1);
    expect(ov.kpis.roomRevenueMinor).toBeGreaterThan(0);
    expect(ov.arrivalsList.some((r: any) => r.id === b.id)).toBe(true);
    expect(ov.channelMix.some((c: any) => c.channelCode === 'website')).toBe(true);
    expect(Array.isArray(ov.alerts)).toBe(true);
    expect(ov.revenueSeries.length).toBe(11);

    // CSV exports
    const revenueCsv = await call(app, 'GET', `/api/v1/reports/export?report=revenue&from=${from}&to=${to}`, { as: finance });
    expect(revenueCsv.statusCode).toBe(200);
    expect(revenueCsv.headers['content-type']).toContain('text/csv');
    expect(revenueCsv.body).toContain('Date,Arrivals,Departures');

    const occCsv = await call(app, 'GET', `/api/v1/reports/export?report=occupancy&from=${from}&to=${to}`, { as: finance });
    expect(occCsv.statusCode).toBe(200);
    expect(occCsv.body).toContain('Unit type');

    const resCsv = await call(app, 'GET', `/api/v1/reports/export?report=reservations&from=${from}&to=${to}`, { as: auditor });
    expect(resCsv.statusCode).toBe(200);
    expect(resCsv.body).toContain(b.reference);

    const chCsv = await call(app, 'GET', `/api/v1/reports/export?report=channels&from=${from}&to=${to}`, { as: finance });
    expect(chCsv.statusCode).toBe(200);
    expect(chCsv.body).toContain('Commission');

    // housekeeper cannot export reports
    const denied = await call(app, 'GET', `/api/v1/reports/export?report=revenue&from=${from}&to=${to}`, { as: housekeeper });
    expect(denied.statusCode).toBe(403);

    // front desk cannot read reports summary
    const deniedSummary = await call(app, 'GET', `/api/v1/reports/summary?from=${from}&to=${to}`, { as: frontDesk });
    expect(deniedSummary.statusCode).toBe(403);
  });
});

describe('worker jobs', () => {
  it('scheduled tick enqueues recurring jobs and the worker flushes the email outbox to .eml files', async () => {
    const pool = getDb();
    await bookDirect();
    await runScheduledTick(pool);
    const pendingKinds = (await pool.query(`SELECT DISTINCT kind FROM jobs WHERE status = 'pending'`)).rows.map((r) => r.kind);
    for (const kind of ['hold.expire', 'reservation.expire_pending', 'housekeeping.plan', 'channel.sync', 'email.send']) {
      expect(pendingKinds).toContain(kind);
    }

    const outboxId = (await query(`SELECT id FROM email_outbox WHERE status = 'queued' ORDER BY created_at LIMIT 1`)).rows[0].id;
    const res = await runWorkerOnce(pool, 'test-worker');
    expect(res.processed).toBeGreaterThanOrEqual(4);

    const outbox = (await query(`SELECT status FROM email_outbox WHERE id = $1`, [outboxId])).rows[0];
    expect(outbox.status).toBe('sent');
    const emlPath = path.join(env.storagePath, 'outbox', `${outboxId}.eml`);
    expect(fs.existsSync(emlPath)).toBe(true);
    const eml = fs.readFileSync(emlPath, 'utf8');
    expect(eml).toContain('Subject:');
    expect(eml).toContain('To:');

    const doneJobs = Number((await query(`SELECT count(*)::int AS n FROM jobs WHERE status = 'done'`)).rows[0].n);
    expect(doneJobs).toBeGreaterThanOrEqual(4);

    // channel.sync heartbeat updated the mock channel
    const acct = (await query(`SELECT last_sync_at FROM channel_accounts WHERE channel_id = $1`, [FIXTURE.channelMockId])).rows[0];
    expect(acct.last_sync_at).toBeTruthy();
  });

  it('expires timed-out holds and stale pending reservations, releasing inventory', async () => {
    const pool = getDb();

    // 1. Active hold that has expired by time
    const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
      body: {
        unitTypeId: FIXTURE.unitTypeId,
        ratePlanId: FIXTURE.rateFlexId,
        checkIn: dayOffset(4),
        checkOut: dayOffset(6),
        adults: 2,
        children: 0,
        guest: { firstName: 'Hold', lastName: 'Guest', email: 'hold.guest@example.test' },
      },
    });
    expect(holdRes.statusCode).toBe(201);
    const hold = json(holdRes).data;

    // While the hold is live it consumes inventory.
    const live = await getTypeAvailability(pool, { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(4), checkOut: dayOffset(6) });
    expect(live.minAvailable).toBe(7); // 8 units − 1 live hold

    // Simulate time passing: availability stops counting the hold immediately, even before the worker runs.
    await query(`UPDATE inventory_holds SET expires_at = now() - interval '1 minute' WHERE token = $1`, [hold.token]);
    const before = await getTypeAvailability(pool, { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(4), checkOut: dayOffset(6) });
    expect(before.minAvailable).toBe(8);

    const expired = await expireHolds(pool);
    expect(expired).toBe(1);
    expect((await query(`SELECT status FROM inventory_holds WHERE token = $1`, [hold.token])).rows[0].status).toBe('expired');

    // 2. Pending bank-transfer booking older than the 24h window
    const pending = await bookDirect({ checkIn: dayOffset(3), checkOut: dayOffset(5), paymentMethod: 'bank_transfer' });
    expect(pending.status).toBe('pending');
    await query(`UPDATE reservations SET created_at = now() - interval '30 hours' WHERE id = $1`, [pending.id]);

    const consumed = await getTypeAvailability(pool, { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(3), checkOut: dayOffset(5) });
    expect(consumed.minAvailable).toBe(7);

    await handleJob(pool, { kind: 'reservation.expire_pending', payload: {} });

    const row = (await query(`SELECT status, cancel_reason FROM reservations WHERE id = $1`, [pending.id])).rows[0];
    expect(row.status).toBe('cancelled');
    expect(row.cancel_reason).toBe('Payment window expired');
    expect(await countRows('reservation_items', 'reservation_id = $1 AND active = true', [pending.id])).toBe(0);
    const events = await countRows('reservation_status_events', `reservation_id = $1 AND to_status = 'cancelled' AND actor_type = 'system'`, [pending.id]);
    expect(events).toBe(1);

    const released = await getTypeAvailability(pool, { propertyId: FIXTURE.propertyId, unitTypeId: FIXTURE.unitTypeId, checkIn: dayOffset(3), checkOut: dayOffset(5) });
    expect(released.minAvailable).toBe(8);

    // 3. A fresh pending booking is NOT expired
    const fresh = await bookDirect({ checkIn: dayOffset(6), checkOut: dayOffset(7), paymentMethod: 'bank_transfer' });
    await handleJob(pool, { kind: 'reservation.expire_pending', payload: {} });
    expect((await query(`SELECT status FROM reservations WHERE id = $1`, [fresh.id])).rows[0].status).toBe('pending');
  });

  it('plans departure cleaning tasks for tomorrow and is idempotent', async () => {
    const pool = getDb();
    // A guest leaving tomorrow (check-out = dayOffset(1)) with a unit already assigned
    const booking = await bookDirect({ checkIn: dayOffset(0), checkOut: dayOffset(1) });
    const unit = (await query(`SELECT id FROM units WHERE code = 'B-G-003'`)).rows[0];
    await query(`UPDATE reservations SET unit_id = $2 WHERE id = $1`, [booking.id, unit.id]);
    await query(`UPDATE reservation_items SET unit_id = $2 WHERE reservation_id = $1`, [booking.id, unit.id]);

    const created = await planHousekeeping(pool);
    expect(created).toBe(1);
    const task = (await query(`SELECT * FROM housekeeping_tasks WHERE unit_id = $1 AND due_date = $2::date`, [unit.id, dayOffset(1)])).rows[0];
    expect(task.task_type).toBe('departure_clean');
    expect(task.status).toBe('pending');
    expect(task.reservation_id).toBe(booking.id);

    // second run does not duplicate
    expect(await planHousekeeping(pool)).toBe(0);
    expect(await countRows('housekeeping_tasks', 'unit_id = $1 AND due_date = $2::date', [unit.id, dayOffset(1)])).toBe(1);
  });

  it('unknown job kinds are acknowledged without failing the loop', async () => {
    const pool = getDb();
    await pool.query(`INSERT INTO jobs (kind, payload) VALUES ('system.future_job', '{}'::jsonb)`);
    const res = await runWorkerOnce(pool, 'test-worker');
    expect(res.processed).toBe(1);
    expect((await query(`SELECT status FROM jobs WHERE kind = 'system.future_job'`)).rows[0].status).toBe('done');
  });
});

// keep references used
void flushEmailOutbox;
