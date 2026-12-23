import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { type NotificationRow } from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, pagination, parse } from '../../lib/http.js';
import { mapContactRow, mapNotificationRow, num } from '../operations-shared.js';

const notificationsQuerySchema = z.object({
  unread: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const contactListQuerySchema = z.object({
  status: z.enum(['new', 'in_progress', 'resolved', 'spam']).optional(),
});

const contactUpdateSchema = z.object({
  status: z.enum(['new', 'in_progress', 'resolved', 'spam']),
});

/** Visibility predicate: personal notification, or broadcast matching the user's roles. */
const VISIBILITY_SQL = `(n.user_id = $2 OR (n.user_id IS NULL AND (cardinality(n.audience_roles) = 0 OR n.audience_roles && $3::text[])))`;

export async function notificationsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/notifications', { preHandler: [requireAuth, requirePermission('notifications:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(notificationsQuerySchema, request.query ?? {});
    const limit = q.limit ?? 30;
    const unreadOnly = q.unread === 'true' || q.unread === '1';
    const params: unknown[] = [propertyId, user.id, user.roles];

    const db = getPool();
    const listRes = await db.query(
      `SELECT n.id, n.kind, n.severity, n.title, n.body, n.link, n.created_at, nr.read_at
         FROM notifications n
         LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = $2
        WHERE n.property_id = $1 AND ${VISIBILITY_SQL}
          ${unreadOnly ? 'AND nr.read_at IS NULL' : ''}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT ${limit}`,
      params,
    );
    const unreadRes = await db.query(
      `SELECT count(*)::int AS n
         FROM notifications n
        WHERE n.property_id = $1 AND ${VISIBILITY_SQL}
          AND NOT EXISTS (
            SELECT 1 FROM notification_reads nr WHERE nr.notification_id = n.id AND nr.user_id = $2
          )`,
      params,
    );
    const rows: NotificationRow[] = listRes.rows.map(mapNotificationRow);
    return ok(rows, { unread: num(unreadRes.rows[0]?.n) });
  });

  app.patch('/notifications/:id/read', { preHandler: [requireAuth, requirePermission('notifications:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };

    await tx(async (c) => {
      const visibleRes = await c.query(
        `SELECT n.id FROM notifications n
          WHERE n.id = $1 AND n.property_id = $2
            AND (n.user_id = $3 OR (n.user_id IS NULL AND (cardinality(n.audience_roles) = 0 OR n.audience_roles && $4::text[])))`,
        [params.id, propertyId, user.id, user.roles],
      );
      if (!visibleRes.rows[0]) throw Errors.notFound('Notification');
      await c.query(
        `INSERT INTO notification_reads (notification_id, user_id) VALUES ($1, $2)
         ON CONFLICT (notification_id, user_id) DO NOTHING`,
        [params.id, user.id],
      );
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'notifications.read',
        entityType: 'notification',
        entityId: params.id,
        summary: 'Notification marked as read',
      });
    });
    return ok({ read: true });
  });

  app.post('/notifications/read-all', { preHandler: [requireAuth, requirePermission('notifications:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;

    const updated = await tx(async (c) => {
      const res = await c.query(
        `INSERT INTO notification_reads (notification_id, user_id)
         SELECT n.id, $2
           FROM notifications n
          WHERE n.property_id = $1 AND ${VISIBILITY_SQL}
            AND NOT EXISTS (
              SELECT 1 FROM notification_reads nr WHERE nr.notification_id = n.id AND nr.user_id = $2
            )
         ON CONFLICT (notification_id, user_id) DO NOTHING`,
        [propertyId, user.id, user.roles],
      );
      const count = res.rowCount ?? 0;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'notifications.read',
        entityType: 'notification',
        entityId: null,
        summary: `Marked ${count} notifications as read`,
        diff: { updated: count },
      });
      return count;
    });
    return ok({ updated });
  });

  app.get('/contact-messages', { preHandler: [requireAuth, requirePermission('overview:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(contactListQuerySchema, request.query ?? {});
    const { page, pageSize, offset } = pagination(request.query as Record<string, unknown>, { pageSize: 50 });
    const params: unknown[] = [propertyId];
    let whereSql = 'property_id = $1';
    if (q.status) {
      params.push(q.status);
      whereSql += ` AND status = $${params.length}`;
    }
    const db = getPool();
    const countRes = await db.query(`SELECT count(*)::int AS n FROM contact_messages WHERE ${whereSql}`, params);
    const total = num(countRes.rows[0]?.n);
    const listRes = await db.query(
      `SELECT id, name, email, phone, topic, preferred_dates, message, locale, status, created_at, handled_at
         FROM contact_messages
        WHERE ${whereSql}
        ORDER BY created_at DESC, id DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return ok(listRes.rows.map(mapContactRow), { total, page, pageSize });
  });

  app.patch('/contact-messages/:id', { preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(contactUpdateSchema, request.body);

    const row = await tx(async (c) => {
      const curRes = await c.query(`SELECT id, status FROM contact_messages WHERE id = $1 AND property_id = $2 FOR UPDATE`, [
        params.id,
        propertyId,
      ]);
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Contact message');
      const updatedRes = await c.query(
        `UPDATE contact_messages
            SET status = $2,
                handled_at = CASE WHEN $2 IN ('resolved', 'spam') THEN now() ELSE handled_at END
          WHERE id = $1 AND property_id = $3
          RETURNING id, name, email, phone, topic, preferred_dates, message, locale, status, created_at, handled_at`,
        [params.id, input.status, propertyId],
      );
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'contact.update',
        entityType: 'contact_message',
        entityId: params.id,
        summary: `Enquiry marked ${input.status}`,
        diff: diffOf({ status: cur.status as string }, { status: input.status }),
      });
      return mapContactRow(updatedRes.rows[0]);
    });
    return ok(row);
  });
}
