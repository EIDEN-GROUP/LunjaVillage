import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { icalCreateSchema, type SyncJob, type WebhookEvent } from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { env } from '../../env.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { randomHex } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { toIso, toIsoOrNull } from '../../lib/time.js';
import {
  ICAL_SELECT,
  SYNC_JOB_SELECT,
  getIcalFeedById,
  getSyncJobById,
  mapIcalFeedRow,
  mapSyncJobRow,
} from '../operations-shared.js';

const jobsQuerySchema = z.object({
  channelCode: z.string().optional(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed', 'skipped']).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const webhooksQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const icalUpdateSchema = z.object({ active: z.boolean() });

function connectorFlag(code: string): boolean | undefined {
  const map = env.connectors as Record<string, boolean>;
  return Object.prototype.hasOwnProperty.call(map, code) ? Boolean(map[code]) : undefined;
}

function mapWebhookRow(r: Record<string, unknown>): WebhookEvent {
  return {
    id: r.id as string,
    provider: r.provider as string,
    eventId: r.event_id as string,
    status: r.status as WebhookEvent['status'],
    receivedAt: toIso(r.received_at),
    processedAt: toIsoOrNull(r.processed_at),
    error: (r.error as string | null) ?? null,
  };
}

export async function integrationsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/integrations/jobs', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(jobsQuerySchema, request.query ?? {});
    const limit = q.limit ?? 50;
    const params: unknown[] = [user.property.id];
    let sql = `${SYNC_JOB_SELECT} WHERE sj.property_id = $1`;
    if (q.channelCode) {
      params.push(q.channelCode);
      sql += ` AND c.code = $${params.length}`;
    }
    if (q.status) {
      params.push(q.status);
      sql += ` AND sj.status = $${params.length}`;
    }
    sql += ` ORDER BY sj.created_at DESC, sj.id DESC LIMIT ${limit}`;
    const res = await getPool().query(sql, params);
    return ok(res.rows.map(mapSyncJobRow));
  });

  app.post('/integrations/jobs/:id/retry', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };

    const job: SyncJob = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT sj.id, sj.channel_id, sj.direction, sj.operation, sj.status,
                c.code AS channel_code, c.name AS channel_name, c.connector_type
           FROM sync_jobs sj
           JOIN channels c ON c.id = sj.channel_id
          WHERE sj.id = $1 AND sj.property_id = $2
          FOR UPDATE OF sj`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Sync job');
      if (cur.status !== 'failed' && cur.status !== 'skipped') {
        throw Errors.conflict('INVALID_TRANSITION', `A sync job in status "${cur.status as string}" cannot be retried`, {
          from: cur.status as string,
          to: 'running',
        });
      }
      const flag = connectorFlag(cur.channel_code as string);
      if (cur.connector_type !== 'mock' || flag !== true) {
        throw Errors.conflict('CONNECTOR_NOT_APPROVED', `${cur.channel_name as string} is not an approved connector for live sync`);
      }
      const inserted = await c.query(
        `INSERT INTO sync_jobs
           (property_id, channel_id, direction, operation, status, payload, result, attempts, started_at, finished_at, created_at)
         VALUES ($1, $2, $3, $4, 'succeeded', $5::jsonb, $6::jsonb, 1, now(), now(), now())
         RETURNING id`,
        [
          propertyId,
          cur.channel_id,
          cur.direction,
          cur.operation,
          JSON.stringify({ mode: 'mock' }),
          JSON.stringify({ retriedFrom: cur.id, mode: 'mock' }),
        ],
      );
      const newId = inserted.rows[0].id as string;
      const updated = await c.query(
        `UPDATE channel_accounts SET last_sync_at = now(), last_error = NULL, updated_at = now()
          WHERE property_id = $1 AND channel_id = $2`,
        [propertyId, cur.channel_id],
      );
      if (updated.rowCount === 0) {
        await c.query(
          `INSERT INTO channel_accounts (property_id, channel_id, status, last_sync_at) VALUES ($1, $2, 'mock', now())`,
          [propertyId, cur.channel_id],
        );
      }
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'sync.retry',
        entityType: 'sync_job',
        entityId: newId,
        summary: `Retried sync job ${cur.operation as string} for ${cur.channel_name as string}`,
        diff: { retriedFrom: cur.id, operation: cur.operation, channelCode: cur.channel_code },
      });
      const mapped = await getSyncJobById(c, propertyId, newId);
      if (!mapped) throw Errors.notFound('Sync job');
      return mapped;
    });
    return reply.status(201).send(ok(job));
  });

  app.get('/integrations/webhooks', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const q = parse(webhooksQuerySchema, request.query ?? {});
    const limit = q.limit ?? 50;
    const res = await getPool().query(
      `SELECT id, provider, event_id, status, received_at, processed_at, error
         FROM webhook_inbox
        ORDER BY received_at DESC, id DESC
        LIMIT ${limit}`,
    );
    return ok(res.rows.map(mapWebhookRow));
  });

  app.get('/integrations/ical', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(
      `${ICAL_SELECT} WHERE f.property_id = $1 ORDER BY f.created_at DESC, f.id DESC`,
      [user.property.id],
    );
    return ok(res.rows.map((r) => mapIcalFeedRow(r, env.apiUrl)));
  });

  app.post('/integrations/ical', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(icalCreateSchema, request.body);

    const feed = await tx(async (c) => {
      if (input.unitTypeId) {
        const tRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2`, [input.unitTypeId, propertyId]);
        if (!tRes.rows[0]) throw Errors.notFound('Accommodation type');
      }
      let channelId: string | null = null;
      if (input.channelCode) {
        const cRes = await c.query(`SELECT id FROM channels WHERE code = $1`, [input.channelCode]);
        if (!cRes.rows[0]) throw Errors.notFound('Channel');
        channelId = cRes.rows[0].id as string;
      }
      const inserted = await c.query(
        `INSERT INTO ical_feeds (property_id, channel_id, unit_type_id, direction, name, token, active, created_by)
         VALUES ($1, $2, $3, 'export', $4, $5, true, $6)
         RETURNING id`,
        [propertyId, channelId, input.unitTypeId ?? null, input.name, randomHex(20), user.id],
      );
      const id = inserted.rows[0].id as string;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'channel.ical_create',
        entityType: 'ical_feed',
        entityId: id,
        summary: `iCal export feed created — ${input.name}`,
        diff: { after: { name: input.name, unitTypeId: input.unitTypeId ?? null, channelCode: input.channelCode ?? null } },
      });
      const mapped = await getIcalFeedById(c, propertyId, id, env.apiUrl);
      if (!mapped) throw Errors.notFound('iCal feed');
      return mapped;
    });
    return reply.status(201).send(ok(feed));
  });

  app.patch('/integrations/ical/:id', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(icalUpdateSchema, request.body);

    const feed = await tx(async (c) => {
      const curRes = await c.query(`SELECT id, active FROM ical_feeds WHERE id = $1 AND property_id = $2 FOR UPDATE`, [
        params.id,
        propertyId,
      ]);
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('iCal feed');
      await c.query(`UPDATE ical_feeds SET active = $2 WHERE id = $1 AND property_id = $3`, [params.id, input.active, propertyId]);
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'channel.ical_update',
        entityType: 'ical_feed',
        entityId: params.id,
        summary: `iCal export feed ${input.active ? 'activated' : 'deactivated'}`,
        diff: { before: { active: Boolean(cur.active) }, after: { active: input.active } },
      });
      const mapped = await getIcalFeedById(c, propertyId, params.id, env.apiUrl);
      if (!mapped) throw Errors.notFound('iCal feed');
      return mapped;
    });
    return ok(feed);
  });
}
