import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  isoDate,
  maintenanceCreateSchema,
  maintenanceUpdateSchema,
  uuid,
  type TicketCategory,
  type TicketStatus,
} from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { lockInventory } from '../../lib/availability.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { notify } from '../../lib/notify.js';
import { todayInTz } from '../../lib/time.js';
import { TICKET_SELECT, getTicketById, mapTicketRow } from '../operations-shared.js';

const listQuerySchema = z.object({
  status: z.string().optional(),
  priority: z.string().optional(),
  category: z.string().optional(),
  unitId: uuid.optional(),
  search: z.string().optional(),
});

const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ['in_progress', 'resolved', 'closed'],
  in_progress: ['resolved', 'closed'],
  resolved: ['closed', 'in_progress'],
  closed: ['open'],
};

const MAINTENANCE_BLOCK_CATEGORIES: TicketCategory[] = ['hvac', 'plumbing', 'electrical', 'furniture'];

function parseCsvEnum<T extends string>(raw: string | undefined, allowed: readonly T[], path: string): T[] | undefined {
  if (raw === undefined || raw === '') return undefined;
  const values = raw
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (values.length === 0) return undefined;
  for (const v of values) {
    if (!(allowed as readonly string[]).includes(v)) {
      throw Errors.validation([{ path, message: `Expected one of: ${allowed.join(', ')}` }]);
    }
  }
  return values as T[];
}

export async function maintenanceRoutes(app: FastifyInstance): Promise<void> {
  app.get('/maintenance/tickets', { preHandler: [requireAuth, requirePermission('maintenance:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(listQuerySchema, request.query ?? {});
    const statuses = parseCsvEnum(q.status, TICKET_STATUSES, 'status');
    const priorities = parseCsvEnum(q.priority, PRIORITIES, 'priority');
    const categories = parseCsvEnum(q.category, TICKET_CATEGORIES, 'category');

    const params: unknown[] = [propertyId];
    const where: string[] = ['mt.property_id = $1'];
    if (statuses) {
      params.push(statuses);
      where.push(`mt.status = ANY($${params.length}::text[])`);
    }
    if (priorities) {
      params.push(priorities);
      where.push(`mt.priority = ANY($${params.length}::text[])`);
    }
    if (categories) {
      params.push(categories);
      where.push(`mt.category = ANY($${params.length}::text[])`);
    }
    if (q.unitId) {
      params.push(q.unitId);
      where.push(`mt.unit_id = $${params.length}`);
    }
    if (q.search && q.search.trim()) {
      params.push(`%${q.search.trim()}%`);
      where.push(
        `(mt.title ILIKE $${params.length} OR COALESCE(mt.description, '') ILIKE $${params.length} OR COALESCE(mt.location, '') ILIKE $${params.length})`,
      );
    }

    const res = await getPool().query(
      `${TICKET_SELECT}
        WHERE ${where.join(' AND ')}
        ORDER BY CASE WHEN mt.status IN ('open', 'in_progress') THEN 0 ELSE 1 END,
                 CASE mt.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
                 mt.created_at DESC, mt.id DESC`,
      params,
    );
    return ok(res.rows.map(mapTicketRow));
  });

  app.post('/maintenance/tickets', { preHandler: [requireAuth, requirePermission('maintenance:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(maintenanceCreateSchema, request.body);

    const ticket = await tx(async (c) => {
      if (input.unitId) {
        const unitRes = await c.query(`SELECT id FROM units WHERE id = $1 AND property_id = $2`, [input.unitId, propertyId]);
        if (!unitRes.rows[0]) throw Errors.notFound('Unit');
      }
      const inserted = await c.query(
        `INSERT INTO maintenance_tickets
           (property_id, unit_id, location, title, description, category, priority, status, reported_by, due_date, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'open', $8, $9::date, now(), now())
         RETURNING id`,
        [
          propertyId,
          input.unitId ?? null,
          input.location ?? null,
          input.title,
          input.description ?? null,
          input.category,
          input.priority,
          user.id,
          input.dueDate ?? null,
        ],
      );
      const id = inserted.rows[0].id as string;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'maintenance.create',
        entityType: 'maintenance_ticket',
        entityId: id,
        summary: `Maintenance ticket created — ${input.title}`,
        diff: { after: { unitId: input.unitId ?? null, title: input.title, category: input.category, priority: input.priority } },
      });
      if (input.priority === 'high' || input.priority === 'urgent') {
        await notify(c, {
          propertyId,
          roles: ['maintenance_manager', 'general_manager'],
          kind: 'maintenance',
          severity: 'warning',
          title: `New ${input.priority} ticket — ${input.title}`,
          body: input.location ? `${input.location} · ${input.description ?? input.category}` : (input.description ?? input.category),
          link: '/maintenance',
        });
      }
      const mapped = await getTicketById(c, propertyId, id);
      if (!mapped) throw Errors.notFound('Maintenance ticket');
      return mapped;
    });
    return reply.status(201).send(ok(ticket));
  });

  app.patch('/maintenance/tickets/:id', { preHandler: [requireAuth, requirePermission('maintenance:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(maintenanceUpdateSchema, request.body);
    const today = todayInTz(user.property.timezone);

    const ticket = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT id, unit_id, location, title, category, priority, status, assigned_to, cost_minor,
                resolution_notes, block_id, due_date, resolved_at
           FROM maintenance_tickets
          WHERE id = $1 AND property_id = $2
          FOR UPDATE`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Maintenance ticket');
      const oldStatus = cur.status as TicketStatus;
      const newStatus = input.status ?? oldStatus;
      if (newStatus !== oldStatus && !TICKET_TRANSITIONS[oldStatus].includes(newStatus)) {
        throw Errors.conflict('INVALID_TRANSITION', `A maintenance ticket in status "${oldStatus}" cannot move to "${newStatus}"`, {
          from: oldStatus,
          to: newStatus,
        });
      }

      let newBlockId: string | null = (cur.block_id as string | null) ?? null;
      if (input.blockInventory === true && cur.unit_id && !cur.block_id) {
        if (!input.blockEndDate || input.blockEndDate <= today) {
          throw Errors.validation([{ path: 'blockEndDate', message: 'blockEndDate must be after today' }]);
        }
        const unitRes = await c.query(`SELECT id, unit_type_id, code FROM units WHERE id = $1 AND property_id = $2`, [
          cur.unit_id,
          propertyId,
        ]);
        const unit = unitRes.rows[0];
        if (!unit) throw Errors.notFound('Unit');
        await lockInventory(c, unit.unit_type_id as string);
        const kind = MAINTENANCE_BLOCK_CATEGORIES.includes(cur.category as TicketCategory) ? 'maintenance' : 'out_of_order';
        const blockRes = await c.query(
          `INSERT INTO availability_blocks
             (property_id, unit_type_id, unit_id, start_date, end_date, kind, reason, source, maintenance_ticket_id, created_by)
           VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, 'maintenance', $8, $9)
           RETURNING id`,
          [propertyId, unit.unit_type_id, unit.id, today, input.blockEndDate, kind, cur.title, cur.id, user.id],
        );
        newBlockId = blockRes.rows[0].id as string;
        await c.query(`UPDATE units SET status = 'out_of_order', updated_at = now() WHERE id = $1 AND property_id = $2`, [
          unit.id,
          propertyId,
        ]);
        await writeAudit(c, {
          propertyId,
          ...actorFromRequest(request),
          action: 'block.create',
          entityType: 'availability_block',
          entityId: newBlockId,
          summary: `Maintenance block created for ${unit.code as string} (${today} → ${input.blockEndDate})`,
          diff: { after: { unitId: unit.id, unitTypeId: unit.unit_type_id, startDate: today, endDate: input.blockEndDate, kind, ticketId: cur.id } },
        });
        await notify(c, {
          propertyId,
          roles: ['front_desk', 'reservations_manager'],
          kind: 'maintenance',
          severity: 'warning',
          title: `Unit ${unit.code as string} removed from sale`,
          body: `Maintenance: ${cur.title as string} — out of order until ${input.blockEndDate}`,
          link: '/maintenance',
        });
      }

      const sets: string[] = ['updated_at = now()'];
      const vals: unknown[] = [params.id, propertyId];
      const push = (clause: string, value: unknown) => {
        vals.push(value);
        sets.push(`${clause} = $${vals.length}`);
      };
      if (input.status !== undefined) push('status', newStatus);
      if (input.assignedTo !== undefined) push('assigned_to', input.assignedTo);
      if (input.priority !== undefined) push('priority', input.priority);
      if (input.costMinor !== undefined) push('cost_minor', input.costMinor);
      if (input.resolutionNotes !== undefined) push('resolution_notes', input.resolutionNotes);
      if (input.dueDate !== undefined) push('due_date', input.dueDate);
      if (newBlockId !== ((cur.block_id as string | null) ?? null)) push('block_id', newBlockId);
      if (input.status !== undefined && (newStatus === 'resolved' || newStatus === 'closed')) {
        sets.push('resolved_at = COALESCE(resolved_at, now())');
      }
      await c.query(`UPDATE maintenance_tickets SET ${sets.join(', ')} WHERE id = $1 AND property_id = $2`, vals);

      const before = {
        status: oldStatus,
        priority: cur.priority,
        assignedTo: cur.assigned_to ?? null,
        costMinor: Number(cur.cost_minor),
        resolutionNotes: cur.resolution_notes ?? null,
        dueDate: cur.due_date ?? null,
      };
      const after = {
        status: newStatus,
        priority: input.priority ?? cur.priority,
        assignedTo: input.assignedTo !== undefined ? input.assignedTo : (cur.assigned_to ?? null),
        costMinor: input.costMinor !== undefined ? input.costMinor : Number(cur.cost_minor),
        resolutionNotes: input.resolutionNotes !== undefined ? input.resolutionNotes : (cur.resolution_notes ?? null),
        dueDate: input.dueDate !== undefined ? input.dueDate : (cur.due_date ?? null),
      };
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'maintenance.update',
        entityType: 'maintenance_ticket',
        entityId: params.id,
        summary: newStatus !== oldStatus ? `Ticket ${oldStatus} → ${newStatus} — ${cur.title as string}` : `Ticket updated — ${cur.title as string}`,
        diff: diffOf(before, after),
      });
      const mapped = await getTicketById(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('Maintenance ticket');
      return mapped;
    });
    return ok(ticket);
  });
}
