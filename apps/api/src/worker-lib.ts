import fs from 'node:fs';
import path from 'node:path';
import type { Pool } from 'pg';
import { env } from './env.js';
import { lockInventory } from './lib/availability.js';
import { writeAudit } from './lib/audit.js';
import { recalcReservationPayments } from './lib/folio.js';
import { enqueueJob, notify } from './lib/notify.js';
import { checkWebhookTarget, deriveWebhookToken, emitWebhookEvent, getReservationEventData, signWebhookPayload, WEBHOOK_DELIVERY_JOB } from './lib/webhooks.js';
import { addDays, todayInTz } from './lib/time.js';
import { runAllocationMonitor } from './lib/allocations.js';
import { pollImapInbox, processEmailInbox } from './lib/bookingcom-email-import.js';
import { runOpsMonitor } from './lib/ops-monitor.js';
import { buildMimeMessage, parseSmtpUrl, sendSmtpMessage, type MailMessage } from './lib/smtp.js';

export interface WorkerJob {
  id: number;
  kind: string;
  payload: Record<string, unknown>;
  attempts: number;
  max_attempts: number;
}

export const WEBHOOK_PRUNE_JOB = 'webhook.prune';
export const ALLOCATION_MONITOR_JOB = 'allocation.monitor';
export const EMAIL_INBOX_JOB = 'email.inbox.process';
export const EMAIL_IMAP_JOB = 'email.imap.poll';
export const OPS_MONITOR_JOB = 'ops.monitor';
const RECURRING_JOBS = ['hold.expire', 'reservation.expire_pending', 'housekeeping.plan', 'channel.sync', WEBHOOK_DELIVERY_JOB, WEBHOOK_PRUNE_JOB, ALLOCATION_MONITOR_JOB, EMAIL_INBOX_JOB, OPS_MONITOR_JOB] as const;

/** Atomically claim the next due job (FOR UPDATE SKIP LOCKED) — safe with several worker processes. */
export async function claimNextJob(pool: Pool, workerId: string): Promise<WorkerJob | null> {
  const res = await pool.query(
    `UPDATE jobs
        SET status = 'running', locked_at = now(), locked_by = $1, attempts = attempts + 1
      WHERE id = (
        SELECT id FROM jobs
         WHERE status = 'pending' AND run_at <= now()
         ORDER BY run_at, id
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING id, kind, payload, attempts, max_attempts`,
    [workerId],
  );
  const row = res.rows[0];
  if (!row) return null;
  return { id: Number(row.id), kind: row.kind, payload: row.payload ?? {}, attempts: Number(row.attempts), max_attempts: Number(row.max_attempts) };
}

/** Record that this worker process is alive (used by /healthz, /metrics and the ops monitor alerts). */
export async function recordHeartbeat(pool: Pool, workerId = 'worker'): Promise<void> {
  await pool.query(
    `INSERT INTO worker_heartbeats (name, last_seen_at, meta) VALUES ('worker', now(), $1::jsonb)
     ON CONFLICT (name) DO UPDATE SET last_seen_at = now(), meta = EXCLUDED.meta`,
    [JSON.stringify({ workerId, pid: process.pid })],
  );
}

/** Enqueue the recurring maintenance jobs (dedupe keys prevent duplicates while one is pending/running). */
export async function runScheduledTick(pool: Pool, workerId = 'worker'): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const hour = new Date().toISOString().slice(0, 13);
  for (const kind of RECURRING_JOBS) {
    // Pruning runs at most once per UTC day, the pace monitor at most once per hour; the other recurring jobs are
    // throttled by their pending/running dedupe key.
    const dedupeKey =
      kind === WEBHOOK_PRUNE_JOB
        ? `${WEBHOOK_PRUNE_JOB}:${day}`
        : kind === ALLOCATION_MONITOR_JOB || kind === OPS_MONITOR_JOB
          ? `${kind}:${hour}`
          : kind;
    await enqueueJob(pool, kind, {}, { dedupeKey });
  }
  // IMAP polling only when a mailbox is configured; at most once per IMAP_POLL_SECONDS (time-bucketed dedupe key).
  if (env.imapUrl) {
    const bucket = Math.floor(Date.now() / (Math.max(10, env.imapPollSeconds) * 1000));
    await enqueueJob(pool, EMAIL_IMAP_JOB, {}, { dedupeKey: `${EMAIL_IMAP_JOB}:${bucket}` });
  }
  await recordHeartbeat(pool, workerId);
}

/** Process up to `limit` due jobs. Returns how many were attempted. */
export async function runWorkerOnce(pool: Pool, workerId = 'worker', limit = 10): Promise<{ processed: number }> {
  let processed = 0;
  for (let i = 0; i < limit; i++) {
    const job = await claimNextJob(pool, workerId);
    if (!job) break;
    processed += 1;
    try {
      await handleJob(pool, job);
      await pool.query(`UPDATE jobs SET status = 'done', finished_at = now(), last_error = NULL WHERE id = $1`, [job.id]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (job.attempts >= job.max_attempts) {
        await pool.query(`UPDATE jobs SET status = 'failed', finished_at = now(), last_error = $2 WHERE id = $1`, [job.id, message.slice(0, 1000)]);
        console.error(`[worker] job #${job.id} ${job.kind} failed permanently: ${message}`);
      } else {
        const delaySeconds = job.attempts * job.attempts * 5;
        await pool.query(
          `UPDATE jobs SET status = 'pending', run_at = now() + make_interval(secs => $2), last_error = $3, locked_at = NULL, locked_by = NULL WHERE id = $1`,
          [job.id, delaySeconds, message.slice(0, 1000)],
        );
        console.warn(`[worker] job #${job.id} ${job.kind} failed (attempt ${job.attempts}/${job.max_attempts}), retry in ${delaySeconds}s: ${message}`);
      }
    }
  }
  return { processed };
}

/** Dispatch a claimed job to its handler. */
export async function handleJob(pool: Pool, job: Pick<WorkerJob, 'kind' | 'payload'>): Promise<void> {
  switch (job.kind) {
    case 'hold.expire':
      await expireHolds(pool);
      return;
    case 'reservation.expire_pending':
      await expirePendingReservations(pool);
      return;
    case 'email.send':
      await flushEmailOutbox(pool);
      return;
    case 'housekeeping.plan':
      await planHousekeeping(pool);
      return;
    case 'channel.sync':
      await syncMockChannels(pool);
      return;
    case WEBHOOK_DELIVERY_JOB:
      await deliverWebhooks(pool);
      return;
    case WEBHOOK_PRUNE_JOB:
      await pruneWebhookDeliveries(pool);
      return;
    case ALLOCATION_MONITOR_JOB:
      await runAllocationMonitor(pool);
      return;
    case EMAIL_INBOX_JOB:
      await processEmailInbox(pool);
      return;
    case EMAIL_IMAP_JOB:
      await pollImapInbox(pool);
      return;
    case OPS_MONITOR_JOB:
      await runOpsMonitor(pool);
      return;
    default:
      // Forward-compatible: unknown job kinds are acknowledged and logged.
      console.log(`[worker] unknown job kind "${job.kind}" acknowledged`);
      return;
  }
}

/** Mark timed-out active holds as expired. Availability already ignores them by expires_at. */
export async function expireHolds(pool: Pool): Promise<number> {
  const res = await pool.query(
    `UPDATE inventory_holds SET status = 'expired'
      WHERE status = 'active' AND expires_at <= now()
      RETURNING id`,
  );
  if (res.rowCount) console.log(`[worker] expired ${res.rowCount} hold(s)`);
  return res.rowCount ?? 0;
}

/** Cancel pending bank-transfer reservations whose payment window elapsed; releases inventory and refunds any payment. */
export async function expirePendingReservations(pool: Pool): Promise<number> {
  const due = await pool.query(
    `SELECT r.id, r.property_id, r.unit_type_id, r.reference, r.paid_minor
       FROM reservations r
       JOIN property_settings s ON s.property_id = r.property_id
      WHERE r.status = 'pending'
        AND r.created_at < now() - make_interval(hours => s.pending_booking_ttl_hours)
      ORDER BY r.created_at
      LIMIT 50`,
  );
  let expired = 0;
  for (const row of due.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cur = await client.query(`SELECT id, status, reference, property_id, unit_type_id, total_minor FROM reservations WHERE id = $1 FOR UPDATE`, [row.id]);
      const reservation = cur.rows[0];
      if (!reservation || reservation.status !== 'pending') {
        await client.query('ROLLBACK');
        continue;
      }
      await lockInventory(client, reservation.unit_type_id);
      await client.query(
        `UPDATE reservations
            SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Payment window expired', updated_at = now()
          WHERE id = $1`,
        [reservation.id],
      );
      await client.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [reservation.id]);
      await client.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_type, metadata)
         VALUES ($1, $2, 'pending', 'cancelled', 'Payment window expired', 'system', '{}'::jsonb)`,
        [reservation.id, reservation.property_id],
      );

      // Refund any completed net payment automatically.
      const payRes = await client.query(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE 0 END), 0)::int AS gross,
                COALESCE(SUM(CASE WHEN direction = 'refund' THEN amount_minor ELSE 0 END), 0)::int AS refunds
           FROM payments WHERE reservation_id = $1 AND status = 'completed'`,
        [reservation.id],
      );
      const netPaid = Number(payRes.rows[0].gross) - Number(payRes.rows[0].refunds);
      if (netPaid > 0) {
        const lastMethod = await client.query(
          `SELECT method FROM payments WHERE reservation_id = $1 AND direction = 'payment' AND status = 'completed' ORDER BY received_at DESC LIMIT 1`,
          [reservation.id],
        );
        await client.query(
          `INSERT INTO payments (property_id, reservation_id, direction, method, amount_minor, currency, status, reference, notes, received_at)
           VALUES ($1, $2, 'refund', $3, $4, (SELECT currency FROM reservations WHERE id = $2), 'completed', $5, 'Automatic refund — payment window expired', now())`,
          [reservation.property_id, reservation.id, lastMethod.rows[0]?.method ?? 'bank_transfer', netPaid, `RF-EXP-${String(reservation.reference).slice(-6)}`],
        );
        await recalcReservationPayments(client, reservation.id);
      }

      await writeAudit(client, {
        propertyId: reservation.property_id,
        actorType: 'system',
        actorEmail: 'system@lunja.local',
        action: 'reservation.expire',
        entityType: 'reservation',
        entityId: reservation.id,
        summary: `Pending booking ${reservation.reference} expired after the payment window`,
      });
      await notify(client, {
        propertyId: reservation.property_id,
        roles: ['front_desk', 'reservations_manager', 'general_manager'],
        kind: 'booking',
        severity: 'warning',
        title: `Pending booking expired — ${reservation.reference}`,
        body: 'The bank-transfer payment window elapsed and the inventory was released.',
        link: `/reservations/${reservation.id}`,
      });
      const expiredEvent = await getReservationEventData(client, reservation.property_id, reservation.id, { reason: 'Payment window expired', actor: 'system' });
      if (expiredEvent) await emitWebhookEvent(client, { propertyId: reservation.property_id, eventType: 'reservation.cancelled', data: expiredEvent });
      await client.query('COMMIT');
      expired += 1;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
  if (expired) console.log(`[worker] expired ${expired} pending reservation(s)`);
  return expired;
}

/** Write queued transactional emails to data/outbox/<id>.eml and mark them sent. */
/**
 * Deliver queued transactional emails.
 * - `EMAIL_DRIVER=smtp` (+ SMTP_URL): sends through the SMTP relay (smtps:// for implicit TLS, smtp:// with STARTTLS,
 *   AUTH PLAIN/LOGIN). Failures retry with backoff (attempts² × 30 s, max 5 attempts) then stay `failed` with last_error.
 * - `EMAIL_DRIVER=outbox` (default local): writes RFC 5322 `.eml` files to data/outbox/<id>.eml.
 * The `smtpUrl` option lets tests point the worker at a local test SMTP server without touching the environment.
 */
export async function flushEmailOutbox(pool: Pool, opts: { smtpUrl?: string | null; maxAttempts?: number; allowPlaintext?: boolean } = {}): Promise<number> {
  const outboxDir = path.join(env.storagePath, 'outbox');
  fs.mkdirSync(outboxDir, { recursive: true });
  const maxAttempts = opts.maxAttempts ?? 5;
  const res = await pool.query(
    `SELECT id, to_email, to_name, subject, body_text, body_html, attempts
       FROM email_outbox
      WHERE status = 'queued' AND next_attempt_at <= now()
      ORDER BY created_at
      LIMIT 20`,
  );
  if (res.rows.length === 0) return 0;
  const useSmtp = env.emailDriver.toLowerCase() === 'smtp' || Boolean(opts.smtpUrl);
  const smtpUrl = opts.smtpUrl !== undefined ? opts.smtpUrl : env.smtpUrl;
  let sent = 0;
  let failed = 0;
  for (const row of res.rows) {
    const msg: MailMessage = {
      from: env.emailFrom,
      to: String(row.to_email),
      toName: (row.to_name as string | null) ?? null,
      subject: String(row.subject),
      text: (row.body_text as string | null) ?? '',
      html: (row.body_html as string | null) ?? null,
      messageId: String(row.id),
      replyTo: /@/.test(env.emailFrom) ? env.emailFrom : null,
    };
    try {
      if (useSmtp) {
        if (!smtpUrl) throw new Error('EMAIL_DRIVER=smtp but SMTP_URL is not configured');
        const cfg = parseSmtpUrl(smtpUrl);
        cfg.allowPlaintext = cfg.allowPlaintext || opts.allowPlaintext === true || env.smtpAllowPlaintext;
        await sendSmtpMessage(cfg, msg);
      } else {
        fs.writeFileSync(path.join(outboxDir, `${row.id}.eml`), `${buildMimeMessage(msg)}\r\n`, 'utf8');
      }
      await pool.query(`UPDATE email_outbox SET status = 'sent', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1`, [row.id]);
      sent += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const attempts = Number(row.attempts) + 1;
      const exhausted = attempts >= maxAttempts;
      const backoffSeconds = Math.min(3600, attempts * attempts * 30);
      await pool.query(
        `UPDATE email_outbox
            SET attempts = $2, last_error = $3, status = $4,
                next_attempt_at = CASE WHEN $4 = 'failed' THEN next_attempt_at ELSE now() + make_interval(secs => $5) END
          WHERE id = $1`,
        [row.id, attempts, message.slice(0, 500), exhausted ? 'failed' : 'queued', backoffSeconds],
      );
      failed += 1;
      console.error(`[worker] email ${row.id} ${exhausted ? 'failed permanently' : `retry in ${backoffSeconds}s`}: ${message.slice(0, 200)}`);
    }
  }
  if (sent || failed) console.log(`[worker] email outbox (${useSmtp ? 'smtp' : 'outbox'}): ${sent} sent${failed ? `, ${failed} failed` : ''}`);
  return sent;
}

/** Create departure-clean tasks for tomorrow's departures that do not have one yet. */
export async function planHousekeeping(pool: Pool): Promise<number> {
  const props = await pool.query(`SELECT id, timezone FROM properties WHERE status = 'active'`);
  let created = 0;
  for (const p of props.rows) {
    const tomorrow = addDays(todayInTz(p.timezone), 1);
    const due = await pool.query(
      `SELECT r.id AS reservation_id, r.unit_id, r.reference
         FROM reservations r
        WHERE r.property_id = $1
          AND r.status IN ('confirmed', 'checked_in')
          AND r.check_out = $2::date
          AND r.unit_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM housekeeping_tasks t
             WHERE t.unit_id = r.unit_id AND t.task_type = 'departure_clean'
               AND t.due_date = $2::date AND t.status IN ('pending', 'in_progress')
          )
        ORDER BY r.unit_id`,
      [p.id, tomorrow],
    );
    const seenUnits = new Set<string>();
    for (const d of due.rows) {
      if (seenUnits.has(d.unit_id)) continue;
      seenUnits.add(d.unit_id);
      await pool.query(
        `INSERT INTO housekeeping_tasks (property_id, unit_id, task_type, status, priority, due_date, reservation_id, notes)
         VALUES ($1, $2, 'departure_clean', 'pending', 'normal', $3::date, $4, $5)`,
        [p.id, d.unit_id, tomorrow, d.reservation_id, `Auto-planned for departure ${d.reference}`],
      );
      created += 1;
    }
    if (created > 0) {
      await notify(pool, {
        propertyId: p.id,
        roles: ['housekeeping_supervisor', 'general_manager'],
        kind: 'housekeeping',
        severity: 'info',
        title: `${created} departure clean${created > 1 ? 's' : ''} planned for tomorrow`,
        body: `Tasks for ${tomorrow} are ready to be assigned.`,
        link: '/housekeeping',
      });
    }
  }
  if (created) console.log(`[worker] planned ${created} departure clean task(s)`);
  return created;
}

/** Mock channels only: record a simulated heartbeat / sync and update last_sync_at. Never contacts any external system. */
export async function syncMockChannels(pool: Pool): Promise<number> {
  const accounts = await pool.query(
    `SELECT a.id, a.property_id, a.channel_id, c.code
       FROM channel_accounts a JOIN channels c ON c.id = a.channel_id
      WHERE a.status = 'mock' AND c.connector_type = 'mock' AND c.active`,
  );
  let synced = 0;
  for (const a of accounts.rows) {
    await pool.query(
      `INSERT INTO sync_jobs (property_id, channel_id, direction, operation, status, payload, result, attempts, started_at, finished_at)
       VALUES ($1, $2, 'inbound', 'scheduled_sync', 'succeeded', '{"mode":"mock"}'::jsonb, '{"pulled":0,"mode":"mock"}'::jsonb, 1, now(), now())`,
      [a.property_id, a.channel_id],
    );
    await pool.query(`UPDATE channel_accounts SET last_sync_at = now(), last_error = NULL, updated_at = now() WHERE id = $1`, [a.id]);
    synced += 1;
  }
  if (synced) console.log(`[worker] mock sync heartbeat for ${synced} channel account(s)`);
  return synced;
}


/**
 * Deliver due outbound webhooks (n8n automation).
 *
 * Each delivery is claimed atomically (FOR UPDATE SKIP LOCKED) so several workers can run safely, then POSTed
 * with `X-Lunja-Signature: sha256=<HMAC(secret, timestamp.body)>`, `X-Lunja-Token`, `X-Lunja-Event`,
 * `X-Lunja-Event-Id` and `X-Lunja-Delivery`. Non-2xx responses and network errors are retried with backoff
 * (attempts² × 15 s, capped at 1 h); after max_attempts the delivery is marked failed and integration admins
 * are notified. Redirects are not followed (no SSRF through redirects).
 */
export async function deliverWebhooks(pool: Pool): Promise<{ delivered: number; failed: number }> {
  let delivered = 0;
  let failed = 0;
  let permanent = 0;

  for (let batch = 0; batch < 10; batch++) {
    const claim = await pool.query(
      `UPDATE webhook_deliveries d
          SET attempts = d.attempts + 1, last_attempt_at = now(), next_attempt_at = now() + interval '10 minutes'
        WHERE d.id IN (
          SELECT d2.id
            FROM webhook_deliveries d2
            JOIN webhook_endpoints e ON e.id = d2.endpoint_id AND e.active
           WHERE d2.status = 'pending' AND d2.next_attempt_at <= now()
           ORDER BY d2.next_attempt_at, d2.id
           FOR UPDATE OF d2 SKIP LOCKED
           LIMIT 20
        )
        RETURNING d.id, d.endpoint_id, d.property_id, d.event_id, d.event_type, d.payload, d.attempts, d.max_attempts,
                  (SELECT url FROM webhook_endpoints e WHERE e.id = d.endpoint_id) AS url,
                  (SELECT secret FROM webhook_endpoints e WHERE e.id = d.endpoint_id) AS secret`,
    );
    if (claim.rows.length === 0) break;

    for (const row of claim.rows) {
      const body = JSON.stringify(row.payload);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const secret = row.secret as string;
      const signature = signWebhookPayload(secret, timestamp, body);
      const started = Date.now();
      let httpStatus: number | null = null;
      let error: string | null = null;
      let ok = false;
      let blocked = false;
      // Re-validate the target at delivery time (the hostname may have been changed or now resolve to a blocked address).
      const target = await checkWebhookTarget(row.url as string, { allowPrivate: env.webhookAllowPrivateNetworks });
      if (!target.ok) {
        blocked = true;
        error = `Blocked webhook target: ${target.reason}`;
      } else {
        try {
          const res = await fetch(row.url as string, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Lunja-Webhooks/1.0',
              'X-Lunja-Event': row.event_type as string,
              'X-Lunja-Event-Id': `evt_${row.event_id as string}`,
              'X-Lunja-Delivery': row.id as string,
              'X-Lunja-Timestamp': timestamp,
              'X-Lunja-Signature': `sha256=${signature}`,
              // Derived verification token — never the raw signing secret (see deriveWebhookToken).
              'X-Lunja-Token': deriveWebhookToken(secret),
            },
            body,
            redirect: 'manual',
            signal: AbortSignal.timeout(env.webhookTimeoutMs),
          });
          httpStatus = res.status;
          if (res.ok) {
            ok = true;
          } else {
            error = `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
          }
          // Do not buffer receiver responses (a large/hostile body must not exhaust worker memory).
          if (res.body) await res.body.cancel().catch(() => undefined);
        } catch (err) {
          const e = err as { name?: string; message?: string; cause?: { code?: string } };
          error =
            e.name === 'TimeoutError' || e.name === 'AbortError'
              ? `Timed out after ${env.webhookTimeoutMs} ms`
              : `Network error: ${e.cause?.code ?? e.message ?? 'unknown'}`;
        }
      }
      const durationMs = Date.now() - started;

      if (ok) {
        await pool.query(
          `UPDATE webhook_deliveries SET status = 'succeeded', delivered_at = now(), http_status = $2, last_error = NULL, duration_ms = $3 WHERE id = $1`,
          [row.id, httpStatus, durationMs],
        );
        await pool.query(`UPDATE webhook_endpoints SET last_success_at = now(), last_error = NULL WHERE id = $1`, [row.endpoint_id]);
        delivered += 1;
        continue;
      }

      const exhausted = blocked || Number(row.attempts) >= Number(row.max_attempts);
      const backoffSeconds = Math.min(3600, Number(row.attempts) * Number(row.attempts) * 15);
      await pool.query(
        `UPDATE webhook_deliveries
            SET status = $2,
                next_attempt_at = CASE WHEN $2 = 'failed' THEN next_attempt_at ELSE now() + make_interval(secs => $3) END,
                http_status = $4, last_error = $5, duration_ms = $6
          WHERE id = $1`,
        [row.id, exhausted ? 'failed' : 'pending', backoffSeconds, httpStatus, (error ?? 'unknown error').slice(0, 500), durationMs],
      );
      await pool.query(`UPDATE webhook_endpoints SET last_failure_at = now(), last_error = $2 WHERE id = $1`, [row.endpoint_id, (error ?? 'unknown error').slice(0, 300)]);
      failed += 1;
      if (!exhausted) {
        // Schedule the next attempt precisely (a delayed job per retry; the recurring tick is only a safety net).
        await enqueueJob(pool, WEBHOOK_DELIVERY_JOB, {}, { dedupeKey: `webhook.deliver:retry:${row.id}:${Number(row.attempts) + 1}`, runAt: new Date(Date.now() + (backoffSeconds + 1) * 1000) });
      }
      if (exhausted) {
        permanent += 1;
        await notify(pool, {
          propertyId: row.property_id,
          roles: ['integration_admin', 'general_manager'],
          kind: 'channel',
          severity: 'warning',
          title: `Webhook delivery failed — ${row.event_type}`,
          body: `Gave up after ${row.attempts} attempts: ${error ?? 'unknown error'}`,
          link: '/distribution?tab=webhooks',
        });
        await writeAudit(pool, {
          propertyId: row.property_id,
          actorType: 'system',
          actorEmail: 'system@lunja.local',
          action: 'webhook.delivery_failed',
          entityType: 'webhook_delivery',
          entityId: row.id,
          summary: `Webhook ${row.event_type} permanently failed after ${row.attempts} attempts: ${error ?? 'unknown error'}`,
        });
      }
    }
    if (claim.rows.length < 20) break;
  }

  if (delivered || failed) console.log(`[worker] webhooks: ${delivered} delivered, ${failed} failed (${permanent} permanently)`);
  return { delivered, failed };
}

/**
 * Retention: delete succeeded/failed webhook deliveries older than WEBHOOK_RETENTION_DAYS (default 90, 0 disables).
 * Pending deliveries are never pruned. Runs at most once per UTC day via the `webhook.prune` recurring job.
 */
export async function pruneWebhookDeliveries(pool: Pool): Promise<number> {
  const days = env.webhookRetentionDays;
  if (!Number.isFinite(days) || days <= 0) return 0;
  const res = await pool.query(
    `DELETE FROM webhook_deliveries
      WHERE id IN (
        SELECT id FROM webhook_deliveries
         WHERE status IN ('succeeded', 'failed') AND created_at < now() - make_interval(days => $1)
         ORDER BY created_at
         LIMIT 5000
      )`,
    [days],
  );
  if (res.rowCount) console.log(`[worker] pruned ${res.rowCount} webhook deliveries older than ${days} days`);
  return res.rowCount ?? 0;
}
