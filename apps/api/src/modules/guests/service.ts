import type { GuestDetail, GuestHistoryRow, GuestSummary } from '@lunja/contracts';
import type { Db } from '../../db/pool.js';
import { maskEmail, maskPhone } from '../../lib/crypto.js';
import { loc } from '../../lib/pricing.js';
import { toIso, toIsoOrNull } from '../../lib/time.js';

export function mapGuestSummary(row: Record<string, any>, canPii: boolean): GuestSummary {
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: canPii ? (row.email ?? null) : null,
    emailMasked: maskEmail(row.email),
    phone: canPii ? (row.phone ?? null) : null,
    phoneMasked: maskPhone(row.phone),
    country: row.country ?? null,
    preferredLanguage: row.preferred_language,
    vip: Boolean(row.vip),
    marketingConsent: Boolean(row.marketing_consent),
    documentType: row.document_type ?? null,
    documentNumberMasked: row.document_number_masked ?? null,
    documentNationality: row.document_nationality ?? null,
    notes: row.notes ?? null,
    createdAt: toIso(row.created_at),
    stays: row.stays !== undefined ? Number(row.stays) : undefined,
    totalSpentMinor: row.total_spent_minor !== undefined ? Number(row.total_spent_minor) : undefined,
    lastStayCheckIn: row.last_stay_check_in ?? null,
  };
}

export async function getGuestDetail(db: Db, propertyId: string, id: string, canPii: boolean): Promise<GuestDetail | null> {
  const res = await db.query(
    `SELECT g.*,
            COALESCE(a.stays, 0)::int AS stays,
            COALESCE(a.total_spent_minor, 0)::int AS total_spent_minor,
            a.last_stay_check_in
       FROM guests g
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE r.status <> 'cancelled')::int AS stays,
                COALESCE(SUM(r.total_minor) FILTER (WHERE r.status = 'checked_out'), 0)::int AS total_spent_minor,
                MAX(r.check_in) FILTER (WHERE r.status <> 'cancelled') AS last_stay_check_in
           FROM reservations r
          WHERE r.guest_id = g.id AND r.property_id = g.property_id
       ) a ON true
      WHERE g.id = $1 AND g.property_id = $2`,
    [id, propertyId],
  );
  const row = res.rows[0];
  if (!row) return null;

  const histRes = await db.query(
    `SELECT r.id, r.reference, r.status, r.payment_status, r.check_in, r.check_out, r.nights,
            r.channel_code, r.total_minor, r.currency,
            ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar
       FROM reservations r
       JOIN unit_types ut ON ut.id = r.unit_type_id
      WHERE r.guest_id = $1 AND r.property_id = $2
      ORDER BY r.check_in DESC, r.created_at DESC, r.id DESC`,
    [id, propertyId],
  );
  const reservations: GuestHistoryRow[] = histRes.rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    status: r.status,
    paymentStatus: r.payment_status,
    checkIn: r.check_in,
    checkOut: r.check_out,
    nights: Number(r.nights),
    unitTypeName: loc(r.ut_name_fr, r.ut_name_en, r.ut_name_ar),
    channelCode: r.channel_code,
    totalMinor: Number(r.total_minor),
    currency: String(r.currency).trim(),
  }));

  return {
    ...mapGuestSummary(row, canPii),
    addressLine: row.address_line ?? null,
    city: row.city ?? null,
    postalCode: row.postal_code ?? null,
    updatedAt: toIso(row.updated_at),
    reservations,
  };
}

export function maskDocumentNumber(value: string): string {
  const clean = value.trim();
  const last4 = clean.slice(-4);
  return `••••${last4}`;
}

export { toIsoOrNull };
