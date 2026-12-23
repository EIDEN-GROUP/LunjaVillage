import type { Db } from '../db/pool.js';

export interface AuditEntry {
  propertyId?: string | null;
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorType?: 'user' | 'system' | 'guest' | 'connector';
  action: string;
  entityType: string;
  entityId?: string | null;
  summary?: string | null;
  diff?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
  /** Override the event time (used by seed data and imports). Defaults to now(). */
  createdAt?: string | Date | null;
}

/** Append an audit event. Call inside the same transaction as the mutation it describes whenever possible. */
export async function writeAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_events (property_id, actor_user_id, actor_email, actor_type, action, entity_type, entity_id, summary, diff, ip, user_agent, request_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, COALESCE($13::timestamptz, now()))`,
    [
      entry.propertyId ?? null,
      entry.actorUserId ?? null,
      entry.actorEmail ?? null,
      entry.actorType ?? 'user',
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.summary ?? null,
      entry.diff === undefined ? null : JSON.stringify(entry.diff),
      entry.ip ?? null,
      entry.userAgent ?? null,
      entry.requestId ?? null,
      entry.createdAt ? new Date(entry.createdAt).toISOString() : null,
    ],
  );
}

/** Small helper to build a before/after diff object, omitting undefined values. */
export function diffOf<T extends Record<string, unknown>>(before: T | null | undefined, after: Partial<T>): { before?: Partial<T>; after: Partial<T> } {
  if (!before) return { after };
  const changedBefore: Record<string, unknown> = {};
  const changedAfter: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    const b = (before as Record<string, unknown>)[key];
    const a = (after as Record<string, unknown>)[key];
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      changedBefore[key] = b;
      changedAfter[key] = a;
    }
  }
  return { before: changedBefore as Partial<T>, after: changedAfter as Partial<T> };
}

/** Extract request metadata for audit entries from a Fastify request-like object. */
export function actorFromRequest(request: {
  sessionUser?: { id: string; email: string } | null;
  ip?: string;
  headers?: Record<string, unknown>;
  id?: string;
}): Pick<AuditEntry, 'actorUserId' | 'actorEmail' | 'actorType' | 'ip' | 'userAgent' | 'requestId'> {
  const ua = request.headers?.['user-agent'];
  return {
    actorUserId: request.sessionUser?.id ?? null,
    actorEmail: request.sessionUser?.email ?? null,
    actorType: request.sessionUser ? 'user' : 'system',
    ip: request.ip ?? null,
    userAgent: typeof ua === 'string' ? ua.slice(0, 300) : null,
    requestId: request.id ? String(request.id) : null,
  };
}
