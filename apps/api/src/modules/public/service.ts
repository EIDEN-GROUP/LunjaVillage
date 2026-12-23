import type {
  CancellationPolicy,
  LocalizedText,
  MealPlan,
  NightPrice,
  PaymentMethod,
  PublicBooking,
  PublicHold,
  PublicProperty,
  PublicRatePlan,
  PublicUnitType,
} from '@lunja/contracts';
import { PAYMENT_METHOD_LABELS } from '@lunja/contracts';
import type { Db } from '../../db/pool.js';
import { loc } from '../../lib/pricing.js';
import { toIso, zonedTimeToUtc } from '../../lib/time.js';

export const PROPERTY_SELECT = `
  SELECT p.id, p.code, p.name, p.legal_name, p.address_line, p.city, p.region, p.postal_code, p.country,
         p.phone, p.email, p.latitude, p.longitude, p.timezone, p.currency, p.default_locale, p.supported_locales,
         s.check_in_time, s.check_out_time, s.vat_rate_percent, s.tourist_tax_minor, s.deposit_percent,
         s.hold_ttl_minutes, s.free_cancel_hours, s.booking_window_days, s.min_nights, s.max_nights,
         s.pending_booking_ttl_hours, s.max_guests_per_booking,
         s.terms_fr, s.terms_en, s.terms_ar, s.privacy_fr, s.privacy_en, s.privacy_ar,
         s.cancellation_policy_fr, s.cancellation_policy_en, s.cancellation_policy_ar, s.invoice_footer
    FROM properties p
    JOIN property_settings s ON s.property_id = p.id
   WHERE p.status = 'active'
   ORDER BY p.created_at
   LIMIT 1
`;

export async function loadPublicPropertyRow(db: Db): Promise<any> {
  const res = await db.query(PROPERTY_SELECT);
  if (!res.rows[0]) throw Object.assign(new Error('No active property configured'), { statusCode: 500 });
  return res.rows[0];
}

export function mapPublicProperty(row: any): PublicProperty {
  const currency = String(row.currency).trim();
  return {
    property: {
      id: row.id,
      code: row.code,
      name: row.name,
      legalName: row.legal_name ?? null,
      addressLine: row.address_line ?? null,
      city: row.city ?? null,
      region: row.region ?? null,
      postalCode: row.postal_code ?? null,
      country: row.country,
      phone: row.phone ?? null,
      email: row.email ?? null,
      latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
      longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
      timezone: row.timezone,
      currency,
      defaultLocale: row.default_locale,
      supportedLocales: Array.isArray(row.supported_locales) ? row.supported_locales : ['fr', 'en', 'ar'],
    },
    settings: {
      checkInTime: row.check_in_time,
      checkOutTime: row.check_out_time,
      vatRatePercent: Number(row.vat_rate_percent),
      touristTaxMinor: Number(row.tourist_tax_minor),
      depositPercent: Number(row.deposit_percent),
      holdTtlMinutes: Number(row.hold_ttl_minutes),
      freeCancelHours: Number(row.free_cancel_hours),
      bookingWindowDays: Number(row.booking_window_days),
      minNights: Number(row.min_nights),
      maxNights: Number(row.max_nights),
      legal: {
        terms: loc(row.terms_fr, row.terms_en, row.terms_ar),
        privacy: loc(row.privacy_fr, row.privacy_en, row.privacy_ar),
        cancellation: loc(row.cancellation_policy_fr, row.cancellation_policy_en, row.cancellation_policy_ar),
      },
      invoiceFooter: row.invoice_footer ?? null,
    },
  };
}

export function mapPublicUnitType(row: any, currency: string): PublicUnitType {
  const parseArr = (v: unknown): string[] => {
    if (Array.isArray(v)) return v.map(String);
    if (typeof v === 'string') {
      try {
        const parsed = JSON.parse(v);
        return Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        return [];
      }
    }
    return [];
  };
  return {
    id: row.id,
    code: row.code,
    slug: row.slug,
    name: loc(row.name_fr, row.name_en, row.name_ar),
    shortDesc: loc(row.short_desc_fr, row.short_desc_en, row.short_desc_ar),
    description: loc(row.description_fr, row.description_en, row.description_ar),
    capacityAdults: Number(row.capacity_adults),
    capacityChildren: Number(row.capacity_children),
    maxOccupancy: Number(row.max_occupancy),
    bedrooms: Number(row.bedrooms),
    beds: row.beds ?? null,
    sizeSqm: row.size_sqm === null || row.size_sqm === undefined ? null : Number(row.size_sqm),
    amenities: parseArr(row.amenities),
    photos: parseArr(row.photos),
    baseRateMinor: Number(row.base_rate_minor),
    currency,
    unitCount: Number(row.unit_count ?? 0),
  };
}

export function mapPublicRatePlan(row: any): PublicRatePlan {
  return {
    id: row.id,
    code: row.code,
    name: loc(row.name_fr, row.name_en, row.name_ar),
    description: loc(row.description_fr, row.description_en, row.description_ar),
    mealPlan: row.meal_plan,
    modifierPercent: Number(row.modifier_percent),
    adjustmentMinor: Number(row.adjustment_minor),
    refundable: Boolean(row.refundable),
    cancellationHours: Number(row.cancellation_hours),
    penaltyPercent: Number(row.penalty_percent),
    minStay: Number(row.min_stay),
  };
}

export interface PublicHoldContext {
  unitType: { id: string; slug: string; name: LocalizedText };
  ratePlan: {
    id: string;
    code: string;
    name: LocalizedText;
    mealPlan: string;
    refundable: boolean;
    cancellationHours: number;
    penaltyPercent: number;
  };
}

export function fallbackCancellationPolicy(args: {
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  checkIn: string;
  checkInTime: string;
  timezone: string;
}): CancellationPolicy {
  let freeCancelBefore: string | null = null;
  if (args.refundable) {
    const checkInInstant = zonedTimeToUtc(args.checkIn, args.checkInTime, args.timezone);
    freeCancelBefore = new Date(checkInInstant.getTime() - args.cancellationHours * 3_600_000).toISOString();
  }
  return {
    refundable: args.refundable,
    cancellationHours: args.cancellationHours,
    penaltyPercent: args.penaltyPercent,
    freeCancelBefore,
  };
}

export function mapPublicHold(row: any, ctx: PublicHoldContext): PublicHold {
  const snap: any = row.price_snapshot ?? {};
  const nightly: NightPrice[] = Array.isArray(snap.nightly)
    ? snap.nightly.map((n: any) => ({ date: n.date, priceMinor: Number(n.priceMinor) }))
    : [];
  const cancellationPolicy: CancellationPolicy =
    snap.cancellationPolicy ?? {
      refundable: ctx.ratePlan.refundable,
      cancellationHours: ctx.ratePlan.cancellationHours,
      penaltyPercent: ctx.ratePlan.penaltyPercent,
      freeCancelBefore: null,
    };
  return {
    token: row.token,
    expiresAt: toIso(row.expires_at),
    checkIn: row.check_in,
    checkOut: row.check_out,
    nights: Number(row.nights),
    adults: Number(row.adults),
    children: Number(row.children),
    rooms: Number(row.rooms),
    unitTypeId: row.unit_type_id,
    ratePlanId: row.rate_plan_id,
    unitType: { id: ctx.unitType.id, slug: ctx.unitType.slug, name: ctx.unitType.name },
    ratePlan: {
      id: ctx.ratePlan.id,
      code: ctx.ratePlan.code,
      name: ctx.ratePlan.name,
      mealPlan: ctx.ratePlan.mealPlan as MealPlan,
      refundable: ctx.ratePlan.refundable,
      cancellationHours: ctx.ratePlan.cancellationHours,
      penaltyPercent: ctx.ratePlan.penaltyPercent,
    },
    currency: String(row.currency).trim(),
    nightly,
    roomTotalMinor: Number(row.room_total_minor),
    discountMinor: Number(row.discount_minor),
    vatMinor: Number(row.vat_minor),
    touristTaxMinor: Number(row.tourist_tax_minor),
    totalMinor: Number(row.total_minor),
    depositMinor: Number(snap.depositMinor ?? 0),
    promo: snap.promo ? { code: snap.promo.code, name: snap.promo.name } : null,
    cancellationPolicy,
    guest: {
      firstName: row.guest_first_name ?? '',
      lastName: row.guest_last_name ?? '',
      email: row.guest_email ?? '',
    },
    createdAt: toIso(row.created_at),
  };
}

const ONLINE_METHOD_LABELS: Record<string, string> = {
  pay_at_property: 'Pay at property',
  bank_transfer: 'Bank transfer',
};

export async function getPublicBookingByHoldToken(db: Db, propertyId: string, holdToken: string): Promise<PublicBooking | null> {
  const res = await db.query(
    `SELECT r.public_token
       FROM inventory_holds h
       JOIN reservations r ON r.id = h.reservation_id
      WHERE h.token = $1 AND h.property_id = $2 AND h.status = 'converted' AND r.public_token IS NOT NULL
      LIMIT 1`,
    [holdToken, propertyId],
  );
  const publicToken = res.rows[0]?.public_token as string | undefined;
  if (!publicToken) return null;
  return getPublicBookingByToken(db, propertyId, publicToken);
}

export async function getPublicBookingByToken(db: Db, propertyId: string, token: string): Promise<PublicBooking | null> {
  const res = await db.query(
    `SELECT r.*,
            g.first_name AS g_first_name, g.last_name AS g_last_name, g.email AS g_email,
            g.phone AS g_phone, g.country AS g_country,
            ut.slug AS ut_slug, ut.name_fr AS ut_name_fr, ut.name_en AS ut_name_en, ut.name_ar AS ut_name_ar,
            rp.code AS rp_code, rp.name_fr AS rp_name_fr, rp.name_en AS rp_name_en, rp.name_ar AS rp_name_ar,
            rp.meal_plan AS rp_meal_plan, rp.refundable AS rp_refundable,
            rp.cancellation_hours AS rp_cancellation_hours, rp.penalty_percent AS rp_penalty_percent,
            pay.method AS latest_payment_method
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN unit_types ut ON ut.id = r.unit_type_id
       JOIN rate_plans rp ON rp.id = r.rate_plan_id
       LEFT JOIN LATERAL (
         SELECT p.method FROM payments p
          WHERE p.reservation_id = r.id AND p.status = 'completed'
          ORDER BY p.received_at DESC, p.created_at DESC LIMIT 1
       ) pay ON true
      WHERE r.public_token = $1 AND r.property_id = $2`,
    [token, propertyId],
  );
  const r = res.rows[0];
  if (!r) return null;

  const prop = await loadPublicPropertyRow(db);
  const timezone = prop.timezone;
  const checkInTime = prop.check_in_time;
  const checkOutTime = prop.check_out_time;
  const snap: any = r.price_snapshot ?? {};
  const nightly: NightPrice[] = Array.isArray(snap.nightly)
    ? snap.nightly.map((n: any) => ({ date: n.date, priceMinor: Number(n.priceMinor) }))
    : [];

  const cancellationPolicy: CancellationPolicy =
    snap.cancellationPolicy ??
    fallbackCancellationPolicy({
      refundable: Boolean(r.rp_refundable),
      cancellationHours: Number(r.rp_cancellation_hours),
      penaltyPercent: Number(r.rp_penalty_percent),
      checkIn: r.check_in,
      checkInTime,
      timezone,
    });

  let canCancel = false;
  let cancelBlockedReason: string | null = null;
  const now = Date.now();
  if (r.status === 'pending') {
    canCancel = true;
  } else if (r.status === 'confirmed') {
    if (!cancellationPolicy.refundable) {
      cancelBlockedReason = 'Non-refundable rate';
    } else if (cancellationPolicy.freeCancelBefore && now <= new Date(cancellationPolicy.freeCancelBefore).getTime()) {
      canCancel = true;
    } else {
      cancelBlockedReason = 'Free cancellation period has passed';
    }
  } else if (r.status === 'checked_in') {
    cancelBlockedReason = 'Stay already started';
  } else if (r.status === 'checked_out') {
    cancelBlockedReason = 'Stay already completed';
  } else if (r.status === 'cancelled') {
    cancelBlockedReason = 'Booking already cancelled';
  } else if (r.status === 'no_show') {
    cancelBlockedReason = 'Booking marked as no-show';
  }

  let paymentMethod: string | null = null;
  let paymentMethodLabel: string | null = null;
  if (r.latest_payment_method) {
    paymentMethod = r.latest_payment_method;
    paymentMethodLabel = PAYMENT_METHOD_LABELS[r.latest_payment_method as PaymentMethod] ?? r.latest_payment_method;
  } else if (snap.paymentMethod) {
    paymentMethod = snap.paymentMethod;
    paymentMethodLabel = ONLINE_METHOD_LABELS[snap.paymentMethod] ?? snap.paymentMethod;
  } else if (r.status === 'pending') {
    paymentMethod = 'bank_transfer';
    paymentMethodLabel = ONLINE_METHOD_LABELS.bank_transfer;
  } else if (r.status !== 'cancelled' && r.status !== 'no_show') {
    paymentMethod = 'pay_at_property';
    paymentMethodLabel = ONLINE_METHOD_LABELS.pay_at_property;
  }

  return {
    reference: r.reference,
    publicToken: r.public_token,
    status: r.status,
    paymentStatus: r.payment_status,
    source: r.source,
    checkIn: r.check_in,
    checkOut: r.check_out,
    nights: Number(r.nights),
    adults: Number(r.adults),
    children: Number(r.children),
    rooms: Number(r.rooms),
    unitType: {
      id: r.unit_type_id,
      slug: r.ut_slug,
      name: loc(r.ut_name_fr, r.ut_name_en, r.ut_name_ar),
    },
    ratePlan: {
      id: r.rate_plan_id,
      code: r.rp_code,
      name: loc(r.rp_name_fr, r.rp_name_en, r.rp_name_ar),
      mealPlan: r.rp_meal_plan,
      refundable: Boolean(r.rp_refundable),
      cancellationHours: Number(r.rp_cancellation_hours),
      penaltyPercent: Number(r.rp_penalty_percent),
    },
    guest: {
      firstName: r.g_first_name,
      lastName: r.g_last_name,
      email: r.g_email ?? '',
      phone: r.g_phone ?? null,
      country: r.g_country ?? null,
    },
    currency: String(r.currency).trim(),
    nightly,
    roomTotalMinor: Number(r.room_total_minor),
    discountMinor: Number(r.discount_minor),
    vatMinor: Number(r.vat_minor),
    touristTaxMinor: Number(r.tourist_tax_minor),
    extrasMinor: Number(r.extras_minor),
    totalMinor: Number(r.total_minor),
    paidMinor: Number(r.paid_minor),
    balanceMinor: Number(r.total_minor) - Number(r.paid_minor),
    promoCode: r.promo_code ?? null,
    paymentMethod,
    paymentMethodLabel,
    specialRequests: r.special_requests ?? null,
    cancellationPolicy,
    canCancel,
    cancelBlockedReason,
    createdAt: toIso(r.created_at),
    hotel: {
      name: prop.name,
      phone: prop.phone ?? null,
      email: prop.email ?? null,
      addressLine: prop.address_line ?? null,
      city: prop.city ?? null,
      checkInTime,
      checkOutTime,
    },
  };
}
