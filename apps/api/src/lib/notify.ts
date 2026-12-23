import type { Db } from '../db/pool.js';

export interface NotifyInput {
  propertyId: string;
  /** Specific user, or omit and use roles for a broadcast. */
  userId?: string | null;
  roles?: string[];
  kind?: 'info' | 'booking' | 'payment' | 'maintenance' | 'housekeeping' | 'channel' | 'system';
  severity?: 'info' | 'success' | 'warning' | 'critical';
  title: string;
  body?: string | null;
  link?: string | null;
}

/** Insert an in-app notification (broadcast to roles when userId is not given). */
export async function notify(db: Db, input: NotifyInput): Promise<void> {
  await db.query(
    `INSERT INTO notifications (property_id, user_id, audience_roles, kind, severity, title, body, link)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      input.propertyId,
      input.userId ?? null,
      input.roles ?? [],
      input.kind ?? 'info',
      input.severity ?? 'info',
      input.title,
      input.body ?? null,
      input.link ?? null,
    ],
  );
}

export interface EmailInput {
  propertyId?: string | null;
  to: string;
  toName?: string | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
  kind?: 'transactional' | 'marketing' | 'internal';
}

/** Queue a transactional email in the outbox and make sure the worker will flush it. */
export async function enqueueEmail(db: Db, input: EmailInput): Promise<void> {
  const res = await db.query(
    `INSERT INTO email_outbox (property_id, to_email, to_name, subject, body_text, body_html, kind)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [input.propertyId ?? null, input.to, input.toName ?? null, input.subject, input.bodyText, input.bodyHtml ?? null, input.kind ?? 'transactional'],
  );
  await enqueueJob(db, 'email.send', {}, { dedupeKey: 'email.send' });
  void res;
}

/** Enqueue a background job. When dedupeKey is provided, a pending/running job with the same key is reused. */
export async function enqueueJob(
  db: Db,
  kind: string,
  payload: Record<string, unknown> = {},
  opts: { runAt?: Date | string; dedupeKey?: string | null; maxAttempts?: number } = {},
): Promise<void> {
  const runAt = opts.runAt instanceof Date ? opts.runAt.toISOString() : opts.runAt ?? new Date().toISOString();
  await db.query(
    `INSERT INTO jobs (kind, payload, run_at, dedupe_key, max_attempts)
     VALUES ($1, $2::jsonb, $3, $4, $5)
     ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL AND status IN ('pending', 'running') DO NOTHING`,
    [kind, JSON.stringify(payload), runAt, opts.dedupeKey ?? null, opts.maxAttempts ?? 5],
  );
}
