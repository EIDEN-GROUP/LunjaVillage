import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  WEBHOOK_EVENTS,
  webhookEndpointCreateSchema,
  webhookEndpointUpdateSchema,
  type WebhookDelivery,
  type WebhookEndpoint,
  type WebhookEndpointCreated,
} from '@lunja/contracts';
import { getPool, tx, type QueryRow } from '../../db/pool.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { randomHex } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { enqueueJob } from '../../lib/notify.js';
import { toIso, toIsoOrNull } from '../../lib/time.js';
import { env } from '../../env.js';
import { checkWebhookTarget, maskSecret, WEBHOOK_DELIVERY_JOB } from '../../lib/webhooks.js';

const listQuerySchema = z.object({
  status: z.enum(['pending', 'succeeded', 'failed']).optional(),
  endpointId: z.string().regex(/^[0-9a-f-]{36}$/i).optional(),
  eventType: z.string().trim().max(60).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const ENDPOINT_SELECT = `
  SELECT e.id, e.name, e.url, e.secret, e.events, e.description, e.active,
         e.last_success_at, e.last_failure_at, e.last_error, e.created_at, e.updated_at,
         (SELECT count(*)::int FROM webhook_deliveries d WHERE d.endpoint_id = e.id AND d.status = 'succeeded') AS delivered_count,
         (SELECT count(*)::int FROM webhook_deliveries d WHERE d.endpoint_id = e.id AND d.status = 'pending') AS pending_count,
         (SELECT count(*)::int FROM webhook_deliveries d WHERE d.endpoint_id = e.id AND d.status = 'failed') AS failed_count
    FROM webhook_endpoints e`;

function mapEndpoint(r: QueryRow, includeSecret = false): WebhookEndpoint & { secret?: string } {
  const secret = r.secret as string;
  const base: WebhookEndpoint & { secret?: string } = {
    id: r.id as string,
    name: r.name as string,
    url: r.url as string,
    events: (r.events as string[]) ?? ['*'],
    description: (r.description as string | null) ?? null,
    active: Boolean(r.active),
    secretMasked: maskSecret(secret),
    lastSuccessAt: toIsoOrNull(r.last_success_at),
    lastFailureAt: toIsoOrNull(r.last_failure_at),
    lastError: (r.last_error as string | null) ?? null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
    deliveredCount: Number(r.delivered_count ?? 0),
    pendingCount: Number(r.pending_count ?? 0),
    failedCount: Number(r.failed_count ?? 0),
  };
  if (includeSecret) base.secret = secret;
  return base;
}

const DELIVERY_SELECT = `
  SELECT d.id, d.endpoint_id, d.event_id, d.event_type, d.payload, d.status, d.attempts, d.max_attempts,
         d.next_attempt_at, d.last_attempt_at, d.delivered_at, d.http_status, d.last_error, d.duration_ms, d.created_at,
         e.name AS endpoint_name, e.url AS endpoint_url
    FROM webhook_deliveries d
    JOIN webhook_endpoints e ON e.id = d.endpoint_id`;

function mapDelivery(r: QueryRow): WebhookDelivery {
  return {
    id: r.id as string,
    endpointId: r.endpoint_id as string,
    endpointName: r.endpoint_name as string,
    endpointUrl: r.endpoint_url as string,
    eventId: r.event_id as string,
    eventType: r.event_type as string,
    payload: r.payload,
    status: r.status as WebhookDelivery['status'],
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    nextAttemptAt: toIso(r.next_attempt_at),
    lastAttemptAt: toIsoOrNull(r.last_attempt_at),
    deliveredAt: toIsoOrNull(r.delivered_at),
    httpStatus: r.http_status === null || r.http_status === undefined ? null : Number(r.http_status),
    lastError: (r.last_error as string | null) ?? null,
    durationMs: r.duration_ms === null || r.duration_ms === undefined ? null : Number(r.duration_ms),
    createdAt: toIso(r.created_at),
  };
}

/**
 * Outbound webhooks for automation (n8n, Make, Zapier, custom receivers).
 * Events are queued in the same transaction as the booking mutation and delivered by the worker
 * with HMAC-SHA256 signatures and retries. Permissions: channels:read / channels:write.
 */
export async function webhooksRoutes(app: FastifyInstance): Promise<void> {
  app.get('/webhooks/events', { preHandler: [requireAuth, requirePermission('channels:read')] }, async () => ok({ events: [...WEBHOOK_EVENTS] }));

  app.get('/webhooks/endpoints', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(`${ENDPOINT_SELECT} WHERE e.property_id = $1 ORDER BY e.created_at ASC`, [user.property.id]);
    return ok(res.rows.map((r) => mapEndpoint(r)));
  });

  app.post('/webhooks/endpoints', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(webhookEndpointCreateSchema, request.body);
    const target = await checkWebhookTarget(input.url, { allowPrivate: env.webhookAllowPrivateNetworks });
    if (!target.ok) throw Errors.badRequest(`This webhook URL is not allowed: ${target.reason}`, { reason: target.reason }, 'WEBHOOK_URL_BLOCKED');
    const secret = `whsec_${randomHex(24)}`;
    const created = await tx(async (c) => {
      const res = await c.query(
        `INSERT INTO webhook_endpoints (property_id, name, url, secret, events, description, active, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [user.property.id, input.name, input.url, secret, input.events, input.description ?? null, input.active, user.id],
      );
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'webhook.endpoint_create',
        entityType: 'webhook_endpoint',
        entityId: res.rows[0].id,
        summary: `Webhook endpoint “${input.name}” created → ${input.url}`,
        diff: { after: { name: input.name, url: input.url, events: input.events, active: input.active } },
      });
      const row = await c.query(`${ENDPOINT_SELECT} WHERE e.id = $1`, [res.rows[0].id]);
      return mapEndpoint(row.rows[0], true) as WebhookEndpointCreated;
    });
    return reply.status(201).send(ok(created));
  });

  app.patch('/webhooks/endpoints/:id', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const params = request.params as { id: string };
    const input = parse(webhookEndpointUpdateSchema, request.body);
    if (input.url !== undefined) {
      const target = await checkWebhookTarget(input.url, { allowPrivate: env.webhookAllowPrivateNetworks });
      if (!target.ok) throw Errors.badRequest(`This webhook URL is not allowed: ${target.reason}`, { reason: target.reason }, 'WEBHOOK_URL_BLOCKED');
    }
    return tx(async (c) => {
      const cur = await c.query(`SELECT * FROM webhook_endpoints WHERE id = $1 AND property_id = $2 FOR UPDATE`, [params.id, user.property.id]);
      const row = cur.rows[0];
      if (!row) throw Errors.notFound('Webhook endpoint');
      const next = {
        name: input.name ?? row.name,
        url: input.url ?? row.url,
        events: input.events ?? row.events,
        description: input.description !== undefined ? input.description : row.description,
        active: input.active !== undefined ? input.active : row.active,
      };
      await c.query(
        `UPDATE webhook_endpoints SET name = $2, url = $3, events = $4, description = $5, active = $6, updated_at = now() WHERE id = $1`,
        [params.id, next.name, next.url, next.events, next.description, next.active],
      );
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'webhook.endpoint_update',
        entityType: 'webhook_endpoint',
        entityId: params.id,
        summary: `Webhook endpoint “${next.name}” updated`,
        diff: {
          before: { name: row.name, url: row.url, events: row.events, active: row.active },
          after: { name: next.name, url: next.url, events: next.events, active: next.active },
        },
      });
      // Re-activating an endpoint should pick up pending deliveries again.
      if (next.active) await enqueueJob(c, WEBHOOK_DELIVERY_JOB, {}, { dedupeKey: WEBHOOK_DELIVERY_JOB });
      const updated = await c.query(`${ENDPOINT_SELECT} WHERE e.id = $1`, [params.id]);
      return ok(mapEndpoint(updated.rows[0]));
    });
  });

  app.delete('/webhooks/endpoints/:id', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const params = request.params as { id: string };
    await tx(async (c) => {
      const cur = await c.query(`DELETE FROM webhook_endpoints WHERE id = $1 AND property_id = $2 RETURNING id, name, url`, [params.id, user.property.id]);
      if (!cur.rows[0]) throw Errors.notFound('Webhook endpoint');
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'webhook.endpoint_delete',
        entityType: 'webhook_endpoint',
        entityId: params.id,
        summary: `Webhook endpoint “${cur.rows[0].name}” deleted (${cur.rows[0].url})`,
      });
    });
    return ok({ deleted: true });
  });

  /** Queue an immediate signed test event to this endpoint. */
  app.post('/webhooks/endpoints/:id/test', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const params = request.params as { id: string };
    const delivery = await tx(async (c) => {
      const cur = await c.query(`SELECT id, name, url FROM webhook_endpoints WHERE id = $1 AND property_id = $2`, [params.id, user.property.id]);
      const ep = cur.rows[0];
      if (!ep) throw Errors.notFound('Webhook endpoint');
      const propRes = await c.query(`SELECT code, name, currency, timezone FROM properties WHERE id = $1`, [user.property.id]);
      const p = propRes.rows[0] ?? {};
      const eventId = randomHex(16);
      const payload = {
        id: `evt_${eventId}`,
        type: 'webhook.test',
        createdAt: new Date().toISOString(),
        property: { code: p.code ?? null, name: p.name ?? null, currency: p.currency ? String(p.currency).trim() : null, timezone: p.timezone ?? null },
        data: {
          message: 'Test event from Lunja OS — your n8n webhook is reachable and the signature scheme is configured.',
          endpoint: { id: ep.id, name: ep.name, url: ep.url },
          triggeredBy: user.email,
        },
      };
      const ins = await c.query(
        `INSERT INTO webhook_deliveries (endpoint_id, property_id, event_id, event_type, payload, max_attempts)
         VALUES ($1, $2, $3, 'webhook.test', $4::jsonb, 3)
         RETURNING id`,
        [ep.id, user.property.id, eventId, JSON.stringify(payload)],
      );
      await enqueueJob(c, WEBHOOK_DELIVERY_JOB, {}, { dedupeKey: WEBHOOK_DELIVERY_JOB });
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'webhook.test',
        entityType: 'webhook_endpoint',
        entityId: ep.id,
        summary: `Test webhook queued for “${ep.name}”`,
      });
      const row = await c.query(`${DELIVERY_SELECT} WHERE d.id = $1`, [ins.rows[0].id]);
      return mapDelivery(row.rows[0]);
    });
    return reply.status(201).send(ok(delivery));
  });

  app.get('/webhooks/deliveries', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(listQuerySchema, request.query ?? {});
    const limit = q.limit ?? 50;
    const where: string[] = ['d.property_id = $1'];
    const params: unknown[] = [user.property.id];
    if (q.status) {
      params.push(q.status);
      where.push(`d.status = $${params.length}`);
    }
    if (q.endpointId) {
      params.push(q.endpointId);
      where.push(`d.endpoint_id = $${params.length}`);
    }
    if (q.eventType) {
      params.push(q.eventType);
      where.push(`d.event_type = $${params.length}`);
    }
    const db = getPool();
    const whereSql = where.join(' AND ');
    const totalRes = await db.query(`SELECT count(*)::int AS n FROM webhook_deliveries d WHERE ${whereSql}`, params);
    const rows = await db.query(`${DELIVERY_SELECT} WHERE ${whereSql} ORDER BY d.created_at DESC, d.id DESC LIMIT ${limit}`, params);
    return ok(rows.rows.map(mapDelivery), { total: Number(totalRes.rows[0]?.n ?? 0) });
  });

  /** Re-queue a failed (or stuck) delivery immediately. */
  app.post('/webhooks/deliveries/:id/retry', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const params = request.params as { id: string };
    return tx(async (c) => {
      const cur = await c.query(`SELECT id, status, event_type, endpoint_id FROM webhook_deliveries WHERE id = $1 AND property_id = $2 FOR UPDATE`, [params.id, user.property.id]);
      const row = cur.rows[0];
      if (!row) throw Errors.notFound('Webhook delivery');
      if (row.status === 'succeeded') {
        throw Errors.conflict('INVALID_TRANSITION', 'This delivery already succeeded; nothing to retry.');
      }
      await c.query(
        `UPDATE webhook_deliveries
            SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL, delivered_at = NULL
          WHERE id = $1`,
        [params.id],
      );
      await enqueueJob(c, WEBHOOK_DELIVERY_JOB, {}, { dedupeKey: WEBHOOK_DELIVERY_JOB });
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'webhook.retry',
        entityType: 'webhook_delivery',
        entityId: params.id,
        summary: `Webhook delivery retried (${row.event_type})`,
      });
      const updated = await c.query(`${DELIVERY_SELECT} WHERE d.id = $1`, [params.id]);
      return ok(mapDelivery(updated.rows[0]));
    });
  });
}
