import http from 'node:http';
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { OTA_LABELS, type OtaChannelCode } from '../src/lib/ota-channels.js';
import {
  FIXTURE,
  call,
  closeTestApp,
  countRows,
  getTestApp,
  json,
  loginAs,
  resetTestDatabase,
  type Session,
} from './helpers.js';

let app: FastifyInstance;
let gm: Session;

const CHANNEL_IDS: Record<string, string> = {
  expedia: '30000000-0000-4000-8000-000000000506',
  airbnb: '30000000-0000-4000-8000-000000000507',
  agoda: '30000000-0000-4000-8000-000000000508',
  accor: '30000000-0000-4000-8000-000000000509',
  yanolja_ezee: '30000000-0000-4000-8000-000000000510',
};

async function ensureOtaChannel(code: OtaChannelCode): Promise<void> {
  const id = CHANNEL_IDS[code];
  const exists = await query(`SELECT id FROM channels WHERE code = $1`, [code]);
  if (!exists.rows[0]) {
    await query(
      `INSERT INTO channels (id, code, name, kind, commission_percent, connector_type, active, sort_order)
       VALUES ($1, $2, $3, 'ota', 15, 'none', true, 20)`,
      [id, code, OTA_LABELS[code]],
    );
  }
  const ch = (await query(`SELECT id FROM channels WHERE code = $1`, [code])).rows[0];
  await query(
    `INSERT INTO channel_accounts (property_id, channel_id, status, settings, last_error)
     VALUES ($1, $2, 'pending_approval', '{"manualImport":true}'::jsonb, $3)
     ON CONFLICT (property_id, channel_id) DO NOTHING`,
    [FIXTURE.propertyId, ch.id, `${OTA_LABELS[code]} manual mode`],
  );
}

const ENV_KEYS = [
  'BOOKING_COM_API_CLIENT_ID', 'BOOKING_COM_API_CLIENT_SECRET', 'BOOKING_COM_API_TOKEN_URL', 'BOOKING_COM_API_BASE_URL',
  'AGODA_API_CLIENT_ID', 'AGODA_API_CLIENT_SECRET', 'AGODA_API_TOKEN_URL', 'AGODA_API_BASE_URL',
];
function clearPartnerEnv(): void {
  for (const k of ENV_KEYS) delete process.env[k];
}

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  clearPartnerEnv();
  await resetTestDatabase();
  gm = await loginAs(app, 'gm');
});

afterEach(() => {
  clearPartnerEnv();
});

afterAll(async () => {
  clearPartnerEnv();
  await closeTestApp();
});

/* ───────────────────────── OTA notification emails for every channel ───────────────────────── */

function otaEmail(code: OtaChannelCode, kind: 'confirmation' | 'cancellation', bookingNumber: string): string {
  const meta: Record<OtaChannelCode, { from: string; subject: string; numberLabel: string; guest: string; room: string; checkIn: string; checkOut: string; total: string; rate: string }> = {
    booking_com: { from: 'Booking.com <noreply@booking.com>', subject: 'New booking confirmed - Lunja Village', numberLabel: 'Booking number', guest: 'Claire Martin', room: 'Bungalow-Garden View', checkIn: '10 March 2027', checkOut: '13 March 2027', total: 'MAD 4,380.00', rate: 'Breakfast included' },
    expedia: { from: 'Expedia <noreply@expedia.com>', subject: 'New reservation - Lunja Village', numberLabel: 'Reservation ID', guest: 'Omar Benjelloun', room: 'Bungalow-Garden View', checkIn: '15 April 2027', checkOut: '18 April 2027', total: 'MAD 3,900.00', rate: 'Room Only' },
    airbnb: { from: 'Airbnb <automated@airbnb.com>', subject: 'Reservation confirmed - Lunja Village', numberLabel: 'Confirmation code', guest: 'Léa Moreau', room: 'Bungalow-Garden View', checkIn: '14 May 2027', checkOut: '17 May 2027', total: 'MAD 5,100.00', rate: 'Flexible' },
    agoda: { from: 'Agoda <noreply@agoda.com>', subject: 'New booking - Lunja Village', numberLabel: 'Booking ID', guest: 'Tariq Alami', room: 'Bungalow-Pool View', checkIn: '02 June 2027', checkOut: '05 June 2027', total: 'MAD 4,500.00', rate: 'Room Only' },
    accor: { from: 'Accor <noreply@accor.com>', subject: 'New reservation - Lunja Village', numberLabel: 'Booking reference', guest: 'Sophie Laurent', room: 'Bungalow-Garden View', checkIn: '10 July 2027', checkOut: '12 July 2027', total: 'MAD 3,200.00', rate: 'Room Only' },
    yanolja_ezee: { from: 'eZee <noreply@ezee.com>', subject: 'New reservation - Lunja Village', numberLabel: 'Reservation No.', guest: 'Karim Fassi', room: 'Bungalow-Sea View', checkIn: '20 August 2027', checkOut: '23 August 2027', total: 'MAD 6,400.00', rate: 'Room Only' },
  };
  const m = meta[code];
  if (kind === 'cancellation') {
    return [
      `From: ${m.from}`,
      'To: reservations@lunjavillage.com',
      `Subject: Cancellation - ${bookingNumber}`,
      `Message-ID: <ota-cancel-${code}@example.test>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Hello,',
      '',
      `${m.numberLabel}: ${bookingNumber}`,
      `Guest name: ${m.guest}`,
      'The guest cancelled this reservation. The cancellation policy applies.',
    ].join('\r\n');
  }
  return [
    `From: ${m.from}`,
    'To: reservations@lunjavillage.com',
    `Subject: ${m.subject}`,
    `Message-ID: <ota-confirm-${code}@example.test>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Hello,',
    '',
    `${m.numberLabel}: ${bookingNumber}`,
    `Guest name: ${m.guest}`,
    `Check-in: ${m.checkIn}`,
    `Check-out: ${m.checkOut}`,
    `Room type: ${m.room}`,
    `Rate plan: ${m.rate}`,
    'Rooms: 1',
    'Adults: 2',
    'Children: 0',
    `Total price: ${m.total}`,
    '',
    'Thank you.',
  ].join('\r\n');
}

describe('OTA notification emails — every channel is detected and imported', () => {
  const cases: { code: OtaChannelCode; slug: string; bookingNumber: string }[] = [
    { code: 'airbnb', slug: 'airbnb', bookingNumber: 'HMABC12345' },
    { code: 'agoda', slug: 'agoda', bookingNumber: '918273645' },
    { code: 'accor', slug: 'accor', bookingNumber: 'AC7741289' },
    { code: 'yanolja_ezee', slug: 'ezee', bookingNumber: 'EZ5501937' },
  ];

  it('detects the channel from the email, creates the reservation under that channel and applies a cancellation', async () => {
    for (const c of cases) {
      await ensureOtaChannel(c.code);
      const raw = otaEmail(c.code, 'confirmation', c.bookingNumber);
      // Any channel route accepts the email: the channel is detected from the message itself.
      const pv = await call(app, 'POST', `/api/v1/imports/${c.slug}/email/preview`, { as: gm, body: { raw } });
      expect(pv.statusCode).toBe(200);
      const preview = json(pv).data;
      expect(preview.parsed).toMatchObject({ channel: c.code, kind: 'confirmation', bookingNumber: c.bookingNumber, recognized: true });
      expect(preview.parsed.issues).toEqual([]);
      expect(preview.ready).toBe(true);

      const out = await call(app, 'POST', `/api/v1/imports/${c.slug}/email/commit`, { as: gm, body: { raw } });
      expect(out.statusCode).toBe(200);
      const outcome = json(out).data;
      expect(outcome).toMatchObject({ ok: true, status: 'processed', importStatus: 'imported', bookingNumber: c.bookingNumber });
      expect(outcome.reference).toMatch(/^LJ-/);

      const row = (await query(`SELECT channel_code, external_ref, status, total_minor FROM reservations WHERE id = $1`, [outcome.reservationId])).rows[0];
      expect(row).toMatchObject({ channel_code: c.code, external_ref: c.bookingNumber, status: 'confirmed' });
      expect(Number(row.total_minor)).toBeGreaterThan(0);
      expect(await countRows('email_imports', `channel_code = '${c.code}' AND source = 'api' AND status = 'processed'`)).toBe(1);
    }

    // Airbnb cancellation email cancels the Airbnb reservation created above.
    const cancel = otaEmail('airbnb', 'cancellation', 'HMABC12345');
    const cRes = await call(app, 'POST', '/api/v1/imports/airbnb/email/commit', { as: gm, body: { raw: cancel } });
    expect(cRes.statusCode).toBe(200);
    const cancelled = json(cRes).data;
    expect(cancelled).toMatchObject({ ok: true, kind: 'cancellation', status: 'processed' });
    const row = (await query(`SELECT status FROM reservations WHERE channel_code = 'airbnb' AND external_ref = 'HMABC12345'`)).rows[0];
    expect(row.status).toBe('cancelled');
  });

  it('imports CSV reports for Airbnb and Yanolja/eZee and writes channel-specific audit actions', async () => {
    await ensureOtaChannel('airbnb');
    await ensureOtaChannel('yanolja_ezee');

    const airbnbCsv = [
      'Confirmation code;Booked on;Status;Guest name;Guest e-mail;Check-in;Check-out;Room type;Rate plan;Adults;Children;Rooms;Total price;Currency;Commission',
      'HMCSV12345;2027-01-05 10:00:00;Confirmed;Nora El Fassi;nora.elfassi@example.test;2027-06-10;2027-06-13;Bungalow-Pool View;Flexible;2;0;1;"MAD 4,320.00";MAD;"MAD 648.00"',
    ].join('\n');
    const pv = await call(app, 'POST', '/api/v1/imports/airbnb/preview', { as: gm, body: { csv: airbnbCsv } });
    expect(pv.statusCode).toBe(200);
    const preview = json(pv).data;
    expect(preview.validRows).toBe(1);
    expect(preview.fields.find((f: any) => f.key === 'bookingNumber')).toMatchObject({ label: 'Confirmation code', hint: 'Unique Airbnb confirmation code' });
    const cm = await call(app, 'POST', '/api/v1/imports/airbnb/commit', {
      as: gm,
      body: { csv: airbnbCsv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(cm.statusCode).toBe(200);
    expect(json(cm).data).toMatchObject({ total: 1, imported: 1, duplicates: 0, failed: 0 });
    const airbnbRow = (await query(`SELECT channel_code, external_ref, commission_minor FROM reservations WHERE external_ref = 'HMCSV12345'`)).rows[0];
    expect(airbnbRow).toMatchObject({ channel_code: 'airbnb', external_ref: 'HMCSV12345' });
    expect(Number(airbnbRow.commission_minor)).toBe(64800);
    expect(await countRows('audit_events', `action = 'import.airbnb'`)).toBe(1);

    const ezeeCsv = [
      'Reservation No.;Booked on;Status;Guest name;Guest e-mail;Check-in;Check-out;Room type;Rate plan;Adults;Children;Rooms;Total price;Currency;Commission',
      'EZCSV7788;2027-01-06 09:00:00;Reserved;Hicham Bennis;hicham.bennis@example.test;2027-07-01;2027-07-03;Bungalow-Garden View;Room Only;2;0;1;"MAD 2,900.00";MAD;"MAD 348.00"',
    ].join('\n');
    const ezPv = await call(app, 'POST', '/api/v1/imports/ezee/preview', { as: gm, body: { csv: ezeeCsv } });
    expect(ezPv.statusCode).toBe(200);
    expect(json(ezPv).data.validRows).toBe(1);
    const ezCm = await call(app, 'POST', '/api/v1/imports/ezee/commit', {
      as: gm,
      body: { csv: ezeeCsv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(ezCm.statusCode).toBe(200);
    expect(json(ezCm).data).toMatchObject({ total: 1, imported: 1, duplicates: 0, failed: 0 });
    const ezeeRow = (await query(`SELECT channel_code, external_ref FROM reservations WHERE external_ref = 'EZCSV7788'`)).rows[0];
    expect(ezeeRow).toMatchObject({ channel_code: 'yanolja_ezee', external_ref: 'EZCSV7788' });
    expect(await countRows('audit_events', `action = 'import.yanolja_ezee'`)).toBe(1);
  });
});

/* ───────────────────────── Optional Partner API mode ───────────────────────── */

interface FakeTokenServer {
  url: string;
  requests: { path: string; contentType: string; body: string }[];
  close: () => Promise<void>;
}

function startFakeTokenServer(): Promise<FakeTokenServer> {
  const requests: FakeTokenServer['requests'] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      requests.push({ path: req.url ?? '', contentType: String(req.headers['content-type'] ?? ''), body });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(payload));
      };
      if (req.url === '/booking-token') {
        let js: any = {};
        try {
          js = JSON.parse(body);
        } catch {
          /* ignore */
        }
        if (js.client_id === 'bc-client' && js.client_secret === 'bc-secret-good') return send(200, { token: 'fake-booking-jwt', expires_in: 3600 });
        return send(401, { error: 'invalid_client', error_description: 'Bad machine account credentials' });
      }
      if (req.url === '/agoda-token') {
        const form = new URLSearchParams(body);
        if (form.get('grant_type') === 'client_credentials' && form.get('client_id') === 'ag-client' && form.get('client_secret') === 'ag-secret-good') {
          return send(200, { access_token: 'fake-agoda-token', token_type: 'Bearer', expires_in: 3600 });
        }
        return send(400, { error: 'invalid_client', error_description: 'Invalid client_id or client_secret' });
      }
      return send(404, { error: 'not_found' });
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        requests,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

describe('optional Partner API mode (partner-gated, credentials from env only)', () => {
  it('exposes partner API metadata for every OTA channel and refuses enable/sync without partnership + credentials', async () => {
    for (const code of ['expedia', 'airbnb', 'agoda', 'accor', 'yanolja_ezee'] as const) await ensureOtaChannel(code);
    const res = await call(app, 'GET', '/api/v1/channels', { as: gm });
    expect(res.statusCode).toBe(200);
    const channels = json(res).data as any[];
    const ota = channels.filter((c) => c.ota);
    expect(ota.map((c) => c.code).sort()).toEqual(['airbnb', 'agoda', 'accor', 'booking_com', 'expedia', 'yanolja_ezee'].sort());
    for (const c of ota) {
      expect(c.ota.api.partnerOnly).toBe(true);
      expect(c.ota.api.enabled).toBe(false);
      expect(c.ota.api.credentialsConfigured).toBe(false);
      expect(c.ota.api.docsUrl).toMatch(/^https:\/\//);
      expect(c.ota.api.missingEnv.length).toBeGreaterThanOrEqual(2);
      expect(c.ota.exportPath).toBeTruthy();
    }
    const booking = ota.find((c) => c.code === 'booking_com');
    expect(booking.ota.api.missingEnv).toEqual(expect.arrayContaining(['BOOKING_COM_API_CLIENT_ID', 'BOOKING_COM_API_CLIENT_SECRET']));
    expect(booking.ota.api.network).toMatch(/Booking\.com Connectivity APIs/);
    // non-OTA channels have no ota block
    expect(channels.find((c) => c.code === 'website').ota).toBeNull();

    // sync without Partner API → 409 CONNECTOR_NOT_APPROVED (manual mode stays the default)
    const sync = await call(app, 'POST', '/api/v1/channels/booking_com/sync', { as: gm });
    expect(sync.statusCode).toBe(409);
    expect(json(sync).error.code).toBe('CONNECTOR_NOT_APPROVED');
    expect(json(sync).error.message).toMatch(/Partner API/);

    // enable without server credentials → 422 with the missing env var names
    const enable = await call(app, 'PUT', '/api/v1/channels/booking_com/api-partner', { as: gm, body: { enabled: true } });
    expect(enable.statusCode).toBe(422);
    expect(json(enable).error.code).toBe('PARTNER_CREDENTIALS_MISSING');
    expect(json(enable).error.details.missingEnv).toEqual(expect.arrayContaining(['BOOKING_COM_API_CLIENT_ID', 'BOOKING_COM_API_CLIENT_SECRET']));
    // channel is unchanged
    const chRow = (await query(`SELECT connector_type FROM channels WHERE code = 'booking_com'`)).rows[0];
    expect(chRow.connector_type).toBe('none');

    // Partner API does not exist for internal channels
    const internal = await call(app, 'PUT', '/api/v1/channels/website/api-partner', { as: gm, body: { enabled: true } });
    expect(internal.statusCode).toBe(400);
    expect(json(internal).error.code).toBe('NOT_AN_OTA_CHANNEL');
  });

  it('enables Booking.com Partner API with credentials, verifies the token exchange, records sync jobs/audit and can be disabled', async () => {
    const fake = await startFakeTokenServer();
    try {
      process.env.BOOKING_COM_API_CLIENT_ID = 'bc-client';
      process.env.BOOKING_COM_API_CLIENT_SECRET = 'bc-secret-good';
      process.env.BOOKING_COM_API_TOKEN_URL = `${fake.url}/booking-token`;

      const enable = await call(app, 'PUT', '/api/v1/channels/booking_com/api-partner', { as: gm, body: { enabled: true, partnerId: 'provider-1507' } });
      expect(enable.statusCode).toBe(200);
      const enabled = json(enable).data;
      expect(enabled).toMatchObject({ code: 'booking_com', connectorType: 'api', accountStatus: 'active', health: 'healthy' });
      expect(enabled.ota.api).toMatchObject({ enabled: true, partnerId: 'provider-1507', credentialsConfigured: true });
      expect(await countRows('audit_events', `action = 'channel.api_partner_enable'`)).toBe(1);

      const sync = await call(app, 'POST', '/api/v1/channels/booking_com/sync', { as: gm });
      expect(sync.statusCode).toBe(201);
      const job = json(sync).data;
      expect(job).toMatchObject({ channelCode: 'booking_com', operation: 'partner_api_verify', status: 'succeeded', lastError: null });
      expect(job.result).toMatchObject({ mode: 'partner_api', tokenObtained: true });
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0].path).toBe('/booking-token');
      expect(fake.requests[0].contentType).toContain('application/json');
      expect(JSON.parse(fake.requests[0].body)).toEqual({ client_id: 'bc-client', client_secret: 'bc-secret-good' });

      const acc = (await query(
        `SELECT ca.last_sync_at, ca.last_error, ca.settings FROM channel_accounts ca JOIN channels ch ON ch.id = ca.channel_id
          WHERE ca.property_id = $1 AND ch.code = 'booking_com'`,
        [FIXTURE.propertyId],
      )).rows[0];
      expect(acc.last_sync_at).not.toBeNull();
      expect(acc.last_error).toBeNull();
      expect(acc.settings.apiPartner).toMatchObject({ enabled: true, partnerId: 'provider-1507' });
      expect(acc.settings.apiPartner.lastCheck.ok).toBe(true);
      // the access token is never persisted
      expect(JSON.stringify(acc.settings)).not.toContain('fake-booking-jwt');

      // rejected credentials → failed job + lastCheck ok=false + last_error set
      process.env.BOOKING_COM_API_CLIENT_SECRET = 'bc-secret-wrong';
      const bad = await call(app, 'POST', '/api/v1/channels/booking_com/sync', { as: gm });
      expect(bad.statusCode).toBe(201);
      const badJob = json(bad).data;
      expect(badJob.status).toBe('failed');
      expect(badJob.lastError).toMatch(/Token exchange rejected by Booking\.com \(HTTP 401\)/);
      const afterBad = (await query(
        `SELECT ca.last_error, ca.settings FROM channel_accounts ca JOIN channels ch ON ch.id = ca.channel_id
          WHERE ca.property_id = $1 AND ch.code = 'booking_com'`,
        [FIXTURE.propertyId],
      )).rows[0];
      expect(afterBad.last_error).toMatch(/HTTP 401/);
      expect(afterBad.settings.apiPartner.lastCheck.ok).toBe(false);
      const channelsAfterBad = json(await call(app, 'GET', '/api/v1/channels', { as: gm })).data as any[];
      expect(channelsAfterBad.find((c) => c.code === 'booking_com').lastError).toMatch(/HTTP 401/);

      // disable → back to manual mode (partner API off, manual import untouched)
      const disable = await call(app, 'PUT', '/api/v1/channels/booking_com/api-partner', { as: gm, body: { enabled: false } });
      expect(disable.statusCode).toBe(200);
      const disabled = json(disable).data;
      expect(disabled).toMatchObject({ code: 'booking_com', connectorType: 'none', accountStatus: 'pending_approval', health: 'pending' });
      expect(disabled.lastError).toMatch(/Manual mode/i);
      expect(disabled.ota.api.enabled).toBe(false);
      expect(disabled.ota.api.credentialsConfigured).toBe(true);
      expect(await countRows('audit_events', `action = 'channel.api_partner_disable'`)).toBe(1);
      const syncOff = await call(app, 'POST', '/api/v1/channels/booking_com/sync', { as: gm });
      expect(syncOff.statusCode).toBe(409);
    } finally {
      await fake.close();
    }
  });

  it('uses the OAuth2 client-credentials form exchange for Agoda (documented token endpoint override)', async () => {
    await ensureOtaChannel('agoda');
    const fake = await startFakeTokenServer();
    try {
      process.env.AGODA_API_CLIENT_ID = 'ag-client';
      process.env.AGODA_API_CLIENT_SECRET = 'ag-secret-good';
      process.env.AGODA_API_TOKEN_URL = `${fake.url}/agoda-token`;

      const enable = await call(app, 'PUT', '/api/v1/channels/agoda/api-partner', { as: gm, body: { enabled: true } });
      expect(enable.statusCode).toBe(200);
      const sync = await call(app, 'POST', '/api/v1/channels/agoda/sync', { as: gm });
      expect(sync.statusCode).toBe(201);
      expect(json(sync).data).toMatchObject({ channelCode: 'agoda', operation: 'partner_api_verify', status: 'succeeded' });
      expect(json(sync).data.result).toMatchObject({ mode: 'partner_api', tokenObtained: true });
      expect(fake.requests).toHaveLength(1);
      expect(fake.requests[0].contentType).toContain('application/x-www-form-urlencoded');
      const form = new URLSearchParams(fake.requests[0].body);
      expect(form.get('grant_type')).toBe('client_credentials');
      expect(form.get('client_id')).toBe('ag-client');
      expect(form.get('client_secret')).toBe('ag-secret-good');
    } finally {
      await fake.close();
    }
  });
});
