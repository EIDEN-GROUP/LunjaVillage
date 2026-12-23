import type { BlockRow, UnitAdmin, UnitTypeAdmin } from '@lunja/contracts';
import type { Db } from '../../db/pool.js';
import { loc } from '../../lib/pricing.js';
import { toIso } from '../../lib/time.js';

function parseJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapUnitTypeAdmin(r: Record<string, any>): UnitTypeAdmin {
  const unitsActive = Number(r.units_active ?? 0);
  return {
    id: r.id,
    code: r.code,
    slug: r.slug,
    name: loc(r.name_fr, r.name_en, r.name_ar),
    shortDesc: loc(r.short_desc_fr, r.short_desc_en, r.short_desc_ar),
    description: loc(r.description_fr, r.description_en, r.description_ar),
    capacityAdults: Number(r.capacity_adults),
    capacityChildren: Number(r.capacity_children),
    maxOccupancy: Number(r.max_occupancy),
    bedrooms: Number(r.bedrooms),
    beds: r.beds ?? null,
    sizeSqm: r.size_sqm === null || r.size_sqm === undefined ? null : Number(r.size_sqm),
    amenities: parseJsonArray(r.amenities),
    photos: parseJsonArray(r.photos),
    baseRateMinor: Number(r.base_rate_minor),
    active: Boolean(r.active),
    allocationMode: r.allocation_mode,
    extraAdultMinor: Number(r.extra_adult_minor),
    sortOrder: Number(r.sort_order),
    unitCount: unitsActive,
    unitsTotal: Number(r.units_total ?? 0),
    unitsActive,
    unitsOutOfOrder: Number(r.units_out_of_order ?? 0),
    unitsBlockedNow: Number(r.units_blocked_now ?? 0),
  };
}

export async function loadUnitTypeAdmins(db: Db, propertyId: string, today: string, id?: string): Promise<UnitTypeAdmin[]> {
  const params: unknown[] = [propertyId, today];
  let filter = '';
  if (id) {
    params.push(id);
    filter = ` AND ut.id = $${params.length}`;
  }
  const res = await db.query(
    `SELECT ut.*,
            (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id) AS units_total,
            (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status = 'active') AS units_active,
            (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status <> 'active') AS units_out_of_order,
            (SELECT count(DISTINCT u.id)::int FROM units u
              WHERE u.unit_type_id = ut.id AND u.status = 'active'
                AND EXISTS (SELECT 1 FROM availability_blocks b
                             WHERE b.unit_id = u.id AND b.start_date <= $2::date AND b.end_date > $2::date)) AS units_blocked_now
       FROM unit_types ut
      WHERE ut.property_id = $1${filter}
      ORDER BY ut.sort_order, ut.code`,
    params,
  );
  return res.rows.map(mapUnitTypeAdmin);
}

export const UNIT_SELECT = `
  SELECT u.id, u.code, u.unit_type_id, u.zone_id, u.building_id, u.floor, u.view_name, u.status,
         u.housekeeping_status, u.notes_internal, u.created_at, u.updated_at,
         ut.code AS unit_type_code,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         z.name AS zone_name,
         bld.name AS building_name,
         cs.reservation_id AS cs_reservation_id, cs.reference AS cs_reference,
         cs.guest_name AS cs_guest_name, cs.check_in AS cs_check_in, cs.check_out AS cs_check_out,
         cs.status AS cs_status,
         ub.id AS ub_id, ub.start_date AS ub_start_date, ub.end_date AS ub_end_date,
         ub.kind AS ub_kind, ub.reason AS ub_reason
    FROM units u
    JOIN unit_types ut ON ut.id = u.unit_type_id
    LEFT JOIN zones z ON z.id = u.zone_id
    LEFT JOIN buildings bld ON bld.id = u.building_id
    LEFT JOIN LATERAL (
      SELECT r.id AS reservation_id, r.reference, (g.first_name || ' ' || g.last_name) AS guest_name,
             r.check_in, r.check_out, r.status
        FROM reservation_items ri
        JOIN reservations r ON r.id = ri.reservation_id
        JOIN guests g ON g.id = r.guest_id
       WHERE ri.unit_id = u.id AND ri.active
         AND r.status IN ('pending', 'confirmed', 'checked_in')
         AND ri.check_in <= $2::date AND ri.check_out > $2::date
       ORDER BY ri.check_in, ri.created_at
       LIMIT 1
    ) cs ON true
    LEFT JOIN LATERAL (
      SELECT b.id, b.start_date, b.end_date, b.kind, b.reason
        FROM availability_blocks b
       WHERE b.unit_id = u.id AND b.end_date > $2::date
       ORDER BY b.start_date, b.created_at
       LIMIT 1
    ) ub ON true
`;

export function mapUnitAdmin(r: Record<string, any>): UnitAdmin {
  return {
    id: r.id,
    code: r.code,
    unitTypeId: r.unit_type_id,
    unitTypeCode: r.unit_type_code,
    unitTypeName: loc(r.ut_name_fr, r.ut_name_en, r.ut_name_ar),
    zoneId: r.zone_id ?? null,
    zoneName: r.zone_name ?? null,
    buildingId: r.building_id ?? null,
    buildingName: r.building_name ?? null,
    floor: r.floor ?? null,
    viewName: r.view_name ?? null,
    status: r.status,
    housekeepingStatus: r.housekeeping_status,
    notesInternal: r.notes_internal ?? null,
    currentStay: r.cs_reservation_id
      ? {
          reservationId: r.cs_reservation_id,
          reference: r.cs_reference,
          guestName: r.cs_guest_name,
          checkIn: r.cs_check_in,
          checkOut: r.cs_check_out,
          status: r.cs_status,
        }
      : null,
    upcomingBlock: r.ub_id
      ? {
          id: r.ub_id,
          startDate: r.ub_start_date,
          endDate: r.ub_end_date,
          kind: r.ub_kind,
          reason: r.ub_reason ?? null,
        }
      : null,
  };
}

export async function loadUnitAdmin(db: Db, propertyId: string, id: string, today: string): Promise<UnitAdmin | null> {
  // UNIT_SELECT uses $1 = propertyId, $2 = today.
  const res = await db.query(`${UNIT_SELECT} WHERE u.property_id = $1 AND u.id = $3`, [propertyId, today, id]);
  const row = res.rows[0];
  return row ? mapUnitAdmin(row) : null;
}

export const BLOCK_SELECT = `
  SELECT b.id, b.unit_type_id, b.unit_id, b.start_date, b.end_date, b.kind, b.reason, b.source,
         b.created_by, b.created_at,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         u.code AS unit_code
    FROM availability_blocks b
    JOIN unit_types ut ON ut.id = b.unit_type_id
    LEFT JOIN units u ON u.id = b.unit_id
`;

export function mapBlockRow(r: Record<string, any>): BlockRow {
  return {
    id: r.id,
    unitTypeId: r.unit_type_id,
    unitTypeName: loc(r.ut_name_fr, r.ut_name_en, r.ut_name_ar),
    unitId: r.unit_id ?? null,
    unitCode: r.unit_code ?? null,
    startDate: r.start_date,
    endDate: r.end_date,
    kind: r.kind,
    reason: r.reason ?? null,
    source: r.source,
    createdBy: r.created_by ?? null,
    createdAt: toIso(r.created_at),
  };
}
