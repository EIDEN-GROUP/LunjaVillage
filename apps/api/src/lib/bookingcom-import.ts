import type { BookingComImportPreview, BookingComImportResult, BookingComImportResultRow, BookingComPreviewRow, ImportFieldOption, LocalizedText } from '@lunja/contracts';
import { getPool, tx, type Db, type Tx } from '../db/pool.js';
import { writeAudit } from './audit.js';
import { Errors } from './errors.js';
import { postInitialFolio, recalcReservationPayments } from './folio.js';
import { notify } from './notify.js';
import { computePricing, computedPlanNightly, getPropertySettings, loc, type PropertySettings } from './pricing.js';
import { getTypeAvailability, lockInventory } from './availability.js';
import { daysBetween, eachDate } from './time.js';
import { emitWebhookEvent, getReservationEventData } from './webhooks.js';

/**
 * Booking.com manual-mode reservations importer (CSV export from the Extranet "Reservations → Download").
 *
 * - Never rejects an incoming booking: if there is no availability the reservation is still created
 *   (unassigned) and flagged + escalated as an overbooking risk.
 * - Idempotent: the Booking.com booking number is stored as `external_ref`; a repeated import skips the
 *   row, except when the file reports a cancellation/no-show for an existing active booking — then the
 *   local reservation is updated to cancelled/no-show and inventory released.
 * - Amounts come from the file when present (authoritative OTA value), otherwise our pricing engine is used.
 */

import { OTA_CHANNELS, OTA_LABELS, OTA_PROFILES, isOtaChannel, type OtaChannelCode } from './ota-channels.js';
export { OTA_CHANNELS, OTA_LABELS, OTA_PROFILES, isOtaChannel };
export type { OtaChannelCode };

export const IMPORT_FIELDS: ImportFieldOption[] = [
  { key: 'bookingNumber', label: 'Booking number', required: true, hint: 'Unique Booking.com confirmation number' },
  { key: 'status', label: 'Status', required: false, hint: 'ok / confirmed / cancelled / no show (defaults to confirmed)' },
  { key: 'guestName', label: 'Guest name', required: false, hint: 'Full name of the lead guest' },
  { key: 'email', label: 'Guest e-mail', required: false },
  { key: 'phone', label: 'Guest phone', required: false },
  { key: 'checkIn', label: 'Check-in date', required: true },
  { key: 'checkOut', label: 'Check-out date', required: true },
  { key: 'roomType', label: 'Room type', required: false, hint: 'Mapped via channel listings, then name heuristics, then the default unit type' },
  { key: 'ratePlan', label: 'Rate plan', required: false, hint: 'Mapped by keywords, then the default rate plan' },
  { key: 'adults', label: 'Adults', required: false },
  { key: 'children', label: 'Children', required: false },
  { key: 'rooms', label: 'Rooms', required: false },
  { key: 'total', label: 'Total price', required: false, hint: 'Amount the guest pays (major units, currency stripped)' },
  { key: 'currency', label: 'Currency', required: false, hint: 'Defaults to property currency (MAD)' },
  { key: 'commission', label: 'Commission', required: false },
  { key: 'bookedAt', label: 'Booked on', required: false },
];

const ALIASES: Record<string, string[]> = {
  bookingNumber: ['bookingnumber', 'bookingno', 'reservationnumber', 'confirmationnumber', 'confirmation', 'bookingid', 'reservationid', 'bookingreference', 'reference', 'itinerarynumber', 'itineraryid', 'itinerary', 'tripid', 'tripnumber', 'expediaid', 'confirmationcode', 'reservationcode', 'bookingcode', 'bookingreferencecode', 'agodabookingid', 'reservationno'],
  status: ['status', 'bookingstatus', 'reservationstatus', 'state', 'reservationstatusname', 'bookingstate', 'reservationstate'],
  guestName: ['guestname', 'guest', 'name', 'bookername', 'customername', 'leadguest', 'mainguest', 'guestfullname', 'fullname', 'customer', 'travelername', 'primaryguest'],
  email: ['guestemail', 'email', 'emailaddress', 'contactemail', 'guestemailaddress', 'emailaddressofguest'],
  phone: ['guestphone', 'phone', 'telephone', 'phonenumber', 'mobile', 'contactphone', 'guestphonenumber', 'phone'],
  checkIn: ['checkin', 'checkindate', 'arrival', 'arrivaldate', 'from', 'checkin'],
  checkOut: ['checkout', 'checkoutdate', 'departure', 'departuredate', 'to'],
  roomType: ['roomtype', 'roomname', 'room', 'accommodation', 'unittype', 'roomtype name', 'roomtypeunit', 'roomcategory', 'typeofroom', 'roomdescription', 'roomtypename', 'productname'],
  ratePlan: ['rateplan', 'rate', 'rateplanname', 'roomrate', 'policy', 'mealplan', 'rateplan name', 'board', 'rateplantype', 'mealplanrate'],
  adults: ['adults', 'adult', 'numberofadults', 'adultcount', 'adults18', 'guests'],
  children: ['children', 'child', 'numberofchildren', 'childcount', 'kids'],
  rooms: ['rooms', 'numberofrooms', 'roomcount', 'units', 'quantity'],
  total: ['total', 'totalprice', 'totalamount', 'price', 'amount', 'roomprice', 'totalbookingvalue', 'grandtotal', 'totalincltaxes', 'totalpriceincltaxesandcharges', 'totalinclusiveoftaxesandcharges', 'pricecurrency', 'totalcharges'],
  currency: ['currency', 'currencycode', 'curr'],
  commission: ['commission', 'commissionamount', 'commissioncurrency', 'channelcommission', 'commissionincltax'],
  bookedAt: ['bookedon', 'bookingdate', 'booked', 'created', 'reservationdate', 'bookingcreated', 'bookedat', 'dateofreservation'],
};

function norm(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/* ───────────────────────── CSV parsing ───────────────────────── */

export interface ParsedCsv {
  delimiter: string;
  rows: string[][];
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  let inQuotes = false;
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch] += 1;
  }
  let best = ',';
  let bestCount = 0;
  for (const d of [';', '\t', ',']) {
    if (counts[d] > bestCount) {
      best = d;
      bestCount = counts[d];
    }
  }
  return bestCount === 0 ? ',' : best;
}

/** RFC-4180 style CSV parser with delimiter auto-detection (`,` `;` tab), quoted fields and embedded newlines. */
export function parseCsv(input: string, delimiter?: string): ParsedCsv {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const d = delimiter && delimiter.length === 1 ? delimiter : detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.trim() === '') {
      inQuotes = true;
      cell = '';
    } else if (ch === d) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  const cleaned = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
  return { delimiter: d, rows: cleaned };
}

/* ───────────────────────── Value parsing ───────────────────────── */

export function parseFlexibleDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  let y: number;
  let m: number;
  let d: number;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(v);
  if (match) {
    y = Number(match[1]);
    m = Number(match[2]);
    d = Number(match[3]);
  } else {
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(v);
    if (!match) return null;
    d = Number(match[1]);
    m = Number(match[2]);
    y = Number(match[3]);
    if (y < 100) y += 2000;
    // Day-first is the Booking.com/European convention; if the first part cannot be a month and the
    // second can be, day-first is the only valid reading anyway. `MM/DD/YYYY` with first > 12 is impossible.
  }
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

/** Parse a money string ("MAD 4,200.00", "4 200,00 €", "4200") into integer centimes (major units × 100). */
export function parseMoneyToMinor(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  let v = String(value).trim();
  if (!v) return null;
  let negative = false;
  if (/^\(.*\)$/.test(v)) {
    negative = true;
    v = v.slice(1, -1);
  }
  if (v.includes('-')) negative = true;
  v = v.replace(/[^\d.,]/g, '');
  if (!v) return null;
  const lastDot = v.lastIndexOf('.');
  const lastComma = v.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimalSep = lastDot > lastComma ? '.' : ',';
    const thousandsSep = decimalSep === '.' ? ',' : '.';
    v = v.split(thousandsSep).join('');
    const parts = v.split(decimalSep);
    const frac = parts.pop() ?? '';
    v = `${parts.join('')}.${frac}`;
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? '.' : ',';
    const parts = v.split(sep);
    if (parts.length > 2) {
      v = parts.join('');
    } else if (parts[1].length === 3 && parts[0].length >= 1 && parts[0].length <= 3) {
      v = parts[0] + parts[1]; // thousands separator: 4,200
    } else if (parts[1].length === 0) {
      v = parts[0];
    } else {
      v = `${parts[0]}.${parts[1]}`;
    }
  }
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  const minor = Math.round(n * 100);
  return negative ? -minor : minor;
}

function parseIntSafe(value: string | null | undefined, fallback: number, min = 0, max = 99): number {
  if (!value) return fallback;
  const m = /-?\d+/.exec(value.replace(/[^\d-]/g, ''));
  if (!m) return fallback;
  const n = Number(m[0]);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}

export function mapBookingComStatus(raw: string | null | undefined): 'confirmed' | 'cancelled' | 'no_show' | 'pending' | null {
  const s = norm(raw ?? '');
  if (!s) return 'confirmed';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('noshow') || s.includes('no_show') || s === 'ns') return 'no_show';
  if (s.includes('pending') || s.includes('awaiting')) return 'pending';
  if (s.includes('ok') || s.includes('confirm') || s.includes('new') || s.includes('modif') || s.includes('chang') || s.includes('amend') || s.includes('alter') || s.includes('booked') || s.includes('reserv') || s.includes('itinerary')) return 'confirmed';
  return null; // unknown status → error (the operator must review it)
}

/* ───────────────────────── Column mapping ───────────────────────── */

export function suggestMapping(columns: string[]): Record<string, number> {
  const normCols = columns.map((c) => norm(c));
  const used = new Set<number>();
  const mapping: Record<string, number> = {};
  for (const field of IMPORT_FIELDS) {
    const aliases = (ALIASES[field.key] ?? [field.key.toLowerCase()]).map(norm);
    let idx = -1;
    // 1) exact match on an unused column
    for (let c = 0; c < normCols.length; c++) {
      if (!used.has(c) && aliases.includes(normCols[c])) {
        idx = c;
        break;
      }
    }
    // 2) alias contained in the column header or vice versa (unused columns)
    if (idx < 0) {
      for (let c = 0; c < normCols.length; c++) {
        if (used.has(c) || !normCols[c]) continue;
        if (aliases.some((a) => a.length >= 4 && (normCols[c].includes(a) || a.includes(normCols[c])))) {
          idx = c;
          break;
        }
      }
    }
    if (idx >= 0) used.add(idx);
    mapping[field.key] = idx;
  }
  return mapping;
}

function normalizeMapping(suggested: Record<string, number>, provided: Record<string, number> | undefined | null, columnCount: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const field of IMPORT_FIELDS) {
    const raw = provided && Object.prototype.hasOwnProperty.call(provided, field.key) ? provided[field.key] : suggested[field.key];
    const idx = typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < columnCount ? raw : -1;
    out[field.key] = idx;
  }
  return out;
}

/* ───────────────────────── Row analysis ───────────────────────── */

interface MappingContext {
  settings: PropertySettings;
  channelId: string | null;
  commissionPercent: number;
  unitTypeByCode: Map<string, { id: string; code: string; name: LocalizedText }>;
  listings: { name: string; unitTypeId: string }[];
  ratePlans: { id: string; code: string; name: LocalizedText }[];
  defaultUnitTypeId: string | null;
  defaultRatePlanId: string | null;
}

async function loadMappingContext(db: Db, propertyId: string, defaultUnitTypeId: string | null, defaultRatePlanId: string | null, channelCode: OtaChannelCode): Promise<MappingContext> {
  const settings = await getPropertySettings(db, propertyId);
  const chRes = await db.query(`SELECT id, commission_percent FROM channels WHERE code = $1 LIMIT 1`, [channelCode]);
  const ch = chRes.rows[0];
  const utRes = await db.query(
    `SELECT id, code, name_fr, name_en, name_ar FROM unit_types WHERE property_id = $1 ORDER BY sort_order, code`,
    [propertyId],
  );
  const unitTypeByCode = new Map<string, { id: string; code: string; name: LocalizedText }>();
  for (const r of utRes.rows) unitTypeByCode.set((r.code as string).toUpperCase(), { id: r.id, code: r.code, name: loc(r.name_fr, r.name_en, r.name_ar) });

  const listingsRes = ch
    ? await db.query(
        `SELECT cl.external_room_name, cl.unit_type_id FROM channel_listings cl
          WHERE cl.property_id = $1 AND cl.channel_id = $2 AND cl.active = true
          ORDER BY length(cl.external_room_name) DESC`,
        [propertyId, ch.id],
      )
    : { rows: [] as Record<string, unknown>[] };
  const listings = listingsRes.rows.map((r) => ({ name: String(r.external_room_name), unitTypeId: r.unit_type_id as string }));

  const rpRes = await db.query(`SELECT id, code, name_fr, name_en, name_ar FROM rate_plans WHERE property_id = $1 AND active = true ORDER BY sort_order, code`, [propertyId]);
  const ratePlans = rpRes.rows.map((r) => ({ id: r.id as string, code: r.code as string, name: loc(r.name_fr, r.name_en, r.name_ar) }));
  const validDefaultType = defaultUnitTypeId && [...unitTypeByCode.values()].some((u) => u.id === defaultUnitTypeId) ? defaultUnitTypeId : null;
  const validDefaultPlan = defaultRatePlanId && ratePlans.some((p) => p.id === defaultRatePlanId) ? defaultRatePlanId : null;
  return {
    settings,
    channelId: ch?.id ?? null,
    commissionPercent: ch ? Number(ch.commission_percent) : 0,
    unitTypeByCode,
    listings,
    ratePlans,
    defaultUnitTypeId: validDefaultType,
    defaultRatePlanId: validDefaultPlan,
  };
}

function resolveUnitType(ctx: MappingContext, roomType: string): { id: string; name: LocalizedText } | null {
  const key = roomType.trim().toLowerCase();
  if (key) {
    // 1) explicit channel listing mapping (external room name → our unit type)
    for (const l of ctx.listings) {
      if (l.name.trim().toLowerCase() === key) {
        const ut = [...ctx.unitTypeByCode.values()].find((u) => u.id === l.unitTypeId);
        if (ut) return { id: ut.id, name: ut.name };
      }
    }
    // 2) name heuristics ("Bungalow Sea View", "Appartement vue piscine", …)
    const n = norm(roomType);
    const isApt = /apart|appart|studio|flat/.test(n);
    const isPool = /pool|piscine/.test(n);
    const isSea = /sea|ocean|mer|atlant|beach|plage/.test(n);
    const isBung = !isApt && (isPool || isSea || /bungalow|chalet|cottage|bung/.test(n));
    // Two categories today (BUNG, APT); the older per-view codes are still tried for databases that keep them.
    const codes = isApt ? ['APT', isSea ? 'APT-SEA' : 'APT-GDN'] : isBung ? ['BUNG', isPool ? 'BUNG-POOL' : isSea ? 'BUNG-SEA' : 'BUNG-GDN'] : [];
    for (const code of codes) {
      const ut = ctx.unitTypeByCode.get(code);
      if (ut) return { id: ut.id, name: ut.name };
    }
  }
  // 3) default unit type selected by the operator
  if (ctx.defaultUnitTypeId) {
    const ut = [...ctx.unitTypeByCode.values()].find((u) => u.id === ctx.defaultUnitTypeId);
    if (ut) return { id: ut.id, name: ut.name };
  }
  return null;
}

function resolveRatePlan(ctx: MappingContext, text: string): { id: string; name: LocalizedText } | null {
  const n = norm(text);
  if (n) {
    const direct = ctx.ratePlans.find((p) => norm(p.code) === n);
    if (direct) return { id: direct.id, name: direct.name };
    const code = /nonref|nonremb|nor[ef]fund/.test(n) ? 'NONREF' : /half|demi|dp\b|hb\b/.test(n) ? 'HB' : /breakfast|petitdej|bedandbreak|bb\b/.test(n) ? 'BB' : /flex|roomonly|chambreSeule|standard/.test(n) ? 'FLEX' : '';
    if (code) {
      const p = ctx.ratePlans.find((rp) => rp.code.toUpperCase() === code);
      if (p) return { id: p.id, name: p.name };
    }
  }
  if (ctx.defaultRatePlanId) {
    const p = ctx.ratePlans.find((rp) => rp.id === ctx.defaultRatePlanId);
    if (p) return { id: p.id, name: p.name };
  }
  return null;
}

interface AnalyzedRow extends BookingComPreviewRow {
  bookedAt: string | null;
  currencyExplicit: boolean;
}

interface Analysis {
  columns: string[];
  delimiter: string;
  mapping: Record<string, number>;
  rows: AnalyzedRow[];
  ctx: MappingContext;
}

async function analyzeImport(db: Db, propertyId: string, input: { csv: string; mapping?: Record<string, number> | null; defaultUnitTypeId?: string | null; defaultRatePlanId?: string | null; channelCode?: OtaChannelCode }): Promise<Analysis> {
  const parsed = parseCsv(input.csv);
  if (parsed.rows.length < 2) throw Errors.badRequest('The file is empty or has no data rows below the header', undefined, 'EMPTY_IMPORT');
  const columns = parsed.rows[0].map((c) => c.trim());
  const suggested = suggestMapping(columns);
  const mapping = normalizeMapping(suggested, input.mapping, columns.length);
  const ctx = await loadMappingContext(db, propertyId, input.defaultUnitTypeId ?? null, input.defaultRatePlanId ?? null, input.channelCode ?? 'booking_com');
  const label = OTA_LABELS[input.channelCode ?? 'booking_com'];

  const dataRows = parsed.rows.slice(1);
  const cell = (row: string[], field: string): string => {
    const idx = mapping[field];
    return idx >= 0 && idx < row.length ? (row[idx] ?? '').trim() : '';
  };

  // Existing bookings for duplicate detection
  const existingByRef = new Map<string, { id: string; status: string; unitTypeId: string }>();
  if (ctx.channelId) {
    const refs = dataRows.map((r) => cell(r, 'bookingNumber')).filter(Boolean);
    if (refs.length > 0) {
      const ex = await db.query(`SELECT id, external_ref, status, unit_type_id FROM reservations WHERE property_id = $1 AND channel_id = $2 AND external_ref = ANY($3::text[])`, [propertyId, ctx.channelId, refs]);
      for (const r of ex.rows) existingByRef.set(String(r.external_ref), { id: r.id as string, status: r.status as string, unitTypeId: r.unit_type_id as string });
    }
  }

  const rows: AnalyzedRow[] = [];
  const seenInFile = new Map<string, number>();
  for (let i = 0; i < dataRows.length; i++) {
    const raw = dataRows[i];
    const line = i + 2; // 1-based line in the file (header = line 1)
    const issues: string[] = [];
    const warnings: string[] = [];
    if (mapping.bookingNumber === undefined || mapping.bookingNumber < 0) issues.push(`No column is mapped to the ${label} booking number.`);
    const bookingNumber = cell(raw, 'bookingNumber');
    if (mapping.bookingNumber >= 0 && !bookingNumber) issues.push('Missing booking number.');
    if (bookingNumber && seenInFile.has(bookingNumber)) issues.push(`Duplicate booking number in this file (first seen on line ${seenInFile.get(bookingNumber)}).`);
    if (bookingNumber && !seenInFile.has(bookingNumber)) seenInFile.set(bookingNumber, line);

    const rawStatus = cell(raw, 'status');
    const mappedStatus = mapBookingComStatus(rawStatus);
    if (mappedStatus === null) issues.push(`Unrecognised status “${rawStatus}”.`);

    const checkIn = parseFlexibleDate(cell(raw, 'checkIn'));
    const checkOut = parseFlexibleDate(cell(raw, 'checkOut'));
    if (!checkIn) issues.push('Missing or invalid check-in date.');
    if (!checkOut) issues.push('Missing or invalid check-out date.');
    if (checkIn && checkOut && checkOut <= checkIn) issues.push('Check-out must be after check-in.');
    const nights = checkIn && checkOut && checkOut > checkIn ? daysBetween(checkIn, checkOut) : null;

    const guestName = cell(raw, 'guestName') || `${label} guest`;
    if (!cell(raw, 'guestName')) warnings.push(`No guest name in the file — using “${label} guest”.`);

    const adultsRaw = cell(raw, 'adults');
    const adults = adultsRaw ? Math.max(1, parseIntSafe(adultsRaw, 2, 1, 12)) : 2;
    const children = parseIntSafe(cell(raw, 'children'), 0, 0, 8);
    const rooms = Math.max(1, parseIntSafe(cell(raw, 'rooms'), 1, 1, 10));

    const roomType = cell(raw, 'roomType');
    const ratePlanText = cell(raw, 'ratePlan');
    const mappedUnit = resolveUnitType(ctx, roomType);
    if (!mappedUnit) issues.push(roomType ? `Room type “${roomType}” could not be mapped — choose a default unit type.` : 'No room type in the file — choose a default unit type.');
    const mappedPlan = resolveRatePlan(ctx, ratePlanText);
    if (!mappedPlan) issues.push('No rate plan available — choose a default rate plan.');

    const totalMinor = parseMoneyToMinor(cell(raw, 'total'));
    if (totalMinor !== null && totalMinor < 0) issues.push('Total price is negative.');
    if (totalMinor === null) warnings.push('No total price in the file — the platform price will be used.');
    const commissionRaw = cell(raw, 'commission');
    const commissionMinor = commissionRaw ? parseMoneyToMinor(commissionRaw) : null;
    const currencyExplicit = Boolean(cell(raw, 'currency'));
    const currency = (cell(raw, 'currency') || ctx.settings.currency).toUpperCase().slice(0, 3);
    if (currencyExplicit && currency !== ctx.settings.currency) warnings.push(`Currency ${currency} differs from the property currency (${ctx.settings.currency}) — the amount is imported as ${ctx.settings.currency}.`);
    const bookedAt = parseFlexibleDate(cell(raw, 'bookedAt'));
    if (!bookedAt) warnings.push('No booking date in the file.');

    const existing = bookingNumber ? existingByRef.get(bookingNumber) : undefined;
    const duplicate = Boolean(existing);
    if (duplicate && mappedStatus && ['cancelled', 'no_show'].includes(mappedStatus) && !['cancelled', 'no_show', 'checked_out'].includes(existing!.status)) {
      warnings.push(`Existing reservation will be updated to ${mappedStatus}.`);
    }

    rows.push({
      line,
      bookingNumber,
      status: rawStatus,
      mappedStatus,
      guestName,
      email: cell(raw, 'email').toLowerCase() || null,
      phone: cell(raw, 'phone') || null,
      checkIn,
      checkOut,
      nights,
      roomType,
      ratePlan: ratePlanText || null,
      adults,
      children,
      rooms,
      totalMinor,
      currency,
      commissionMinor,
      duplicate,
      issues,
      warnings,
      mappedUnitTypeId: mappedUnit?.id ?? null,
      mappedUnitTypeName: mappedUnit?.name ?? null,
      mappedRatePlanId: mappedPlan?.id ?? null,
      mappedRatePlanName: mappedPlan?.name ?? null,
      bookedAt,
      currencyExplicit,
    });
  }

  return { columns, delimiter: parsed.delimiter, mapping, rows, ctx };
}

const PREVIEW_LIMIT = 60;

export async function previewBookingComImport(
  db: Db,
  propertyId: string,
  input: { csv: string; mapping?: Record<string, number> | null; defaultUnitTypeId?: string | null; defaultRatePlanId?: string | null; channelCode?: OtaChannelCode },
): Promise<BookingComImportPreview> {
  const a = await analyzeImport(db, propertyId, input);
  const errorRows = a.rows.filter((r) => r.issues.length > 0).length;
  const duplicateRows = a.rows.filter((r) => r.duplicate).length;
  const validRows = a.rows.filter((r) => r.issues.length === 0 && !r.duplicate).length;
  const warningRows = a.rows.filter((r) => r.warnings.length > 0).length;
  const rows: BookingComPreviewRow[] = a.rows.slice(0, PREVIEW_LIMIT).map(({ bookedAt: _b, currencyExplicit: _c, ...previewRow }) => previewRow);
  const channelCode = input.channelCode ?? 'booking_com';
  const otaProfile = OTA_PROFILES[channelCode];
  const fields = IMPORT_FIELDS.map((f) =>
    f.key === 'bookingNumber' ? { ...f, label: otaProfile.numberLabel, hint: otaProfile.numberHint } : f,
  );
  return {
    columns: a.columns,
    delimiter: a.delimiter,
    totalRows: a.rows.length,
    validRows,
    duplicateRows,
    errorRows,
    warningRows,
    fields,
    mapping: a.mapping,
    defaultUnitTypeId: a.ctx.defaultUnitTypeId,
    defaultRatePlanId: a.ctx.defaultRatePlanId,
    rows,
    truncated: a.rows.length > PREVIEW_LIMIT,
  };
}


/** Re-base nightly lines proportionally so that Σ(priceMinor) × rooms === targetRoomTotal (file amount). */
function rebaseNightly<T extends { priceMinor: number; basePriceMinor: number }>(nightly: T[], targetRoomTotal: number, rooms: number): T[] {
  const currentTotal = nightly.reduce((s, n) => s + n.priceMinor, 0) * rooms;
  if (nightly.length === 0 || currentTotal <= 0 || currentTotal === targetRoomTotal) return nightly;
  const perRoom = Math.round(targetRoomTotal / rooms);
  const raw = nightly.map((n) => (n.priceMinor / currentTotal) * perRoom);
  const floored = raw.map((x) => Math.floor(x));
  let diff = perRoom - floored.reduce((a, b) => a + b, 0);
  for (let i = 0; diff > 0 && i < floored.length; i++) {
    floored[i] += 1;
    diff -= 1;
  }
  for (let i = floored.length - 1; diff < 0 && i >= 0; i--) {
    if (floored[i] > 0) {
      floored[i] -= 1;
      diff += 1;
    }
  }
  return nightly.map((n, i) => ({ ...n, priceMinor: floored[i], basePriceMinor: floored[i] }));
}

/* ───────────────────────── Commit ───────────────────────── */

function splitGuestName(fullName: string, fallbackLabel = 'Booking.com'): { firstName: string; lastName: string } {
  const clean = fullName.replace(/\s+/g, ' ').trim();
  const parts = clean.split(' ').filter(Boolean);
  if (parts.length === 0) return { firstName: fallbackLabel, lastName: 'Guest' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '—' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

async function upsertGuest(c: Tx, propertyId: string, row: AnalyzedRow, channelCode: OtaChannelCode): Promise<string> {
  if (row.email) {
    const existing = await c.query(`SELECT id FROM guests WHERE property_id = $1 AND email = $2`, [propertyId, row.email]);
    if (existing.rows[0]) return existing.rows[0].id as string;
  }
  const { firstName, lastName } = splitGuestName(row.guestName, OTA_LABELS[channelCode]);
  const ins = await c.query(
    `INSERT INTO guests (property_id, first_name, last_name, email, phone, preferred_language, notes)
     VALUES ($1, $2, $3, $4, $5, 'fr', $6) RETURNING id`,
    [propertyId, firstName, lastName, row.email, row.phone, `Imported from ${OTA_LABELS[channelCode]}`],
  );
  return ins.rows[0].id as string;
}

interface ReservationRowForSync {
  id: string;
  reference: string;
  status: string;
  unit_type_id: string;
  channel_code: string;
}

export interface ImportActor {
  /** Staff user id, or null for automated imports (system actor). */
  id: string | null;
  email: string;
}

export async function commitBookingComImport(
  pool: Db,
  propertyId: string,
  actor: ImportActor,
  input: { csv: string; mapping?: Record<string, number> | null; defaultUnitTypeId: string; defaultRatePlanId: string; skipInvalid?: boolean; source?: 'csv' | 'email'; channelCode?: OtaChannelCode },
): Promise<BookingComImportResult> {
  const channelCode: OtaChannelCode = input.channelCode ?? 'booking_com';
  const label = OTA_LABELS[channelCode];
  const a = await analyzeImport(pool, propertyId, { ...input, channelCode });
  const { ctx, rows } = a;
  if (!ctx.channelId) throw Errors.badRequest(`The ${label} channel is missing from the channel registry.`, undefined, 'CHANNEL_MISSING');
  const actorType = actor.id ? 'user' : 'system';
  const source = input.source ?? 'csv';

  const results: BookingComImportResultRow[] = [];
  let imported = 0;
  let duplicates = 0;
  let failed = 0;
  let overbooked = 0;

  for (const row of rows) {
    const base = { line: row.line, bookingNumber: row.bookingNumber || `(line ${row.line})` };

    if (row.issues.length > 0) {
      failed += 1;
      results.push({ ...base, status: 'error', message: row.issues.join(' ') });
      continue;
    }

    const status = row.mappedStatus as 'confirmed' | 'cancelled' | 'no_show' | 'pending';
    const consuming = status === 'confirmed' || status === 'pending';

    try {
      const outcome = await tx(async (c) => {
        // ── Duplicate: skip, unless the file reports a cancellation / no-show for an active booking ──
        const dupRes = await c.query(
          `SELECT id, reference, status, unit_type_id FROM reservations WHERE property_id = $1 AND channel_id = $2 AND external_ref = $3 FOR UPDATE`,
          [propertyId, ctx.channelId, row.bookingNumber],
        );
        const existing = dupRes.rows[0] as ReservationRowForSync | undefined;
        if (existing) {
          if ((status === 'cancelled' || status === 'no_show') && ['pending', 'confirmed', 'checked_in'].includes(existing.status)) {
            await lockInventory(c, existing.unit_type_id);
            const nowIso = new Date().toISOString();
            if (status === 'cancelled') {
              await c.query(
                `UPDATE reservations SET status = 'cancelled', cancelled_at = $2, cancel_reason = $3, updated_at = now() WHERE id = $1`,
                [existing.id, nowIso, `Cancelled at ${label} (report sync)`],
              );
            } else {
              await c.query(
                `UPDATE reservations SET status = 'no_show', updated_at = now(), internal_notes = COALESCE(internal_notes || E'\n', '') || 'No-show reported by ${label}' WHERE id = $1`,
                [existing.id],
              );
            }
            await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [existing.id]);
            await c.query(
              `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type, metadata)
               VALUES ($1, $2, $3, $4, $8, $5, $7, $6::jsonb)`,
              [existing.id, propertyId, existing.status, status, actor.id, JSON.stringify({ bookingNumber: row.bookingNumber, import: `${channelCode}_${source}` }), actorType, `Updated from ${label} reservations report`],
            );
            await writeAudit(c, {
              propertyId,
              actorUserId: actor.id,
              actorEmail: actor.email,
              actorType,
              action: 'reservation.import_status_sync',
              entityType: 'reservation',
              entityId: existing.id,
              summary: `${label} ${row.bookingNumber}: ${existing.status} → ${status} (report sync)`,
              diff: { before: { status: existing.status }, after: { status } },
            });
            const syncData = await getReservationEventData(c, propertyId, existing.id, { actor: actor.email, source: `${channelCode}_import`, bookingNumber: row.bookingNumber });
            if (syncData) await emitWebhookEvent(c, { propertyId, eventType: status === 'cancelled' ? 'reservation.cancelled' : 'reservation.no_show', data: syncData });
            return { kind: 'updated' as const, reservationId: existing.id, reference: existing.reference, message: `Existing reservation updated: ${existing.status} → ${status}` };
          }
          return { kind: 'duplicate' as const, reservationId: existing.id, reference: existing.reference, message: `Already imported (local status: ${existing.status}, file status: ${status})` };
        }

        // ── New reservation ──
        const unitTypeId = row.mappedUnitTypeId as string;
        const ratePlanId = row.mappedRatePlanId as string;
        const checkIn = row.checkIn as string;
        const checkOut = row.checkOut as string;
        const nights = row.nights as number;
        await lockInventory(c, unitTypeId);

        const utRes = await c.query(`SELECT name_fr, name_en, name_ar, base_rate_minor, extra_adult_minor FROM unit_types WHERE id = $1`, [unitTypeId]);
        const utRow = utRes.rows[0];
        const rpRes = await c.query(`SELECT name_fr, name_en, name_ar, modifier_percent, adjustment_minor FROM rate_plans WHERE id = $1`, [ratePlanId]);
        const rpRow = rpRes.rows[0];
        if (!utRow || !rpRow) throw Errors.notFound('Unit type or rate plan');

        // Our pricing engine first (restrictions can block a restricted rate plan — an incoming OTA booking is never rejected).
        let pricing: Awaited<ReturnType<typeof computePricing>> | null = null;
        try {
          pricing = await computePricing(c, {
            propertyId,
            unitTypeId,
            ratePlanId,
            checkIn,
            checkOut,
            adults: row.adults,
            children: row.children,
            rooms: row.rooms,
            enforceWindow: false,
          });
        } catch {
          pricing = null;
        }
        let nightly = pricing?.nightly ?? [];
        let vatMinor = pricing?.vatMinor ?? 0;
        let touristTaxMinor = pricing?.touristTaxMinor ?? 0;
        let baseRoomTotal = pricing?.roomTotalMinor ?? 0;
        if (!pricing) {
          const base = Math.max(0, computedPlanNightly({ baseRateMinor: Number(utRow.base_rate_minor) }, { modifierPercent: Number(rpRow.modifier_percent), adjustmentMinor: Number(rpRow.adjustment_minor) }));
          nightly = eachDate(checkIn, checkOut).map((date) => ({ date, priceMinor: base, basePriceMinor: base, source: 'plan' as const }));
          baseRoomTotal = base * nights * row.rooms;
          vatMinor = Math.round((baseRoomTotal * ctx.settings.vatRatePercent) / 100);
          touristTaxMinor = row.adults * nights * ctx.settings.touristTaxMinor * row.rooms;
        }

        // File total (authoritative OTA value) or our computed total
        const computedTotal = baseRoomTotal + vatMinor + touristTaxMinor;
        const totalMinor = row.totalMinor !== null ? row.totalMinor : computedTotal;
        const roomTotalMinor = row.totalMinor !== null ? Math.max(0, totalMinor - vatMinor - touristTaxMinor) : baseRoomTotal;
        const commissionMinor = row.commissionMinor !== null ? Math.max(0, row.commissionMinor) : Math.round((totalMinor * ctx.commissionPercent) / 100);
        // When the Booking.com total differs from our price, re-base the nightly lines so the folio matches the file amount.
        if (row.totalMinor !== null && roomTotalMinor !== baseRoomTotal) {
          nightly = rebaseNightly(nightly, roomTotalMinor, row.rooms);
        }

        // Availability check: never reject an incoming OTA booking — flag overbooking instead.
        let isOverbooked = false;
        if (consuming) {
          const avail = await getTypeAvailability(c, { propertyId, unitTypeId, checkIn, checkOut, channelCode });
          isOverbooked = avail.minAvailable < row.rooms;
        }

        const guestId = await upsertGuest(c, propertyId, row, channelCode);
        const seq = Number((await c.query(`SELECT nextval('reservation_ref_seq') AS n`)).rows[0].n);
        const reference = `LJ-${checkIn.slice(0, 4)}-${String(seq).padStart(6, '0')}`;

        const priceSnapshot = {
          ...(pricing?.priceSnapshot ?? {
            version: 1 as const,
            computedAt: new Date().toISOString(),
            unitTypeId,
            unitTypeCode: '',
            ratePlanId,
            ratePlanCode: '',
            checkIn,
            checkOut,
            nights,
            adults: row.adults,
            children: row.children,
            rooms: row.rooms,
            currency: ctx.settings.currency,
            nightly,
            roomTotalMinor,
            discountMinor: 0,
            promo: null,
            vatRatePercent: ctx.settings.vatRatePercent,
            vatMinor,
            touristTaxPerAdultNightMinor: ctx.settings.touristTaxMinor,
            touristTaxMinor,
            totalMinor,
            depositPercent: ctx.settings.depositPercent,
            depositMinor: Math.round((totalMinor * ctx.settings.depositPercent) / 100),
            cancellationPolicy: { refundable: false, cancellationHours: 0, penaltyPercent: 100, freeCancelBefore: null },
          }),
          // Persist our own import figures above the computed snapshot so the folio matches the reservation totals.
          nightly,
          roomTotalMinor,
          discountMinor: 0,
          vatMinor,
          touristTaxMinor,
          totalMinor,
          imported: {
            source: `${channelCode}_csv`,
            channel: channelCode,
            bookingNumber: row.bookingNumber,
            fileStatus: row.status,
            fileTotalMinor: row.totalMinor,
            fileCommissionMinor: row.commissionMinor,
            ratePlanInFile: row.ratePlan,
            roomTypeInFile: row.roomType,
            importedBy: actor.id,
            importedAt: new Date().toISOString(),
            via: source,
          },
        };

        const internalNotes = isOverbooked
          ? 'OVERBOOKING at import: no availability for these dates — reconcile manually.'
          : row.roomType
            ? `Imported from ${label} report. Room type in file: ${row.roomType}${row.ratePlan ? ` · rate: ${row.ratePlan}` : ''}`
            : `Imported from ${label} report.`;

        const inserted = await c.query(
          `INSERT INTO reservations (
             property_id, reference, public_token, channel_id, channel_code, external_ref, status, payment_status,
             guest_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, nights, adults, children, rooms,
             currency, room_total_minor, discount_minor, vat_minor, tourist_tax_minor, extras_minor, total_minor,
             paid_minor, commission_minor, promo_code, price_snapshot, special_requests, internal_notes, source,
             terms_accepted_at, declaration_status, cancelled_at, cancel_reason, created_by, created_at
           ) VALUES ($1,$2,NULL,$3,$28,$4,$5,'unpaid',$6,$7,NULL,$8,$9::date,$10::date,$11,$12,$13,$14,
             $15,$16,0,$17,$18,0,$19,0,$20,NULL,$21::jsonb,NULL,$22,'import',NULL,$23,$24,$25,$26,COALESCE($27::timestamptz, now()))
           RETURNING id`,
          [
            propertyId,
            reference,
            ctx.channelId,
            row.bookingNumber,
            status,
            guestId,
            unitTypeId,
            ratePlanId,
            checkIn,
            checkOut,
            nights,
            row.adults,
            row.children,
            row.rooms,
            ctx.settings.currency,
            roomTotalMinor,
            vatMinor,
            touristTaxMinor,
            totalMinor,
            commissionMinor,
            JSON.stringify(priceSnapshot),
            internalNotes,
            status === 'cancelled' || status === 'no_show' ? 'not_required' : 'pending',
            status === 'cancelled' ? new Date().toISOString() : null,
            status === 'cancelled' ? `Cancelled at ${label} (imported as cancelled)` : null,
            actor.id,
            row.bookedAt ? `${row.bookedAt}T12:00:00.000Z` : null,
            channelCode,
          ],
        );
        const reservationId = inserted.rows[0].id as string;

        await c.query(
          `INSERT INTO reservation_items (reservation_id, property_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, quantity, nightly, room_total_minor, active)
           VALUES ($1, $2, $3, NULL, $4, $5::date, $6::date, $7, $8::jsonb, $9, $10)`,
          [reservationId, propertyId, unitTypeId, ratePlanId, checkIn, checkOut, row.rooms, JSON.stringify(nightly), roomTotalMinor, consuming],
        );

        await c.query(
          `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type, metadata)
           VALUES ($1, $2, NULL, $3, $7, $4, $6, $5::jsonb)`,
          [reservationId, propertyId, status, actor.id, JSON.stringify({ bookingNumber: row.bookingNumber, overbooked: isOverbooked, import: `${channelCode}_${source}` }), actorType, `Imported from ${label} reservations report`],
        );

        if (status !== 'cancelled' && status !== 'no_show') {
          await postInitialFolio(c, {
            propertyId,
            reservationId,
            checkIn,
            checkOut,
            nightly,
            ratePlanLabel: String(rpRow.name_en ?? rpRow.name_fr ?? `${label} rate`),
            rooms: row.rooms,
            discountMinor: 0,
            promoCode: null,
            vatMinor,
            vatRatePercent: ctx.settings.vatRatePercent,
            touristTaxMinor,
            adults: row.adults,
            nights,
            postedBy: actor.id,
          });
        } else {
          // Still create an (empty) folio for consistency with other reservations.
          const folioIns = await c.query(
            `INSERT INTO folios (property_id, reservation_id, status, closed_at) VALUES ($1, $2, 'closed', now()) ON CONFLICT (reservation_id) DO NOTHING RETURNING id`,
            [propertyId, reservationId],
          );
          void folioIns;
        }
        await recalcReservationPayments(c, reservationId);

        await writeAudit(c, {
          propertyId,
          actorUserId: actor.id,
          actorEmail: actor.email,
          actorType,
          action: 'reservation.import',
          entityType: 'reservation',
          entityId: reservationId,
          summary: `Imported ${label} reservation ${row.bookingNumber} → ${reference}${isOverbooked ? ' (OVERBOOKING flagged)' : ''}`,
          diff: {
            after: {
              bookingNumber: row.bookingNumber,
              reference,
              status,
              unitTypeId,
              ratePlanId,
              totalMinor,
              commissionMinor,
              overbooked: isOverbooked,
            },
          },
        });

        if (isOverbooked) {
          await notify(c, {
            propertyId,
            roles: ['reservations_manager', 'general_manager', 'front_desk'],
            kind: 'booking',
            severity: 'critical',
            title: `Overbooking risk — ${label} ${row.bookingNumber}`,
            body: `No availability for ${row.roomType || 'the mapped room type'} (${checkIn} → ${checkOut}). The reservation was saved unassigned and flagged — reconcile manually.`,
            link: `/reservations/${reservationId}`,
          });
        }

        const hookData = await getReservationEventData(c, propertyId, reservationId, {
          actor: actor.email,
          source: `${channelCode}_import`,
          bookingNumber: row.bookingNumber,
          overbooked: isOverbooked,
        });
        if (hookData) {
          const eventType = status === 'cancelled' ? 'reservation.cancelled' : status === 'no_show' ? 'reservation.no_show' : 'reservation.created';
          await emitWebhookEvent(c, { propertyId, eventType, data: hookData });
        }

        return { kind: 'imported' as const, reservationId, reference, overbooked: isOverbooked };
      });

      if (outcome.kind === 'duplicate') {
        duplicates += 1;
        results.push({ ...base, status: 'duplicate', mappedStatus: status, reservationId: outcome.reservationId, reference: outcome.reference, message: outcome.message });
      } else if (outcome.kind === 'updated') {
        imported += 1;
        results.push({ ...base, status: 'imported', mappedStatus: status, reservationId: outcome.reservationId, reference: outcome.reference, message: outcome.message });
      } else {
        imported += 1;
        if (outcome.overbooked) overbooked += 1;
        results.push({
          ...base,
          status: 'imported',
          mappedStatus: status,
          reservationId: outcome.reservationId,
          reference: outcome.reference,
          overbooked: outcome.overbooked,
          message: outcome.overbooked ? 'Imported and flagged as overbooking risk (no availability).' : undefined,
        });
      }
    } catch (err) {
      failed += 1;
      results.push({ ...base, status: 'error', message: err instanceof Error ? err.message : 'Import failed' });
    }
  }

  // Batch summary (notification + audit) — only once per import run.
  const summaryTitle = `${label} import: ${imported} imported · ${duplicates} duplicate${duplicates === 1 ? '' : 's'} skipped · ${failed} error${failed === 1 ? '' : 's'}${overbooked ? ` · ${overbooked} overbooking flag${overbooked === 1 ? '' : 's'}` : ''}`;
  if (imported > 0 || failed > 0) {
    await notify(pool, {
      propertyId,
      roles: ['front_desk', 'reservations_manager', 'general_manager'],
      kind: 'booking',
      severity: overbooked > 0 || failed > 0 ? 'warning' : 'success',
      title: summaryTitle,
      body: `Source file rows: ${rows.length}. Imported reservations use channel “${label}” and keep the ${label} booking number as external reference.`,
      link: '/distribution?tab=imports',
    });
    await writeAudit(pool, {
      propertyId,
      actorUserId: actor.id,
      actorEmail: actor.email,
      actorType,
      action: channelCode === 'booking_com' ? 'import.bookingcom' : `import.${channelCode}`,
      entityType: 'channel',
      entityId: channelCode,
      summary: summaryTitle,
      diff: { total: rows.length, imported, duplicates, failed, overbooked },
    });
  }

  return { total: rows.length, imported, duplicates, failed, overbooked, results };
}

void getPool;
