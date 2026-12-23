import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  HOUSEKEEPING_STATUSES,
  housekeepingTaskCreateSchema,
  housekeepingTaskUpdateSchema,
  isoDate,
  uuid,
  TASK_STATUSES,
  type HousekeepingBoard,
  type HousekeepingTask,
  type TaskStatus,
} from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { loc } from '../../lib/pricing.js';
import { todayInTz } from '../../lib/time.js';
import { TASK_SELECT, getHousekeepingTaskById, mapHousekeepingTaskRow } from '../operations-shared.js';

const boardQuerySchema = z.object({ date: isoDate.optional() });
const tasksQuerySchema = z.object({
  date: isoDate.optional(),
  status: z.enum(TASK_STATUSES).optional(),
  assignedTo: uuid.optional(),
  unitId: uuid.optional(),
});
const unitStatusSchema = z.object({ housekeepingStatus: z.enum(HOUSEKEEPING_STATUSES) });

const TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  pending: ['in_progress', 'done', 'cancelled'],
  in_progress: ['done', 'cancelled'],
  done: ['inspected', 'in_progress'],
  inspected: [],
  cancelled: [],
};

const PRIORITY_ORDER_SQL = `CASE ht.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END`;

export async function housekeepingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/housekeeping/board', { preHandler: [requireAuth, requirePermission('housekeeping:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(boardQuerySchema, request.query ?? {});
    const date = q.date ?? todayInTz(user.property.timezone);
    const db = getPool();

    const unitsRes = await db.query(
      `SELECT u.id AS unit_id, u.code, u.housekeeping_status, u.status AS unit_status,
              ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
              z.name AS zone_name,
              t.id AS task_id, t.task_type AS task_type, t.status AS task_status,
              t.priority AS task_priority, t.assigned_to_name,
              arr.guest_name AS arrival_guest,
              dep.guest_name AS departure_guest,
              EXISTS (
                SELECT 1 FROM reservations sr
                 WHERE sr.property_id = $1 AND sr.unit_id = u.id
                   AND sr.status = 'checked_in' AND sr.check_in < $2::date AND sr.check_out > $2::date
              ) AS stayover_today
         FROM units u
         JOIN unit_types ut ON ut.id = u.unit_type_id
         LEFT JOIN zones z ON z.id = u.zone_id
         LEFT JOIN LATERAL (
           SELECT ht.id, ht.task_type, ht.status, ht.priority, au.full_name AS assigned_to_name
             FROM housekeeping_tasks ht
             LEFT JOIN users au ON au.id = ht.assigned_to
            WHERE ht.unit_id = u.id AND ht.property_id = $1
              AND ((ht.due_date = $2::date AND ht.status IN ('pending', 'in_progress'))
                OR (ht.due_date < $2::date AND ht.status = 'pending'))
            ORDER BY (ht.due_date = $2::date) DESC, ht.due_date DESC, ht.created_at DESC, ht.id DESC
            LIMIT 1
         ) t ON true
         LEFT JOIN LATERAL (
           SELECT (g.first_name || ' ' || g.last_name) AS guest_name
             FROM reservations r
             JOIN guests g ON g.id = r.guest_id
            WHERE r.property_id = $1 AND r.unit_id = u.id
              AND r.status IN ('confirmed', 'pending', 'checked_in') AND r.check_in = $2::date
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT 1
         ) arr ON true
         LEFT JOIN LATERAL (
           SELECT (g.first_name || ' ' || g.last_name) AS guest_name
             FROM reservations r
             JOIN guests g ON g.id = r.guest_id
            WHERE r.property_id = $1 AND r.unit_id = u.id
              AND r.status IN ('checked_in', 'confirmed') AND r.check_out = $2::date
            ORDER BY r.created_at ASC, r.id ASC
            LIMIT 1
         ) dep ON true
        WHERE u.property_id = $1
        ORDER BY ut.sort_order ASC, u.code ASC`,
      [propertyId, date],
    );

    const units: HousekeepingBoard['units'] = unitsRes.rows.map((r) => ({
      unitId: r.unit_id as string,
      code: r.code as string,
      unitTypeName: loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string),
      zoneName: (r.zone_name as string | null) ?? null,
      housekeepingStatus: r.housekeeping_status as HousekeepingBoard['units'][number]['housekeepingStatus'],
      unitStatus: r.unit_status as HousekeepingBoard['units'][number]['unitStatus'],
      activeTask: r.task_id
        ? {
            id: r.task_id as string,
            taskType: r.task_type as HousekeepingTask['taskType'],
            status: r.task_status as TaskStatus,
            priority: r.task_priority as HousekeepingTask['priority'],
            assignedToName: (r.assigned_to_name as string | null) ?? null,
          }
        : null,
      arrivalToday: (r.arrival_guest as string | null) ?? null,
      departureToday: (r.departure_guest as string | null) ?? null,
      stayoverToday: Boolean(r.stayover_today),
    }));

    const tasksRes = await db.query(
      `${TASK_SELECT}
        WHERE ht.property_id = $1 AND ht.due_date = $2::date
        ORDER BY ${PRIORITY_ORDER_SQL}, ht.created_at ASC, ht.id ASC`,
      [propertyId, date],
    );
    const tasks = tasksRes.rows.map(mapHousekeepingTaskRow);

    const staffRes = await db.query(
      `SELECT DISTINCT u.id, u.full_name
         FROM users u
         JOIN user_property_roles upr ON upr.user_id = u.id
         JOIN roles r ON r.id = upr.role_id
        WHERE upr.property_id = $1
          AND r.code IN ('housekeeper', 'housekeeping_supervisor')
          AND u.status = 'active'
        ORDER BY u.full_name ASC`,
      [propertyId],
    );
    const staff = staffRes.rows.map((r) => ({ id: r.id as string, fullName: r.full_name as string }));

    const data: HousekeepingBoard = { date, units, tasks, staff };
    return ok(data);
  });

  app.get('/housekeeping/tasks', { preHandler: [requireAuth, requirePermission('housekeeping:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(tasksQuerySchema, request.query ?? {});
    const date = q.date ?? todayInTz(user.property.timezone);
    const params: unknown[] = [propertyId, date];
    const where: string[] = [`ht.property_id = $1`, `ht.due_date = $2::date`];
    if (q.status) {
      params.push(q.status);
      where.push(`ht.status = $${params.length}`);
    }
    if (q.assignedTo) {
      params.push(q.assignedTo);
      where.push(`ht.assigned_to = $${params.length}`);
    }
    if (q.unitId) {
      params.push(q.unitId);
      where.push(`ht.unit_id = $${params.length}`);
    }
    const res = await getPool().query(
      `${TASK_SELECT}
        WHERE ${where.join(' AND ')}
        ORDER BY ${PRIORITY_ORDER_SQL}, ht.created_at ASC, ht.id ASC`,
      params,
    );
    return ok(res.rows.map(mapHousekeepingTaskRow));
  });

  app.post('/housekeeping/tasks', { preHandler: [requireAuth, requirePermission('housekeeping:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(housekeepingTaskCreateSchema, request.body);
    const dueDate = input.dueDate ?? todayInTz(user.property.timezone);

    const task = await tx(async (c) => {
      const unitRes = await c.query(`SELECT id, code FROM units WHERE id = $1 AND property_id = $2`, [input.unitId, propertyId]);
      const unit = unitRes.rows[0];
      if (!unit) throw Errors.notFound('Unit');
      const inserted = await c.query(
        `INSERT INTO housekeeping_tasks
           (property_id, unit_id, task_type, status, priority, due_date, assigned_to, notes, created_by, created_at, updated_at)
         VALUES ($1, $2, $3, 'pending', $4, $5::date, $6, $7, $8, now(), now())
         RETURNING id`,
        [propertyId, input.unitId, input.taskType, input.priority, dueDate, input.assignedTo ?? null, input.notes ?? null, user.id],
      );
      const id = inserted.rows[0].id as string;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'housekeeping.task_create',
        entityType: 'housekeeping_task',
        entityId: id,
        summary: `Task created for ${unit.code as string}: ${input.taskType} (${input.priority})`,
        diff: { after: { unitId: input.unitId, taskType: input.taskType, priority: input.priority, dueDate, assignedTo: input.assignedTo ?? null, notes: input.notes ?? null } },
      });
      const mapped = await getHousekeepingTaskById(c, propertyId, id);
      if (!mapped) throw Errors.notFound('Housekeeping task');
      return mapped;
    });
    return reply.status(201).send(ok(task));
  });

  app.patch('/housekeeping/tasks/:id', { preHandler: [requireAuth, requirePermission('housekeeping:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(housekeepingTaskUpdateSchema, request.body);

    const task = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT ht.id, ht.unit_id, ht.status, ht.priority, ht.assigned_to, ht.notes, u.code AS unit_code
           FROM housekeeping_tasks ht
           JOIN units u ON u.id = ht.unit_id
          WHERE ht.id = $1 AND ht.property_id = $2
          FOR UPDATE OF ht`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Housekeeping task');
      const oldStatus = cur.status as TaskStatus;
      const newStatus = input.status ?? oldStatus;
      if (newStatus !== oldStatus && !TASK_TRANSITIONS[oldStatus].includes(newStatus)) {
        throw Errors.conflict('INVALID_TRANSITION', `A housekeeping task in status "${oldStatus}" cannot move to "${newStatus}"`, {
          from: oldStatus,
          to: newStatus,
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
      if (input.notes !== undefined) push('notes', input.notes);

      const statusChanged = newStatus !== oldStatus;
      if (statusChanged && newStatus === 'in_progress') {
        sets.push('started_at = COALESCE(started_at, now())');
        await c.query(`UPDATE units SET housekeeping_status = 'in_progress', updated_at = now() WHERE id = $1 AND property_id = $2`, [
          cur.unit_id,
          propertyId,
        ]);
      }
      if (statusChanged && newStatus === 'done') {
        sets.push('completed_at = now()');
        await c.query(`UPDATE units SET housekeeping_status = 'clean', updated_at = now() WHERE id = $1 AND property_id = $2`, [
          cur.unit_id,
          propertyId,
        ]);
      }
      if (statusChanged && newStatus === 'inspected') {
        vals.push(user.id);
        sets.push(`inspected_by = $${vals.length}`);
        sets.push('inspected_at = now()');
        await c.query(`UPDATE units SET housekeeping_status = 'inspected', updated_at = now() WHERE id = $1 AND property_id = $2`, [
          cur.unit_id,
          propertyId,
        ]);
      }

      await c.query(`UPDATE housekeeping_tasks SET ${sets.join(', ')} WHERE id = $1 AND property_id = $2`, vals);

      const before = { status: oldStatus, priority: cur.priority, assignedTo: cur.assigned_to ?? null, notes: cur.notes ?? null };
      const after = {
        status: newStatus,
        priority: input.priority ?? cur.priority,
        assignedTo: input.assignedTo !== undefined ? input.assignedTo : (cur.assigned_to ?? null),
        notes: input.notes !== undefined ? input.notes : (cur.notes ?? null),
      };
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'housekeeping.task_update',
        entityType: 'housekeeping_task',
        entityId: params.id,
        summary:
          newStatus !== oldStatus
            ? `Task for ${cur.unit_code as string}: ${oldStatus} → ${newStatus}`
            : `Task for ${cur.unit_code as string} updated`,
        diff: diffOf(before, after),
      });
      const mapped = await getHousekeepingTaskById(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('Housekeeping task');
      return mapped;
    });
    return ok(task);
  });

  app.patch('/housekeeping/units/:unitId', { preHandler: [requireAuth, requirePermission('housekeeping:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { unitId: string };
    const input = parse(unitStatusSchema, request.body);

    await tx(async (c) => {
      const curRes = await c.query(
        `SELECT id, code, housekeeping_status FROM units WHERE id = $1 AND property_id = $2 FOR UPDATE`,
        [params.unitId, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Unit');
      await c.query(`UPDATE units SET housekeeping_status = $2, updated_at = now() WHERE id = $1 AND property_id = $3`, [
        params.unitId,
        input.housekeepingStatus,
        propertyId,
      ]);
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'housekeeping.unit_status',
        entityType: 'unit',
        entityId: params.unitId,
        summary: `Unit ${cur.code as string} housekeeping status → ${input.housekeepingStatus}`,
        diff: diffOf({ housekeepingStatus: cur.housekeeping_status }, { housekeepingStatus: input.housekeepingStatus }),
      });
    });
    return ok({ unitId: params.unitId, housekeepingStatus: input.housekeepingStatus });
  });
}
