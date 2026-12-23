import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  blockCreateSchema,
  isoDate,
  unitTypeUpdateSchema,
  unitUpdateSchema,
  uuid,
  type TypeAvailability,
} from '@lunja/contracts';
import { getPool, query, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { getTypeAvailability, lockInventory } from '../../lib/availability.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { loc } from '../../lib/pricing.js';
import { daysBetween, todayInTz } from '../../lib/time.js';
import {
  BLOCK_SELECT,
  UNIT_SELECT,
  loadUnitAdmin,
  loadUnitTypeAdmins,
  mapBlockRow,
  mapUnitAdmin,
} from './service.js';

const availabilityQuerySchema = z.object({
  unitTypeId: uuid.optional(),
  from: isoDate,
  to: isoDate,
});

export async function inventoryRoutes(app: FastifyInstance): Promise<void> {
  // ───────────────────────── Unit types ─────────────────────────

  app.get('/unit-types', { preHandler: [requireAuth, requirePermission('inventory:read')] }, async (request) => {
    const user = sessionOf(request);
    const today = todayInTz(user.property.timezone);
    const rows = await loadUnitTypeAdmins(getPool(), user.property.id, today);
    return ok(rows);
  });

  app.patch('/unit-types/:id', { preHandler: [requireAuth, requirePermission('inventory:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(unitTypeUpdateSchema, rawBody);
    const today = todayInTz(user.property.timezone);

    const result = await tx(async (c) => {
      const existingRes = await c.query(`SELECT * FROM unit_types WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, user.property.id]);
      const existing = existingRes.rows[0];
      if (!existing) throw Errors.notFound('Accommodation type');

      const columns: Record<string, string> = {
        nameFr: 'name_fr',
        nameEn: 'name_en',
        nameAr: 'name_ar',
        shortDescFr: 'short_desc_fr',
        shortDescEn: 'short_desc_en',
        shortDescAr: 'short_desc_ar',
        descriptionFr: 'description_fr',
        descriptionEn: 'description_en',
        descriptionAr: 'description_ar',
        capacityAdults: 'capacity_adults',
        capacityChildren: 'capacity_children',
        maxOccupancy: 'max_occupancy',
        baseRateMinor: 'base_rate_minor',
        extraAdultMinor: 'extra_adult_minor',
        active: 'active',
      };
      const sets: string[] = [];
      const params: unknown[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};

      for (const [key, col] of Object.entries(columns)) {
        if (!(key in rawBody) || (input as Record<string, unknown>)[key] === undefined) continue;
        const value = (input as Record<string, unknown>)[key];
        params.push(value ?? null);
        sets.push(`${col} = $${params.length}`);
        before[key] = (existing as Record<string, any>)[col] ?? null;
        after[key] = value ?? null;
      }
      for (const key of ['amenities', 'photos'] as const) {
        if (!(key in rawBody) || input[key] === undefined) continue;
        params.push(JSON.stringify(input[key]));
        sets.push(`${key} = $${params.length}::jsonb`);
        before[key] = (existing as Record<string, any>)[key] ?? [];
        after[key] = input[key];
      }

      if (sets.length > 0) {
        params.push(id, user.property.id);
        await c.query(
          `UPDATE unit_types SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length - 1} AND property_id = $${params.length}`,
          params,
        );
      }

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'unit_type.update',
        entityType: 'unit_type',
        entityId: id,
        summary: `Accommodation type ${existing.code} updated`,
        diff: diffOf(before, after),
      });
      return loadUnitTypeAdmins(c, user.property.id, today, id);
    });

    if (!result[0]) throw Errors.notFound('Accommodation type');
    return ok(result[0]);
  });

  // ───────────────────────── Units ─────────────────────────

  app.get('/units', { preHandler: [requireAuth, requirePermission('inventory:read')] }, async (request) => {
    const user = sessionOf(request);
    const today = todayInTz(user.property.timezone);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const rawSize = Number.parseInt(String(q.pageSize ?? '100'), 10) || 100;
    const pageSize = Math.min(300, Math.max(1, rawSize));
    const offset = (page - 1) * pageSize;

    const where: string[] = ['u.property_id = $1'];
    const params: unknown[] = [user.property.id, today];
    if (q.unitTypeId) {
      parse(uuid, q.unitTypeId);
      params.push(q.unitTypeId);
      where.push(`u.unit_type_id = $${params.length}`);
    }
    if (q.status) {
      params.push(q.status);
      where.push(`u.status = $${params.length}`);
    }
    if (q.housekeepingStatus) {
      params.push(q.housekeepingStatus);
      where.push(`u.housekeeping_status = $${params.length}`);
    }
    if (q.zoneId) {
      parse(uuid, q.zoneId);
      params.push(q.zoneId);
      where.push(`u.zone_id = $${params.length}`);
    }
    if (q.search !== undefined && String(q.search).trim() !== '') {
      params.push(`%${String(q.search).trim()}%`);
      const p = `$${params.length}`;
      where.push(`(u.code ILIKE ${p} OR ut.name_fr ILIKE ${p} OR ut.name_en ILIKE ${p} OR u.view_name ILIKE ${p})`);
    }
    const whereSql = where.join(' AND ');

    const totalRes = await query(
      `SELECT count(*)::int AS n FROM units u JOIN unit_types ut ON ut.id = u.unit_type_id WHERE ${whereSql} AND $2::date IS NOT NULL`,
      params,
    );
    const total = Number(totalRes.rows[0].n);

    params.push(pageSize, offset);
    const limitIdx = params.length - 1;
    const offsetIdx = params.length;
    const res = await query(
      `${UNIT_SELECT} WHERE ${whereSql} ORDER BY u.code LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      params,
    );
    return ok(
      res.rows.map(mapUnitAdmin),
      { total, page, pageSize },
    );
  });

  app.patch('/units/:id', { preHandler: [requireAuth, requirePermission('inventory:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(unitUpdateSchema, rawBody);
    const today = todayInTz(user.property.timezone);

    const updated = await tx(async (c) => {
      const existingRes = await c.query(`SELECT * FROM units WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, user.property.id]);
      const existing = existingRes.rows[0];
      if (!existing) throw Errors.notFound('Unit');

      const columns: Record<string, string> = {
        status: 'status',
        housekeepingStatus: 'housekeeping_status',
        notesInternal: 'notes_internal',
        viewName: 'view_name',
        floor: 'floor',
      };
      const sets: string[] = [];
      const params: unknown[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const [key, col] of Object.entries(columns)) {
        if (!(key in rawBody) || (input as Record<string, unknown>)[key] === undefined) continue;
        const value = (input as Record<string, unknown>)[key];
        params.push(value ?? null);
        sets.push(`${col} = $${params.length}`);
        before[key] = (existing as Record<string, any>)[col] ?? null;
        after[key] = value ?? null;
      }

      if (sets.length > 0) {
        params.push(id, user.property.id);
        await c.query(
          `UPDATE units SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length - 1} AND property_id = $${params.length}`,
          params,
        );
      }

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'unit.update',
        entityType: 'unit',
        entityId: id,
        summary: `Unit ${existing.code} updated`,
        diff: diffOf(before, after),
      });
      return loadUnitAdmin(c, user.property.id, id, today);
    });
    if (!updated) throw Errors.notFound('Unit');
    return ok(updated);
  });

  // ───────────────────────── Zones ─────────────────────────

  app.get('/zones', { preHandler: [requireAuth, requirePermission('inventory:read')] }, async (request) => {
    const user = sessionOf(request);
    const [zoneRes, bldRes] = await Promise.all([
      query(`SELECT id, code, name, kind FROM zones WHERE property_id = $1 ORDER BY sort_order, code`, [user.property.id]),
      query(`SELECT id, zone_id, code, name FROM buildings WHERE property_id = $1 ORDER BY code`, [user.property.id]),
    ]);
    const buildingsByZone = new Map<string, { id: string; code: string; name: string }[]>();
    for (const b of bldRes.rows) {
      const key = b.zone_id ?? '';
      if (!buildingsByZone.has(key)) buildingsByZone.set(key, []);
      buildingsByZone.get(key)!.push({ id: b.id, code: b.code, name: b.name });
    }
    return ok(
      zoneRes.rows.map((z) => ({
        id: z.id,
        code: z.code,
        name: z.name,
        kind: z.kind,
        buildings: buildingsByZone.get(z.id) ?? [],
      })),
    );
  });

  // ───────────────────────── Blocks ─────────────────────────

  app.get('/blocks', { preHandler: [requireAuth, requirePermission('inventory:read')] }, async (request) => {
    const user = sessionOf(request);
    const today = todayInTz(user.property.timezone);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const where: string[] = ['b.property_id = $1'];
    const params: unknown[] = [user.property.id];

    const includePast = ['true', '1'].includes(String(q.includePast ?? '').toLowerCase());
    if (!includePast) {
      params.push(today);
      where.push(`b.end_date >= $${params.length}::date`);
    }
    if (q.from) {
      const from = parse(isoDate, q.from);
      params.push(from);
      where.push(`b.end_date > $${params.length}::date`);
    }
    if (q.to) {
      const to = parse(isoDate, q.to);
      params.push(to);
      where.push(`b.start_date <= $${params.length}::date`);
    }
    if (q.unitTypeId) {
      const unitTypeId = parse(uuid, q.unitTypeId);
      params.push(unitTypeId);
      where.push(`b.unit_type_id = $${params.length}`);
    }
    const res = await query(
      `${BLOCK_SELECT} WHERE ${where.join(' AND ')} ORDER BY b.start_date DESC, b.created_at DESC`,
      params,
    );
    return ok(res.rows.map(mapBlockRow));
  });

  app.post('/blocks', { preHandler: [requireAuth, requirePermission('inventory:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(blockCreateSchema, request.body);

    const typeRes = await query(`SELECT id, code FROM unit_types WHERE id = $1 AND property_id = $2`, [input.unitTypeId, user.property.id]);
    if (!typeRes.rows[0]) throw Errors.notFound('Accommodation type');

    if (input.unitId) {
      const unitRes = await query(`SELECT id, unit_type_id, status FROM units WHERE id = $1 AND property_id = $2`, [
        input.unitId,
        user.property.id,
      ]);
      const unit = unitRes.rows[0];
      if (!unit) throw Errors.notFound('Unit');
      if (unit.unit_type_id !== input.unitTypeId) {
        throw Errors.validation([{ path: 'unitId', message: 'Unit does not belong to the selected accommodation type' }]);
      }
    }

    const block = await tx(async (c) => {
      await lockInventory(c, input.unitTypeId);
      const av = await getTypeAvailability(c, {
        propertyId: user.property.id,
        unitTypeId: input.unitTypeId,
        checkIn: input.startDate,
        checkOut: input.endDate,
      });

      let reduces = 1;
      if (input.unitId) {
        const unitRes = await c.query(`SELECT status FROM units WHERE id = $1`, [input.unitId]);
        reduces = unitRes.rows[0]?.status === 'active' ? 1 : 0;
      }
      if (reduces > 0 && av.minAvailable < 1) {
        const minNight = av.nights.reduce((min, n) => (n.available < min.available ? n : min), av.nights[0]);
        throw Errors.conflict('OVER_ALLOCATION', 'This block would conflict with existing reservations or holds', {
          date: minNight?.date ?? input.startDate,
        });
      }

      const ins = await c.query(
        `INSERT INTO availability_blocks (property_id, unit_type_id, unit_id, start_date, end_date, kind, reason, source, created_by)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,'dashboard',$8)
         RETURNING id`,
        [
          user.property.id,
          input.unitTypeId,
          input.unitId ?? null,
          input.startDate,
          input.endDate,
          input.kind,
          input.reason,
          user.id,
        ],
      );
      const blockId = ins.rows[0].id;
      const rowRes = await c.query(`${BLOCK_SELECT} WHERE b.id = $1`, [blockId]);
      const mapped = mapBlockRow(rowRes.rows[0]);

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'block.create',
        entityType: 'availability_block',
        entityId: blockId,
        summary: `Block (${input.kind}) created for ${input.startDate} → ${input.endDate}`,
        diff: { after: mapped },
      });
      return mapped;
    });

    return reply.status(201).send(ok(block));
  });

  app.delete('/blocks/:id', { preHandler: [requireAuth, requirePermission('inventory:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    await tx(async (c) => {
      const existingRes = await c.query(
        `SELECT b.*, ut.code AS type_code FROM availability_blocks b JOIN unit_types ut ON ut.id = b.unit_type_id
          WHERE b.id = $1 AND b.property_id = $2 FOR UPDATE OF b`,
        [id, user.property.id],
      );
      const existing = existingRes.rows[0];
      if (!existing) throw Errors.notFound('Block');
      await lockInventory(c, existing.unit_type_id);
      await c.query(`DELETE FROM availability_blocks WHERE id = $1`, [id]);
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'block.delete',
        entityType: 'availability_block',
        entityId: id,
        summary: `Block released for ${existing.type_code} (${existing.start_date} → ${existing.end_date})`,
        diff: { before: { startDate: existing.start_date, endDate: existing.end_date, kind: existing.kind, reason: existing.reason } },
      });
    });
    return ok({ released: true });
  });

  // ───────────────────────── Availability ─────────────────────────

  app.get('/availability', { preHandler: [requireAuth, requirePermission('inventory:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(availabilityQuerySchema, request.query ?? {});
    if (q.to <= q.from) {
      throw Errors.validation([{ path: 'to', message: 'to must be after from' }]);
    }
    if (daysBetween(q.from, q.to) > 62) {
      throw Errors.validation([{ path: 'to', message: 'Date range cannot exceed 62 days' }]);
    }

    let typesRes;
    if (q.unitTypeId) {
      typesRes = await query(
        `SELECT id, code, name_fr, name_en, name_ar FROM unit_types WHERE id = $1 AND property_id = $2`,
        [q.unitTypeId, user.property.id],
      );
      if (!typesRes.rows[0]) throw Errors.notFound('Accommodation type');
    } else {
      typesRes = await query(
        `SELECT id, code, name_fr, name_en, name_ar FROM unit_types WHERE property_id = $1 AND active ORDER BY sort_order, code`,
        [user.property.id],
      );
    }

    const out: TypeAvailability[] = [];
    for (const t of typesRes.rows) {
      const av = await getTypeAvailability(getPool(), {
        propertyId: user.property.id,
        unitTypeId: t.id,
        checkIn: q.from,
        checkOut: q.to,
      });
      out.push({
        unitTypeId: t.id,
        code: t.code,
        name: loc(t.name_fr, t.name_en, t.name_ar),
        totalUnits: av.activeUnits,
        nights: av.nights,
        minAvailable: av.minAvailable,
      });
    }
    return ok(out);
  });
}
