import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isoDate, type AuditEvent } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { requireAuth, requirePermission, sessionOf, notSupervisorSql } from '../../lib/auth.js';
import { ok, parse } from '../../lib/http.js';
import { addDays, zonedMidnightToUtc } from '../../lib/time.js';
import { likePattern, mapAuditRow } from '../operations-shared.js';

const querySchema = z.object({
  action: z.string().trim().max(80).optional(),
  entityType: z.string().trim().max(60).optional(),
  actor: z.string().trim().max(120).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
});

export async function auditRoutes(app: FastifyInstance): Promise<void> {
  app.get('/audit', { preHandler: [requireAuth, requirePermission('audit:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const q = parse(querySchema, request.query ?? {});
    const { page, pageSize, offset } = pageParams(q);

    const where: string[] = ['property_id = $1', notSupervisorSql('actor_email')];
    const params: unknown[] = [propertyId];

    if (q.action) {
      params.push(q.action);
      where.push(`action ILIKE $${params.length} || '%'`);
    }
    if (q.entityType) {
      params.push(q.entityType);
      where.push(`entity_type = $${params.length}`);
    }
    if (q.actor) {
      params.push(likePattern(q.actor));
      where.push(`actor_email ILIKE $${params.length} ESCAPE '\\'`);
    }
    if (q.from) {
      params.push(zonedMidnightToUtc(q.from, tz).toISOString());
      where.push(`created_at >= $${params.length}::timestamptz`);
    }
    if (q.to) {
      params.push(zonedMidnightToUtc(addDays(q.to, 1), tz).toISOString());
      where.push(`created_at < $${params.length}::timestamptz`);
    }
    if (q.search) {
      params.push(likePattern(q.search));
      const p = `$${params.length}`;
      where.push(`(summary ILIKE ${p} ESCAPE '\\' OR action ILIKE ${p} ESCAPE '\\' OR actor_email ILIKE ${p} ESCAPE '\\' OR entity_id ILIKE ${p} ESCAPE '\\')`);
    }

    const whereSql = where.join(' AND ');
    const db = getPool();
    const totalRes = await db.query(`SELECT count(*)::int AS n FROM audit_events WHERE ${whereSql}`, params);
    const rowsRes = await db.query(
      `SELECT id, actor_email, actor_type, action, entity_type, entity_id, summary, diff, ip, created_at
         FROM audit_events
        WHERE ${whereSql}
        ORDER BY created_at DESC, id DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    const items: AuditEvent[] = rowsRes.rows.map(mapAuditRow);
    return ok(items, { total: Number(totalRes.rows[0]?.n ?? 0), page, pageSize });
  });
}

function pageParams(q: { page?: number; pageSize?: number }): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, q.page ?? 1);
  const pageSize = Math.min(200, Math.max(1, q.pageSize ?? 50));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
