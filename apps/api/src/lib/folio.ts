import type { Db } from '../db/pool.js';
import type { Folio, FolioLineKind, Payment, PaymentMethod, PaymentStatus } from '@lunja/contracts';
import { toIso, toIsoOrNull } from './time.js';

export interface FolioPostingLine {
  date: string;
  priceMinor: number;
}

export interface InitialFolioInput {
  propertyId: string;
  reservationId: string;
  checkIn: string;
  checkOut: string;
  nightly: FolioPostingLine[];
  ratePlanLabel: string;
  rooms?: number;
  discountMinor: number;
  promoCode?: string | null;
  vatMinor: number;
  vatRatePercent?: number;
  touristTaxMinor: number;
  adults: number;
  nights: number;
  postedBy?: string | null;
}

/** Create the folio for a reservation if it does not exist yet. Returns the folio id. */
export async function ensureFolio(db: Db, propertyId: string, reservationId: string): Promise<string> {
  const existing = await db.query(`SELECT id FROM folios WHERE reservation_id = $1`, [reservationId]);
  if (existing.rows[0]) return existing.rows[0].id;
  const inserted = await db.query(
    `INSERT INTO folios (property_id, reservation_id) VALUES ($1, $2)
     ON CONFLICT (reservation_id) DO UPDATE SET reservation_id = EXCLUDED.reservation_id
     RETURNING id`,
    [propertyId, reservationId],
  );
  return inserted.rows[0].id;
}

/**
 * Post the initial room / discount / VAT / tourist-tax lines for a reservation folio.
 * Idempotent: does nothing when the folio already has lines.
 */
export async function postInitialFolio(db: Db, input: InitialFolioInput): Promise<void> {
  const folioId = await ensureFolio(db, input.propertyId, input.reservationId);
  const count = await db.query(`SELECT count(*)::int AS n FROM folio_lines WHERE folio_id = $1`, [folioId]);
  if (Number(count.rows[0].n) > 0) return;

  const rooms = input.rooms ?? 1;
  const lines: { kind: FolioLineKind; description: string; quantity: number; unitPriceMinor: number; amountMinor: number; stayDate: string | null }[] = [];

  for (const n of input.nightly) {
    lines.push({
      kind: 'room',
      description: `Night of ${n.date} — ${input.ratePlanLabel}`,
      quantity: 1,
      unitPriceMinor: n.priceMinor,
      amountMinor: n.priceMinor * rooms,
      stayDate: n.date,
    });
  }
  if (input.discountMinor > 0) {
    lines.push({
      kind: 'adjustment',
      description: input.promoCode ? `Promotion ${input.promoCode}` : 'Discount',
      quantity: 1,
      unitPriceMinor: -input.discountMinor,
      amountMinor: -input.discountMinor,
      stayDate: null,
    });
  }
  if (input.vatMinor > 0) {
    lines.push({
      kind: 'vat',
      description: `VAT ${input.vatRatePercent ?? 10}% on accommodation`,
      quantity: 1,
      unitPriceMinor: input.vatMinor,
      amountMinor: input.vatMinor,
      stayDate: null,
    });
  }
  if (input.touristTaxMinor > 0) {
    lines.push({
      kind: 'tourist_tax',
      description: `Tourist tax (${input.adults} adult${input.adults > 1 ? 's' : ''} × ${input.nights} night${input.nights > 1 ? 's' : ''})`,
      quantity: 1,
      unitPriceMinor: input.touristTaxMinor,
      amountMinor: input.touristTaxMinor,
      stayDate: null,
    });
  }

  if (lines.length === 0) return;
  const params: unknown[] = [];
  const tuples: string[] = [];
  for (const line of lines) {
    const b = params.length;
    tuples.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6}, $${b + 7}, $${b + 8}, $${b + 9})`);
    params.push(folioId, input.propertyId, line.kind, line.description, line.quantity, line.unitPriceMinor, line.amountMinor, line.stayDate, input.postedBy ?? null);
  }
  await db.query(
    `INSERT INTO folio_lines (folio_id, property_id, kind, description, quantity, unit_price_minor, amount_minor, stay_date, posted_by)
     VALUES ${tuples.join(', ')}`,
    params,
  );
}

export interface PaymentTotals {
  grossMinor: number;
  refundsMinor: number;
  netMinor: number;
  totalMinor: number;
  balanceMinor: number;
  paymentStatus: PaymentStatus;
}

/** Recompute reservations.paid_minor and payment_status from completed payments. */
export async function recalcReservationPayments(db: Db, reservationId: string): Promise<PaymentTotals> {
  const res = await db.query(
    `SELECT r.total_minor,
            COALESCE(SUM(CASE WHEN p.direction = 'payment' AND p.status = 'completed' THEN p.amount_minor ELSE 0 END), 0)::int AS gross,
            COALESCE(SUM(CASE WHEN p.direction = 'refund' AND p.status = 'completed' THEN p.amount_minor ELSE 0 END), 0)::int AS refunds
       FROM reservations r
       LEFT JOIN payments p ON p.reservation_id = r.id
      WHERE r.id = $1
      GROUP BY r.id, r.total_minor`,
    [reservationId],
  );
  const row = res.rows[0];
  if (!row) throw new Error(`recalcReservationPayments: reservation ${reservationId} not found`);
  const totalMinor = Number(row.total_minor);
  const grossMinor = Number(row.gross);
  const refundsMinor = Number(row.refunds);
  const netMinor = grossMinor - refundsMinor;
  let paymentStatus: PaymentStatus;
  if (netMinor <= 0) paymentStatus = grossMinor > 0 ? 'refunded' : 'unpaid';
  else if (netMinor >= totalMinor) paymentStatus = 'paid';
  else if (refundsMinor > 0) paymentStatus = 'partially_refunded';
  else paymentStatus = 'partial';

  await db.query(`UPDATE reservations SET paid_minor = $2, payment_status = $3, updated_at = now() WHERE id = $1`, [
    reservationId,
    netMinor,
    paymentStatus,
  ]);
  return { grossMinor, refundsMinor, netMinor, totalMinor, balanceMinor: totalMinor - netMinor, paymentStatus };
}

export function mapPaymentRow(r: Record<string, unknown>): Payment {
  return {
    id: r.id as string,
    reservationId: r.reservation_id as string,
    folioId: (r.folio_id as string | null) ?? null,
    reservationReference: (r.reservation_reference as string | null) ?? undefined,
    guestName: (r.guest_name as string | null) ?? undefined,
    direction: r.direction as 'payment' | 'refund',
    method: r.method as PaymentMethod,
    amountMinor: Number(r.amount_minor),
    currency: String(r.currency).trim(),
    status: r.status as Payment['status'],
    reference: (r.reference as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
    receivedAt: toIso(r.received_at),
    recordedBy: (r.recorded_by as string | null) ?? null,
    recordedByName: (r.recorded_by_name as string | null) ?? undefined,
    cashShiftId: (r.cash_shift_id as string | null) ?? null,
    createdAt: toIso(r.created_at),
  };
}

/** Build the complete folio view (lines + payments) for a reservation. Returns null if no folio exists. */
export async function getFolioDetail(db: Db, propertyId: string, reservationId: string): Promise<Folio | null> {
  const folioRes = await db.query(`SELECT id, reservation_id, status, created_at, closed_at FROM folios WHERE reservation_id = $1 AND property_id = $2`, [
    reservationId,
    propertyId,
  ]);
  const folio = folioRes.rows[0];
  if (!folio) return null;

  const linesRes = await db.query(
    `SELECT fl.id, fl.kind, fl.description, fl.quantity, fl.unit_price_minor, fl.amount_minor,
            to_char(fl.stay_date, 'YYYY-MM-DD') AS stay_date, fl.created_at, u.full_name AS posted_by_name
       FROM folio_lines fl LEFT JOIN users u ON u.id = fl.posted_by
      WHERE fl.folio_id = $1 ORDER BY fl.created_at, fl.id`,
    [folio.id],
  );
  const payRes = await db.query(
    `SELECT p.id, p.reservation_id, p.folio_id, p.direction, p.method, p.amount_minor, p.currency, p.status,
            p.reference, p.notes, p.received_at, p.recorded_by, u.full_name AS recorded_by_name, p.cash_shift_id, p.created_at
       FROM payments p LEFT JOIN users u ON u.id = p.recorded_by
      WHERE p.reservation_id = $1 AND p.status = 'completed' ORDER BY p.received_at, p.created_at`,
    [reservationId],
  );

  const lines = linesRes.rows.map((l) => ({
    id: l.id as string,
    kind: l.kind as FolioLineKind,
    description: l.description as string,
    quantity: Number(l.quantity),
    unitPriceMinor: Number(l.unit_price_minor),
    amountMinor: Number(l.amount_minor),
    stayDate: (l.stay_date as string | null) ?? null,
    createdAt: toIso(l.created_at),
    postedBy: (l.posted_by_name as string | null) ?? null,
  }));
  const payments = payRes.rows.map((p) => mapPaymentRow(p));
  const linesTotalMinor = lines.reduce((s, l) => s + l.amountMinor, 0);
  const grossChargesMinor = lines.filter((l) => l.amountMinor > 0).reduce((s, l) => s + l.amountMinor, 0);
  const paidMinor = payments.filter((p) => p.direction === 'payment').reduce((s, p) => s + p.amountMinor, 0);
  const refundedMinor = payments.filter((p) => p.direction === 'refund').reduce((s, p) => s + p.amountMinor, 0);
  const netPaidMinor = paidMinor - refundedMinor;

  return {
    id: folio.id,
    reservationId: folio.reservation_id,
    status: folio.status,
    createdAt: toIso(folio.created_at),
    closedAt: toIsoOrNull(folio.closed_at),
    lines,
    linesTotalMinor,
    grossChargesMinor,
    paidMinor,
    refundedMinor,
    netPaidMinor,
    balanceMinor: linesTotalMinor - netPaidMinor,
  };
}

/** Atomically increment and return the next invoice number for a series/year. */
export async function nextInvoiceNumber(db: Db, propertyId: string, series: string, year: number): Promise<{ number: number; invoiceNumber: string }> {
  const res = await db.query(
    `INSERT INTO invoice_counters (property_id, series, year, last_number) VALUES ($1, $2, $3, 1)
     ON CONFLICT (property_id, series, year) DO UPDATE SET last_number = invoice_counters.last_number + 1
     RETURNING last_number`,
    [propertyId, series, year],
  );
  const num = Number(res.rows[0].last_number);
  return { number: num, invoiceNumber: `${series}-${year}-${String(num).padStart(6, '0')}` };
}
