import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  isoDate,
  promotionInputSchema,
  rateCalendarSetSchema,
  ratePlanCreateSchema,
  ratePlanUpdateSchema,
  uuid,
  type RateCalendarCell,
  type RateCalendarRow,
} from '@lunja/contracts';
import { getPool, isUniqueViolation, query, tx, type Db } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { computedPlanNightly, loadPricingRatePlan, loadPricingUnitType } from '../../lib/pricing.js';
import { addDays, daysBetween, eachDate } from '../../lib/time.js';
import { mapPromotionRow, mapRatePlanAdmin } from './service.js';

const calendarQuerySchema = z.object({
  unitTypeId: uuid,
  ratePlanId: uuid,
  from: isoDate,
  to: isoDate,
});

async function loadRatePlanRow(db: Db, propertyId: string, id: string) {
  const res = await db.query(`SELECT * FROM rate_plans WHERE id = $1 AND property_id = $2`, [id, propertyId]);
  return res.rows[0] ?? null;
}

async function loadPromotionRow(db: Db, propertyId: string, id: string) {
  const res = await db.query(`SELECT * FROM promotions WHERE id = $1 AND property_id = $2`, [id, propertyId]);
  return res.rows[0] ?? null;
}

export async function ratesRoutes(app: FastifyInstance): Promise<void> {
  // ───────────────────────── Rate plans ─────────────────────────

  app.get('/rates/plans', { preHandler: [requireAuth, requirePermission('rates:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await query(`SELECT * FROM rate_plans WHERE property_id = $1 ORDER BY sort_order, code`, [user.property.id]);
    return ok(res.rows.map(mapRatePlanAdmin));
  });

  app.post('/rates/plans', { preHandler: [requireAuth, requirePermission('rates:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(ratePlanCreateSchema, request.body);
    try {
      const row = await tx(async (c) => {
        const sortRes = await c.query(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM rate_plans WHERE property_id = $1`, [
          user.property.id,
        ]);
        const sortOrder = Number(sortRes.rows[0].next);
        const ins = await c.query(
          `INSERT INTO rate_plans (property_id, code, name_fr, name_en, name_ar, description_fr, description_en, description_ar,
             meal_plan, modifier_percent, adjustment_minor, refundable, cancellation_hours, penalty_percent, min_stay, active, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           RETURNING *`,
          [
            user.property.id,
            input.code,
            input.nameFr,
            input.nameEn,
            input.nameAr,
            input.descriptionFr ?? null,
            input.descriptionEn ?? null,
            input.descriptionAr ?? null,
            input.mealPlan,
            input.modifierPercent,
            input.adjustmentMinor,
            input.refundable,
            input.cancellationHours,
            input.penaltyPercent,
            input.minStay,
            input.active,
            sortOrder,
          ],
        );
        const created = ins.rows[0];
        await writeAudit(c, {
          ...actorFromRequest(request),
          propertyId: user.property.id,
          action: 'rate_plan.create',
          entityType: 'rate_plan',
          entityId: created.id,
          summary: `Rate plan ${created.name_en || created.name_fr} (${created.code}) created`,
          diff: { after: input },
        });
        return created;
      });
      return reply.status(201).send(ok(mapRatePlanAdmin(row)));
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('DUPLICATE', 'A rate plan with this code already exists');
      throw err;
    }
  });

  app.patch('/rates/plans/:id', { preHandler: [requireAuth, requirePermission('rates:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(ratePlanUpdateSchema, rawBody);

    const row = await tx(async (c) => {
      const existing = await loadRatePlanRow(c, user.property.id, id);
      if (!existing) throw Errors.notFound('Rate plan');

      const columns: Record<string, string> = {
        nameFr: 'name_fr',
        nameEn: 'name_en',
        nameAr: 'name_ar',
        descriptionFr: 'description_fr',
        descriptionEn: 'description_en',
        descriptionAr: 'description_ar',
        mealPlan: 'meal_plan',
        modifierPercent: 'modifier_percent',
        adjustmentMinor: 'adjustment_minor',
        refundable: 'refundable',
        cancellationHours: 'cancellation_hours',
        penaltyPercent: 'penalty_percent',
        minStay: 'min_stay',
        active: 'active',
      };
      const sets: string[] = [];
      const params: unknown[] = [];
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      for (const key of Object.keys(columns)) {
        if (!(key in rawBody) || (input as Record<string, unknown>)[key] === undefined) continue;
        const value = (input as Record<string, unknown>)[key];
        params.push(value ?? null);
        sets.push(`${columns[key]} = $${params.length}`);
        before[columns[key]] = (existing as Record<string, any>)[columns[key]];
        after[columns[key]] = value ?? null;
      }

      let updated = existing;
      if (sets.length > 0) {
        params.push(id, user.property.id);
        const upd = await c.query(
          `UPDATE rate_plans SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length - 1} AND property_id = $${params.length} RETURNING *`,
          params,
        );
        updated = upd.rows[0];
      }
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'rate_plan.update',
        entityType: 'rate_plan',
        entityId: id,
        summary: `Rate plan ${updated.code} updated`,
        diff: diffOf(before, after),
      });
      return updated;
    });
    return ok(mapRatePlanAdmin(row));
  });

  // ───────────────────────── Rate calendar ─────────────────────────

  app.get('/rates/calendar', { preHandler: [requireAuth, requirePermission('rates:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(calendarQuerySchema, request.query ?? {});
    if (q.to < q.from) throw Errors.validation([{ path: 'to', message: 'to must be on or after from' }]);
    if (daysBetween(q.from, q.to) > 62) {
      throw Errors.validation([{ path: 'to', message: 'Date range cannot exceed 62 days' }]);
    }

    const unitType = await loadPricingUnitType(getPool(), user.property.id, q.unitTypeId);
    const plan = await loadPricingRatePlan(getPool(), user.property.id, q.ratePlanId);
    const computedPriceMinor = computedPlanNightly(unitType, plan);

    const calRes = await query(
      `SELECT to_char(stay_date, 'YYYY-MM-DD') AS stay_date, price_minor, closed, min_stay, max_stay,
              closed_to_arrival, closed_to_departure
         FROM rate_calendar
        WHERE unit_type_id = $1 AND rate_plan_id = $2 AND stay_date >= $3::date AND stay_date <= $4::date`,
      [q.unitTypeId, q.ratePlanId, q.from, q.to],
    );
    const byDate = new Map<string, any>();
    for (const r of calRes.rows) byDate.set(r.stay_date, r);

    const cells: RateCalendarCell[] = eachDate(q.from, addDays(q.to, 1)).map((date) => {
      const override = byDate.get(date);
      if (override) {
        return {
          date,
          priceMinor: Number(override.price_minor),
          computedPriceMinor,
          isOverride: true,
          closed: Boolean(override.closed),
          minStay: override.min_stay ?? null,
          maxStay: override.max_stay ?? null,
          closedToArrival: Boolean(override.closed_to_arrival),
          closedToDeparture: Boolean(override.closed_to_departure),
        };
      }
      return {
        date,
        priceMinor: computedPriceMinor,
        computedPriceMinor,
        isOverride: false,
        closed: false,
        minStay: null,
        maxStay: null,
        closedToArrival: false,
        closedToDeparture: false,
      };
    });

    const row: RateCalendarRow = {
      unitTypeId: q.unitTypeId,
      unitTypeSlug: unitType.slug,
      ratePlanId: q.ratePlanId,
      ratePlanCode: plan.code,
      baseRateMinor: unitType.baseRateMinor,
      cells,
    };
    return ok([row]);
  });

  app.put('/rates/calendar', { preHandler: [requireAuth, requirePermission('rates:write')] }, async (request) => {
    const user = sessionOf(request);
    const input = parse(rateCalendarSetSchema, request.body);

    const updatedCount = await tx(async (c) => {
      const unitType = await loadPricingUnitType(c, user.property.id, input.unitTypeId);
      const plan = await loadPricingRatePlan(c, user.property.id, input.ratePlanId);
      const computed = computedPlanNightly(unitType, plan);

      let count = 0;
      if (input.reset) {
        const del = await c.query(
          `DELETE FROM rate_calendar WHERE property_id = $1 AND unit_type_id = $2 AND rate_plan_id = $3 AND stay_date BETWEEN $4::date AND $5::date`,
          [user.property.id, input.unitTypeId, input.ratePlanId, input.dateFrom, input.dateTo],
        );
        count = del.rowCount ?? 0;
      } else {
        const existingRes = await c.query(
          `SELECT to_char(stay_date, 'YYYY-MM-DD') AS stay_date, price_minor, closed, min_stay, max_stay,
                  closed_to_arrival, closed_to_departure
             FROM rate_calendar
            WHERE unit_type_id = $1 AND rate_plan_id = $2 AND stay_date BETWEEN $3::date AND $4::date`,
          [input.unitTypeId, input.ratePlanId, input.dateFrom, input.dateTo],
        );
        const existing = new Map<string, any>();
        for (const r of existingRes.rows) existing.set(r.stay_date, r);

        const dates = eachDate(input.dateFrom, addDays(input.dateTo, 1));
        for (const date of dates) {
          const row = existing.get(date);
          const price = input.priceMinor ?? (row ? Number(row.price_minor) : computed);
          const closed = input.closed ?? (row ? Boolean(row.closed) : false);
          const minStay = input.minStay !== undefined ? input.minStay : row?.min_stay ?? null;
          const maxStay = input.maxStay !== undefined ? input.maxStay : row?.max_stay ?? null;
          const closedToArrival = input.closedToArrival ?? (row ? Boolean(row.closed_to_arrival) : false);
          const closedToDeparture = input.closedToDeparture ?? (row ? Boolean(row.closed_to_departure) : false);
          await c.query(
            `INSERT INTO rate_calendar (property_id, unit_type_id, rate_plan_id, stay_date, price_minor, closed, min_stay, max_stay,
               closed_to_arrival, closed_to_departure, updated_by, updated_at)
             VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,now())
             ON CONFLICT (unit_type_id, rate_plan_id, stay_date) DO UPDATE SET
               price_minor = EXCLUDED.price_minor,
               closed = EXCLUDED.closed,
               min_stay = EXCLUDED.min_stay,
               max_stay = EXCLUDED.max_stay,
               closed_to_arrival = EXCLUDED.closed_to_arrival,
               closed_to_departure = EXCLUDED.closed_to_departure,
               updated_by = EXCLUDED.updated_by,
               updated_at = now()`,
            [
              user.property.id,
              input.unitTypeId,
              input.ratePlanId,
              date,
              price,
              closed,
              minStay,
              maxStay,
              closedToArrival,
              closedToDeparture,
              user.id,
            ],
          );
          count += 1;
        }
      }

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'rate_calendar.update',
        entityType: 'rate_calendar',
        entityId: `${input.unitTypeId}:${input.ratePlanId}`,
        summary: input.reset
          ? `Rate calendar reset for ${unitType.code} / ${plan.code} (${input.dateFrom} → ${input.dateTo})`
          : `Rate calendar updated for ${unitType.code} / ${plan.code} (${input.dateFrom} → ${input.dateTo})`,
        diff: {
          after: {
            unitTypeId: input.unitTypeId,
            ratePlanId: input.ratePlanId,
            dateFrom: input.dateFrom,
            dateTo: input.dateTo,
            reset: input.reset,
            priceMinor: input.priceMinor,
            closed: input.closed,
            minStay: input.minStay,
            maxStay: input.maxStay,
            closedToArrival: input.closedToArrival,
            closedToDeparture: input.closedToDeparture,
            updated: count,
          },
        },
      });
      return count;
    });

    return ok({ updated: updatedCount });
  });

  // ───────────────────────── Promotions ─────────────────────────

  app.get('/promotions', { preHandler: [requireAuth, requirePermission('rates:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await query(
      `SELECT * FROM promotions WHERE property_id = $1 ORDER BY active DESC, code`,
      [user.property.id],
    );
    return ok(res.rows.map(mapPromotionRow));
  });

  app.post('/promotions', { preHandler: [requireAuth, requirePermission('rates:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(promotionInputSchema, request.body);
    if (input.discountType === 'percent' && input.discountValue > 100) {
      throw Errors.validation([{ path: 'discountValue', message: 'Percent discount cannot exceed 100' }]);
    }
    try {
      const row = await tx(async (c) => {
        const ins = await c.query(
          `INSERT INTO promotions (property_id, code, name, description, discount_type, discount_value, valid_from, valid_to,
             min_nights, max_uses, used_count, active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,$11)
           RETURNING *`,
          [
            user.property.id,
            input.code,
            input.name,
            input.description ?? null,
            input.discountType,
            input.discountValue,
            input.validFrom ?? null,
            input.validTo ?? null,
            input.minNights,
            input.maxUses ?? null,
            input.active,
          ],
        );
        const created = ins.rows[0];
        await writeAudit(c, {
          ...actorFromRequest(request),
          propertyId: user.property.id,
          action: 'promotion.create',
          entityType: 'promotion',
          entityId: created.id,
          summary: `Promotion ${created.code} created`,
          diff: { after: input },
        });
        return created;
      });
      return reply.status(201).send(ok(mapPromotionRow(row)));
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('DUPLICATE', 'A promotion with this code already exists');
      throw err;
    }
  });

  app.patch('/promotions/:id', { preHandler: [requireAuth, requirePermission('rates:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(promotionInputSchema.partial(), rawBody);
    const patch = input as Record<string, unknown>;

    try {
      const row = await tx(async (c) => {
        const existing = await loadPromotionRow(c, user.property.id, id);
        if (!existing) throw Errors.notFound('Promotion');
        const mergedType = ('discountType' in rawBody ? patch.discountType : existing.discount_type) as string;
        const mergedValue = Number('discountValue' in rawBody ? patch.discountValue : existing.discount_value);
        if (mergedType === 'percent' && mergedValue > 100) {
          throw Errors.validation([{ path: 'discountValue', message: 'Percent discount cannot exceed 100' }]);
        }

        const columns: Record<string, string> = {
          code: 'code',
          name: 'name',
          description: 'description',
          discountType: 'discount_type',
          discountValue: 'discount_value',
          validFrom: 'valid_from',
          validTo: 'valid_to',
          minNights: 'min_nights',
          maxUses: 'max_uses',
          active: 'active',
        };
        const sets: string[] = [];
        const params: unknown[] = [];
        const before: Record<string, unknown> = {};
        const after: Record<string, unknown> = {};
        for (const [key, col] of Object.entries(columns)) {
          if (!(key in rawBody) || rawBody[key] === undefined) continue;
          const value = patch[key];
          params.push(value ?? null);
          sets.push(`${col} = $${params.length}`);
          before[key] = (existing as Record<string, any>)[col] ?? null;
          after[key] = value ?? null;
        }

        let updated = existing;
        if (sets.length > 0) {
          params.push(id, user.property.id);
          const upd = await c.query(
            `UPDATE promotions SET ${sets.join(', ')} WHERE id = $${params.length - 1} AND property_id = $${params.length} RETURNING *`,
            params,
          );
          updated = upd.rows[0];
        }
        await writeAudit(c, {
          ...actorFromRequest(request),
          propertyId: user.property.id,
          action: 'promotion.update',
          entityType: 'promotion',
          entityId: id,
          summary: `Promotion ${updated.code} updated`,
          diff: diffOf(before, after),
        });
        return updated;
      });
      return ok(mapPromotionRow(row));
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('DUPLICATE', 'A promotion with this code already exists');
      throw err;
    }
  });
}
