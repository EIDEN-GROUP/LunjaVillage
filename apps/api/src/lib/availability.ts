import type { Db } from '../db/pool.js';
import { getPoolChannels, resolvePool } from './channel-pools.js';

export interface NightPoolAvailability {
  poolCode: string;
  allocated: number;
  booked: number;
  held: number;
  consumed: number;
  free: number;
}

export interface NightAvailability {
  date: string;
  /** Active units of the type minus blocked units — the most that could be sold that night. */
  sellable: number;
  blocked: number;
  booked: number;
  held: number;
  available: number;
  /** 'allocated' when the category-date is under Operating Model B channel pools; 'shared' otherwise. */
  mode: 'shared' | 'allocated';
  /** Pool state for the requesting channel (allocated mode only). */
  pool: NightPoolAvailability | null;
}

export interface TypeAvailabilityResult {
  unitTypeId: string;
  activeUnits: number;
  nights: NightAvailability[];
  minAvailable: number;
}

export interface AvailabilityArgs {
  propertyId: string;
  unitTypeId: string;
  checkIn: string;
  checkOut: string;
  /** Ignore this reservation's own inventory (used when re-pricing / moving a booking). */
  excludeReservationId?: string | null;
  /** Ignore this hold's own inventory (used when converting a hold or re-quoting it). */
  excludeHoldId?: string | null;
  /**
   * Channel the sale is made through (e.g. 'website', 'front_desk', 'booking_com', 'mock_ota').
   * When provided, category-dates under allocation mode (allocation_days row) are capped by the channel's pool:
   * available(d) = min(global available(d), pool allocated(d) − pool bookings − pool holds).
   * Omit for property-wide views (inventory grid, reports) to get the global availability.
   */
  channelCode?: string | null;
}

/**
 * Serialise all inventory mutations for one unit type inside the current transaction.
 * Must be called inside tx(); the lock is released automatically at COMMIT/ROLLBACK.
 */
export async function lockInventory(db: Db, unitTypeId: string): Promise<void> {
  await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`inventory:${unitTypeId}`]);
}

/**
 * Nightly availability for one unit type over [checkIn, checkOut).
 *
 * sellable(d)  = active units − units blocked on d (unit-level blocks on active units) − pool-level blocks
 * booked(d)    = Σ active reservation_items in consuming statuses covering d
 * held(d)      = Σ active, non-expired holds covering d
 * available(d) = max(sellable − booked − held, 0)
 */
export async function getTypeAvailability(db: Db, args: AvailabilityArgs): Promise<TypeAvailabilityResult> {
  const { propertyId, unitTypeId, checkIn, checkOut, excludeReservationId = null, excludeHoldId = null } = args;

  // Resolve the requesting channel's pool (Operating Model B). Unknown channels get an empty pool → stop-sell on
  // allocated nights; omitting channelCode skips pool checks entirely (global availability).
  let anchorId: string | null = null;
  let memberCodes: string[] = [];
  let isDirectPool = false;
  let poolCode: string | null = null;
  if (args.channelCode) {
    const pools = await getPoolChannels(db, propertyId);
    const pool = resolvePool(pools, args.channelCode);
    anchorId = pool ? pool.channelId : '00000000-0000-0000-0000-000000000000';
    memberCodes = pool ? pool.memberCodes : [];
    isDirectPool = pool?.isDirect ?? false;
    poolCode = pool?.channelCode ?? null;
  }

  const res = await db.query(
    `WITH nights AS (
       SELECT d::date AS stay_date
       FROM generate_series($3::date, $4::date - 1, interval '1 day') AS d
     ),
     active_units AS (
       SELECT count(*)::int AS n FROM units u
       WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
     ),
     blocked AS (
       SELECT n.stay_date,
         (SELECT count(DISTINCT u.id)::int FROM units u
            WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
              AND EXISTS (SELECT 1 FROM availability_blocks b
                          WHERE b.property_id = $1 AND b.unit_type_id = $2 AND b.unit_id = u.id
                            AND b.start_date <= n.stay_date AND b.end_date > n.stay_date))
         +
         (SELECT count(*)::int FROM availability_blocks b
            WHERE b.property_id = $1 AND b.unit_type_id = $2 AND b.unit_id IS NULL
              AND b.start_date <= n.stay_date AND b.end_date > n.stay_date) AS blocked
       FROM nights n
     ),
     booked AS (
       SELECT n.stay_date, COALESCE(SUM(ri.quantity), 0)::int AS booked
       FROM nights n
       LEFT JOIN (
         SELECT ri.quantity, ri.check_in, ri.check_out
         FROM reservation_items ri
         JOIN reservations r ON r.id = ri.reservation_id
         WHERE ri.property_id = $1 AND ri.unit_type_id = $2 AND ri.active
           AND r.status IN ('pending', 'confirmed', 'checked_in')
           AND ($5::uuid IS NULL OR r.id <> $5::uuid)
       ) ri ON ri.check_in <= n.stay_date AND ri.check_out > n.stay_date
       GROUP BY n.stay_date
     ),
     held AS (
       SELECT n.stay_date, COALESCE(SUM(h.rooms), 0)::int AS held
       FROM nights n
       LEFT JOIN (
         SELECT h.rooms, h.check_in, h.check_out
         FROM inventory_holds h
         WHERE h.property_id = $1 AND h.unit_type_id = $2 AND h.status = 'active' AND h.expires_at > now()
           AND ($6::uuid IS NULL OR h.id <> $6::uuid)
       ) h ON h.check_in <= n.stay_date AND h.check_out > n.stay_date
       GROUP BY n.stay_date
     ),
     alloc AS (
       SELECT n.stay_date, COALESCE(ca.allocated, 0)::int AS allocated
       FROM nights n
       JOIN allocation_days ad ON ad.property_id = $1 AND ad.unit_type_id = $2 AND ad.stay_date = n.stay_date
       LEFT JOIN channel_allocations ca
         ON ca.property_id = $1 AND ca.unit_type_id = $2 AND ca.stay_date = n.stay_date AND ca.channel_id = $7::uuid
       WHERE $7::uuid IS NOT NULL
     ),
     pool_booked AS (
       SELECT n.stay_date, COALESCE(SUM(ri.quantity), 0)::int AS booked
       FROM nights n
       LEFT JOIN (
         SELECT ri.quantity, ri.check_in, ri.check_out
         FROM reservation_items ri
         JOIN reservations r ON r.id = ri.reservation_id
         WHERE ri.property_id = $1 AND ri.unit_type_id = $2 AND ri.active
           AND r.status IN ('pending', 'confirmed', 'checked_in')
           AND ($5::uuid IS NULL OR r.id <> $5::uuid)
           AND r.channel_code = ANY($8::text[])
       ) ri ON ri.check_in <= n.stay_date AND ri.check_out > n.stay_date
       GROUP BY n.stay_date
     ),
     pool_held AS (
       SELECT n.stay_date, CASE WHEN $9::boolean THEN COALESCE(SUM(h.rooms), 0)::int ELSE 0 END AS held
       FROM nights n
       LEFT JOIN (
         SELECT h.rooms, h.check_in, h.check_out
         FROM inventory_holds h
         WHERE h.property_id = $1 AND h.unit_type_id = $2 AND h.status = 'active' AND h.expires_at > now()
           AND ($6::uuid IS NULL OR h.id <> $6::uuid)
       ) h ON h.check_in <= n.stay_date AND h.check_out > n.stay_date
       GROUP BY n.stay_date
     )
     SELECT to_char(n.stay_date, 'YYYY-MM-DD') AS date,
            a.n AS active_units,
            b.blocked,
            bk.booked,
            hd.held,
            GREATEST(a.n - b.blocked, 0)::int AS sellable,
            (al.stay_date IS NOT NULL) AS allocated_mode,
            COALESCE(al.allocated, 0)::int AS pool_allocated,
            pb.booked AS pool_booked,
            ph.held AS pool_held,
            CASE WHEN al.stay_date IS NOT NULL THEN GREATEST(al.allocated - pb.booked - ph.held, 0) ELSE NULL END AS pool_free,
            CASE WHEN al.stay_date IS NOT NULL
                 THEN LEAST(GREATEST(a.n - b.blocked - bk.booked - hd.held, 0), GREATEST(al.allocated - pb.booked - ph.held, 0))
                 ELSE GREATEST(a.n - b.blocked - bk.booked - hd.held, 0) END AS available
     FROM nights n
     CROSS JOIN active_units a
     JOIN blocked b ON b.stay_date = n.stay_date
     JOIN booked bk ON bk.stay_date = n.stay_date
     JOIN held hd ON hd.stay_date = n.stay_date
     LEFT JOIN alloc al ON al.stay_date = n.stay_date
     JOIN pool_booked pb ON pb.stay_date = n.stay_date
     JOIN pool_held ph ON ph.stay_date = n.stay_date
     ORDER BY n.stay_date`,
    [propertyId, unitTypeId, checkIn, checkOut, excludeReservationId, excludeHoldId, anchorId, memberCodes, isDirectPool],
  );

  const nights: NightAvailability[] = res.rows.map((r) => {
    const allocatedMode = Boolean(r.allocated_mode);
    const poolBooked = Number(r.pool_booked ?? 0);
    const poolHeld = Number(r.pool_held ?? 0);
    return {
      date: r.date,
      sellable: r.sellable,
      blocked: r.blocked,
      booked: r.booked,
      held: r.held,
      available: r.available,
      mode: allocatedMode ? 'allocated' : 'shared',
      pool: allocatedMode
        ? {
            poolCode: poolCode ?? '(unknown)',
            allocated: Number(r.pool_allocated ?? 0),
            booked: poolBooked,
            held: poolHeld,
            consumed: poolBooked + poolHeld,
            free: Number(r.pool_free ?? 0),
          }
        : null,
    };
  });
  const activeUnits = res.rows.length > 0 ? Number(res.rows[0].active_units) : 0;
  const minAvailable = nights.length > 0 ? Math.min(...nights.map((n) => n.available)) : 0;
  return { unitTypeId, activeUnits, nights, minAvailable };
}

/** True when at least `quantity` units are available on every night of the range. */
export function hasAvailability(avail: TypeAvailabilityResult, quantity = 1): boolean {
  return avail.nights.length > 0 && avail.minAvailable >= quantity;
}

/**
 * Pick an active unit of the given type that is free for [checkIn, checkOut):
 * no overlapping unit-level block and no overlapping active reservation item.
 * Returns null when every unit is occupied or blocked. Caller must hold the inventory lock.
 */
export async function findAssignableUnit(
  db: Db,
  args: { propertyId: string; unitTypeId: string; checkIn: string; checkOut: string; excludeReservationId?: string | null },
): Promise<{ id: string; code: string } | null> {
  const res = await db.query(
    `SELECT u.id, u.code
       FROM units u
      WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM availability_blocks b
           WHERE b.unit_id = u.id AND b.start_date < $4::date AND b.end_date > $3::date)
        AND NOT EXISTS (
          SELECT 1 FROM reservation_items ri
           WHERE ri.unit_id = u.id AND ri.active
             AND ri.check_in < $4::date AND ri.check_out > $3::date
             AND ($5::uuid IS NULL OR ri.reservation_id <> $5::uuid))
      ORDER BY u.code
      LIMIT 1`,
    [args.propertyId, args.unitTypeId, args.checkIn, args.checkOut, args.excludeReservationId ?? null],
  );
  return res.rows[0] ?? null;
}

/** Units of a type that are assignable for a range (used by the dashboard assign-unit picker). */
export async function listAssignableUnits(
  db: Db,
  args: { propertyId: string; unitTypeId: string; checkIn: string; checkOut: string; excludeReservationId?: string | null },
): Promise<{ id: string; code: string }[]> {
  const res = await db.query(
    `SELECT u.id, u.code
       FROM units u
      WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
        AND NOT EXISTS (
          SELECT 1 FROM availability_blocks b
           WHERE b.unit_id = u.id AND b.start_date < $4::date AND b.end_date > $3::date)
        AND NOT EXISTS (
          SELECT 1 FROM reservation_items ri
           WHERE ri.unit_id = u.id AND ri.active
             AND ri.check_in < $4::date AND ri.check_out > $3::date
             AND ($5::uuid IS NULL OR ri.reservation_id <> $5::uuid))
      ORDER BY u.code`,
    [args.propertyId, args.unitTypeId, args.checkIn, args.checkOut, args.excludeReservationId ?? null],
  );
  return res.rows;
}
