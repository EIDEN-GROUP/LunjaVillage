import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import type {
  BookingComEmailImportOutcome,
  BookingComEmailParsed,
  BookingComEmailPreview,
  BookingComImportPreview,
  EmailImportRecord,
  LocalizedText,
} from '@lunja/contracts';
import { getPool, tx, type Db } from '../db/pool.js';
import { env } from '../env.js';
import { writeAudit } from './audit.js';
import { lockInventory } from './availability.js';
import { buildCsvFromBookingEmail, parseBookingComEmail } from './bookingcom-email.js';
import { commitBookingComImport, OTA_LABELS, previewBookingComImport, type ImportActor, type OtaChannelCode } from './bookingcom-import.js';
import { OTA_CHANNELS, OTA_PROFILES } from './ota-channels.js';
import { AppError, Errors } from './errors.js';
import { notify } from './notify.js';
import { loc } from './pricing.js';
import { emitWebhookEvent, getReservationEventData } from './webhooks.js';
import { parseImapUrl, withImapSession } from './imap.js';

/**
 * Booking.com email tracking — turns Booking.com notification emails (new booking confirmations, modifications
 * and cancellations) into PMS reservations, without a live OTA API.
 *
 * - Confirmation / modification emails reuse the CSV importer (same idempotency by booking number, overbooking
 *   tolerance + alert, folio, audit, webhooks). A modification email for an already imported booking is reported
 *   as a duplicate (date/guest changes from a modification email are not auto-applied; use the CSV report for those).
 * - Cancellation emails cancel the matching local reservation directly (dates are not needed in a cancellation email):
 *   inventory is released and reservation.cancelled is emitted.
 * - Emails are deduplicated by Message-ID (`email_imports`), and bookings by Booking.com booking number.
 * - Sources: dashboard/API (`api`), the watched inbox folder (`inbox`, worker job `email.inbox.process`) and the
 *   token-protected automation endpoint (`automation`, e.g. an n8n Gmail trigger).
 */

export type EmailImportSource = 'api' | 'inbox' | 'automation' | 'imap';

interface ResolvedDefaults {
  unitTypeId: string;
  ratePlanId: string;
  unitTypeName: LocalizedText;
  ratePlanName: LocalizedText;
}

interface ExistingBooking {
  id: string;
  reference: string;
  status: string;
  unit_type_id: string;
  channel_id: string | null;
}

function toJson(parsed: BookingComEmailParsed): string {
  return JSON.stringify({ ...parsed, raw: undefined });
}

function mapRecord(r: Record<string, unknown>): EmailImportRecord {
  return {
    id: r.id as string,
    channelCode: ((r.channel_code as string | null) ?? 'booking_com') as OtaChannelCode,
    messageId: (r.message_id as string | null) ?? null,
    source: r.source as EmailImportRecord['source'],
    fromEmail: (r.from_email as string | null) ?? null,
    subject: (r.subject as string | null) ?? null,
    kind: r.kind as EmailImportRecord['kind'],
    bookingNumber: (r.booking_number as string | null) ?? null,
    status: r.status as EmailImportRecord['status'],
    importStatus: (r.import_status as EmailImportRecord['importStatus']) ?? null,
    reservationId: (r.reservation_id as string | null) ?? null,
    reference: (r.reference as string | null) ?? null,
    message: (r.message as string | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    createdByName: (r.created_by_name as string | null) ?? null,
  };
}

async function resolveDefaults(db: Db, propertyId: string, unitTypeId?: string | null, ratePlanId?: string | null): Promise<ResolvedDefaults> {
  let ut: Record<string, unknown> | undefined;
  if (unitTypeId) {
    ut = (await db.query(`SELECT id, name_fr, name_en, name_ar FROM unit_types WHERE id = $1 AND property_id = $2 AND active`, [unitTypeId, propertyId])).rows[0];
  }
  if (!ut) {
    ut = (await db.query(`SELECT id, name_fr, name_en, name_ar FROM unit_types WHERE property_id = $1 AND active ORDER BY sort_order, code LIMIT 1`, [propertyId])).rows[0];
  }
  if (!ut) throw Errors.conflict('NO_UNIT_TYPE', 'No active unit category exists. Configure inventory first.');

  let rp: Record<string, unknown> | undefined;
  if (ratePlanId) {
    rp = (await db.query(`SELECT id, name_fr, name_en, name_ar FROM rate_plans WHERE id = $1 AND property_id = $2 AND active`, [ratePlanId, propertyId])).rows[0];
  }
  if (!rp) {
    rp = (await db.query(`SELECT id, name_fr, name_en, name_ar FROM rate_plans WHERE property_id = $1 AND active ORDER BY (code = 'flex') DESC, sort_order, code LIMIT 1`, [propertyId])).rows[0];
  }
  if (!rp) throw Errors.conflict('NO_RATE_PLAN', 'No active rate plan exists. Configure rates first.');
  return {
    unitTypeId: ut.id as string,
    ratePlanId: rp.id as string,
    unitTypeName: loc(ut.name_fr as string, ut.name_en as string, ut.name_ar as string),
    ratePlanName: loc(rp.name_fr as string, rp.name_en as string, rp.name_ar as string),
  };
}

async function findExistingBooking(db: Db, propertyId: string, channelCode: OtaChannelCode, bookingNumber: string, lock = false): Promise<ExistingBooking | null> {
  const res = await db.query(
    `SELECT r.id, r.reference, r.status, r.unit_type_id, r.channel_id
       FROM reservations r
       JOIN channels c ON c.id = r.channel_id AND c.code = $3
      WHERE r.property_id = $1 AND r.external_ref = $2
      ${lock ? 'FOR UPDATE OF r' : ''}
      LIMIT 1`,
    [propertyId, bookingNumber, channelCode],
  );
  return (res.rows[0] as ExistingBooking | undefined) ?? null;
}

async function findProcessedMessage(db: Db, propertyId: string, messageId: string): Promise<EmailImportRecord | null> {
  const res = await db.query(
    `SELECT e.*, u.full_name AS created_by_name FROM email_imports e LEFT JOIN users u ON u.id = e.created_by
      WHERE e.property_id = $1 AND e.message_id = $2 LIMIT 1`,
    [propertyId, messageId],
  );
  return res.rows[0] ? mapRecord(res.rows[0]) : null;
}

function outcomeFromRecord(record: EmailImportRecord, parsed: BookingComEmailParsed): BookingComEmailImportOutcome {
  return {
    ok: record.status !== 'failed',
    alreadyProcessed: true,
    status: record.status === 'failed' ? 'failed' : 'duplicate',
    importStatus: record.importStatus,
    kind: parsed.kind,
    bookingNumber: parsed.bookingNumber,
    reservationId: record.reservationId,
    reference: record.reference,
    overbooked: false,
    message: 'This email was already handled earlier.',
    parsed,
  };
}

function parseOrThrow(raw: string): BookingComEmailParsed {
  const parsed = parseBookingComEmail(raw);
  if (!parsed.recognized || !parsed.bookingNumber || parsed.issues.length > 0) {
    throw new AppError('EMAIL_NOT_RECOGNIZED', parsed.issues[0] ?? 'This email cannot be imported automatically.', 422, {
      issues: parsed.issues,
      parsed,
    });
  }
  return parsed;
}

/* ───────────────────────── Preview (no writes) ───────────────────────── */

export async function previewBookingComEmail(
  pool: Db,
  propertyId: string,
  input: { raw: string; defaultUnitTypeId?: string | null; defaultRatePlanId?: string | null },
): Promise<BookingComEmailPreview> {
  const parsed = parseBookingComEmail(input.raw);
  const existing = parsed.bookingNumber ? await findExistingBooking(pool, propertyId, parsed.channel, parsed.bookingNumber) : null;
  const processed = parsed.messageId ? await findProcessedMessage(pool, propertyId, parsed.messageId) : null;
  const defaults = await resolveDefaults(pool, propertyId, input.defaultUnitTypeId, input.defaultRatePlanId);

  let mappedUnitTypeName: LocalizedText | null = defaults.unitTypeName;
  let mappedRatePlanName: LocalizedText | null = defaults.ratePlanName;
  let preview: BookingComImportPreview | null = null;
  const issues = [...parsed.issues];
  const warnings: string[] = [];

  if (parsed.kind !== 'cancellation' && parsed.bookingNumber && parsed.checkIn && parsed.checkOut && parsed.checkOut > parsed.checkIn) {
    const { csv, mapping } = buildCsvFromBookingEmail(parsed);
    preview = await previewBookingComImport(pool, propertyId, {
      csv,
      mapping,
      defaultUnitTypeId: input.defaultUnitTypeId ?? defaults.unitTypeId,
      defaultRatePlanId: input.defaultRatePlanId ?? defaults.ratePlanId,
      channelCode: parsed.channel,
    });
    const row = preview.rows[0];
    if (row) {
      mappedUnitTypeName = row.mappedUnitTypeName;
      mappedRatePlanName = row.mappedRatePlanName;
      for (const issue of row.issues) if (!issues.includes(issue)) issues.push(issue);
      for (const warning of row.warnings) if (!warnings.includes(warning)) warnings.push(warning);
    }
  }

  const cancellationActionable = parsed.kind === 'cancellation' && existing !== null && ['pending', 'confirmed', 'checked_in'].includes(existing.status);
  const confirmationActionable = parsed.kind !== 'cancellation' && issues.length === 0 && !existing;
  const alreadyHandled = Boolean(processed) || (parsed.kind === 'cancellation' && existing != null && !cancellationActionable);

  let message: string | null = null;
  if (processed) message = `This email was already handled earlier (${processed.status}).`;
  else if (parsed.kind === 'cancellation' && existing) {
    message = cancellationActionable
      ? `This will cancel reservation ${existing.reference} (${existing.status}) and release its inventory.`
      : `Reservation ${existing.reference} is already ${existing.status}; nothing to cancel.`;
  } else if (parsed.kind === 'cancellation' && !existing) {
    message = `No local reservation matches ${OTA_LABELS[parsed.channel]} booking number ${parsed.bookingNumber}.`;
  } else if (existing && parsed.kind !== 'cancellation') {
    message = `Already imported as ${existing.reference} (${existing.status}).`;
  }

  return {
    parsed,
    kind: parsed.kind,
    mappedUnitTypeName,
    mappedRatePlanName,
    duplicate: Boolean(existing),
    existing: existing ? { id: existing.id, reference: existing.reference, status: existing.status } : null,
    ready: !alreadyHandled && (cancellationActionable || confirmationActionable),
    issues: parsed.kind === 'cancellation' ? parsed.issues : issues,
    warnings: parsed.kind === 'cancellation' ? [] : warnings,
    alreadyProcessed: Boolean(processed),
    message,
  };
}

/* ───────────────────────── Commit ───────────────────────── */

async function cancelFromEmail(
  pool: Db,
  propertyId: string,
  actor: ImportActor,
  parsed: BookingComEmailParsed,
  emailImportId: string,
): Promise<BookingComEmailImportOutcome> {
  const actorType = actor.id ? 'user' : 'system';
  return tx(async (c) => {
    const existing = await findExistingBooking(c, propertyId, parsed.channel, parsed.bookingNumber, true);
    if (!existing) {
      const message = `No reservation matches ${OTA_LABELS[parsed.channel]} booking number ${parsed.bookingNumber}. Import the original confirmation or the CSV report first.`;
      await c.query(`UPDATE email_imports SET status = 'failed', import_status = 'error', message = $2 WHERE id = $1`, [emailImportId, message]);
      return {
        ok: false,
        alreadyProcessed: false,
        status: 'failed' as const,
        importStatus: 'error' as const,
        kind: parsed.kind,
        bookingNumber: parsed.bookingNumber,
        reservationId: null,
        reference: null,
        overbooked: false,
        message,
        parsed,
      };
    }
    if (['cancelled', 'no_show', 'checked_out'].includes(existing.status)) {
      const message = `Reservation ${existing.reference} is already ${existing.status}; nothing to cancel.`;
      await c.query(`UPDATE email_imports SET status = 'duplicate', import_status = 'duplicate', reservation_id = $2, reference = $3, message = $4 WHERE id = $1`, [
        emailImportId,
        existing.id,
        existing.reference,
        message,
      ]);
      return {
        ok: true,
        alreadyProcessed: false,
        status: 'duplicate' as const,
        importStatus: 'duplicate' as const,
        kind: parsed.kind,
        bookingNumber: parsed.bookingNumber,
        reservationId: existing.id,
        reference: existing.reference,
        overbooked: false,
        message,
        parsed,
      };
    }

    await lockInventory(c, existing.unit_type_id);
    await c.query(
      `UPDATE reservations SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2, updated_at = now() WHERE id = $1`,
      [existing.id, `Cancelled at ${OTA_LABELS[parsed.channel]} (email notification)`],
    );
    await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [existing.id]);
    await c.query(
      `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type, metadata)
       VALUES ($1, $2, $3, 'cancelled', $7, $4, $5, $6::jsonb)`,
      [existing.id, propertyId, existing.status, actor.id, actorType, JSON.stringify({ bookingNumber: parsed.bookingNumber, import: `${parsed.channel}_email`, messageId: parsed.messageId }), `Cancelled at ${OTA_LABELS[parsed.channel]} (email notification)`],
    );
    const message = `Reservation ${existing.reference} cancelled (${existing.status} → cancelled); inventory released.`;
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType,
      action: 'reservation.import_status_sync',
      entityType: 'reservation',
      entityId: existing.id,
      summary: `${OTA_LABELS[parsed.channel]} ${parsed.bookingNumber}: ${existing.status} → cancelled (email notification)`,
      diff: { before: { status: existing.status }, after: { status: 'cancelled', source: `${parsed.channel}_email` } },
    });
    const eventData = await getReservationEventData(c, propertyId, existing.id, { actor: actor.email, source: `${parsed.channel}_email`, bookingNumber: parsed.bookingNumber });
    if (eventData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.cancelled', data: eventData });
    await notify(c, {
      propertyId,
      roles: ['front_desk', 'reservations_manager', 'general_manager'],
      kind: 'booking',
      severity: 'info',
      title: `${OTA_LABELS[parsed.channel]} cancellation — ${parsed.bookingNumber}`,
      body: `Reservation ${existing.reference} was cancelled at ${OTA_LABELS[parsed.channel]} (email notification). Inventory released.`,
      link: `/reservations/${existing.id}`,
    });
    await c.query(
      `UPDATE email_imports SET status = 'processed', import_status = 'imported', reservation_id = $2, reference = $3, message = $4 WHERE id = $1`,
      [emailImportId, existing.id, existing.reference, message],
    );
    return {
      ok: true,
      alreadyProcessed: false,
      status: 'processed' as const,
      importStatus: 'imported' as const,
      kind: parsed.kind,
      bookingNumber: parsed.bookingNumber,
      reservationId: existing.id,
      reference: existing.reference,
      overbooked: false,
      message,
      parsed,
    };
  });
}

export async function importBookingComEmail(
  pool: Db,
  propertyId: string,
  actor: ImportActor,
  input: { raw: string; defaultUnitTypeId?: string | null; defaultRatePlanId?: string | null; source: EmailImportSource },
): Promise<BookingComEmailImportOutcome> {
  const parsed = parseOrThrow(input.raw);

  const existingRecord = await findProcessedMessage(pool, propertyId, parsed.messageId);
  if (existingRecord) return outcomeFromRecord(existingRecord, parsed);

  const inserted = await pool.query(
    `INSERT INTO email_imports (property_id, channel_code, message_id, source, from_email, subject, kind, booking_number, status, message, parsed, created_by)
     VALUES ($1, $10, $2, $3, $4, $5, $6, $7, 'failed', 'Processing', $8::jsonb, $9)
     ON CONFLICT (property_id, message_id) WHERE message_id IS NOT NULL DO NOTHING
     RETURNING id`,
    [propertyId, parsed.messageId, input.source, parsed.from.slice(0, 300) || null, parsed.subject.slice(0, 500) || null, parsed.kind, parsed.bookingNumber, toJson(parsed), actor.id, parsed.channel],
  );
  if (!inserted.rows[0]) {
    const raced = await findProcessedMessage(pool, propertyId, parsed.messageId);
    if (raced) return outcomeFromRecord(raced, parsed);
    throw Errors.conflict('EMAIL_DUPLICATE', 'This email is already being processed.');
  }
  const emailImportId = inserted.rows[0].id as string;

  try {
    if (parsed.kind === 'cancellation') {
      return await cancelFromEmail(pool, propertyId, actor, parsed, emailImportId);
    }

    const defaults = await resolveDefaults(pool, propertyId, input.defaultUnitTypeId, input.defaultRatePlanId);
    const { csv, mapping } = buildCsvFromBookingEmail(parsed);
    const result = await commitBookingComImport(pool, propertyId, actor, {
      csv,
      mapping,
      defaultUnitTypeId: defaults.unitTypeId,
      defaultRatePlanId: defaults.ratePlanId,
      source: 'email',
      channelCode: parsed.channel,
    });
    const row = result.results[0];
    const status: BookingComEmailImportOutcome['status'] = row?.status === 'imported' ? 'processed' : row?.status === 'duplicate' ? 'duplicate' : 'failed';
    const importStatus: BookingComEmailImportOutcome['importStatus'] = row?.status ?? 'error';
    const message =
      row?.message ??
      (row?.status === 'imported'
        ? row.overbooked
          ? 'Imported and flagged as overbooking risk (no availability).'
          : `Imported as ${row.reference}.`
        : row?.status === 'duplicate'
          ? `Already imported${row.reference ? ` as ${row.reference}` : ''}.`
          : 'The email could not be imported.');
    await pool.query(
      `UPDATE email_imports SET status = $2, import_status = $3, reservation_id = $4, reference = $5, message = $6 WHERE id = $1`,
      [emailImportId, status, importStatus, row?.reservationId ?? null, row?.reference ?? null, message],
    );
    return {
      ok: status !== 'failed',
      alreadyProcessed: false,
      status,
      importStatus,
      kind: parsed.kind,
      bookingNumber: parsed.bookingNumber,
      reservationId: row?.reservationId ?? null,
      reference: row?.reference ?? null,
      overbooked: Boolean(row?.overbooked),
      message,
      parsed,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Email import failed';
    await pool.query(`UPDATE email_imports SET status = 'failed', import_status = 'error', message = $2 WHERE id = $1`, [emailImportId, message.slice(0, 1000)]).catch(() => undefined);
    return {
      ok: false,
      alreadyProcessed: false,
      status: 'failed',
      importStatus: 'error',
      kind: parsed.kind,
      bookingNumber: parsed.bookingNumber,
      reservationId: null,
      reference: null,
      overbooked: false,
      message,
      parsed,
    };
  }
}

/* ───────────────────────── List & inbox folder processing ───────────────────────── */

export async function listEmailImports(pool: Db, propertyId: string, limit = 25, channelCode?: OtaChannelCode | null): Promise<EmailImportRecord[]> {
  const lim = Math.min(Math.max(limit, 1), 100);
  const params: unknown[] = [propertyId];
  let where = 'e.property_id = $1';
  if (channelCode) {
    params.push(channelCode);
    where += ` AND e.channel_code = $2`;
  }
  const res = await pool.query(
    `SELECT e.*, u.full_name AS created_by_name FROM email_imports e LEFT JOIN users u ON u.id = e.created_by
      WHERE ${where} ORDER BY e.created_at DESC, e.id DESC LIMIT ${lim}`,
    params,
  );
  return res.rows.map(mapRecord);
}

export interface InboxProcessResult {
  processed: number;
  failed: number;
  ignored: number;
}

/**
 * Worker job `email.inbox.process`: read `.eml` / `.txt` files dropped into `data/inbox` (the operator or an email
 * rule / n8n can place Booking.com notification emails there), import Booking.com notifications, and move each
 * file to `inbox/processed`, `inbox/failed` or `inbox/ignored` with a `.result.json` sidecar.
 */
export async function processEmailInbox(pool: Pool, dirOverride?: string): Promise<InboxProcessResult> {
  const dir = dirOverride ?? path.join(env.storagePath, 'inbox');
  const processedDir = path.join(dir, 'processed');
  const failedDir = path.join(dir, 'failed');
  const ignoredDir = path.join(dir, 'ignored');
  for (const d of [dir, processedDir, failedDir, ignoredDir]) fs.mkdirSync(d, { recursive: true });
  const result: InboxProcessResult = { processed: 0, failed: 0, ignored: 0 };

  const files = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(eml|txt)$/i.test(e.name))
    .map((e) => e.name)
    .sort()
    .slice(0, 20);
  if (files.length === 0) return result;

  const prop = (await pool.query(`SELECT id FROM properties WHERE status = 'active' ORDER BY created_at LIMIT 1`)).rows[0];
  if (!prop) return result;
  const propertyId = prop.id as string;

  const moveWithSidecar = (file: string, destDir: string, sidecar: Record<string, unknown>) => {
    const base = path.basename(file, path.extname(file));
    const stamp = `${Date.now()}`;
    fs.renameSync(path.join(dir, file), path.join(destDir, `${base}.${stamp}${path.extname(file)}`));
    fs.writeFileSync(path.join(destDir, `${base}.${stamp}.result.json`), JSON.stringify({ file, at: new Date().toISOString(), ...sidecar }, null, 2));
  };

  for (const file of files) {
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(dir, file), 'utf8');
    } catch {
      continue;
    }
    const quick = parseBookingComEmail(raw);
    if (!quick.recognized) {
      moveWithSidecar(file, ignoredDir, { status: 'ignored', reason: 'Not an OTA reservation notification email', subject: quick.subject });
      result.ignored += 1;
      continue;
    }
    try {
      const outcome = await importBookingComEmail(pool, propertyId, { id: null, email: 'system@lunja.local' }, { raw, source: 'inbox' });
      const sidecar = {
        status: outcome.status,
        importStatus: outcome.importStatus,
        kind: outcome.kind,
        bookingNumber: outcome.bookingNumber,
        reference: outcome.reference,
        reservationId: outcome.reservationId,
        overbooked: outcome.overbooked,
        message: outcome.message,
        alreadyProcessed: outcome.alreadyProcessed,
      };
      if (outcome.ok) {
        moveWithSidecar(file, processedDir, sidecar);
        result.processed += 1;
      } else {
        moveWithSidecar(file, failedDir, sidecar);
        result.failed += 1;
      }
    } catch (err) {
      moveWithSidecar(file, failedDir, { status: 'failed', message: err instanceof Error ? err.message : String(err) });
      result.failed += 1;
    }
  }
  if (result.processed || result.failed || result.ignored) {
    console.log(`[worker] email inbox: ${result.processed} processed, ${result.failed} failed, ${result.ignored} ignored`);
  }
  return result;
}

/* ───────────────────────── Convenience for routes (worker singleton pool) ───────────────────────── */

export async function importBookingComEmailWithPool(propertyId: string, actor: ImportActor, input: { raw: string; defaultUnitTypeId?: string | null; defaultRatePlanId?: string | null; source: EmailImportSource }): Promise<BookingComEmailImportOutcome> {
  return importBookingComEmail(getPool(), propertyId, actor, input);
}

export interface ImapPollResult {
  fetched: number;
  processed: number;
  failed: number;
  skipped: number;
}

/**
 * Automated mailbox capture (worker job `email.imap.poll`): opens the configured IMAP mailbox (IMAP_URL) and looks
 * for UNSEEN messages from every OTA in the registry (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee),
 * imports every OTA notification (confirmation / modification / cancellation) with the system actor, marks handled
 * messages as seen and leaves transient failures unseen so the next poll retries them. Nothing else in the mailbox
 * is read or modified.
 */
export async function pollImapInbox(pool: Pool, opts: { url?: string; mailbox?: string; limit?: number } = {}): Promise<ImapPollResult> {
  const rawUrl = (opts.url ?? env.imapUrl ?? '').trim();
  const result: ImapPollResult = { fetched: 0, processed: 0, failed: 0, skipped: 0 };
  if (!rawUrl) return result;
  const cfg = parseImapUrl(rawUrl, opts.mailbox ?? env.imapMailbox);
  const limit = Math.min(Math.max(opts.limit ?? env.imapMaxPerPoll, 1), 100);
  const prop = (await pool.query(`SELECT id FROM properties WHERE status = 'active' ORDER BY created_at LIMIT 1`)).rows[0];
  if (!prop) return result;
  const propertyId = prop.id as string;

  await withImapSession(cfg, async (session) => {
    const uids = new Set<number>();
    const senders = new Set<string>();
    for (const code of OTA_CHANNELS) {
      for (const domain of OTA_PROFILES[code].senderDomains) senders.add(domain);
    }
    senders.add('expedia');
    for (const sender of senders) {
      try {
        for (const uid of await session.searchUnseenFrom(sender)) uids.add(uid);
      } catch (err) {
        console.error(`[worker] imap search "${sender}" failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    const list = [...uids].sort((a, b) => a - b).slice(-limit);
    for (const uid of list) {
      let raw: string | null = null;
      try {
        raw = await session.fetchRaw(uid);
      } catch (err) {
        result.failed += 1;
        console.error(`[worker] imap fetch ${uid} failed: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      if (!raw) continue;
      result.fetched += 1;
      const parsed = parseBookingComEmail(raw);
      if (!parsed.recognized) {
        await session.markSeen(uid).catch(() => undefined);
        result.skipped += 1;
        continue;
      }
      try {
        const outcome = await importBookingComEmail(pool, propertyId, { id: null, email: 'imap@lunja.local' }, { raw, source: 'imap' });
        // Handled outcomes (imported, duplicate, already processed, logged failure) are marked seen; transient
        // errors thrown by the importer leave the message unseen for the next poll.
        await session.markSeen(uid).catch(() => undefined);
        if (outcome.ok) result.processed += 1;
        else result.failed += 1;
      } catch (err) {
        if (err instanceof AppError && err.code === 'EMAIL_NOT_RECOGNIZED') {
          await session.markSeen(uid).catch(() => undefined);
          result.skipped += 1;
        } else {
          result.failed += 1;
          console.error(`[worker] imap import ${uid} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    await session.logout().catch(() => undefined);
  });
  if (result.fetched || result.failed || result.skipped) {
    console.log(`[worker] imap inbox: ${result.processed} processed, ${result.failed} failed, ${result.skipped} skipped`);
  }
  return result;
}
