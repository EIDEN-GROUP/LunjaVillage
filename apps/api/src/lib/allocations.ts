import type {
  AllocationBoard,
  AllocationBoardDay,
  AllocationChannelOption,
  AllocationPlanInput,
  AllocationPlanResult,
  AllocationPoolLevel,
  AllocationPoolRow,
  AllocationSettings,
  AllocationSettingsUpdateInput,
  AllocationSuggestion,
  AllocationTransfer,
  AllocationTransferAppliedNight,
  AllocationTransferApproveInput,
  AllocationTransferCalculation,
  AllocationTransferCreateInput,
  AllocationTransferNight,
  AllocationTypeDay,
  LocalizedText,
} from '@lunja/contracts';
import type { Pool } from 'pg';
import type { Db } from '../db/pool.js';
import { tx } from '../db/pool.js';
import { writeAudit } from './audit.js';
import { lockInventory } from './availability.js';
import { getPoolChannels, resolvePool } from './channel-pools.js';
import { Errors } from './errors.js';
import { notify } from './notify.js';
import { loc } from './pricing.js';
import { addDays, eachDate, todayInTz } from './time.js';

/**
 * Operating Model B — channel allocation pools, pace alerts and transfer approvals (Team Guide, phase 3).
 *
 * - A (unit type, stay date) with no `allocation_days` row stays in SHARED mode (legacy behaviour).
 * - With an `allocation_days` row the category-date is in ALLOCATED mode: only channels holding a pool
 *   (`channel_allocations`) may sell that night, capped by `min(global availability, pool − pool consumption)`.
 *   The two methods are never mixed on the same category-date.
 * - Pools: the direct family (website + front desk + phone) shares one direct pool; each OTA/connector owns its pool.
 * - Transfers only move FREE units (allocated − booked/holds − direct safety stock). Approval re-validates under
 *   the inventory lock and refuses stale calculations. A kill switch pauses all transfers.
 */

export interface AllocationActor {
  id: string;
  email: string;
  roles: string[];
}

const MANAGER_ROLES = new Set(['general_manager', 'owner']);

/* ───────────────────────── Settings ───────────────────────── */

function mapSettings(r: Record<string, unknown>): AllocationSettings {
  return {
    transfersEnabled: Boolean(r.transfers_enabled),
    largeTransferThreshold: Number(r.large_transfer_threshold),
    directSafetyStock: Number(r.direct_safety_stock),
    warnPercent: Number(r.warn_percent),
    suggestPercent: Number(r.suggest_percent),
    criticalPercent: Number(r.critical_percent),
    updatedAt: r.updated_at ? new Date(r.updated_at as string).toISOString() : null,
  };
}

export async function getAllocationSettings(db: Db, propertyId: string): Promise<AllocationSettings> {
  const res = await db.query(`SELECT * FROM allocation_settings WHERE property_id = $1`, [propertyId]);
  if (res.rows[0]) return mapSettings(res.rows[0]);
  await db.query(`INSERT INTO allocation_settings (property_id) VALUES ($1) ON CONFLICT (property_id) DO NOTHING`, [propertyId]);
  const again = await db.query(`SELECT * FROM allocation_settings WHERE property_id = $1`, [propertyId]);
  return mapSettings(again.rows[0] ?? {});
}

export async function updateAllocationSettings(
  pool: Db,
  propertyId: string,
  actor: AllocationActor,
  input: AllocationSettingsUpdateInput,
): Promise<AllocationSettings> {
  return tx(async (c) => {
    const current = await getAllocationSettings(c, propertyId);
    const next: AllocationSettings = {
      transfersEnabled: input.transfersEnabled ?? current.transfersEnabled,
      largeTransferThreshold: input.largeTransferThreshold ?? current.largeTransferThreshold,
      directSafetyStock: input.directSafetyStock ?? current.directSafetyStock,
      warnPercent: input.warnPercent ?? current.warnPercent,
      suggestPercent: input.suggestPercent ?? current.suggestPercent,
      criticalPercent: input.criticalPercent ?? current.criticalPercent,
      updatedAt: current.updatedAt,
    };
    if (!(next.warnPercent <= next.suggestPercent && next.suggestPercent <= next.criticalPercent)) {
      throw Errors.validation([{ path: 'suggestPercent', message: 'Thresholds must satisfy warn ≤ suggest ≤ critical' }]);
    }
    const res = await c.query(
      `UPDATE allocation_settings
          SET transfers_enabled = $2, large_transfer_threshold = $3, direct_safety_stock = $4,
              warn_percent = $5, suggest_percent = $6, critical_percent = $7, updated_by = $8, updated_at = now()
        WHERE property_id = $1 RETURNING *`,
      [propertyId, next.transfersEnabled, next.largeTransferThreshold, next.directSafetyStock, next.warnPercent, next.suggestPercent, next.criticalPercent, actor.id],
    );
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.settings_updated',
      entityType: 'allocation_settings',
      entityId: propertyId,
      summary: `Allocation settings updated (transfers ${next.transfersEnabled ? 'enabled' : 'PAUSED'}, thresholds ${next.warnPercent}/${next.suggestPercent}/${next.criticalPercent}%, large transfer > ${next.largeTransferThreshold}, direct safety stock ${next.directSafetyStock})`,
      diff: { before: current, after: next },
    });
    return mapSettings(res.rows[0]);
  });
}

/* ───────────────────────── Capacity & consumption ───────────────────────── */

export interface NightCapacity {
  date: string;
  activeUnits: number;
  blocked: number;
  sellable: number;
}

/** Sellable capacity per night: active units − units blocked (unit-level blocks on active units + pool-level blocks). */
export async function getTypeCapacityNights(db: Db, propertyId: string, unitTypeId: string, from: string, to: string): Promise<NightCapacity[]> {
  const dates = eachDate(from, to);
  const activeRes = await db.query(`SELECT count(*)::int AS n FROM units WHERE property_id = $1 AND unit_type_id = $2 AND status = 'active'`, [propertyId, unitTypeId]);
  const activeUnits = Number(activeRes.rows[0]?.n ?? 0);
  const blocksRes = await db.query(
    `SELECT b.unit_id, b.start_date::text AS start_date, b.end_date::text AS end_date, u.status AS unit_status
       FROM availability_blocks b
       LEFT JOIN units u ON u.id = b.unit_id
      WHERE b.property_id = $1 AND b.unit_type_id = $2 AND b.start_date < $4::date AND b.end_date > $3::date`,
    [propertyId, unitTypeId, from, to],
  );
  return dates.map((date) => {
    const blockedUnits = new Set<string>();
    let poolBlocks = 0;
    for (const r of blocksRes.rows) {
      if (r.start_date > date || r.end_date <= date) continue;
      if (r.unit_id) {
        if (r.unit_status === 'active') blockedUnits.add(r.unit_id as string);
      } else {
        poolBlocks += 1;
      }
    }
    const blocked = blockedUnits.size + poolBlocks;
    return { date, activeUnits, blocked, sellable: Math.max(activeUnits - blocked, 0) };
  });
}

export interface PoolConsumption {
  booked: number;
  held: number;
  consumed: number;
}

export type PoolConsumptionMap = Map<string, { booked: number; held: number }>;

const EMPTY_CONSUMPTION: PoolConsumption = { booked: 0, held: 0, consumed: 0 };

export function consumptionOf(map: PoolConsumptionMap, date: string, poolCode: string): PoolConsumption {
  const v = map.get(`${date}|${poolCode}`);
  if (!v) return EMPTY_CONSUMPTION;
  return { booked: v.booked, held: v.held, consumed: v.booked + v.held };
}

/**
 * Per (night, pool) consumption over [from, to): consuming reservations (pending / confirmed / checked_in) of the
 * pool's member channels + active non-expired holds (direct pool only — holds are created on the website).
 */
export async function getPoolConsumption(
  db: Db,
  args: {
    propertyId: string;
    unitTypeId: string;
    from: string;
    to: string;
    pools: AllocationChannelOption[];
    excludeReservationId?: string | null;
    excludeHoldId?: string | null;
  },
): Promise<PoolConsumptionMap> {
  const { propertyId, unitTypeId, from, to, pools } = args;
  const map: PoolConsumptionMap = new Map();
  const add = (date: string, code: string, field: 'booked' | 'held', qty: number) => {
    const key = `${date}|${code}`;
    const cur = map.get(key) ?? { booked: 0, held: 0 };
    cur[field] += qty;
    map.set(key, cur);
  };
  const res = await db.query(
    `SELECT ri.quantity, ri.check_in::text AS check_in, ri.check_out::text AS check_out, r.channel_code
       FROM reservation_items ri
       JOIN reservations r ON r.id = ri.reservation_id
      WHERE ri.property_id = $1 AND ri.unit_type_id = $2 AND ri.active
        AND r.status IN ('pending', 'confirmed', 'checked_in')
        AND ri.check_in < $4::date AND ri.check_out > $3::date
        AND ($5::uuid IS NULL OR r.id <> $5::uuid)`,
    [propertyId, unitTypeId, from, to, args.excludeReservationId ?? null],
  );
  for (const row of res.rows) {
    const pool = resolvePool(pools, row.channel_code as string);
    if (!pool) continue;
    const start = (row.check_in as string) > from ? (row.check_in as string) : from;
    const end = (row.check_out as string) < to ? (row.check_out as string) : to;
    for (const date of eachDate(start, end)) add(date, pool.channelCode, 'booked', Number(row.quantity));
  }
  const direct = pools.find((p) => p.isDirect);
  if (direct) {
    const holds = await db.query(
      `SELECT rooms, check_in::text AS check_in, check_out::text AS check_out
         FROM inventory_holds
        WHERE property_id = $1 AND unit_type_id = $2 AND status = 'active' AND expires_at > now()
          AND check_in < $4::date AND check_out > $3::date
          AND ($5::uuid IS NULL OR id <> $5::uuid)`,
      [propertyId, unitTypeId, from, to, args.excludeHoldId ?? null],
    );
    for (const h of holds.rows) {
      const start = (h.check_in as string) > from ? (h.check_in as string) : from;
      const end = (h.check_out as string) < to ? (h.check_out as string) : to;
      for (const date of eachDate(start, end)) add(date, direct.channelCode, 'held', Number(h.rooms));
    }
  }
  return map;
}

/* ───────────────────────── Pace thresholds (70 / 85 / 95) ───────────────────────── */

export function poolLevel(allocated: number, consumed: number, settings: Pick<AllocationSettings, 'warnPercent' | 'suggestPercent' | 'criticalPercent'>): { usagePercent: number | null; level: AllocationPoolLevel; alert: string | null } {
  if (allocated <= 0) {
    return {
      usagePercent: null,
      level: 'stop_sell',
      alert: consumed > 0 ? `Over-allocation: ${consumed} booked/held with no pool allocation — urgent transfer or reconciliation` : 'Pool closed — 0 units allocated (stop-sell)',
    };
  }
  const usagePercent = Math.round((consumed / allocated) * 1000) / 10;
  if (usagePercent >= settings.criticalPercent) {
    return { usagePercent, level: 'critical', alert: `Critical: ${usagePercent}% used (${consumed}/${allocated}) — consider stop-sell or an urgent transfer` };
  }
  if (usagePercent >= settings.suggestPercent) {
    return { usagePercent, level: 'suggest', alert: `Transfer suggested: ${usagePercent}% used (${consumed}/${allocated})` };
  }
  if (usagePercent >= settings.warnPercent) {
    return { usagePercent, level: 'warning', alert: `Pool filling fast: ${usagePercent}% used (${consumed}/${allocated})` };
  }
  return { usagePercent, level: 'normal', alert: null };
}

/* ───────────────────────── Allocation board ───────────────────────── */

interface UnitTypeRow {
  id: string;
  code: string;
  name: LocalizedText;
  sortOrder: number;
}

async function loadUnitTypes(db: Db, propertyId: string, unitTypeId?: string | null): Promise<UnitTypeRow[]> {
  const res = await db.query(
    `SELECT id, code, name_fr, name_en, name_ar, sort_order
       FROM unit_types
      WHERE property_id = $1 AND active = true AND ($2::uuid IS NULL OR id = $2::uuid)
      ORDER BY sort_order, code`,
    [propertyId, unitTypeId ?? null],
  );
  return res.rows.map((r) => ({ id: r.id as string, code: r.code as string, name: loc(r.name_fr as string, r.name_en as string, r.name_ar as string), sortOrder: Number(r.sort_order) }));
}

export async function getAllocationBoard(db: Db, propertyId: string, opts: { from: string; to: string; unitTypeId?: string | null }): Promise<AllocationBoard> {
  const { from, to } = opts;
  const dates = eachDate(from, to);
  const pools = await getPoolChannels(db, propertyId);
  const settings = await getAllocationSettings(db, propertyId);
  const types = await loadUnitTypes(db, propertyId, opts.unitTypeId ?? null);
  const channelIdToPoolCode = new Map(pools.map((p) => [p.channelId, p.channelCode]));

  const byDate = new Map<string, AllocationTypeDay[]>(dates.map((d) => [d, []]));
  for (const t of types) {
    const capacity = await getTypeCapacityNights(db, propertyId, t.id, from, to);
    const capByDate = new Map(capacity.map((c) => [c.date, c]));
    const consumption = await getPoolConsumption(db, { propertyId, unitTypeId: t.id, from, to, pools });
    const dayRows = await db.query(
      `SELECT stay_date::text AS d, direct_safety_stock, version FROM allocation_days
        WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date`,
      [propertyId, t.id, from, to],
    );
    const dayMap = new Map(dayRows.rows.map((r) => [String(r.d), { safety: Number(r.direct_safety_stock), version: Number(r.version) }]));
    const allocRows = await db.query(
      `SELECT stay_date::text AS d, channel_id, allocated, version FROM channel_allocations
        WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date AND allocated > 0`,
      [propertyId, t.id, from, to],
    );
    const allocMap = new Map<string, { allocated: number; version: number }>();
    for (const r of allocRows.rows) {
      const code = channelIdToPoolCode.get(r.channel_id as string);
      if (code) allocMap.set(`${r.d}|${code}`, { allocated: Number(r.allocated), version: Number(r.version) });
    }
    for (const date of dates) {
      const cap = capByDate.get(date) ?? { date, activeUnits: 0, blocked: 0, sellable: 0 };
      const day = dayMap.get(date);
      const base = {
        unitTypeId: t.id,
        unitTypeCode: t.code,
        unitTypeName: t.name,
        date,
        activeUnits: cap.activeUnits,
        blocked: cap.blocked,
        sellable: cap.sellable,
      };
      if (!day) {
        byDate.get(date)!.push({
          ...base,
          mode: 'shared',
          allocatedTotal: 0,
          unallocated: cap.sellable,
          overAllocated: false,
          directSafetyStock: 0,
          dayVersion: 0,
          pools: [],
        });
        continue;
      }
      let allocatedTotal = 0;
      const poolRows: AllocationPoolRow[] = pools.map((p) => {
        const a = allocMap.get(`${date}|${p.channelCode}`);
        const allocated = a?.allocated ?? 0;
        const c = consumptionOf(consumption, date, p.channelCode);
        const free = Math.max(allocated - c.consumed, 0);
        const lvl = poolLevel(allocated, c.consumed, settings);
        const transferable = p.disconnected ? 0 : Math.max(free - (p.isDirect ? day.safety : 0), 0);
        allocatedTotal += allocated;
        return {
          channelId: p.channelId,
          channelCode: p.channelCode,
          channelName: p.channelName,
          isDirect: p.isDirect,
          disconnected: p.disconnected,
          allocated,
          booked: c.booked,
          held: c.held,
          consumed: c.consumed,
          free,
          transferable,
          usagePercent: lvl.usagePercent,
          level: lvl.level,
          alert: lvl.alert,
          version: a?.version ?? 0,
        };
      });
      byDate.get(date)!.push({
        ...base,
        mode: 'allocated',
        allocatedTotal,
        unallocated: cap.sellable - allocatedTotal,
        overAllocated: allocatedTotal > cap.sellable,
        directSafetyStock: day.safety,
        dayVersion: day.version,
        pools: poolRows,
      });
    }
  }

  const days: AllocationBoardDay[] = dates.map((date) => ({ date, types: byDate.get(date) ?? [] }));
  return { from, to, settings, channels: pools, days };
}

/* ───────────────────────── Plan edit (allocate pools for a date range) ───────────────────────── */

export async function setAllocationPlan(pool: Db, propertyId: string, actor: AllocationActor, input: AllocationPlanInput): Promise<AllocationPlanResult> {
  const dates = eachDate(input.from, input.to);
  if (dates.length === 0) throw Errors.validation([{ path: 'to', message: 'The range must include at least one night' }]);
  if (dates.length > 180) throw Errors.validation([{ path: 'to', message: 'An allocation plan is limited to 180 nights per request' }]);
  return tx(async (c) => {
    const utRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2 AND active`, [input.unitTypeId, propertyId]);
    if (!utRes.rows[0]) throw Errors.notFound('Unit type');
    const pools = await getPoolChannels(c, propertyId);
    const requested = new Map<string, number>();
    for (const p of input.pools) {
      const pool = resolvePool(pools, p.channelCode);
      if (!pool) throw Errors.validation([{ path: 'pools', message: `Unknown channel pool “${p.channelCode}”` }]);
      requested.set(pool.channelCode, (requested.get(pool.channelCode) ?? 0) + p.units);
    }
    const settings = await getAllocationSettings(c, propertyId);
    const safety = input.directSafetyStock !== undefined ? input.directSafetyStock : settings.directSafetyStock;
    const requestedTotal = [...requested.values()].reduce((a, b) => a + b, 0);

    await lockInventory(c, input.unitTypeId);
    const capacity = await getTypeCapacityNights(c, propertyId, input.unitTypeId, input.from, input.to);
    const over = capacity.filter((n) => requestedTotal > n.sellable);
    if (over.length > 0) {
      const worst = over.reduce((m, n) => (n.sellable < m.sellable ? n : m));
      throw Errors.conflict(
        'ALLOCATION_EXCEEDS_CAPACITY',
        `Requested ${requestedTotal} allocated unit(s) but only ${worst.sellable} are sellable on ${worst.date} (active units minus blocks).`,
        { date: worst.date, sellable: worst.sellable, requested: requestedTotal, dates: over.map((n) => ({ date: n.date, sellable: n.sellable })) },
      );
    }

    const before = await c.query(
      `SELECT stay_date::text AS d, channel_id, allocated FROM channel_allocations
        WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date`,
      [propertyId, input.unitTypeId, input.from, input.to],
    );

    for (const date of dates) {
      await c.query(
        `INSERT INTO allocation_days (property_id, unit_type_id, stay_date, direct_safety_stock, updated_by)
         VALUES ($1, $2, $3::date, $4, $5)
         ON CONFLICT (property_id, unit_type_id, stay_date)
         DO UPDATE SET direct_safety_stock = EXCLUDED.direct_safety_stock, version = allocation_days.version + 1,
                       updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [propertyId, input.unitTypeId, date, safety, actor.id],
      );
    }
    await c.query(
      `DELETE FROM channel_allocations WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date`,
      [propertyId, input.unitTypeId, input.from, input.to],
    );
    for (const [code, units] of requested) {
      if (units <= 0) continue;
      const pool = pools.find((p) => p.channelCode === code)!;
      await c.query(
        `INSERT INTO channel_allocations (property_id, unit_type_id, channel_id, stay_date, allocated, updated_by)
         SELECT $1, $2, $3, d::date, $4, $5 FROM unnest($6::date[]) AS d`,
        [propertyId, input.unitTypeId, pool.channelId, units, actor.id, dates],
      );
    }

    const poolSummary = [...requested.entries()].map(([code, units]) => ({
      channelCode: code,
      channelName: pools.find((p) => p.channelCode === code)?.channelName ?? code,
      units,
    }));
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.plan_set',
      entityType: 'allocation_plan',
      entityId: input.unitTypeId,
      summary: `Allocation plan set for ${dates.length} night(s) (${input.from} → ${input.to}): ${poolSummary.map((p) => `${p.channelName} ${p.units}`).join(', ')} · unallocated ${Math.max(capacity[0]?.sellable ?? 0, 0) - requestedTotal} · safety stock ${safety}`,
      diff: {
        before: { days: before.rowCount ?? 0, allocations: before.rows },
        after: { from: input.from, to: input.to, nights: dates.length, pools: poolSummary, directSafetyStock: safety, requestedTotal },
      },
    });

    return {
      unitTypeId: input.unitTypeId,
      from: input.from,
      to: input.to,
      days: dates.length,
      pools: poolSummary,
      unallocatedPerNight: Math.max((capacity[0]?.sellable ?? 0) - requestedTotal, 0),
      directSafetyStock: safety,
    };
  });
}

export async function disableAllocationPlan(pool: Db, propertyId: string, actor: AllocationActor, input: { unitTypeId: string; from: string; to: string }): Promise<{ unitTypeId: string; from: string; to: string; days: number; removedAllocations: number }> {
  const dates = eachDate(input.from, input.to);
  if (dates.length === 0) throw Errors.validation([{ path: 'to', message: 'The range must include at least one night' }]);
  return tx(async (c) => {
    const utRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2 AND active`, [input.unitTypeId, propertyId]);
    if (!utRes.rows[0]) throw Errors.notFound('Unit type');
    await lockInventory(c, input.unitTypeId);
    const removed = await c.query(
      `DELETE FROM allocation_days WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date RETURNING stay_date`,
      [propertyId, input.unitTypeId, input.from, input.to],
    );
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.plan_disabled',
      entityType: 'allocation_plan',
      entityId: input.unitTypeId,
      summary: `Allocation mode disabled for ${removed.rowCount ?? 0} night(s) (${input.from} → ${input.to}) — these category-dates revert to shared inventory`,
      diff: { before: { days: removed.rowCount ?? 0 }, after: { mode: 'shared' } },
    });
    return { unitTypeId: input.unitTypeId, from: input.from, to: input.to, days: removed.rowCount ?? 0, removedAllocations: removed.rowCount ?? 0 };
  });
}

/* ───────────────────────── Transfers: calculation, proposal, approval ───────────────────────── */

export interface TransferEvaluation {
  ok: boolean;
  minFree: number;
  fromPool: AllocationChannelOption;
  toPool: AllocationChannelOption;
  calculation: AllocationTransferCalculation;
  issues: string[];
  missingDates: string[];
}

/**
 * "Calculate only free units, keeping the direct safety stock."
 * For every night in [startDate, endDate): free = allocated − consumed − (direct ? direct safety stock : 0).
 * Returns the calculation plus the reasons when the move is not possible.
 */
export async function evaluateTransfer(
  db: Db,
  propertyId: string,
  pools: AllocationChannelOption[],
  input: { unitTypeId: string; fromChannelCode: string; toChannelCode: string; startDate: string; endDate: string; quantity: number },
): Promise<TransferEvaluation> {
  const fromPool = resolvePool(pools, input.fromChannelCode);
  const toPool = resolvePool(pools, input.toChannelCode);
  if (!fromPool) throw Errors.validation([{ path: 'fromChannelCode', message: 'Unknown source channel pool' }]);
  if (!toPool) throw Errors.validation([{ path: 'toChannelCode', message: 'Unknown destination channel pool' }]);
  if (fromPool.channelCode === toPool.channelCode) {
    throw Errors.validation([{ path: 'toChannelCode', message: 'Source and destination pools must differ' }]);
  }
  const dates = eachDate(input.startDate, input.endDate);
  if (dates.length === 0) throw Errors.validation([{ path: 'endDate', message: 'The range must include at least one night' }]);
  if (dates.length > 90) throw Errors.validation([{ path: 'endDate', message: 'A transfer is limited to 90 nights' }]);

  const dayRes = await db.query(
    `SELECT stay_date::text AS d, direct_safety_stock FROM allocation_days
      WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date`,
    [propertyId, input.unitTypeId, input.startDate, input.endDate],
  );
  const dayMap = new Map(dayRes.rows.map((r) => [String(r.d), Number(r.direct_safety_stock)]));
  const allocRes = await db.query(
    `SELECT stay_date::text AS d, channel_id, allocated FROM channel_allocations
      WHERE property_id = $1 AND unit_type_id = $2 AND stay_date >= $3::date AND stay_date < $4::date AND channel_id IN ($5, $6)`,
    [propertyId, input.unitTypeId, input.startDate, input.endDate, fromPool.channelId, toPool.channelId],
  );
  const allocMap = new Map<string, number>();
  for (const r of allocRes.rows) allocMap.set(`${r.d}|${r.channel_id}`, Number(r.allocated));
  const consumption = await getPoolConsumption(db, { propertyId, unitTypeId: input.unitTypeId, from: input.startDate, to: input.endDate, pools });

  const missingDates = dates.filter((d) => !dayMap.has(d));
  const nights: AllocationTransferNight[] = dates.map((date) => {
    const fromAllocated = allocMap.get(`${date}|${fromPool.channelId}`) ?? 0;
    const toAllocated = allocMap.get(`${date}|${toPool.channelId}`) ?? 0;
    const fromConsumed = consumptionOf(consumption, date, fromPool.channelCode).consumed;
    const fromSafety = fromPool.isDirect ? (dayMap.get(date) ?? 0) : 0;
    return { date, fromAllocated, fromConsumed, fromSafety, fromFree: fromAllocated - fromConsumed - fromSafety, toAllocated };
  });
  const minFree = nights.length > 0 ? Math.min(...nights.map((n) => n.fromFree)) : 0;
  const issues: string[] = [];
  if (missingDates.length > 0) {
    issues.push(`Allocation mode is not enabled for ${missingDates.length} night(s) of this range (first: ${missingDates[0]}). Set an allocation plan for this category and range first.`);
  }
  if (minFree < input.quantity) {
    issues.push(
      `Only ${Math.max(0, minFree)} free unit(s) can be moved from ${fromPool.channelName}${fromPool.isDirect ? ' (keeping the direct safety stock)' : ''} over ${input.startDate} → ${input.endDate}; requested ${input.quantity}.`,
    );
  }
  return { ok: issues.length === 0, minFree, fromPool, toPool, calculation: { minFree, quantity: input.quantity, nights }, issues, missingDates };
}

const TRANSFER_SELECT = `
  SELECT t.*, ut.code AS ut_code, ut.name_fr, ut.name_en, ut.name_ar,
         fc.code AS from_code, fc.name AS from_name, fc.kind AS from_kind,
         tc.code AS to_code, tc.name AS to_name, tc.kind AS to_kind,
         cu.full_name AS created_by_name, au.full_name AS approved_by_name, ru.full_name AS rejected_by_name
    FROM allocation_transfers t
    JOIN unit_types ut ON ut.id = t.unit_type_id
    JOIN channels fc ON fc.id = t.from_channel_id
    JOIN channels tc ON tc.id = t.to_channel_id
    LEFT JOIN users cu ON cu.id = t.created_by
    LEFT JOIN users au ON au.id = t.approved_by
    LEFT JOIN users ru ON ru.id = t.rejected_by`;

function mapTransfer(r: Record<string, unknown>, threshold: number): AllocationTransfer {
  const quantity = Number(r.quantity);
  return {
    id: r.id as string,
    unitTypeId: r.unit_type_id as string,
    unitTypeCode: r.ut_code as string,
    unitTypeName: loc(r.name_fr as string, r.name_en as string, r.name_ar as string),
    fromChannelId: r.from_channel_id as string,
    fromChannelCode: r.from_code as string,
    fromChannelName: r.from_kind === 'direct' ? `${r.from_name as string} + front desk` : (r.from_name as string),
    toChannelId: r.to_channel_id as string,
    toChannelCode: r.to_code as string,
    toChannelName: r.to_kind === 'direct' ? `${r.to_name as string} + front desk` : (r.to_name as string),
    startDate: r.start_date as string,
    endDate: r.end_date as string,
    nights: eachDate(r.start_date as string, r.end_date as string).length,
    quantity,
    status: r.status as AllocationTransfer['status'],
    note: (r.note as string | null) ?? null,
    reason: (r.reason as string | null) ?? null,
    calculation: (r.calculation as AllocationTransferCalculation | null) ?? null,
    applied: (r.applied as AllocationTransferAppliedNight[] | null) ?? null,
    requiresManagerApproval: quantity > threshold,
    createdByName: (r.created_by_name as string | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    approvedByName: (r.approved_by_name as string | null) ?? null,
    approvedAt: r.approved_at ? new Date(r.approved_at as string).toISOString() : null,
    rejectedByName: (r.rejected_by_name as string | null) ?? null,
    rejectedAt: r.rejected_at ? new Date(r.rejected_at as string).toISOString() : null,
  };
}

export async function getTransfer(db: Db, propertyId: string, id: string, threshold?: number): Promise<AllocationTransfer | null> {
  const settings = threshold === undefined ? await getAllocationSettings(db, propertyId) : null;
  const res = await db.query(`${TRANSFER_SELECT} WHERE t.id = $1 AND t.property_id = $2`, [id, propertyId]);
  if (!res.rows[0]) return null;
  return mapTransfer(res.rows[0], threshold ?? settings!.largeTransferThreshold);
}

export async function listTransfers(db: Db, propertyId: string, opts: { status?: string; limit?: number } = {}): Promise<AllocationTransfer[]> {
  const settings = await getAllocationSettings(db, propertyId);
  const params: unknown[] = [propertyId];
  let where = 't.property_id = $1';
  if (opts.status) {
    params.push(opts.status);
    where += ` AND t.status = $${params.length}`;
  }
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const res = await db.query(`${TRANSFER_SELECT} WHERE ${where} ORDER BY t.created_at DESC, t.id DESC LIMIT ${limit}`, params);
  return res.rows.map((r) => mapTransfer(r, settings.largeTransferThreshold));
}

function checkConnected(...pools: AllocationChannelOption[]): void {
  for (const p of pools) {
    if (p.disconnected) {
      throw Errors.conflict('CHANNEL_DISCONNECTED', `${p.channelName} is disconnected (${p.accountStatus}) — transfers to or from it are stopped.`, { channelCode: p.channelCode, accountStatus: p.accountStatus });
    }
  }
}

/** Step 2 of the transfer workflow: propose a move (date, category, from, to, quantity). Staff approval is required. */
export async function proposeTransfer(pool: Db, propertyId: string, actor: AllocationActor, input: AllocationTransferCreateInput): Promise<AllocationTransfer> {
  return tx(async (c) => {
    const utRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2 AND active`, [input.unitTypeId, propertyId]);
    if (!utRes.rows[0]) throw Errors.notFound('Unit type');
    const settings = await getAllocationSettings(c, propertyId);
    if (!settings.transfersEnabled) {
      throw Errors.conflict('TRANSFERS_PAUSED', 'Transfers are paused: the allocation kill switch is off. Re-enable transfers in Allocation settings first.');
    }
    await lockInventory(c, input.unitTypeId);
    const pools = await getPoolChannels(c, propertyId);
    const ev = await evaluateTransfer(c, propertyId, pools, input);
    checkConnected(ev.fromPool, ev.toPool);
    if (ev.missingDates.length > 0) throw Errors.conflict('ALLOCATION_NOT_ENABLED', ev.issues[0], { missingDates: ev.missingDates });
    if (!ev.ok) {
      throw Errors.conflict('INSUFFICIENT_FREE_POOL', ev.issues[0], { maxMove: Math.max(0, ev.minFree), calculation: ev.calculation });
    }
    const ins = await c.query(
      `INSERT INTO allocation_transfers (property_id, unit_type_id, from_channel_id, to_channel_id, start_date, end_date, quantity, status, note, calculation, created_by)
       VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, 'proposed', $8, $9::jsonb, $10) RETURNING id`,
      [propertyId, input.unitTypeId, ev.fromPool.channelId, ev.toPool.channelId, input.startDate, input.endDate, input.quantity, input.note ?? null, JSON.stringify(ev.calculation), actor.id],
    );
    const id = ins.rows[0].id as string;
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.transfer_proposed',
      entityType: 'allocation_transfer',
      entityId: id,
      summary: `Transfer proposed: ${input.quantity} unit(s) ${ev.fromPool.channelName} → ${ev.toPool.channelName} (${input.startDate} → ${input.endDate})`,
      diff: { after: { quantity: input.quantity, from: ev.fromPool.channelCode, to: ev.toPool.channelCode, startDate: input.startDate, endDate: input.endDate, minFree: ev.minFree } },
    });
    await notify(c, {
      propertyId,
      roles: ['reservations_manager', 'general_manager', 'owner'],
      kind: 'channel',
      severity: 'info',
      title: `Transfer to approve — ${input.quantity} unit(s) ${ev.fromPool.channelName} → ${ev.toPool.channelName}`,
      body: `${input.startDate} → ${input.endDate}${input.quantity > settings.largeTransferThreshold ? ` · above ${settings.largeTransferThreshold} units: General Manager / Owner approval required` : ''}`,
      link: '/allocation',
    });
    return (await getTransfer(c, propertyId, id, settings.largeTransferThreshold))!;
  });
}

/**
 * Steps 3–5 of the transfer workflow: approve (optionally editing quantity/dates/pools), re-calculate under lock,
 * update both pools atomically, verify and log. Stale calculations are refused, never applied partially.
 */
export async function approveTransfer(pool: Db, propertyId: string, actor: AllocationActor, transferId: string, edit: AllocationTransferApproveInput = {}): Promise<AllocationTransfer> {
  return tx(async (c) => {
    const cur = await c.query(`SELECT * FROM allocation_transfers WHERE id = $1 AND property_id = $2 FOR UPDATE`, [transferId, propertyId]);
    const tr = cur.rows[0];
    if (!tr) throw Errors.notFound('Allocation transfer');
    if (tr.status !== 'proposed') throw Errors.conflict('INVALID_TRANSITION', `This transfer is already ${tr.status as string}; only proposed transfers can be approved.`);

    const settings = await getAllocationSettings(c, propertyId);
    if (!settings.transfersEnabled) {
      throw Errors.conflict('TRANSFERS_PAUSED', 'Transfers are paused: the allocation kill switch is off. Re-enable transfers in Allocation settings first.');
    }
    const pools = await getPoolChannels(c, propertyId);
    const fromCode = edit.fromChannelCode ?? pools.find((p) => p.channelId === tr.from_channel_id)?.channelCode;
    const toCode = edit.toChannelCode ?? pools.find((p) => p.channelId === tr.to_channel_id)?.channelCode;
    if (!fromCode || !toCode) throw Errors.validation([{ path: 'toChannelCode', message: 'Unknown channel pool' }]);
    const input = {
      unitTypeId: tr.unit_type_id as string,
      fromChannelCode: fromCode,
      toChannelCode: toCode,
      startDate: edit.startDate ?? (tr.start_date as string),
      endDate: edit.endDate ?? (tr.end_date as string),
      quantity: edit.quantity ?? Number(tr.quantity),
    };
    if (input.startDate >= input.endDate) throw Errors.validation([{ path: 'endDate', message: 'The end date must be after the start date' }]);

    const isManager = actor.roles.some((r) => MANAGER_ROLES.has(r));
    const requiresManager = input.quantity > settings.largeTransferThreshold;
    if (requiresManager && !isManager) {
      throw Errors.forbidden(`Transfers above ${settings.largeTransferThreshold} unit(s) need General Manager or Owner approval.`, {
        threshold: settings.largeTransferThreshold,
        quantity: input.quantity,
      });
    }

    await lockInventory(c, input.unitTypeId);
    const ev = await evaluateTransfer(c, propertyId, pools, input);
    checkConnected(ev.fromPool, ev.toPool);
    if (ev.missingDates.length > 0) {
      throw Errors.conflict('ALLOCATION_STALE', `Allocation mode was removed for ${ev.missingDates.length} night(s) since the proposal (first: ${ev.missingDates[0]}). The transfer was not applied.`, { missingDates: ev.missingDates });
    }
    if (!ev.ok) {
      throw Errors.conflict('ALLOCATION_STALE', `The pools changed since the proposal: ${ev.issues[0]} The transfer was not applied — re-calculate.`, {
        maxMove: Math.max(0, ev.minFree),
        calculation: ev.calculation,
      });
    }

    // Step 4 — update both pools atomically in this transaction (all-or-nothing: no partial failure possible).
    const applied: AllocationTransferAppliedNight[] = [];
    for (const n of ev.calculation.nights) {
      const fromRes = await c.query(
        `UPDATE channel_allocations
            SET allocated = allocated - $4, version = version + 1, updated_by = $5, updated_at = now()
          WHERE property_id = $1 AND unit_type_id = $2 AND channel_id = $3 AND stay_date = $6::date AND allocated >= $4
          RETURNING allocated, version`,
        [propertyId, input.unitTypeId, ev.fromPool.channelId, input.quantity, actor.id, n.date],
      );
      if (!fromRes.rows[0]) {
        throw Errors.conflict('ALLOCATION_STALE', `The source pool changed on ${n.date} while approving — the transfer was not applied.`, { date: n.date });
      }
      const toRes = await c.query(
        `INSERT INTO channel_allocations (property_id, unit_type_id, channel_id, stay_date, allocated, version, updated_by)
         VALUES ($1, $2, $3, $4::date, $5, 1, $6)
         ON CONFLICT (property_id, unit_type_id, channel_id, stay_date)
         DO UPDATE SET allocated = channel_allocations.allocated + EXCLUDED.allocated, version = channel_allocations.version + 1,
                       updated_by = EXCLUDED.updated_by, updated_at = now()
         RETURNING allocated, version`,
        [propertyId, input.unitTypeId, ev.toPool.channelId, n.date, input.quantity, actor.id],
      );
      await c.query(
        `UPDATE allocation_days SET version = version + 1, updated_by = $4, updated_at = now()
          WHERE property_id = $1 AND unit_type_id = $2 AND stay_date = $3::date`,
        [propertyId, input.unitTypeId, n.date, actor.id],
      );
      applied.push({
        date: n.date,
        fromAllocatedBefore: n.fromAllocated,
        fromAllocatedAfter: Number(fromRes.rows[0].allocated),
        toAllocatedBefore: n.toAllocated,
        toAllocatedAfter: Number(toRes.rows[0].allocated),
        fromVersion: Number(fromRes.rows[0].version),
        toVersion: Number(toRes.rows[0].version),
      });
    }

    await c.query(
      `UPDATE allocation_transfers
          SET status = 'applied', quantity = $2, start_date = $3::date, end_date = $4::date,
              from_channel_id = $5, to_channel_id = $6, note = $7, calculation = $8::jsonb, applied = $9::jsonb,
              approved_by = $10, approved_at = now(), updated_at = now()
        WHERE id = $1`,
      [
        transferId,
        input.quantity,
        input.startDate,
        input.endDate,
        ev.fromPool.channelId,
        ev.toPool.channelId,
        edit.note !== undefined ? edit.note : tr.note,
        JSON.stringify(ev.calculation),
        JSON.stringify(applied),
        actor.id,
      ],
    );
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.transfer_approved',
      entityType: 'allocation_transfer',
      entityId: transferId,
      summary: `Transfer applied & verified: ${input.quantity} unit(s) ${ev.fromPool.channelName} → ${ev.toPool.channelName} (${input.startDate} → ${input.endDate})`,
      diff: {
        before: { quantity: Number(tr.quantity), from: pools.find((p) => p.channelId === tr.from_channel_id)?.channelCode, to: pools.find((p) => p.channelId === tr.to_channel_id)?.channelCode, startDate: tr.start_date, endDate: tr.end_date },
        after: { quantity: input.quantity, from: ev.fromPool.channelCode, to: ev.toPool.channelCode, startDate: input.startDate, endDate: input.endDate, nights: applied },
      },
    });
    await notify(c, {
      propertyId,
      roles: ['reservations_manager', 'general_manager', 'integration_admin'],
      kind: 'channel',
      severity: 'success',
      title: `Allocation transfer applied — ${input.quantity} unit(s) ${ev.fromPool.channelName} → ${ev.toPool.channelName}`,
      body: `${input.startDate} → ${input.endDate}. Both pools updated and verified; non-connected channels must be updated manually in their extranet.`,
      link: '/allocation',
    });
    return (await getTransfer(c, propertyId, transferId, settings.largeTransferThreshold))!;
  });
}

export async function rejectTransfer(pool: Db, propertyId: string, actor: AllocationActor, transferId: string, reason?: string | null): Promise<AllocationTransfer> {
  return tx(async (c) => {
    const cur = await c.query(`SELECT * FROM allocation_transfers WHERE id = $1 AND property_id = $2 FOR UPDATE`, [transferId, propertyId]);
    const tr = cur.rows[0];
    if (!tr) throw Errors.notFound('Allocation transfer');
    if (tr.status !== 'proposed') throw Errors.conflict('INVALID_TRANSITION', `This transfer is already ${tr.status as string}; only proposed transfers can be rejected.`);
    const settings = await getAllocationSettings(c, propertyId);
    await c.query(
      `UPDATE allocation_transfers SET status = 'rejected', reason = $2, rejected_by = $3, rejected_at = now(), updated_at = now() WHERE id = $1`,
      [transferId, reason ?? null, actor.id],
    );
    await writeAudit(c, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType: 'user',
      action: 'allocation.transfer_rejected',
      entityType: 'allocation_transfer',
      entityId: transferId,
      summary: `Transfer rejected: ${Number(tr.quantity)} unit(s) (${tr.start_date} → ${tr.end_date})${reason ? ` — ${reason}` : ''}`,
      diff: { after: { status: 'rejected', reason: reason ?? null } },
    });
    return (await getTransfer(c, propertyId, transferId, settings.largeTransferThreshold))!;
  });
}

/* ───────────────────────── Suggestions (85% + spare units elsewhere) ───────────────────────── */

export async function getAllocationSuggestions(db: Db, propertyId: string, opts: { from: string; to: string; unitTypeId?: string | null }): Promise<AllocationSuggestion[]> {
  const board = await getAllocationBoard(db, propertyId, opts);
  const settings = board.settings;
  const suggestions: AllocationSuggestion[] = [];
  for (const day of board.days) {
    for (const t of day.types) {
      if (t.mode !== 'allocated') continue;
      for (const hot of t.pools) {
        if (hot.disconnected || hot.consumed <= 0) continue;
        if (hot.level !== 'suggest' && hot.level !== 'critical') continue;
        const donor = t.pools
          .filter((p) => p.channelCode !== hot.channelCode && !p.disconnected && p.transferable >= 1)
          .sort((a, b) => b.transferable - a.transferable)[0];
        if (!donor) continue;
        // Units needed to bring the hot pool back to the suggestion threshold (e.g. ≤ 85%).
        const needed = Math.max(1, Math.ceil((hot.consumed * 100) / settings.suggestPercent) - hot.allocated);
        const quantity = Math.min(donor.transferable, needed);
        if (quantity < 1) continue;
        suggestions.push({
          unitTypeId: t.unitTypeId,
          unitTypeCode: t.unitTypeCode,
          unitTypeName: t.unitTypeName,
          date: day.date,
          fromChannelCode: donor.channelCode,
          fromChannelName: donor.channelName,
          fromAvailable: donor.transferable,
          toChannelCode: hot.channelCode,
          toChannelName: hot.channelName,
          quantity,
          usagePercent: hot.usagePercent ?? 100,
          level: hot.level,
          message: `${hot.channelName} at ${hot.usagePercent ?? 100}% (${hot.consumed}/${hot.allocated}) — move ${quantity} free unit(s) from ${donor.channelName} (${donor.transferable} free${donor.isDirect ? ' after safety stock' : ''}).`,
        });
      }
    }
  }
  return suggestions;
}

/* ───────────────────────── Pace monitor (worker) ───────────────────────── */

/**
 * Hourly safety net: scans the next 7 nights and notifies staff once per day about SUGGEST / CRITICAL pools.
 * Never moves anything automatically. At 85%+ with spare units the body names the donor pool.
 */
export async function runAllocationMonitor(pool: Pool | Db, now = new Date()): Promise<number> {
  const props = await pool.query(`SELECT id, timezone FROM properties WHERE status = 'active' ORDER BY created_at`);
  let created = 0;
  for (const prop of props.rows) {
    const propertyId = prop.id as string;
    const from = todayInTz(prop.timezone as string, now);
    const to = addDays(from, 8);
    const board = await getAllocationBoard(pool, propertyId, { from, to });
    for (const day of board.days) {
      for (const t of day.types) {
        if (t.mode !== 'allocated') continue;
        for (const p of t.pools) {
          if (p.level !== 'suggest' && p.level !== 'critical') continue;
          if (p.disconnected) continue;
          const link = `/allocation?date=${day.date}&type=${t.unitTypeId}`;
          const title = `Allocation ${p.level === 'critical' ? 'critical' : 'transfer suggested'} — ${t.unitTypeCode} · ${day.date} · ${p.channelName}`;
          const exists = await pool.query(
            `SELECT 1 FROM notifications WHERE property_id = $1 AND link = $2 AND title = $3 AND created_at > now() - interval '20 hours' LIMIT 1`,
            [propertyId, link, title],
          );
          if (exists.rows[0]) continue;
          const donor = t.pools
            .filter((x) => x.channelCode !== p.channelCode && !x.disconnected && x.transferable >= 1)
            .sort((a, b) => b.transferable - a.transferable)[0];
          const body =
            `${p.consumed}/${p.allocated} used (${p.usagePercent ?? 100}%). ` +
            (p.level === 'critical' ? 'Critical: consider stop-sell or an urgent transfer. ' : '') +
            (donor ? `Spare units in ${donor.channelName} (${donor.transferable} free) — propose a transfer for staff approval.` : 'No other pool has spare units — edit the allocation plan or stop-sell.');
          await notify(pool, {
            propertyId,
            roles: ['reservations_manager', 'general_manager', 'owner', 'integration_admin'],
            kind: 'channel',
            severity: p.level === 'critical' ? 'critical' : 'warning',
            title,
            body,
            link,
          });
          created += 1;
        }
      }
    }
  }
  return created;
}

/* ───────────────────────── Re-exports for tests / callers ───────────────────────── */

export { loc as localized };
