import type { Pool } from 'pg';
import { env } from '../env.js';
import { writeAudit } from './audit.js';
import { enqueueEmail, notify } from './notify.js';

/**
 * Operational health monitor (worker job `ops.monitor`, at most once per hour).
 *
 * Checks the things that usually break silently in a self-hosted deployment and raises an in-app notification
 * (General Manager + integration admin), an audit row and — when ALERT_EMAIL is set and mail is configured — an
 * alert email. Every alert is de-duplicated per title for 12 hours. Also prunes expired rate-limit counters.
 * It never changes business data.
 */

export interface OpsAlert {
  title: string;
  severity: 'warning' | 'critical';
  body: string;
  key: string;
}

export interface OpsMonitorResult {
  alerts: number;
  cleanedCounters: number;
  checks: string[];
}

export async function runOpsMonitor(pool: Pool): Promise<OpsMonitorResult> {
  const property = (await pool.query(`SELECT id, name FROM properties WHERE status = 'active' ORDER BY created_at LIMIT 1`)).rows[0];
  if (!property) return { alerts: 0, cleanedCounters: 0, checks: [] };
  const propertyId = property.id as string;
  const alerts: OpsAlert[] = [];
  const checks: string[] = [];

  // 1) Background jobs: failed in the last hour, or stuck pending for more than 15 minutes.
  const jobs = (
    await pool.query(
      `SELECT count(*) FILTER (WHERE status = 'failed' AND finished_at > now() - interval '1 hour')::int AS failed_recent,
              count(*) FILTER (WHERE status = 'pending' AND run_at < now() - interval '15 minutes')::int AS stuck_pending,
              count(*) FILTER (WHERE status = 'failed')::int AS failed_total
         FROM jobs`,
    )
  ).rows[0];
  checks.push(`jobs failed_recent=${jobs.failed_recent} stuck_pending=${jobs.stuck_pending}`);
  if (Number(jobs.failed_recent) > 0) {
    alerts.push({
      key: 'jobs_failed',
      title: 'Ops alert: background jobs are failing',
      severity: 'warning',
      body: `${jobs.failed_recent} background job(s) failed in the last hour (${jobs.failed_total} failed in total). Check the worker log and the jobs table; failed webhook/email deliveries are described separately.`,
    });
  }
  if (Number(jobs.stuck_pending) > 0) {
    alerts.push({
      key: 'jobs_stuck',
      title: 'Ops alert: background jobs are stuck',
      severity: 'warning',
      body: `${jobs.stuck_pending} job(s) have been waiting for more than 15 minutes. Is the worker process running? Check the worker heartbeat on /healthz.`,
    });
  }

  // 2) Webhook deliveries that permanently failed in the last hour.
  const wh = (
    await pool.query(`SELECT count(*)::int AS n FROM webhook_deliveries WHERE status = 'failed' AND last_attempt_at > now() - interval '1 hour'`)
  ).rows[0];
  checks.push(`webhooks failed_recent=${wh.n}`);
  if (Number(wh.n) > 0) {
    alerts.push({
      key: 'webhooks_failed',
      title: 'Ops alert: webhook deliveries are failing',
      severity: 'warning',
      body: `${wh.n} webhook delivery/deliveries permanently failed in the last hour. Open Distribution → Webhooks to inspect the endpoint and retry the deliveries.`,
    });
  }

  // 3) Outbound emails permanently failed in the last hour.
  const mail = (
    await pool.query(`SELECT count(*)::int AS n FROM email_outbox WHERE status = 'failed' AND created_at > now() - interval '1 hour'`)
  ).rows[0];
  checks.push(`email failed_recent=${mail.n}`);
  if (Number(mail.n) > 0) {
    alerts.push({
      key: 'email_failed',
      title: 'Ops alert: outbound emails are failing',
      severity: 'critical',
      body: `${mail.n} outbound email(s) permanently failed in the last hour. Guests may not have received their confirmation or cancellation email. Check EMAIL_DRIVER / SMTP_URL and the email_outbox.last_error column.`,
    });
  }

  // 4) Worker heartbeat freshness (the worker writes worker_heartbeats on every scheduled tick).
  const hb = (await pool.query(`SELECT last_seen_at, EXTRACT(EPOCH FROM (now() - last_seen_at))::int AS age_seconds FROM worker_heartbeats WHERE name = 'worker'`)).rows[0];
  if (!hb) {
    checks.push('worker heartbeat missing');
    alerts.push({
      key: 'worker_missing',
      title: 'Ops alert: worker heartbeat missing',
      severity: 'warning',
      body: 'No worker heartbeat has been recorded. Background jobs (holds, emails, webhooks, inbox, allocation monitor) are not running. Start the worker process (`pnpm --filter @lunja/api start:worker` or `pnpm dev`).',
    });
  } else if (Number(hb.age_seconds) > 180) {
    checks.push(`worker heartbeat stale age=${hb.age_seconds}s`);
    alerts.push({
      key: 'worker_stale',
      title: 'Ops alert: worker heartbeat is stale',
      severity: 'critical',
      body: `The worker has not reported for ${Math.round(Number(hb.age_seconds) / 60)} minute(s). Background jobs (emails, webhooks, inbox capture, allocation monitor) are paused. Check the worker process.`,
    });
  } else {
    checks.push(`worker heartbeat ok age=${hb.age_seconds}s`);
  }

  // Housekeeping: drop expired rate-limit counters (keep 1 h for clock skew).
  const cleaned = await pool.query(`DELETE FROM rate_limit_counters WHERE expires_at < now() - interval '1 hour'`);
  const cleanedCounters = cleaned.rowCount ?? 0;

  let raised = 0;
  for (const a of alerts) {
    const existing = await pool.query(
      `SELECT 1 FROM notifications WHERE property_id = $1 AND title = $2 AND created_at > now() - interval '12 hours' LIMIT 1`,
      [propertyId, a.title],
    );
    if (existing.rows[0]) continue;
    await notify(pool, {
      propertyId,
      roles: ['general_manager', 'integration_admin'],
      kind: 'system',
      severity: a.severity,
      title: a.title,
      body: a.body,
      link: '/settings?tab=audit',
    });
    await writeAudit(pool, {
      propertyId,
      actorType: 'system',
      actorEmail: 'system@lunja.local',
      action: 'system.alert',
      entityType: 'system',
      entityId: a.key,
      summary: a.title,
      diff: { body: a.body, severity: a.severity },
    });
    if (env.alertEmail) {
      await enqueueEmail(pool, {
        propertyId,
        to: env.alertEmail,
        subject: `[Lunja Village] ${a.title}`,
        bodyText: `${a.body}\n\nProperty: ${property.name as string}\nTime: ${new Date().toISOString()}\n`,
        kind: 'internal',
      });
    }
    raised += 1;
  }
  if (raised > 0) console.log(`[worker] ops monitor raised ${raised} alert(s)${cleanedCounters ? `, cleaned ${cleanedCounters} rate-limit counters` : ''}`);
  return { alerts: raised, cleanedCounters, checks };
}
