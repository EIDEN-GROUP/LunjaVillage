import type {
  AuditEvent,
  CashShift,
  ChannelListing,
  ContactMessageRow,
  HousekeepingTask,
  IcalFeed,
  InvoiceSummary,
  LocalizedText,
  MaintenanceTicket,
  NotificationRow,
  PaymentMethod,
  ReservationDetail,
  ReservationStatus,
  ReservationSummary,
  SyncJob,
} from '@lunja/contracts';
import type { Db, QueryRow } from '../db/pool.js';
import { listAssignableUnits } from '../lib/availability.js';
import { maskEmail, maskPhone } from '../lib/crypto.js';
import { Errors } from '../lib/errors.js';
import { getFolioDetail, mapPaymentRow } from '../lib/folio.js';
import { num } from '../lib/http.js';
export { num };
import { loc } from '../lib/pricing.js';
import { addDays, daysBetween, toIso, toIsoOrNull, todayInTz } from '../lib/time.js';

/* ───────────────────────── small math / formatting helpers ───────────────────────── */

/** Percentage rounded to an integer, never NaN or Infinity. */
export function safePct(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round((100 * part) / whole);
}

/** Percentage with one decimal place, never NaN or Infinity. */
export function safePct1(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round((1000 * part) / whole) / 10;
}

export function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

export function divRound(part: number, whole: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return 0;
  return Math.round(part / whole);
}

/** Build a LIKE/ILIKE pattern escaping wildcard characters. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

export function formatMAD(minor: number): string {
  const major = (Number.isFinite(minor) ? minor : 0) / 100;
  return `MAD ${major.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Format centimes as major units for CSV exports. */
export function csvMoney(minor: number): string {
  return ((Number.isFinite(minor) ? minor : 0) / 100).toFixed(2);
}

export interface PeriodQuery {
  from?: string;
  to?: string;
}

/**
 * Resolve a `from`/`to` query period in the property timezone.
 * Defaults to the last `defaultDays` days ending today; clamps overly long ranges to `maxSpanDays`.
 */
export function resolvePeriod(
  query: PeriodQuery,
  timezone: string,
  opts: { defaultDays: number; maxSpanDays?: number },
): { from: string; to: string } {
  const today = todayInTz(timezone);
  const to = query.to ?? today;
  let from = query.from ?? addDays(to, -(opts.defaultDays - 1));
  if (from > to) throw Errors.validation([{ path: 'from', message: 'from must be on or before to' }]);
  if (opts.maxSpanDays !== undefined && daysBetween(from, to) > opts.maxSpanDays) {
    from = addDays(to, -opts.maxSpanDays);
  }
  return { from, to };
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

/* ───────────────────────── reservation summaries ───────────────────────── */

export const RESERVATION_SUMMARY_COLUMNS = `
  r.id, r.reference, r.status, r.payment_status, r.source,
  r.channel_id, r.channel_code, ch.name AS channel_name, r.external_ref,
  g.id AS guest_id, g.first_name, g.last_name, g.email, g.phone, g.country,
  r.unit_type_id, ut.code AS ut_code, ut.slug AS ut_slug,
  ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
  r.unit_id, u.code AS unit_code,
  r.rate_plan_id, rp.code AS rp_code,
  rp.name_fr AS rp_name_fr, rp.name_en AS rp_name_en, rp.name_ar AS rp_name_ar,
  r.check_in, r.check_out, r.nights, r.adults, r.children, r.rooms, r.currency,
  r.total_minor, r.paid_minor, r.created_at, r.checked_in_at, r.checked_out_at, r.cancelled_at,
  r.special_requests, r.internal_notes`;

export const RESERVATION_SUMMARY_FROM = `
  FROM reservations r
  JOIN guests g ON g.id = r.guest_id
  JOIN unit_types ut ON ut.id = r.unit_type_id
  JOIN rate_plans rp ON rp.id = r.rate_plan_id
  LEFT JOIN channels ch ON ch.id = r.channel_id
  LEFT JOIN units u ON u.id = r.unit_id`;

export function mapReservationSummaryRow(r: QueryRow, canPii: boolean): ReservationSummary {
  const email = (r.email as string | null) ?? null;
  const phone = (r.phone as string | null) ?? null;
  const totalMinor = num(r.total_minor);
  const paidMinor = num(r.paid_minor);
  return {
    id: r.id as string,
    reference: r.reference as string,
    status: r.status as ReservationStatus,
    paymentStatus: r.payment_status as ReservationSummary['paymentStatus'],
    source: r.source as string,
    channelId: r.channel_id as string,
    channelCode: r.channel_code as string,
    channelName: ((r.channel_name as string | null) ?? (r.channel_code as string)) || '',
    externalRef: (r.external_ref as string | null) ?? null,
    guest: {
      id: r.guest_id as string,
      firstName: r.first_name as string,
      lastName: r.last_name as string,
      email: canPii ? email : null,
      emailMasked: maskEmail(email),
      phone: canPii ? phone : null,
      phoneMasked: maskPhone(phone),
      country: (r.country as string | null) ?? null,
    },
    unitTypeId: r.unit_type_id as string,
    unitType: {
      id: r.unit_type_id as string,
      code: r.ut_code as string,
      slug: r.ut_slug as string,
      name: loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string),
    },
    unit: r.unit_id ? { id: r.unit_id as string, code: (r.unit_code as string) ?? '' } : null,
    ratePlanId: r.rate_plan_id as string,
    ratePlan: {
      id: r.rate_plan_id as string,
      code: r.rp_code as string,
      name: loc(r.rp_name_fr as string, r.rp_name_en as string, r.rp_name_ar as string),
    },
    checkIn: r.check_in as string,
    checkOut: r.check_out as string,
    nights: Number(r.nights),
    adults: Number(r.adults),
    children: Number(r.children),
    rooms: Number(r.rooms),
    currency: String(r.currency).trim(),
    totalMinor,
    paidMinor,
    balanceMinor: totalMinor - paidMinor,
    createdAt: toIso(r.created_at),
    checkedInAt: toIsoOrNull(r.checked_in_at),
    checkedOutAt: toIsoOrNull(r.checked_out_at),
    cancelledAt: toIsoOrNull(r.cancelled_at),
    specialRequests: (r.special_requests as string | null) ?? null,
    internalNotes: (r.internal_notes as string | null) ?? null,
  };
}

export interface SummaryQueryOptions {
  /** Extra SQL predicate on aliases r, g, ut, rp, ch, u. Parameters start at $2 (propertyId is $1). */
  where?: string;
  params?: unknown[];
  orderBy?: string;
  limit?: number;
  offset?: number;
}

/** Query ReservationSummary rows for a property with a safe parameterised predicate. */
export async function queryReservationSummaries(
  db: Db,
  propertyId: string,
  canPii: boolean,
  opts: SummaryQueryOptions = {},
): Promise<ReservationSummary[]> {
  const params: unknown[] = [propertyId, ...(opts.params ?? [])];
  let sql = `SELECT ${RESERVATION_SUMMARY_COLUMNS} ${RESERVATION_SUMMARY_FROM} WHERE r.property_id = $1`;
  if (opts.where) sql += ` AND (${opts.where})`;
  sql += ` ORDER BY ${opts.orderBy ?? 'r.created_at DESC, r.id DESC'}`;
  if (opts.limit !== undefined) sql += ` LIMIT ${Math.max(0, Math.trunc(opts.limit))}`;
  if (opts.offset !== undefined) sql += ` OFFSET ${Math.max(0, Math.trunc(opts.offset))}`;
  const res = await db.query(sql, params);
  return res.rows.map((row) => mapReservationSummaryRow(row, canPii));
}

/* ───────────────────────── payments & invoices ───────────────────────── */

export const PAYMENT_SELECT = `
  SELECT p.id, p.reservation_id, p.folio_id, p.direction, p.method, p.amount_minor, p.currency, p.status,
         p.reference, p.notes, p.received_at, p.recorded_by, p.cash_shift_id, p.created_at,
         r.reference AS reservation_reference,
         (g.first_name || ' ' || g.last_name) AS guest_name,
         u.full_name AS recorded_by_name
    FROM payments p
    JOIN reservations r ON r.id = p.reservation_id
    JOIN guests g ON g.id = r.guest_id
    LEFT JOIN users u ON u.id = p.recorded_by`;

export const INVOICE_SELECT = `
  SELECT i.id, i.series, i.number, i.invoice_number, i.reservation_id, i.issued_at, i.issued_by,
         i.currency, i.subtotal_minor, i.discount_minor, i.vat_minor, i.tourist_tax_minor, i.total_minor,
         i.paid_minor, i.customer_name, i.customer_address, i.customer_email, i.customer_country,
         i.lines, i.legal_footer, i.status,
         r.reference AS reservation_reference,
         (g.first_name || ' ' || g.last_name) AS guest_name,
         u.full_name AS issued_by_name
    FROM invoices i
    JOIN reservations r ON r.id = i.reservation_id
    JOIN guests g ON g.id = r.guest_id
    LEFT JOIN users u ON u.id = i.issued_by`;

export function mapInvoiceRow(r: QueryRow): InvoiceSummary {
  const rawLines = parseJson<unknown>(r.lines, []);
  const lines = Array.isArray(rawLines)
    ? rawLines
        .filter((l) => l && typeof l === 'object')
        .map((l) => {
          const line = l as Record<string, unknown>;
          return {
            description: String(line.description ?? ''),
            quantity: Number(line.quantity ?? 0),
            unitPriceMinor: Number(line.unitPriceMinor ?? 0),
            amountMinor: Number(line.amountMinor ?? 0),
          };
        })
    : [];
  return {
    id: r.id as string,
    invoiceNumber: r.invoice_number as string,
    series: r.series as string,
    number: Number(r.number),
    reservationId: r.reservation_id as string,
    reservationReference: (r.reservation_reference as string | null) ?? null,
    guestName: (r.guest_name as string | null) ?? null,
    issuedAt: toIso(r.issued_at),
    issuedByName: (r.issued_by_name as string | null) ?? null,
    currency: String(r.currency).trim(),
    subtotalMinor: num(r.subtotal_minor),
    discountMinor: num(r.discount_minor),
    vatMinor: num(r.vat_minor),
    touristTaxMinor: num(r.tourist_tax_minor),
    totalMinor: num(r.total_minor),
    paidMinor: num(r.paid_minor),
    status: r.status as InvoiceSummary['status'],
    customerName: (r.customer_name as string) ?? '',
    customerAddress: (r.customer_address as string | null) ?? null,
    customerEmail: (r.customer_email as string | null) ?? null,
    customerCountry: (r.customer_country as string | null) ?? null,
    lines,
    legalFooter: (r.legal_footer as string | null) ?? null,
  };
}

export async function getInvoiceSummaryById(db: Db, propertyId: string, id: string): Promise<InvoiceSummary | null> {
  const res = await db.query(`${INVOICE_SELECT} WHERE i.id = $1 AND i.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapInvoiceRow(res.rows[0]) : null;
}

/* ───────────────────────── reservation detail ───────────────────────── */

function extractNightly(snapshot: unknown, itemNightly: unknown): { date: string; priceMinor: number }[] {
  const snapshotObj = typeof snapshot === 'object' && snapshot !== null ? (snapshot as Record<string, unknown>) : {};
  const candidates: unknown[] = [snapshotObj.nightly, itemNightly];
  for (const candidate of candidates) {
    const parsed = typeof candidate === 'string' ? parseJson<unknown>(candidate, null) : candidate;
    if (!Array.isArray(parsed)) continue;
    const out: { date: string; priceMinor: number }[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (!e.date) continue;
      out.push({ date: String(e.date), priceMinor: Number(e.priceMinor ?? 0) });
    }
    if (out.length > 0) return out;
  }
  return [];
}

/**
 * Build a full ReservationDetail (summary + events, folio, payments, invoices, assignable units, action flags).
 * Returns null when the reservation does not belong to the property.
 */
export async function getReservationDetailById(
  db: Db,
  propertyId: string,
  id: string,
  canPii: boolean,
): Promise<ReservationDetail | null> {
  const res = await db.query(
    `SELECT ${RESERVATION_SUMMARY_COLUMNS},
            r.room_total_minor, r.discount_minor, r.vat_minor, r.tourist_tax_minor, r.extras_minor, r.commission_minor,
            r.promo_code, r.price_snapshot, r.public_token, r.terms_accepted_at, r.declaration_status,
            r.created_by, cu.full_name AS created_by_name, r.hold_id,
            p.timezone AS property_timezone,
            (SELECT ri.nightly FROM reservation_items ri WHERE ri.reservation_id = r.id ORDER BY ri.created_at LIMIT 1) AS item_nightly
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN unit_types ut ON ut.id = r.unit_type_id
       JOIN rate_plans rp ON rp.id = r.rate_plan_id
       LEFT JOIN channels ch ON ch.id = r.channel_id
       LEFT JOIN units u ON u.id = r.unit_id
       JOIN properties p ON p.id = r.property_id
       LEFT JOIN users cu ON cu.id = r.created_by
      WHERE r.id = $1 AND r.property_id = $2`,
    [id, propertyId],
  );
  const row = res.rows[0];
  if (!row) return null;

  const summary = mapReservationSummaryRow(row, canPii);

  const eventsRes = await db.query(
    `SELECT e.id, e.from_status, e.to_status, e.reason, e.actor_type, e.created_at,
            COALESCE(u.full_name, CASE e.actor_type
              WHEN 'system' THEN 'System'
              WHEN 'guest' THEN 'Guest'
              WHEN 'connector' THEN 'Connector'
              ELSE NULL END) AS actor_name
       FROM reservation_status_events e
       LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.reservation_id = $1
      ORDER BY e.created_at ASC, e.id ASC`,
    [id],
  );

  const folio = await getFolioDetail(db, propertyId, id);
  const paymentsRes = await db.query(`${PAYMENT_SELECT} WHERE p.reservation_id = $1 ORDER BY p.received_at ASC, p.created_at ASC`, [id]);
  const invoicesRes = await db.query(`${INVOICE_SELECT} WHERE i.reservation_id = $1 ORDER BY i.issued_at DESC, i.id DESC`, [id]);
  const availableUnits = await listAssignableUnits(db, {
    propertyId,
    unitTypeId: row.unit_type_id as string,
    checkIn: row.check_in as string,
    checkOut: row.check_out as string,
    excludeReservationId: id,
  });

  const timezone = (row.property_timezone as string) || 'Africa/Casablanca';
  const today = todayInTz(timezone);
  const status = row.status as ReservationStatus;
  const priceSnapshot = parseJson<unknown>(row.price_snapshot, null);
  const nightly = extractNightly(priceSnapshot, row.item_nightly);

  return {
    ...summary,
    guestId: row.guest_id as string,
    ratePlanId: row.rate_plan_id as string,
    nightly,
    roomTotalMinor: num(row.room_total_minor),
    discountMinor: num(row.discount_minor),
    vatMinor: num(row.vat_minor),
    touristTaxMinor: num(row.tourist_tax_minor),
    extrasMinor: num(row.extras_minor),
    commissionMinor: num(row.commission_minor),
    promoCode: (row.promo_code as string | null) ?? null,
    priceSnapshot,
    publicToken: (row.public_token as string | null) ?? null,
    termsAcceptedAt: toIsoOrNull(row.terms_accepted_at),
    declarationStatus: row.declaration_status as ReservationDetail['declarationStatus'],
    createdBy: row.created_by
      ? { id: row.created_by as string, fullName: (row.created_by_name as string | null) ?? '' }
      : null,
    statusEvents: eventsRes.rows.map((e) => ({
      id: Number(e.id),
      fromStatus: (e.from_status as string | null) ?? null,
      toStatus: e.to_status as string,
      reason: (e.reason as string | null) ?? null,
      actorType: e.actor_type as string,
      actorName: (e.actor_name as string | null) ?? null,
      createdAt: toIso(e.created_at),
    })),
    folio,
    payments: paymentsRes.rows.map((p) => mapPaymentRow(p)),
    invoices: invoicesRes.rows.map((r) => mapInvoiceRow(r)),
    availableUnits,
    canCheckIn: status === 'confirmed' && (row.check_in as string) <= today,
    canCheckOut: status === 'checked_in',
    canCancel: ['pending', 'confirmed', 'checked_in'].includes(status),
    holdId: (row.hold_id as string | null) ?? null,
  };
}

/* ───────────────────────── housekeeping tasks ───────────────────────── */

export const TASK_SELECT = `
  SELECT ht.id, ht.property_id, ht.unit_id, ht.task_type, ht.status, ht.priority,
         to_char(ht.due_date, 'YYYY-MM-DD') AS due_date,
         ht.assigned_to, ht.reservation_id, ht.notes, ht.created_at,
         ht.started_at, ht.completed_at, ht.inspected_at,
         u.code AS unit_code,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         au.full_name AS assigned_to_name,
         r.reference AS reservation_reference
    FROM housekeeping_tasks ht
    JOIN units u ON u.id = ht.unit_id
    JOIN unit_types ut ON ut.id = u.unit_type_id
    LEFT JOIN users au ON au.id = ht.assigned_to
    LEFT JOIN reservations r ON r.id = ht.reservation_id`;

export function mapHousekeepingTaskRow(r: QueryRow): HousekeepingTask {
  return {
    id: r.id as string,
    unitId: r.unit_id as string,
    unitCode: r.unit_code as string,
    unitTypeName: loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string),
    taskType: r.task_type as HousekeepingTask['taskType'],
    status: r.status as HousekeepingTask['status'],
    priority: r.priority as HousekeepingTask['priority'],
    dueDate: r.due_date as string,
    assignedTo: (r.assigned_to as string | null) ?? null,
    assignedToName: (r.assigned_to_name as string | null) ?? null,
    reservationId: (r.reservation_id as string | null) ?? null,
    reservationReference: (r.reservation_reference as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    createdAt: toIso(r.created_at),
    startedAt: toIsoOrNull(r.started_at),
    completedAt: toIsoOrNull(r.completed_at),
    inspectedAt: toIsoOrNull(r.inspected_at),
  };
}

export async function getHousekeepingTaskById(db: Db, propertyId: string, id: string): Promise<HousekeepingTask | null> {
  const res = await db.query(`${TASK_SELECT} WHERE ht.id = $1 AND ht.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapHousekeepingTaskRow(res.rows[0]) : null;
}

/* ───────────────────────── maintenance ───────────────────────── */

export const TICKET_SELECT = `
  SELECT mt.id, mt.property_id, mt.unit_id, mt.location, mt.title, mt.description, mt.category,
         mt.priority, mt.status, mt.reported_by, mt.assigned_to, mt.cost_minor, mt.resolution_notes,
         mt.block_id, to_char(mt.due_date, 'YYYY-MM-DD') AS due_date,
         mt.resolved_at, mt.created_at, mt.updated_at,
         u.code AS unit_code,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         ru.full_name AS reported_by_name,
         au.full_name AS assigned_to_name
    FROM maintenance_tickets mt
    LEFT JOIN units u ON u.id = mt.unit_id
    LEFT JOIN unit_types ut ON ut.id = u.unit_type_id
    LEFT JOIN users ru ON ru.id = mt.reported_by
    LEFT JOIN users au ON au.id = mt.assigned_to`;

export function mapTicketRow(r: QueryRow): MaintenanceTicket {
  const unitTypeName: LocalizedText | null =
    r.ut_name_fr || r.ut_name_en || r.ut_name_ar ? loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string) : null;
  return {
    id: r.id as string,
    unitId: (r.unit_id as string | null) ?? null,
    unitCode: (r.unit_code as string | null) ?? null,
    unitTypeName,
    location: (r.location as string | null) ?? null,
    title: r.title as string,
    description: (r.description as string | null) ?? null,
    category: r.category as MaintenanceTicket['category'],
    priority: r.priority as MaintenanceTicket['priority'],
    status: r.status as MaintenanceTicket['status'],
    reportedBy: (r.reported_by as string | null) ?? null,
    reportedByName: (r.reported_by_name as string | null) ?? null,
    assignedTo: (r.assigned_to as string | null) ?? null,
    assignedToName: (r.assigned_to_name as string | null) ?? null,
    costMinor: num(r.cost_minor),
    resolutionNotes: (r.resolution_notes as string | null) ?? null,
    blockId: (r.block_id as string | null) ?? null,
    dueDate: (r.due_date as string | null) ?? null,
    resolvedAt: toIsoOrNull(r.resolved_at),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
}

export async function getTicketById(db: Db, propertyId: string, id: string): Promise<MaintenanceTicket | null> {
  const res = await db.query(`${TICKET_SELECT} WHERE mt.id = $1 AND mt.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapTicketRow(res.rows[0]) : null;
}

/* ───────────────────────── cash shifts ───────────────────────── */

export const CASH_SHIFT_SELECT = `
  SELECT cs.id, cs.property_id, cs.status, cs.opened_by, cs.opened_at, cs.opening_float_minor,
         cs.closed_by, cs.closed_at, cs.expected_cash_minor, cs.counted_cash_minor, cs.difference_minor, cs.notes,
         ou.full_name AS opened_by_name,
         cu.full_name AS closed_by_name,
         COALESCE(p.cnt, 0)::int AS payments_count,
         COALESCE(p.total, 0)::int AS payments_total_minor
    FROM cash_shifts cs
    LEFT JOIN users ou ON ou.id = cs.opened_by
    LEFT JOIN users cu ON cu.id = cs.closed_by
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS cnt,
             COALESCE(SUM(CASE WHEN pay.direction = 'payment' THEN pay.amount_minor ELSE -pay.amount_minor END), 0)::int AS total
        FROM payments pay
       WHERE pay.cash_shift_id = cs.id AND pay.status = 'completed'
    ) p ON true`;

export function mapCashShiftRow(r: QueryRow): CashShift {
  return {
    id: r.id as string,
    status: r.status as CashShift['status'],
    openedByName: (r.opened_by_name as string | null) ?? null,
    openedAt: toIso(r.opened_at),
    openingFloatMinor: num(r.opening_float_minor),
    closedByName: (r.closed_by_name as string | null) ?? null,
    closedAt: toIsoOrNull(r.closed_at),
    expectedCashMinor: r.expected_cash_minor === null || r.expected_cash_minor === undefined ? null : num(r.expected_cash_minor),
    countedCashMinor: r.counted_cash_minor === null || r.counted_cash_minor === undefined ? null : num(r.counted_cash_minor),
    differenceMinor: r.difference_minor === null || r.difference_minor === undefined ? null : num(r.difference_minor),
    notes: (r.notes as string | null) ?? null,
    paymentsCount: num(r.payments_count),
    paymentsTotalMinor: num(r.payments_total_minor),
  };
}

export async function getCashShiftById(db: Db, propertyId: string, id: string): Promise<CashShift | null> {
  const res = await db.query(`${CASH_SHIFT_SELECT} WHERE cs.id = $1 AND cs.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapCashShiftRow(res.rows[0]) : null;
}

/* ───────────────────────── channels / integrations ───────────────────────── */

export const SYNC_JOB_SELECT = `
  SELECT sj.id, sj.property_id, sj.channel_id, sj.direction, sj.operation, sj.status,
         sj.payload, sj.result, sj.attempts, sj.last_error, sj.started_at, sj.finished_at, sj.created_at,
         c.code AS channel_code, c.name AS channel_name
    FROM sync_jobs sj
    JOIN channels c ON c.id = sj.channel_id`;

export function mapSyncJobRow(r: QueryRow): SyncJob {
  return {
    id: r.id as string,
    channelId: r.channel_id as string,
    channelCode: r.channel_code as string,
    channelName: r.channel_name as string,
    direction: r.direction as SyncJob['direction'],
    operation: r.operation as string,
    status: r.status as SyncJob['status'],
    payload: parseJson<unknown>(r.payload, {}),
    result: parseJson<unknown>(r.result, null),
    attempts: num(r.attempts),
    lastError: (r.last_error as string | null) ?? null,
    startedAt: toIsoOrNull(r.started_at),
    finishedAt: toIsoOrNull(r.finished_at),
    createdAt: toIso(r.created_at),
  };
}

export async function getSyncJobById(db: Db, propertyId: string, id: string): Promise<SyncJob | null> {
  const res = await db.query(`${SYNC_JOB_SELECT} WHERE sj.id = $1 AND sj.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapSyncJobRow(res.rows[0]) : null;
}

export const LISTING_SELECT = `
  SELECT cl.id, cl.property_id, cl.channel_id, cl.unit_type_id, cl.external_listing_id,
         cl.external_room_name, cl.external_rate_name, cl.active, cl.notes,
         c.code AS channel_code, c.name AS channel_name,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar
    FROM channel_listings cl
    JOIN channels c ON c.id = cl.channel_id
    JOIN unit_types ut ON ut.id = cl.unit_type_id`;

export function mapListingRow(r: QueryRow): ChannelListing {
  return {
    id: r.id as string,
    channelId: r.channel_id as string,
    channelCode: r.channel_code as string,
    channelName: r.channel_name as string,
    unitTypeId: r.unit_type_id as string,
    unitTypeName: loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string),
    externalListingId: (r.external_listing_id as string | null) ?? null,
    externalRoomName: r.external_room_name as string,
    externalRateName: (r.external_rate_name as string | null) ?? null,
    active: Boolean(r.active),
    notes: (r.notes as string | null) ?? null,
  };
}

export async function getListingById(db: Db, propertyId: string, id: string): Promise<ChannelListing | null> {
  const res = await db.query(`${LISTING_SELECT} WHERE cl.id = $1 AND cl.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapListingRow(res.rows[0]) : null;
}

export const ICAL_SELECT = `
  SELECT f.id, f.property_id, f.channel_id, f.unit_type_id, f.direction, f.name, f.token, f.active,
         f.last_polled_at, f.last_status, f.created_at,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         c.code AS channel_code
    FROM ical_feeds f
    LEFT JOIN unit_types ut ON ut.id = f.unit_type_id
    LEFT JOIN channels c ON c.id = f.channel_id`;

export function mapIcalFeedRow(r: QueryRow, apiUrl: string): IcalFeed {
  const hasType = Boolean(r.ut_name_fr || r.ut_name_en || r.ut_name_ar);
  return {
    id: r.id as string,
    name: r.name as string,
    direction: r.direction as IcalFeed['direction'],
    token: r.token as string,
    unitTypeId: (r.unit_type_id as string | null) ?? null,
    unitTypeName: hasType ? loc(r.ut_name_fr as string, r.ut_name_en as string, r.ut_name_ar as string) : null,
    channelCode: (r.channel_code as string | null) ?? null,
    active: Boolean(r.active),
    lastPolledAt: toIsoOrNull(r.last_polled_at),
    lastStatus: (r.last_status as string | null) ?? null,
    url: `${apiUrl}/api/v1/public/ical/${r.token as string}.ics`,
  };
}

export async function getIcalFeedById(db: Db, propertyId: string, id: string, apiUrl: string): Promise<IcalFeed | null> {
  const res = await db.query(`${ICAL_SELECT} WHERE f.id = $1 AND f.property_id = $2`, [id, propertyId]);
  return res.rows[0] ? mapIcalFeedRow(res.rows[0], apiUrl) : null;
}

/* ───────────────────────── audit / notifications / contact ───────────────────────── */

export function mapAuditRow(r: QueryRow): AuditEvent {
  return {
    id: Number(r.id),
    actorEmail: (r.actor_email as string | null) ?? null,
    actorType: r.actor_type as string,
    action: r.action as string,
    entityType: r.entity_type as string,
    entityId: (r.entity_id as string | null) ?? null,
    summary: (r.summary as string | null) ?? null,
    diff: parseJson<unknown>(r.diff, null),
    ip: (r.ip as string | null) ?? null,
    createdAt: toIso(r.created_at),
  };
}

export function mapNotificationRow(r: QueryRow): NotificationRow {
  return {
    id: r.id as string,
    kind: r.kind as string,
    severity: r.severity as NotificationRow['severity'],
    title: r.title as string,
    body: (r.body as string | null) ?? null,
    link: (r.link as string | null) ?? null,
    readAt: toIsoOrNull(r.read_at),
    createdAt: toIso(r.created_at),
  };
}

export function mapContactRow(r: QueryRow): ContactMessageRow {
  return {
    id: r.id as string,
    name: r.name as string,
    email: r.email as string,
    phone: (r.phone as string | null) ?? null,
    topic: r.topic as ContactMessageRow['topic'],
    preferredDates: (r.preferred_dates as string | null) ?? null,
    message: r.message as string,
    locale: r.locale as string,
    status: r.status as ContactMessageRow['status'],
    createdAt: toIso(r.created_at),
    handledAt: toIsoOrNull(r.handled_at),
  };
}

/** Normalise a method string to a known PaymentMethod. */
export function asPaymentMethod(value: string): PaymentMethod {
  return value as PaymentMethod;
}
