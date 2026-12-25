import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { query } from '../src/db/pool.js';
import { env } from '../src/env.js';
import { flushEmailOutbox, runScheduledTick } from '../src/worker-lib.js';
import { runOpsMonitor } from '../src/lib/ops-monitor.js';
import { pollImapInbox } from '../src/lib/bookingcom-email-import.js';
import { PgRateLimitStore } from '../src/lib/rate-limit-store.js';
import { OTA_LABELS } from '../src/lib/bookingcom-import.js';
import { PROD_CHANNELS, PROD_LISTINGS } from '../src/db/bootstrap-data.js';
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

const EXPEDIA_CHANNEL_ID = '30000000-0000-4000-8000-000000000506';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function enDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

async function addExpediaChannel(): Promise<void> {
  await query(`INSERT INTO channels (id, code, name, kind, commission_percent, connector_type, active, sort_order) VALUES ($1, 'expedia', 'Expedia', 'ota', 15, 'none', true, 6)`, [EXPEDIA_CHANNEL_ID]);
  await query(`INSERT INTO channel_accounts (property_id, channel_id, status) VALUES ($1, $2, 'pending_approval')`, [FIXTURE.propertyId, EXPEDIA_CHANNEL_ID]);
}

function expediaEmail(opts: { messageId: string; bookingNumber: string; kind?: 'confirmation' | 'cancellation'; checkIn?: string; checkOut?: string }): string {
  if (opts.kind === 'cancellation') {
    return [
      'From: Expedia <noreply@expedia.com>',
      'To: reservations@lunjavillage.com',
      `Subject: Reservation cancelled - ${opts.bookingNumber}`,
      `Message-ID: <${opts.messageId}@expedia.com>`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'Hello,',
      '',
      `Itinerary number: ${opts.bookingNumber}`,
      'Guest name: Expedia Guest',
      'The guest cancelled this reservation.',
    ].join('\r\n');
  }
  const checkIn = opts.checkIn ?? enDate(dayOffset(50));
  const checkOut = opts.checkOut ?? enDate(dayOffset(53));
  return [
    'From: Expedia <noreply@expedia.com>',
    'To: reservations@lunjavillage.com',
    'Subject: New reservation - Lunja Village',
    `Message-ID: <${opts.messageId}@expedia.com>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    '',
    'Hello,',
    '',
    'You have a new reservation.',
    '',
    `Reservation ID: ${opts.bookingNumber}`,
    'Primary guest: Expedia Guest',
    `Check-in: ${checkIn}`,
    `Check-out: ${checkOut}`,
    'Room description: Bungalow-Garden View',
    'Rate plan: Room Only',
    'Rooms: 1',
    'Adults: 2',
    'Total price: MAD 3,900.00',
  ].join('\r\n');
}

/* ───────────────────────── fake SMTP server ───────────────────────── */

interface FakeSmtp {
  port: number;
  received: { from: string; to: string; data: string; auth: string }[];
  failData: boolean;
  close: () => Promise<void>;
}

function startFakeSmtp(): Promise<FakeSmtp> {
  const state: FakeSmtp = { port: 0, received: [], failData: false, close: async () => undefined };
  const server = net.createServer((socket) => {
    let buffer = '';
    let inData = false;
    let data = '';
    let current = { from: '', to: '', auth: '' };
    socket.write('220 fake-smtp.lunja.test ESMTP\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        const endIdx = buffer.indexOf('\r\n.\r\n');
        if (endIdx === -1) return;
        data += buffer.slice(0, endIdx);
        buffer = buffer.slice(endIdx + 5);
        inData = false;
        state.received.push({ ...current, data });
        socket.write(state.failData ? '451 4.3.0 temporary failure\r\n' : '250 2.0.0 queued as fake\r\n');
        return;
      }
      let idx: number;
      while ((idx = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) socket.write('250-fake-smtp.lunja.test\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10485760\r\n');
        else if (upper.startsWith('AUTH PLAIN')) {
          current.auth = line;
          socket.write('235 2.7.0 authentication successful\r\n');
        } else if (upper === 'AUTH LOGIN') socket.write('334 VXNlcm5hbWU6\r\n');
        else if (upper.startsWith('MAIL FROM:')) {
          current.from = line.slice(10).trim();
          socket.write('250 2.1.0 sender ok\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          current.to = line.slice(8).trim();
          socket.write('250 2.1.5 recipient ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          data = '';
          current = { ...current };
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 bye\r\n');
          socket.end();
        } else socket.write('502 command not implemented\r\n');
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      state.port = (server.address() as AddressInfo).port;
      state.close = () => new Promise<void>((r) => server.close(() => r()));
      resolve(state);
    });
  });
}

/* ───────────────────────── fake IMAP server ───────────────────────── */

interface FakeImap {
  port: number;
  messages: { uid: number; raw: string; seen: boolean; from: string }[];
  commands: string[];
  close: () => Promise<void>;
}

function startFakeImap(messages: { uid: number; raw: string; from: string }[]): Promise<FakeImap> {
  const state: FakeImap = { port: 0, messages: messages.map((m) => ({ ...m, seen: false })), commands: [], close: async () => undefined };
  const server = net.createServer((socket) => {
    let buffer = '';
    socket.write('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] fake-imap ready\r\n');
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        state.commands.push(line);
        const [tag, ...rest] = line.split(' ');
        const cmd = rest.join(' ');
        if (/^CAPABILITY/i.test(cmd)) {
          socket.write(`* CAPABILITY IMAP4rev1 AUTH=PLAIN\r\n${tag} OK capability done\r\n`);
        } else if (/^LOGIN /i.test(cmd)) {
          socket.write(`${tag} OK logged in\r\n`);
        } else if (/^SELECT /i.test(cmd)) {
          socket.write(`* ${state.messages.length} EXISTS\r\n${tag} OK [READ-WRITE] selected\r\n`);
        } else if (/^UID SEARCH UNSEEN FROM /i.test(cmd)) {
          const sender = /FROM "([^"]+)"/i.exec(cmd)?.[1]?.toLowerCase() ?? '';
          const hits = state.messages.filter((m) => !m.seen && m.from.toLowerCase().includes(sender)).map((m) => m.uid);
          socket.write(`* SEARCH${hits.length ? ` ${hits.join(' ')}` : ''}\r\n${tag} OK search done\r\n`);
        } else if (/^UID FETCH (\d+) \(BODY\.PEEK\[\]\)/i.test(cmd)) {
          const uid = Number(/^UID FETCH (\d+)/i.exec(cmd)![1]);
          const msg = state.messages.find((m) => m.uid === uid);
          if (!msg) {
            socket.write(`${tag} OK fetch done\r\n`);
            continue;
          }
          const bytes = Buffer.byteLength(msg.raw, 'utf8');
          socket.write(`* ${uid} FETCH (UID ${uid} BODY[] {${bytes}}\r\n`);
          socket.write(Buffer.from(msg.raw, 'utf8'));
          socket.write(`)\r\n${tag} OK fetch done\r\n`);
        } else if (/^UID STORE (\d+) \+FLAGS \(\\Seen\)/i.test(cmd)) {
          const uid = Number(/^UID STORE (\d+)/i.exec(cmd)![1]);
          const msg = state.messages.find((m) => m.uid === uid);
          if (msg) msg.seen = true;
          socket.write(`* ${uid} FETCH (FLAGS (\\Seen))\r\n${tag} OK store done\r\n`);
        } else if (/^LOGOUT/i.test(cmd)) {
          socket.write(`* BYE closing\r\n${tag} OK logout done\r\n`);
          socket.end();
        } else {
          socket.write(`${tag} BAD unknown command\r\n`);
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      state.port = (server.address() as AddressInfo).port;
      state.close = () => new Promise<void>((r) => server.close(() => r()));
      resolve(state);
    });
  });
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

/* ───────────────────────── outbound email (SMTP + outbox) ───────────────────────── */

describe('outbound email delivery (SMTP driver)', () => {
  it('sends queued emails through SMTP with AUTH PLAIN and a multipart text+HTML message', async () => {
    const smtp = await startFakeSmtp();
    try {
      const id = (
        await query(
          `INSERT INTO email_outbox (property_id, to_email, to_name, subject, body_text, body_html, kind)
           VALUES ($1, 'guest@example.test', 'Claire Martin', 'Your booking at Lunja Village — LJ-2027-000001', 'Hello Claire, your booking is confirmed.', '<p>Hello Claire, your <b>booking</b> is confirmed.</p>', 'transactional')
           RETURNING id`,
          [FIXTURE.propertyId],
        )
      ).rows[0].id as string;

      const sent = await flushEmailOutbox(getDb(), { smtpUrl: `smtp://mailer:s3cret@127.0.0.1:${smtp.port}` });
      expect(sent).toBe(1);
      expect(smtp.received).toHaveLength(1);
      const mail = smtp.received[0];
      expect(mail.from).toBe(`<${env.emailFrom}>`);
      expect(mail.to).toBe('<guest@example.test>');
      expect(mail.auth).toMatch(/^AUTH PLAIN /);
      expect(Buffer.from(mail.auth.split(' ')[2], 'base64').toString('utf8')).toBe('\u0000mailer\u0000s3cret');
      expect(mail.data).toContain('From: ');
      expect(mail.data).toContain('To: Claire Martin <guest@example.test>');
      expect(mail.data).toMatch(/Message-ID: <[0-9a-f-]+@/i);
      expect(mail.data).toContain('Content-Type: multipart/alternative; boundary=');
      const decoded = mail.data
        .split(/\r\n\r\n/)
        .map((chunk) => (/^[A-Za-z0-9+/=\r\n]+$/.test(chunk.trim()) && chunk.trim().length > 20 ? Buffer.from(chunk.replace(/\r\n/g, ''), 'base64').toString('utf8') : chunk))
        .join('\n');
      expect(decoded).toContain('Hello Claire, your booking is confirmed.');
      expect(decoded).toContain('<b>booking</b>');

      const row = (await query(`SELECT status, attempts, sent_at, last_error FROM email_outbox WHERE id = $1`, [id])).rows[0];
      expect(row.status).toBe('sent');
      expect(Number(row.attempts)).toBe(1);
      expect(row.sent_at).toBeTruthy();
      expect(row.last_error).toBeNull();
    } finally {
      await smtp.close();
    }
  });

  it('retries failed SMTP deliveries with backoff and marks them failed after max attempts', async () => {
    const smtp = await startFakeSmtp();
    try {
      smtp.failData = true;
      const id = (
        await query(`INSERT INTO email_outbox (property_id, to_email, subject, body_text) VALUES ($1, 'guest@example.test', 'Confirmation', 'Body') RETURNING id`, [FIXTURE.propertyId])
      ).rows[0].id as string;
      const url = `smtp://127.0.0.1:${smtp.port}`;

      expect(await flushEmailOutbox(getDb(), { smtpUrl: url, allowPlaintext: true })).toBe(0);
      let row = (await query(`SELECT status, attempts, last_error, next_attempt_at, sent_at FROM email_outbox WHERE id = $1`, [id])).rows[0];
      expect(row.status).toBe('queued');
      expect(Number(row.attempts)).toBe(1);
      expect(String(row.last_error)).toContain('451');
      expect(new Date(row.next_attempt_at).getTime()).toBeGreaterThan(Date.now() + 10_000);

      // not due yet → nothing attempted
      expect(await flushEmailOutbox(getDb(), { smtpUrl: url, allowPlaintext: true })).toBe(0);
      expect(smtp.received).toHaveLength(1);

      // make due and let the server fail until the attempts budget is spent
      for (let i = 2; i <= 5; i++) {
        await query(`UPDATE email_outbox SET next_attempt_at = now() - interval '1 second' WHERE id = $1`, [id]);
        await flushEmailOutbox(getDb(), { smtpUrl: url, allowPlaintext: true, maxAttempts: 5 });
      }
      row = (await query(`SELECT status, attempts, last_error FROM email_outbox WHERE id = $1`, [id])).rows[0];
      expect(row.status).toBe('failed');
      expect(Number(row.attempts)).toBe(5);
      expect(String(row.last_error)).toContain('451');

      // a permanent failure raises an ops alert (email_failed)
      await runOpsMonitor(getDb());
      expect(await countRows('notifications', `title LIKE 'Ops alert: outbound emails are failing%'`)).toBe(1);
      expect(await countRows('audit_events', `action = 'system.alert' AND entity_id = 'email_failed'`)).toBe(1);
    } finally {
      await smtp.close();
    }
  });

  it('keeps the local outbox driver working (RFC 5322 .eml files with HTML alternative)', async () => {
    const id = (
      await query(
        `INSERT INTO email_outbox (property_id, to_email, subject, body_text, body_html) VALUES ($1, 'guest@example.test', 'Confirmation', 'Plain body', '<p>HTML body</p>') RETURNING id`,
        [FIXTURE.propertyId],
      )
    ).rows[0].id as string;
    const sent = await flushEmailOutbox(getDb(), { smtpUrl: null });
    expect(sent).toBe(1);
    const eml = fs.readFileSync(path.join(env.storagePath, 'outbox', `${id}.eml`), 'utf8');
    expect(eml).toContain('Subject: Confirmation');
    expect(eml).toContain('Content-Type: multipart/alternative; boundary=');
    const row = (await query(`SELECT status FROM email_outbox WHERE id = $1`, [id])).rows[0];
    expect(row.status).toBe('sent');
  });
});

/* ───────────────────────── Expedia import parity ───────────────────────── */

describe('Expedia manual-mode import (CSV + email)', () => {
  it('imports an Expedia reservations CSV: preview, commit, channel & commission, idempotent duplicate, audit', async () => {
    await addExpediaChannel();
    const csv = [
      'Reservation ID;Booked on;Status;Guest name;Guest e-mail;Check-in;Check-out;Room description;Rate plan;Adults;Children;Rooms;Total price;Currency',
      `${'7310045528816'};${dayOffset(0)} 10:00:00;Booked;Claire Expedia;claire.expedia@example.test;${dayOffset(50)};${dayOffset(53)};Garden view bungalow;Room Only;2;1;1;"MAD 4.100,00";MAD`,
    ].join('\n');

    const pv = await call(app, 'POST', '/api/v1/imports/expedia/preview', { as: gm, body: { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId } });
    expect(pv.statusCode).toBe(200);
    const preview = json(pv).data;
    expect(preview.validRows).toBe(1);
    expect(preview.rows[0]).toMatchObject({ bookingNumber: '7310045528816', mappedStatus: 'confirmed', totalMinor: 410000 });
    expect(preview.rows[0].mappedUnitTypeId).toBe(FIXTURE.unitTypeId);

    const res = await call(app, 'POST', '/api/v1/imports/expedia/commit', {
      as: gm,
      body: { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId },
    });
    expect(res.statusCode).toBe(200);
    const out = json(res).data;
    expect(out).toMatchObject({ total: 1, imported: 1, duplicates: 0, failed: 0, overbooked: 0 });
    const row = (await query(`SELECT * FROM reservations WHERE external_ref = '7310045528816'`)).rows[0];
    expect(row.channel_code).toBe('expedia');
    expect(row.channel_id).toBe(EXPEDIA_CHANNEL_ID);
    expect(row.source).toBe('import');
    expect(row.unit_type_id).toBe(FIXTURE.unitTypeId);
    expect(Number(row.total_minor)).toBe(410000);
    expect(Number(row.commission_minor)).toBe(61500); // 15 % Expedia commission from the channel registry when the file has none
    expect(row.price_snapshot.imported).toMatchObject({ source: 'expedia_csv', channel: 'expedia', bookingNumber: '7310045528816' });
    expect(row.internal_notes).toContain('Imported from Expedia report');
    const guest = (await query(`SELECT first_name, last_name FROM guests WHERE id = $1`, [row.guest_id])).rows[0];
    expect(`${guest.first_name} ${guest.last_name}`).toBe('Claire Expedia');
    expect(await countRows('audit_events', `action = 'import.expedia'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'reservation.import' AND entity_id = $1`, [row.id])).toBe(1);
    expect(await countRows('notifications', `title LIKE 'Expedia import: 1 imported%'`)).toBe(1);

    // re-import is idempotent
    const again = json(await call(app, 'POST', '/api/v1/imports/expedia/commit', { as: gm, body: { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId } })).data;
    expect(again).toMatchObject({ imported: 0, duplicates: 1 });
    expect(await countRows('reservations', `channel_code = 'expedia'`)).toBe(1);

    // the Booking.com routes stay separate (nothing imported under booking_com)
    expect(await countRows('reservations', `channel_code = 'booking_com'`)).toBe(0);
  });

  it('tracks Expedia notification emails (confirmation + cancellation) separately from Booking.com', async () => {
    await addExpediaChannel();
    const raw = expediaEmail({ messageId: 'exp-confirm-1', bookingNumber: '71820394' });
    const preview = json(await call(app, 'POST', '/api/v1/imports/expedia/email/preview', { as: gm, body: { raw } })).data;
    expect(preview.parsed).toMatchObject({ channel: 'expedia', kind: 'confirmation', bookingNumber: '71820394', guestName: 'Expedia Guest', totalMinor: 390000 });
    expect(preview.ready).toBe(true);

    const out = json(await call(app, 'POST', '/api/v1/imports/expedia/email/commit', { as: gm, body: { raw } })).data;
    expect(out).toMatchObject({ ok: true, importStatus: 'imported', kind: 'confirmation', bookingNumber: '71820394' });
    const res = (await query(`SELECT id, channel_code, external_ref, status FROM reservations WHERE external_ref = '71820394'`)).rows[0];
    expect(res.channel_code).toBe('expedia');
    expect(res.status).toBe('confirmed');
    expect(await countRows('email_imports', `channel_code = 'expedia' AND source = 'api' AND status = 'processed'`)).toBe(1);

    // cancellation email (needs only the itinerary/reservation number)
    const cancel = expediaEmail({ messageId: 'exp-cancel-1', bookingNumber: '71820394', kind: 'cancellation' });
    const cancelled = json(await call(app, 'POST', '/api/v1/imports/expedia/email/commit', { as: gm, body: { raw: cancel } })).data;
    expect(cancelled).toMatchObject({ ok: true, kind: 'cancellation', importStatus: 'imported', reservationId: res.id });
    expect((await query(`SELECT status, cancel_reason FROM reservations WHERE id = $1`, [res.id])).rows[0]).toMatchObject({ status: 'cancelled' });
    expect((await query(`SELECT cancel_reason FROM reservations WHERE id = $1`, [res.id])).rows[0].cancel_reason).toContain('Expedia');
    expect(await countRows('reservations', `channel_code = 'booking_com'`)).toBe(0);

    // the channel-scoped email log only lists Expedia messages
    const expLog = json(await call(app, 'GET', '/api/v1/imports/expedia/emails', { as: gm })).data;
    expect(expLog).toHaveLength(2);
    expect(expLog.every((r: any) => r.channelCode === 'expedia')).toBe(true);
    const bcLog = json(await call(app, 'GET', '/api/v1/imports/bookingcom/emails', { as: gm })).data;
    expect(bcLog).toHaveLength(0);
  });
});

/* ───────────────────────── IMAP automated capture ───────────────────────── */

describe('IMAP automated email capture', () => {
  it('polls UNSEEN Booking.com and Expedia emails, imports them, and marks them as seen', async () => {
    await addExpediaChannel();
    const bookRaw = [
      'From: Booking.com <noreply@booking.com>',
      'Subject: New booking confirmed - Lunja Village',
      'Message-ID: <imap-bc-1@booking.com>',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      'You have a new booking at Lunja Village.',
      '',
      'Booking number: 4829000001',
      'Guest name: Imap Booker',
      `Check-in: ${enDate(dayOffset(60))}`,
      `Check-out: ${enDate(dayOffset(62))}`,
      'Room type: Bungalow-Garden View',
      'Rooms: 1', 'Adults: 2', 'Total price: MAD 2,700.00',
    ].join('\r\n');
    const expRaw = expediaEmail({ messageId: 'imap-exp-1', bookingNumber: '71829999', checkIn: enDate(dayOffset(64)), checkOut: enDate(dayOffset(66)) });
    const personal = 'From: Friend <friend@example.com>\r\nSubject: Lunch\r\nMessage-ID: <p1@example.com>\r\n\r\nSee you at noon.';

    const imap = await startFakeImap([
      { uid: 1, raw: bookRaw, from: 'noreply@booking.com' },
      { uid: 2, raw: expRaw, from: 'noreply@expedia.com' },
      { uid: 3, raw: personal, from: 'friend@example.com' },
    ]);
    try {
      const url = `imap://agent:secret@127.0.0.1:${imap.port}/INBOX`;
      const result = await pollImapInbox(getDb(), { url, limit: 10 });
      expect(result).toMatchObject({ fetched: 2, processed: 2, failed: 0, skipped: 0 });

      const bc = (await query(`SELECT channel_code, status, source, created_by FROM reservations WHERE external_ref = '4829000001'`)).rows[0];
      expect(bc).toMatchObject({ channel_code: 'booking_com', status: 'confirmed' });
      const ex = (await query(`SELECT channel_code, status FROM reservations WHERE external_ref = '71829999'`)).rows[0];
      expect(ex).toMatchObject({ channel_code: 'expedia', status: 'confirmed' });
      expect(await countRows('email_imports', `source = 'imap' AND status = 'processed'`)).toBe(2);
      expect(await countRows('audit_events', `action = 'reservation.import' AND actor_type = 'system'`)).toBe(2);
      // the personal email was never searched/fetched/marked (only booking.com / expedia senders are queried)
      expect(imap.messages.find((m) => m.uid === 3)!.seen).toBe(false);
      expect(imap.messages.find((m) => m.uid === 1)!.seen).toBe(true);
      expect(imap.messages.find((m) => m.uid === 2)!.seen).toBe(true);
      expect(imap.commands.some((c) => /^a\d+ LOGIN "agent" "secret"$/.test(c))).toBe(true);
      expect(imap.commands.some((c) => /UID FETCH 3 /.test(c))).toBe(false);

      // next poll: nothing unseen for those senders any more
      const second = await pollImapInbox(getDb(), { url, limit: 10 });
      expect(second).toEqual({ fetched: 0, processed: 0, failed: 0, skipped: 0 });

      // no mailbox configured → clean no-op
      expect(await pollImapInbox(getDb(), { url: '' })).toEqual({ fetched: 0, processed: 0, failed: 0, skipped: 0 });
    } finally {
      await imap.close();
    }
  });
});

/* ───────────────────────── monitoring, alerts, rate-limit store ───────────────────────── */

describe('ops monitoring, metrics, heartbeat and distributed rate limiting', () => {
  it('heartbeats on the scheduled tick and exposes Prometheus metrics + health checks', async () => {
    const pool = getDb();
    await runScheduledTick(pool, 'test-worker');
    const hb = (await query(`SELECT meta FROM worker_heartbeats WHERE name = 'worker'`)).rows[0];
    expect(hb.meta.workerId).toBe('test-worker');

    const health = await call(app, 'GET', '/healthz');
    expect(health.statusCode).toBe(200);
    const h = json(health);
    expect(h.checks.database).toBe('up');
    expect(h.checks.worker).toMatchObject({ stale: false });
    expect(h.checks.worker.lastSeenAt).toBeTruthy();

    // a failed job + failed webhook delivery + queued email show up as gauges
    await query(`INSERT INTO jobs (kind, payload, status, attempts, max_attempts, finished_at) VALUES ('test.fail', '{}'::jsonb, 'failed', 3, 3, now())`);
    await query(
      `INSERT INTO jobs (kind, payload, status, run_at) VALUES ('test.stuck', '{}'::jsonb, 'pending', now() - interval '1 hour') ON CONFLICT DO NOTHING`,
    );

    const metricsRes = await call(app, 'GET', '/metrics');
    expect(metricsRes.statusCode).toBe(200);
    expect(String(metricsRes.headers['content-type'])).toContain('text/plain');
    const text = metricsRes.body;
    expect(text).toContain('# TYPE http_requests_total counter');
    expect(text).toMatch(/http_requests_total\{method="GET",route="\/healthz",status="200"\} \d+/);
    expect(text).toContain('lunja_api_uptime_seconds');
    expect(text).toMatch(/lunja_jobs\{status="failed"\} 1/);
    expect(text).toMatch(/lunja_jobs\{status="pending"\} [1-9]/);
    expect(text).toContain('lunja_worker_heartbeat_age_seconds');
    expect(text).toContain('process_resident_memory_bytes');
  });

  it('raises de-duplicated alerts when jobs fail or the worker heartbeat is stale, emails ALERT_EMAIL when configured, and cleans expired rate-limit counters', async () => {
    const pool = getDb();
    // failed job + stale heartbeat + a webhook delivery in failed state
    await query(`INSERT INTO jobs (kind, payload, status, attempts, max_attempts, finished_at, last_error) VALUES ('test.fail', '{}'::jsonb, 'failed', 3, 3, now(), 'boom')`);
    await query(`INSERT INTO jobs (kind, payload, status, run_at) VALUES ('test.stuck', '{}'::jsonb, 'pending', now() - interval '1 hour')`);
    await query(`INSERT INTO worker_heartbeats (name, last_seen_at) VALUES ('worker', now() - interval '10 minutes')`);
    const ep = (
      await query(
        `INSERT INTO webhook_endpoints (property_id, name, url, secret, events, active) VALUES ($1, 'hook', 'http://127.0.0.1:9/hook', 'whsec_testsecret1234567890', ARRAY['reservation.created'], true) RETURNING id`,
        [FIXTURE.propertyId],
      )
    ).rows[0].id as string;
    const payload = { id: 'evt_x', type: 'reservation.created', data: {} };
    const body = JSON.stringify(payload);
    await query(
      `INSERT INTO webhook_deliveries (endpoint_id, property_id, event_id, event_type, payload, status, attempts, last_attempt_at, last_error)
       VALUES ($1, $2, gen_random_uuid(), 'reservation.created', $3::jsonb, 'failed', 6, now(), 'HTTP 500')`,
      [ep, FIXTURE.propertyId, body],
    );
    // expired rate-limit counter to be pruned
    await query(`INSERT INTO rate_limit_counters (key, count, expires_at) VALUES ('old-key', 5, now() - interval '2 hours')`);
    await query(`INSERT INTO rate_limit_counters (key, count, expires_at) VALUES ('live-key', 1, now() + interval '1 minute')`);

    const first = await runOpsMonitor(pool);
    expect(first.alerts).toBeGreaterThanOrEqual(4);
    expect(first.cleanedCounters).toBe(1);
    expect(await countRows('notifications', `title = 'Ops alert: background jobs are failing'`)).toBe(1);
    expect(await countRows('notifications', `title = 'Ops alert: background jobs are stuck'`)).toBe(1);
    expect(await countRows('notifications', `title = 'Ops alert: webhook deliveries are failing'`)).toBe(1);
    expect(await countRows('notifications', `title = 'Ops alert: worker heartbeat is stale'`)).toBe(1);
    expect(await countRows('audit_events', `action = 'system.alert'`)).toBeGreaterThanOrEqual(4);
    const alertNotifs = (await query(`SELECT audience_roles, severity FROM notifications WHERE title LIKE 'Ops alert:%' ORDER BY title`)).rows;
    expect(alertNotifs[0].audience_roles).toEqual(expect.arrayContaining(['general_manager', 'integration_admin']));

    // second run within 12 h: nothing new
    const second = await runOpsMonitor(pool);
    expect(second.alerts).toBe(0);

    // fresh heartbeat clears the worker check
    await query(`INSERT INTO worker_heartbeats (name, last_seen_at) VALUES ('worker', now()) ON CONFLICT (name) DO UPDATE SET last_seen_at = now()`);
    const third = await runOpsMonitor(pool);
    expect(third.checks.join(' ')).toContain('worker heartbeat ok');
  });

  it('PgRateLimitStore keeps fixed-window counters in PostgreSQL, namespaced per child store', async () => {
    const store = new PgRateLimitStore();
    const incr = (s: PgRateLimitStore, key: string) =>
      new Promise<{ current: number; ttl: number }>((resolve, reject) => s.incr(key, (err, res) => (err ? reject(err) : resolve(res!)), 60_000));
    expect((await incr(store, '203.0.113.7')).current).toBe(1);
    const second = await incr(store, '203.0.113.7');
    expect(second.current).toBe(2);
    expect(second.ttl).toBeGreaterThan(0);
    // a route-scoped child store has its own counter namespace (global vs per-route limits do not collide)
    const child = store.child();
    expect((await incr(child, '203.0.113.7')).current).toBe(1);
    expect((await incr(store, '203.0.113.7')).current).toBe(3);
    // the counter row exists in the table (shared across API instances)
    expect(await countRows('rate_limit_counters', `key = '203.0.113.7' AND count = 3`)).toBe(1);
    const childKey = (await query(`SELECT key FROM rate_limit_counters WHERE key LIKE '1:203.0.113.7'`)).rows[0];
    expect(childKey).toBeTruthy();
  });
});

/* ───────────────────────── production bootstrap: OTA parity ───────────────────────── */

describe('production bootstrap — every OTA channel configured the same way', () => {
  const OTA_CODES = ['booking_com', 'expedia', 'airbnb', 'agoda', 'accor', 'yanolja_ezee'] as const;

  it('ships 5 room-name mappings per OTA, manual-import channel settings for all six and no mock OTA channel', () => {
    for (const code of OTA_CODES) {
      expect(PROD_LISTINGS.filter((l) => l.channelCode === code)).toHaveLength(5);
    }
    expect(new Set(PROD_LISTINGS.map((l) => `${l.channelCode}:${l.unitTypeCode}`)).size).toBe(30);
    const codes = PROD_CHANNELS.map((c) => c.code);
    expect(codes).toEqual(expect.arrayContaining(['website', 'front_desk', 'phone', ...OTA_CODES]));
    expect(codes).not.toContain('mock_ota');
    for (const code of OTA_CODES) {
      const ch = PROD_CHANNELS.find((c) => c.code === code)!;
      expect(ch.kind).toBe('ota');
      expect(ch.accountStatus).toBe('pending_approval');
      expect(ch.lastError).toMatch(/Manual mode/i);
      expect(ch.lastError).toMatch(/Partner API is optional/i);
      expect(OTA_LABELS[code]).toBeTruthy();
    }
  });

  it('ships Booking.com and Expedia sample CSVs that preview and import cleanly (6 rows each, 0 failed)', async () => {
    await addExpediaChannel();
    const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../../samples', f), 'utf8');
    const samples = [
      { slug: 'bookingcom', channel: 'booking_com', file: 'bookingcom-reservations-sample.csv', cancelledRef: '4829173659' },
      { slug: 'expedia', channel: 'expedia', file: 'expedia-reservations-sample.csv', cancelledRef: '7310045528821' },
    ] as const;
    for (const s of samples) {
      const csv = read(s.file);
      const body = { csv, defaultUnitTypeId: FIXTURE.unitTypeId, defaultRatePlanId: FIXTURE.rateFlexId };
      const preview = json(await call(app, 'POST', `/api/v1/imports/${s.slug}/preview`, { as: gm, body })).data;
      expect(preview.totalRows).toBe(6);
      expect(preview.errorRows).toBe(0);
      expect(preview.validRows).toBe(6);
      expect(preview.rows.filter((r: any) => r.mappedStatus === 'cancelled')).toHaveLength(1);
      const numberField = preview.fields.find((f: any) => f.key === 'bookingNumber');
      expect(numberField.label).toBe(s.slug === 'expedia' ? 'Reservation ID' : 'Booking number');

      const first = json(await call(app, 'POST', `/api/v1/imports/${s.slug}/commit`, { as: gm, body })).data;
      expect(first).toMatchObject({ total: 6, imported: 6, duplicates: 0, failed: 0 });
      const rows = (await query(`SELECT status, external_ref FROM reservations WHERE channel_code = $1`, [s.channel])).rows;
      expect(rows).toHaveLength(6);
      expect(rows.find((r) => r.external_ref === s.cancelledRef)?.status).toBe('cancelled');
      expect(rows.filter((r) => r.status === 'confirmed')).toHaveLength(5);

      const again = json(await call(app, 'POST', `/api/v1/imports/${s.slug}/commit`, { as: gm, body })).data;
      expect(again).toMatchObject({ total: 6, imported: 0, duplicates: 6, failed: 0 });
    }
  });
});
