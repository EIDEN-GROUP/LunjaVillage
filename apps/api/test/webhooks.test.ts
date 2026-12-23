import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { deriveWebhookToken, signWebhookPayload } from '../src/lib/webhooks.js';
import { pruneWebhookDeliveries, runScheduledTick, runWorkerOnce, WEBHOOK_PRUNE_JOB } from '../src/worker-lib.js';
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
  TEST_ORIGIN,
  type Session,
} from './helpers.js';

interface ReceivedRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
  body: any;
}

/** Local HTTP receiver standing in for the n8n Webhook node. */
let server: http.Server;
let receiverUrl = '';
let received: ReceivedRequest[] = [];
let responsePlan: number[] = []; // shift a status per request; defaults to 200

let app: FastifyInstance;
let integrations: Session;
let finance: Session;
let housekeeper: Session;

async function flushWorker(): Promise<void> {
  await runWorkerOnce(getDb(), 'webhook-test-worker', 30);
}

/** Simulate time passing for deliveries/retries without sleeping. */
async function makeDue(deliveryId?: string): Promise<void> {
  if (deliveryId) {
    await query(`UPDATE webhook_deliveries SET next_attempt_at = now() - interval '1 second' WHERE id = $1 AND status = 'pending'`, [deliveryId]);
  } else {
    await query(`UPDATE webhook_deliveries SET next_attempt_at = now() - interval '1 second' WHERE status = 'pending'`);
  }
  // The worker job that carries the retry is scheduled for the same moment — fast-forward it too.
  await query(`UPDATE jobs SET run_at = now() - interval '1 second' WHERE status = 'pending' AND kind = 'webhook.deliver'`);
}

async function createEndpoint(events: string[], name = 'Test n8n hook'): Promise<{ id: string; secret: string; name: string; url: string }> {
  const res = await call(app, 'POST', '/api/v1/webhooks/endpoints', {
    as: integrations,
    body: { name, url: receiverUrl, events, description: 'vitest receiver' },
  });
  expect(res.statusCode).toBe(201);
  return json(res).data;
}

interface BookingLite {
  id: string;
  reference: string;
  publicToken: string;
  totalMinor: number;
}

async function bookDirect(checkIn = dayOffset(10), checkOut = dayOffset(12)): Promise<BookingLite> {
  const email = `hook.guest.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  const holdRes = await call(app, 'POST', '/api/v1/public/holds', {
    body: {
      unitTypeId: FIXTURE.unitTypeId,
      ratePlanId: FIXTURE.rateFlexId,
      checkIn,
      checkOut,
      adults: 2,
      children: 0,
      guest: { firstName: 'Hook', lastName: 'Guest', email, phone: '+212600445566', country: 'MA', preferredLanguage: 'en' },
    },
  });
  expect(holdRes.statusCode).toBe(201);
  const hold = json(holdRes).data;
  const res = await call(app, 'POST', '/api/v1/public/bookings', { body: { holdToken: hold.token, paymentMethod: 'pay_at_property', termsAccepted: true } });
  expect([200, 201]).toContain(res.statusCode);
  const booking = json(res).data;
  const row = (await query(`SELECT id FROM reservations WHERE reference = $1`, [booking.reference])).rows[0];
  return { id: row.id as string, reference: booking.reference, publicToken: booking.publicToken, totalMinor: booking.totalMinor };
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body: unknown = null;
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = null;
      }
      received.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, rawBody, body });
      const status = responsePlan.length > 0 ? (responsePlan.shift() as number) : 200;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: status >= 200 && status < 300 }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const port = (server.address() as AddressInfo).port;
  receiverUrl = `http://127.0.0.1:${port}/webhook/lunja-booking`;

  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
  received = [];
  responsePlan = [];
  integrations = await loginAs(app, 'integrations');
  finance = await loginAs(app, 'finance');
  housekeeper = await loginAs(app, 'housekeeper');
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeTestApp();
});

describe('outbound webhook endpoints (n8n automation)', () => {
  it('manages endpoints with RBAC, masks the secret and only reveals it once at creation', async () => {
    const denied = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: housekeeper, body: { name: 'x', url: receiverUrl, events: ['*'] } });
    expect(denied.statusCode).toBe(403);
    expect((await call(app, 'GET', '/api/v1/webhooks/endpoints', { as: housekeeper })).statusCode).toBe(403);

    const created = await createEndpoint(['reservation.created', 'payment.recorded'], 'n8n test');
    expect(created.secret).toMatch(/^whsec_[0-9a-f]{48}$/);

    const list = json(await call(app, 'GET', '/api/v1/webhooks/endpoints', { as: integrations })).data as any[];
    expect(list).toHaveLength(1);
    expect(list[0].secret).toBeUndefined();
    expect(list[0].secretMasked).toMatch(/^••••••••[0-9a-f]{4}$/);
    expect(list[0].secretMasked.endsWith(created.secret.slice(-4))).toBe(true);
    expect(list[0].events).toEqual(['reservation.created', 'payment.recorded']);
    expect(list[0].deliveredCount).toBe(0);

    // validation: bad URL and empty events are rejected
    const badUrl = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: 'bad', url: 'ftp://example.test/x', events: ['*'] } });
    expect(badUrl.statusCode).toBe(422);
    const badEvent = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: 'bad', url: receiverUrl, events: ['nope'] } });
    expect(badEvent.statusCode).toBe(422);

    const patched = await call(app, 'PATCH', `/api/v1/webhooks/endpoints/${created.id}`, { as: integrations, body: { name: 'renamed', active: false, events: ['*'] } });
    expect(patched.statusCode).toBe(200);
    expect(json(patched).data.name).toBe('renamed');
    expect(json(patched).data.active).toBe(false);
    expect(json(patched).data.events).toEqual(['*']);

    expect((await call(app, 'DELETE', `/api/v1/webhooks/endpoints/${created.id}`, { as: housekeeper })).statusCode).toBe(403);
    const del = await call(app, 'DELETE', `/api/v1/webhooks/endpoints/${created.id}`, { as: integrations });
    expect(del.statusCode).toBe(200);
    expect(json(await call(app, 'GET', '/api/v1/webhooks/endpoints', { as: integrations })).data).toHaveLength(0);

    // audit trail recorded
    expect(await countRows('audit_events', `action IN ('webhook.endpoint_create','webhook.endpoint_update','webhook.endpoint_delete')`)).toBe(3);
    // events catalogue
    const events = json(await call(app, 'GET', '/api/v1/webhooks/events', { as: integrations })).data.events;
    expect(events).toContain('reservation.created');
    expect(events).toContain('payment.recorded');
    expect(events).toContain('webhook.test');
  });

  it('delivers a signed reservation.created event to the receiver only for subscribed endpoints', async () => {
    const ep = await createEndpoint(['reservation.created'], 'created only');

    // A second endpoint that does not subscribe to reservation.created must not receive it.
    const otherRes = await call(app, 'POST', '/api/v1/webhooks/endpoints', {
      as: integrations,
      body: { name: 'payments only', url: `${receiverUrl}?other=1`, events: ['payment.recorded'] },
    });
    expect(otherRes.statusCode).toBe(201);

    const booking = await bookDirect();

    const deliveries = (await query(`SELECT id, endpoint_id, event_type, status, payload FROM webhook_deliveries`)).rows;
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].endpoint_id).toBe(ep.id);
    expect(deliveries[0].event_type).toBe('reservation.created');
    expect(deliveries[0].status).toBe('pending');

    // nothing is sent before the worker runs
    expect(received).toHaveLength(0);
    await flushWorker();
    expect(received).toHaveLength(1);

    const req = received[0];
    expect(req.method).toBe('POST');
    expect(req.headers['content-type']).toContain('application/json');
    expect(req.headers['x-lunja-event']).toBe('reservation.created');
    // X-Lunja-Token is a one-way derived verification token — the raw signing secret is never transmitted
    expect(req.headers['x-lunja-token']).toBe(deriveWebhookToken(ep.secret));
    expect(req.headers['x-lunja-token']).not.toBe(ep.secret);
    expect(deriveWebhookToken(ep.secret)).toMatch(/^[0-9a-f]{64}$/);
    expect(String(req.headers['x-lunja-event-id'])).toMatch(/^evt_[0-9a-f-]{36}$/);
    expect(req.headers['x-lunja-delivery']).toBe(deliveries[0].id);

    // HMAC signature over `${timestamp}.${rawBody}` verifies with the endpoint secret
    const timestamp = String(req.headers['x-lunja-timestamp']);
    const expectedSignature = `sha256=${signWebhookPayload(ep.secret, timestamp, req.rawBody)}`;
    expect(req.headers['x-lunja-signature']).toBe(expectedSignature);
    expect(req.headers['x-lunja-signature']).not.toBe(`sha256=${signWebhookPayload('whsec_wrong', timestamp, req.rawBody)}`);
    expect(Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp))).toBeLessThan(60);

    // envelope + payload shape for n8n
    expect(req.body.id).toBe(req.headers['x-lunja-event-id']);
    expect(req.body.type).toBe('reservation.created');
    expect(req.body.createdAt).toBeTruthy();
    expect(req.body.property).toMatchObject({ code: 'LUNJA', name: 'Lunja Village Test', currency: 'MAD', timezone: 'Africa/Casablanca' });
    const r = req.body.data.reservation;
    expect(r.id).toBe(booking.id);
    expect(r.reference).toBe(booking.reference);
    expect(r.status).toBe('confirmed');
    expect(r.channelCode).toBe('website');
    expect(r.guest.firstName).toBe('Hook');
    expect(r.guest.email).toContain('@example.test');
    expect(r.guest.fullName).toBe('Hook Guest');
    expect(r.checkIn).toBe(dayOffset(10));
    expect(r.checkOut).toBe(dayOffset(12));
    expect(r.nights).toBe(2);
    expect(r.unitType.code).toBe('BUNG-GDN');
    expect(r.unitType.name.en).toBe('Garden bungalow');
    expect(r.ratePlan.code).toBe('flex');
    expect(r.totalMinor).toBe(booking.totalMinor);
    expect(r.balanceMinor).toBe(booking.totalMinor);
    expect(r.currency).toBe('MAD');

    // delivery + endpoint bookkeeping
    const d = (await query(`SELECT status, attempts, http_status, delivered_at, last_error, duration_ms FROM webhook_deliveries WHERE id = $1`, [deliveries[0].id])).rows[0];
    expect(d.status).toBe('succeeded');
    expect(Number(d.attempts)).toBe(1);
    expect(Number(d.http_status)).toBe(200);
    expect(d.delivered_at).toBeTruthy();
    expect(d.last_error).toBeNull();
    expect(Number(d.duration_ms)).toBeGreaterThanOrEqual(0);
    const epRow = (await query(`SELECT last_success_at, last_error FROM webhook_endpoints WHERE id = $1`, [ep.id])).rows[0];
    expect(epRow.last_success_at).toBeTruthy();
    expect(epRow.last_error).toBeNull();

    // listing API exposes the delivery with endpoint metadata
    const list = json(await call(app, 'GET', '/api/v1/webhooks/deliveries?status=succeeded', { as: integrations })).data as any[];
    expect(list).toHaveLength(1);
    expect(list[0].eventType).toBe('reservation.created');
    expect(list[0].endpointName).toBe('created only');
    expect(list[0].httpStatus).toBe(200);
    expect(list[0].payload.data.reservation.reference).toBe(booking.reference);

    // running the worker again does not re-deliver
    await flushWorker();
    expect(received).toHaveLength(1);
  });

  it('emits payment.recorded and reservation.cancelled from staff/public actions', async () => {
    await createEndpoint(['payment.recorded', 'reservation.cancelled'], 'payments & cancels');
    const booking = await bookDirect(dayOffset(14), dayOffset(16));

    // payment recorded at the desk (finance role)
    const pay = await call(app, 'POST', `/api/v1/reservations/${booking.id}/payments`, { as: finance, body: { amountMinor: 25000, method: 'cash', reference: 'CASH-HOOK' } });
    expect(pay.statusCode).toBe(200);

    // guest cancels online (flexible rate, far in the future → free cancellation)
    const cancel = await call(app, 'POST', `/api/v1/public/bookings/${booking.publicToken}/cancel`, { body: { reason: 'webhook test cancel' } });
    expect(cancel.statusCode).toBe(200);

    const rows = (await query(`SELECT event_type, status FROM webhook_deliveries ORDER BY created_at`)).rows;
    expect(rows.map((r) => r.event_type)).toEqual(['payment.recorded', 'reservation.cancelled']);

    await flushWorker();
    expect(received).toHaveLength(2);

    const paymentEvent = received.find((r) => r.headers['x-lunja-event'] === 'payment.recorded')!;
    expect(paymentEvent.body.data.payment).toMatchObject({ direction: 'payment', method: 'cash', amountMinor: 25000, reference: 'CASH-HOOK' });
    expect(paymentEvent.body.data.reservation.paidMinor).toBe(25000);
    expect(paymentEvent.body.data.reservation.balanceMinor).toBe(booking.totalMinor - 25000);

    const cancelEvent = received.find((r) => r.headers['x-lunja-event'] === 'reservation.cancelled')!;
    expect(cancelEvent.body.data.reservation.status).toBe('cancelled');
    expect(cancelEvent.body.data.reason).toBe('webhook test cancel');
    expect(cancelEvent.body.data.actor).toBe('guest');
    expect(cancelEvent.body.data.refundMinor).toBe(25000);
    expect(await countRows('webhook_deliveries', `status = 'succeeded'`)).toBe(2);
  });

  it('retries failed deliveries with backoff and gives up after max attempts with a notification', async () => {
    const ep = await createEndpoint(['reservation.created'], 'flaky receiver');
    responsePlan = [500, 200]; // first attempt fails, second succeeds

    const first = await bookDirect(dayOffset(18), dayOffset(20));
    await flushWorker(); // attempt 1 → HTTP 500
    expect(received).toHaveLength(1);

    let d = (await query(`SELECT id, status, attempts, http_status, last_error, next_attempt_at FROM webhook_deliveries`)).rows[0];
    expect(d.status).toBe('pending');
    expect(Number(d.attempts)).toBe(1);
    expect(Number(d.http_status)).toBe(500);
    expect(String(d.last_error)).toContain('HTTP 500');
    expect(new Date(d.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 5_000); // backoff scheduled
    expect((await query(`SELECT last_failure_at, last_error FROM webhook_endpoints WHERE id = $1`, [ep.id])).rows[0].last_error).toContain('HTTP 500');

    // not due yet → the worker leaves it alone
    await flushWorker();
    expect(received).toHaveLength(1);

    // once due, attempt 2 succeeds
    await makeDue(d.id);
    await flushWorker();
    expect(received).toHaveLength(2);
    d = (await query(`SELECT status, attempts, http_status, last_error, delivered_at FROM webhook_deliveries WHERE id = $1`, [d.id])).rows[0];
    expect(d.status).toBe('succeeded');
    expect(Number(d.attempts)).toBe(2);
    expect(Number(d.http_status)).toBe(200);
    expect(d.last_error).toBeNull();
    expect(d.delivered_at).toBeTruthy();

    // ── permanent failure path ──
    responsePlan = [];
    const originalPush = received.push.bind(received);
    // make the receiver fail every request from now on
    const failAll = setInterval(() => responsePlan.push(503), 1);
    const second = await bookDirect(dayOffset(21), dayOffset(23));
    await query(`UPDATE webhook_deliveries SET max_attempts = 2, next_attempt_at = now() WHERE status = 'pending'`);
    await flushWorker(); // attempt 1 → 503
    let failing = (await query(`SELECT id, status, attempts FROM webhook_deliveries WHERE status = 'pending'`)).rows[0];
    expect(failing.status).toBe('pending');
    expect(Number(failing.attempts)).toBe(1);

    await makeDue(failing.id);
    await flushWorker(); // attempt 2 → 503 → permanently failed
    clearInterval(failAll);
    responsePlan = []; // receiver is healthy again
    void originalPush;

    failing = (await query(`SELECT id, status, attempts, http_status, last_error FROM webhook_deliveries WHERE id = $1`, [failing.id])).rows[0];
    expect(failing.status).toBe('failed');
    expect(Number(failing.attempts)).toBe(2);
    expect(Number(failing.http_status)).toBe(503);
    expect(String(failing.last_error)).toContain('HTTP 503');

    // integration admins are notified + audit written
    const notif = (await query(`SELECT title, severity FROM notifications WHERE kind = 'channel' AND title LIKE 'Webhook delivery failed%'`)).rows;
    expect(notif.length).toBe(1);
    expect(notif[0].severity).toBe('warning');
    expect(await countRows('audit_events', `action = 'webhook.delivery_failed' AND entity_id = $1`, [failing.id])).toBe(1);

    // manual retry re-queues the failed delivery; the worker delivers it on the next pass
    const retried = await call(app, 'POST', `/api/v1/webhooks/deliveries/${failing.id}/retry`, { as: integrations });
    expect(retried.statusCode).toBe(200);
    expect(json(retried).data.status).toBe('pending');
    expect(json(retried).data.attempts).toBe(0);
    await flushWorker();
    const recovered = (await query(`SELECT status, http_status, attempts FROM webhook_deliveries WHERE id = $1`, [failing.id])).rows[0];
    expect(recovered.status).toBe('succeeded');
    expect(Number(recovered.http_status)).toBe(200);
    expect(await countRows('audit_events', `action = 'webhook.retry' AND entity_id = $1`, [failing.id])).toBe(1);

    // retrying a succeeded delivery is refused
    const noRetry = await call(app, 'POST', `/api/v1/webhooks/deliveries/${failing.id}/retry`, { as: integrations });
    expect(noRetry.statusCode).toBe(409);
    void second;
    void first;
  });

  it('test event endpoint queues a webhook.test delivery; paused endpoints receive nothing', async () => {
    const ep = await createEndpoint(['reservation.created'], 'test + pause');

    const testRes = await call(app, 'POST', `/api/v1/webhooks/endpoints/${ep.id}/test`, { as: integrations });
    expect(testRes.statusCode).toBe(201);
    const delivery = json(testRes).data;
    expect(delivery.eventType).toBe('webhook.test');
    expect(delivery.status).toBe('pending');

    await flushWorker();
    expect(received).toHaveLength(1);
    expect(received[0].headers['x-lunja-event']).toBe('webhook.test');
    expect(received[0].body.type).toBe('webhook.test');
    expect(received[0].body.data.message).toContain('Test event from Lunja OS');

    // pause the endpoint → new bookings create no delivery rows
    const paused = await call(app, 'PATCH', `/api/v1/webhooks/endpoints/${ep.id}`, { as: integrations, body: { active: false } });
    expect(paused.statusCode).toBe(200);
    await bookDirect(dayOffset(25), dayOffset(27));
    expect(await countRows('webhook_deliveries', `event_type = 'reservation.created'`)).toBe(0);

    // a wildcard endpoint catches everything
    await call(app, 'PATCH', `/api/v1/webhooks/endpoints/${ep.id}`, { as: integrations, body: { active: true, events: ['*'] } });
    const booking = await bookDirect(dayOffset(28), dayOffset(30));
    const rows = (await query(`SELECT event_type FROM webhook_deliveries WHERE status = 'pending'`)).rows;
    expect(rows.map((r) => r.event_type)).toEqual(['reservation.created']);
    await flushWorker();
    expect(received).toHaveLength(2);
    expect(received[1].body.data.reservation.reference).toBe(booking.reference);
  });

  it('blocks unsafe webhook URLs at creation, update and delivery time (SSRF guard)', async () => {
    const blocked = [
      ['http://169.254.169.254/latest/meta-data', 'metadata'],
      ['https://169.254.169.254/latest/meta-data', 'metadata over https'],
      ['http://metadata.google.internal/computeMetadata/v1/', 'cloud metadata hostname'],
      ['http://example.com/hook', 'plain http to a remote host'],
      ['https://user:pass@example.com/hook', 'credentials in the URL'],
      ['http://[fe80::1]/hook', 'IPv6 link-local'],
      ['http://0.0.0.0:5678/hook', 'unspecified address'],
      ['http://localhost:5678/hook', 'allowed placeholder should not be in the list'],
    ].slice(0, 7) as [string, string][];
    for (const [url, label] of blocked) {
      const res = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: `bad ${label}`, url, events: ['*'] } });
      expect(res.statusCode, `${label}: ${url}`).toBe(400);
      expect(json(res).error.code, `${label}: ${url}`).toBe('WEBHOOK_URL_BLOCKED');
    }
    expect(await countRows('webhook_endpoints')).toBe(0);

    // loopback and https remote literals are accepted
    const okLocal = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: 'local receiver', url: receiverUrl, events: ['reservation.created'] } });
    expect(okLocal.statusCode).toBe(201);
    const okHttps = await call(app, 'POST', '/api/v1/webhooks/endpoints', { as: integrations, body: { name: 'https literal', url: 'https://8.8.8.8/hook', events: ['*'], active: false } });
    expect(okHttps.statusCode).toBe(201);

    // PATCH is guarded too
    const ep = json(okLocal).data;
    const patchBad = await call(app, 'PATCH', `/api/v1/webhooks/endpoints/${ep.id}`, { as: integrations, body: { url: 'http://169.254.169.254/' } });
    expect(patchBad.statusCode).toBe(400);
    expect(json(patchBad).error.code).toBe('WEBHOOK_URL_BLOCKED');

    // Delivery-time re-validation: a URL that becomes unsafe after creation is failed permanently without any request
    await query(`UPDATE webhook_endpoints SET url = 'http://169.254.169.254/latest/meta-data' WHERE id = $1`, [ep.id]);
    await query(`UPDATE webhook_endpoints SET active = false WHERE id <> $1`, [ep.id]);
    await bookDirect(dayOffset(35), dayOffset(37));
    await flushWorker();
    expect(received).toHaveLength(0);
    const d = (await query(`SELECT id, status, attempts, last_error, http_status FROM webhook_deliveries WHERE endpoint_id = $1`, [ep.id])).rows[0];
    expect(d.status).toBe('failed');
    expect(Number(d.attempts)).toBe(1); // no retries for a blocked target
    expect(d.http_status).toBeNull();
    expect(String(d.last_error)).toContain('Blocked webhook target');
    // no retry job was scheduled and the integration admins were notified + audited
    expect(await countRows('jobs', `kind = 'webhook.deliver' AND status = 'pending' AND dedupe_key LIKE 'webhook.deliver:retry:%'`)).toBe(0);
    expect(await countRows('notifications', `kind = 'channel' AND title LIKE 'Webhook delivery failed%' AND body LIKE '%Blocked webhook target%'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'webhook.delivery_failed' AND entity_id = $1`, [d.id])).toBe(1);
  });

  it('prunes old finished deliveries via the daily webhook.prune job but keeps pending and recent rows', async () => {
    const ep = await createEndpoint(['reservation.created'], 'prune target');
    await bookDirect(dayOffset(38), dayOffset(40));
    await flushWorker();
    // one succeeded (fresh), plus synthetic old rows in every status
    const base = (await query(`SELECT id, endpoint_id, property_id, event_id, event_type, payload FROM webhook_deliveries`)).rows[0];
    const insertOld = async (status: string, daysAgo: number) =>
      (await query(
        `INSERT INTO webhook_deliveries (endpoint_id, property_id, event_id, event_type, payload, status, attempts, created_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, 1, now() - make_interval(days => $7)) RETURNING id`,
        [ep.id, base.property_id, base.event_id, base.event_type, JSON.stringify(base.payload), status, daysAgo],
      )).rows[0].id as string;
    const oldSucceeded = await insertOld('succeeded', 200);
    const oldFailed = await insertOld('failed', 120);
    const oldPending = await insertOld('pending', 200);
    const recentFailed = await insertOld('failed', 10);

    const pruned = await pruneWebhookDeliveries(getDb());
    expect(pruned).toBe(2);
    const remaining = (await query(`SELECT id FROM webhook_deliveries`)).rows.map((r) => r.id as string);
    expect(remaining).toContain(base.id); // fresh succeeded
    expect(remaining).toContain(oldPending); // pending is never pruned
    expect(remaining).toContain(recentFailed); // within retention window
    expect(remaining).not.toContain(oldSucceeded);
    expect(remaining).not.toContain(oldFailed);

    // the scheduled tick enqueues the prune job once per UTC day
    await query(`DELETE FROM jobs WHERE kind = $1`, [WEBHOOK_PRUNE_JOB]);
    await runScheduledTick(getDb());
    await runScheduledTick(getDb());
    expect(await countRows('jobs', `kind = $1`, [WEBHOOK_PRUNE_JOB])).toBe(1);
  });

  it('records a network failure cleanly when the receiver is unreachable', async () => {
    const dead = await call(app, 'POST', '/api/v1/webhooks/endpoints', {
      as: integrations,
      body: { name: 'dead endpoint', url: 'http://127.0.0.1:9/unreachable', events: ['reservation.created'] },
    });
    expect(dead.statusCode).toBe(201);
    await bookDirect(dayOffset(31), dayOffset(33));
    await flushWorker();
    const d = (await query(`SELECT status, attempts, http_status, last_error FROM webhook_deliveries`)).rows[0];
    expect(d.status).toBe('pending');
    expect(Number(d.attempts)).toBe(1);
    expect(d.http_status).toBeNull();
    expect(String(d.last_error)).toMatch(/Network error|Timed out/);
    expect(received).toHaveLength(0);
  });
});

// keep TEST_ORIGIN referenced for future browser-origin tests
void TEST_ORIGIN;
