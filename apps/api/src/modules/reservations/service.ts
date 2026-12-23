import type {
  Folio,
  FolioLineKind,
  InvoiceSummary,
  LocalizedText,
  NightPrice,
  PaymentStatus,
  ReservationDetail,
  ReservationGuest,
  ReservationStatus,
  ReservationStatusEvent,
  ReservationSummary,
} from '@lunja/contracts';
import type { Db } from '../../db/pool.js';
import { listAssignableUnits } from '../../lib/availability.js';
import { maskEmail, maskPhone } from '../../lib/crypto.js';
import { ensureFolio, getFolioDetail, mapPaymentRow, type InitialFolioInput } from '../../lib/folio.js';
import { loc } from '../../lib/pricing.js';
import { toIso, toIsoOrNull, todayInTz } from '../../lib/time.js';

export const RESERVATION_FROM = `
  SELECT r.*,
         g.first_name AS g_first_name, g.last_name AS g_last_name, g.email AS g_email,
         g.phone AS g_phone, g.country AS g_country,
         ut.code AS ut_code, ut.slug AS ut_slug,
         ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
         u.code AS u_code,
         rp.code AS rp_code, rp.name_fr AS rp_name_fr, rp.name_en AS rp_name_en, rp.name_ar AS rp_name_ar,
         ch.name AS channel_name,
         cr.full_name AS created_by_name
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN unit_types ut ON ut.id = r.unit_type_id
    LEFT JOIN units u ON u.id = r.unit_id
    JOIN rate_plans rp ON rp.id = r.rate_plan_id
    JOIN channels ch ON ch.id = r.channel_id
    LEFT JOIN users cr ON cr.id = r.created_by
`;

export function mapReservationGuest(row: Record<string, any>, canPii: boolean): ReservationGuest {
  return {
    id: row.guest_id,
    firstName: row.g_first_name,
    lastName: row.g_last_name,
    email: canPii ? (row.g_email ?? null) : null,
    emailMasked: maskEmail(row.g_email),
    phone: canPii ? (row.g_phone ?? null) : null,
    phoneMasked: maskPhone(row.g_phone),
    country: row.g_country ?? null,
  };
}

export function mapReservationSummary(row: Record<string, any>, canPii: boolean): ReservationSummary {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status as ReservationStatus,
    paymentStatus: row.payment_status as PaymentStatus,
    source: row.source,
    channelId: row.channel_id,
    channelCode: row.channel_code,
    channelName: row.channel_name,
    externalRef: row.external_ref ?? null,
    guest: mapReservationGuest(row, canPii),
    unitTypeId: row.unit_type_id,
    unitType: {
      id: row.unit_type_id,
      code: row.ut_code,
      slug: row.ut_slug,
      name: loc(row.ut_name_fr, row.ut_name_en, row.ut_name_ar),
    },
    unit: row.unit_id ? { id: row.unit_id, code: row.u_code } : null,
    ratePlanId: row.rate_plan_id,
    ratePlan: {
      id: row.rate_plan_id,
      code: row.rp_code,
      name: loc(row.rp_name_fr, row.rp_name_en, row.rp_name_ar),
    },
    checkIn: row.check_in,
    checkOut: row.check_out,
    nights: Number(row.nights),
    adults: Number(row.adults),
    children: Number(row.children),
    rooms: Number(row.rooms),
    currency: String(row.currency).trim(),
    totalMinor: Number(row.total_minor),
    paidMinor: Number(row.paid_minor),
    balanceMinor: Number(row.total_minor) - Number(row.paid_minor),
    createdAt: toIso(row.created_at),
    checkedInAt: toIsoOrNull(row.checked_in_at),
    checkedOutAt: toIsoOrNull(row.checked_out_at),
    cancelledAt: toIsoOrNull(row.cancelled_at),
    specialRequests: row.special_requests ?? null,
    internalNotes: row.internal_notes ?? null,
  };
}

export function mapInvoiceSummaryRow(row: Record<string, any>): InvoiceSummary {
  const rawLines = Array.isArray(row.lines) ? row.lines : [];
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    series: row.series,
    number: Number(row.number),
    reservationId: row.reservation_id,
    reservationReference: row.reservation_reference ?? null,
    guestName: row.guest_name ?? null,
    issuedAt: toIso(row.issued_at),
    issuedByName: row.issued_by_name ?? null,
    currency: String(row.currency).trim(),
    subtotalMinor: Number(row.subtotal_minor),
    discountMinor: Number(row.discount_minor),
    vatMinor: Number(row.vat_minor),
    touristTaxMinor: Number(row.tourist_tax_minor),
    totalMinor: Number(row.total_minor),
    paidMinor: Number(row.paid_minor),
    status: row.status,
    customerName: row.customer_name,
    customerAddress: row.customer_address ?? null,
    customerEmail: row.customer_email ?? null,
    customerCountry: row.customer_country ?? null,
    lines: rawLines.map((l: any) => ({
      description: l.description,
      quantity: Number(l.quantity),
      unitPriceMinor: Number(l.unitPriceMinor ?? l.unit_price_minor ?? 0),
      amountMinor: Number(l.amountMinor ?? l.amount_minor ?? 0),
    })),
    legalFooter: row.legal_footer ?? null,
  };
}

export async function getReservationInvoices(db: Db, propertyId: string, reservationId: string): Promise<InvoiceSummary[]> {
  const res = await db.query(
    `SELECT i.*, r.reference AS reservation_reference,
            (g.first_name || ' ' || g.last_name) AS guest_name,
            u.full_name AS issued_by_name
       FROM invoices i
       JOIN reservations r ON r.id = i.reservation_id
       JOIN guests g ON g.id = r.guest_id
       LEFT JOIN users u ON u.id = i.issued_by
      WHERE i.reservation_id = $1 AND i.property_id = $2
      ORDER BY i.issued_at DESC, i.id DESC`,
    [reservationId, propertyId],
  );
  return res.rows.map(mapInvoiceSummaryRow);
}

export async function getReservationDetail(
  db: Db,
  propertyId: string,
  id: string,
  canPii: boolean,
  timezone = 'Africa/Casablanca',
): Promise<ReservationDetail | null> {
  const res = await db.query(`${RESERVATION_FROM} WHERE r.property_id = $1 AND r.id = $2`, [propertyId, id]);
  const row = res.rows[0];
  if (!row) return null;

  // Sequential queries on purpose: `db` is often a transaction client, and node-postgres does not
  // support issuing multiple queries concurrently on a single client.
  const eventsRes = await db.query(
    `SELECT e.id, e.from_status, e.to_status, e.reason, e.actor_type, e.created_at,
            COALESCE(u.full_name,
                     CASE e.actor_type
                       WHEN 'system' THEN 'System'
                       WHEN 'guest' THEN 'Guest'
                       WHEN 'connector' THEN 'Connector'
                       ELSE NULL
                     END) AS actor_name
       FROM reservation_status_events e
       LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.reservation_id = $1
      ORDER BY e.created_at ASC, e.id ASC`,
    [id],
  );
  const paymentsRes = await db.query(
    `SELECT p.*, u.full_name AS recorded_by_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.recorded_by
      WHERE p.reservation_id = $1
      ORDER BY p.received_at ASC, p.created_at ASC`,
    [id],
  );
  const invoices = await getReservationInvoices(db, propertyId, id);
  const folio = await getFolioDetail(db, propertyId, id);
  const availableUnits = await listAssignableUnits(db, {
    propertyId,
    unitTypeId: row.unit_type_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    excludeReservationId: id,
  });

  const statusEvents: ReservationStatusEvent[] = eventsRes.rows.map((e) => ({
    id: Number(e.id),
    fromStatus: e.from_status ?? null,
    toStatus: e.to_status,
    reason: e.reason ?? null,
    actorType: e.actor_type,
    actorName: e.actor_name ?? null,
    createdAt: toIso(e.created_at),
  }));

  const payments = paymentsRes.rows.map((p) => mapPaymentRow(p));
  const snap: any = row.price_snapshot ?? {};
  const nightly: NightPrice[] = Array.isArray(snap.nightly)
    ? snap.nightly.map((n: any) => ({ date: n.date, priceMinor: Number(n.priceMinor) }))
    : [];
  const today = todayInTz(timezone);

  return {
    ...mapReservationSummary(row, canPii),
    guestId: row.guest_id,
    nightly,
    roomTotalMinor: Number(row.room_total_minor),
    discountMinor: Number(row.discount_minor),
    vatMinor: Number(row.vat_minor),
    touristTaxMinor: Number(row.tourist_tax_minor),
    extrasMinor: Number(row.extras_minor),
    commissionMinor: Number(row.commission_minor),
    promoCode: row.promo_code ?? null,
    priceSnapshot: row.price_snapshot,
    publicToken: row.public_token ?? null,
    termsAcceptedAt: toIsoOrNull(row.terms_accepted_at),
    declarationStatus: row.declaration_status,
    createdBy: row.created_by ? { id: row.created_by, fullName: row.created_by_name ?? 'System' } : null,
    statusEvents,
    folio: folio as Folio | null,
    payments,
    invoices,
    availableUnits,
    canCheckIn: row.status === 'confirmed' && row.check_in <= today,
    canCheckOut: row.status === 'checked_in',
    canCancel: ['pending', 'confirmed', 'checked_in'].includes(row.status),
    holdId: row.hold_id ?? null,
  };
}

/**
 * Re-post the auto-generated room / discount / VAT / tourist-tax folio lines after a
 * reservation pricing change. `postInitialFolio` in lib/folio.ts deliberately skips posting
 * when any folio line already exists, so we insert the refreshed lines unconditionally here
 * after the caller deleted the previous auto lines (manual extra/POS lines are preserved).
 */
export async function repostFolioLines(db: Db, input: InitialFolioInput): Promise<void> {
  const folioId = await ensureFolio(db, input.propertyId, input.reservationId);
  const rooms = input.rooms ?? 1;
  const lines: {
    kind: FolioLineKind;
    description: string;
    quantity: number;
    unitPriceMinor: number;
    amountMinor: number;
    stayDate: string | null;
  }[] = [];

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
    params.push(
      folioId,
      input.propertyId,
      line.kind,
      line.description,
      line.quantity,
      line.unitPriceMinor,
      line.amountMinor,
      line.stayDate,
      input.postedBy ?? null,
    );
  }
  await db.query(
    `INSERT INTO folio_lines (folio_id, property_id, kind, description, quantity, unit_price_minor, amount_minor, stay_date, posted_by)
     VALUES ${tuples.join(', ')}`,
    params,
  );
}

export function mapLocalizedType(row: Record<string, any>, prefix = 'ut'): LocalizedText {
  return loc(row[`${prefix}_name_fr`], row[`${prefix}_name_en`], row[`${prefix}_name_ar`]);
}

export { toIsoOrNull };
