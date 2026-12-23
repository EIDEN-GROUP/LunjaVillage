import type { Db } from '../db/pool.js';
import { AppError, Errors } from './errors.js';
import { addDays, daysBetween, eachDate, todayInTz, zonedTimeToUtc } from './time.js';

export interface Localized {
  fr: string;
  en: string;
  ar: string;
}

export function loc(fr: string | null | undefined, en: string | null | undefined, ar: string | null | undefined): Localized {
  return { fr: fr ?? '', en: en ?? '', ar: ar ?? fr ?? en ?? '' };
}

export interface PropertySettings {
  propertyId: string;
  currency: string;
  timezone: string;
  defaultLocale: string;
  checkInTime: string;
  checkOutTime: string;
  vatRatePercent: number;
  touristTaxMinor: number;
  depositPercent: number;
  holdTtlMinutes: number;
  pendingBookingTtlHours: number;
  freeCancelHours: number;
  bookingWindowDays: number;
  minNights: number;
  maxNights: number;
  maxGuestsPerBooking: number;
}

export async function getPropertySettings(db: Db, propertyId: string): Promise<PropertySettings> {
  const res = await db.query(
    `SELECT p.id, p.currency, p.timezone, p.default_locale,
            s.check_in_time, s.check_out_time, s.vat_rate_percent, s.tourist_tax_minor,
            s.deposit_percent, s.hold_ttl_minutes, s.pending_booking_ttl_hours, s.free_cancel_hours,
            s.booking_window_days, s.min_nights, s.max_nights, s.max_guests_per_booking
       FROM properties p JOIN property_settings s ON s.property_id = p.id
      WHERE p.id = $1`,
    [propertyId],
  );
  const r = res.rows[0];
  if (!r) throw Errors.notFound('Property');
  return {
    propertyId: r.id,
    currency: String(r.currency).trim(),
    timezone: r.timezone,
    defaultLocale: r.default_locale,
    checkInTime: r.check_in_time,
    checkOutTime: r.check_out_time,
    vatRatePercent: Number(r.vat_rate_percent),
    touristTaxMinor: Number(r.tourist_tax_minor),
    depositPercent: Number(r.deposit_percent),
    holdTtlMinutes: Number(r.hold_ttl_minutes),
    pendingBookingTtlHours: Number(r.pending_booking_ttl_hours),
    freeCancelHours: Number(r.free_cancel_hours),
    bookingWindowDays: Number(r.booking_window_days),
    minNights: Number(r.min_nights),
    maxNights: Number(r.max_nights),
    maxGuestsPerBooking: Number(r.max_guests_per_booking),
  };
}

export interface PricingUnitType {
  id: string;
  code: string;
  slug: string;
  name: Localized;
  baseRateMinor: number;
  extraAdultMinor: number;
  maxOccupancy: number;
  active: boolean;
}

export interface PricingRatePlan {
  id: string;
  code: string;
  name: Localized;
  mealPlan: string;
  modifierPercent: number;
  adjustmentMinor: number;
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  minStay: number;
  active: boolean;
}

export interface PricingInput {
  propertyId: string;
  unitTypeId: string;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children?: number;
  rooms?: number;
  promoCode?: string | null;
  /** Enforce that arrival is not in the past and within the booking window (public booking). */
  enforceWindow?: boolean;
}

export interface PricedNight {
  date: string;
  /** Per-room price for the plan including any extra-adult supplement. */
  priceMinor: number;
  basePriceMinor: number;
  source: 'calendar' | 'plan';
}

export interface CancellationPolicy {
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  freeCancelBefore: string | null;
}

export interface PromoApplied {
  code: string;
  name: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
}

export interface PriceSnapshot {
  version: 1;
  computedAt: string;
  unitTypeId: string;
  unitTypeCode: string;
  ratePlanId: string;
  ratePlanCode: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  currency: string;
  nightly: PricedNight[];
  roomTotalMinor: number;
  discountMinor: number;
  promo: PromoApplied | null;
  vatRatePercent: number;
  vatMinor: number;
  touristTaxPerAdultNightMinor: number;
  touristTaxMinor: number;
  totalMinor: number;
  depositPercent: number;
  depositMinor: number;
  cancellationPolicy: CancellationPolicy;
}

export interface PriceBreakdown {
  propertyId: string;
  unitTypeId: string;
  ratePlanId: string;
  unitType: { id: string; code: string; slug: string; name: Localized; baseRateMinor: number; extraAdultMinor: number; maxOccupancy: number };
  ratePlan: {
    id: string;
    code: string;
    name: Localized;
    mealPlan: string;
    refundable: boolean;
    cancellationHours: number;
    penaltyPercent: number;
    minStay: number;
  };
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  children: number;
  rooms: number;
  currency: string;
  nightly: PricedNight[];
  roomTotalMinor: number;
  discountMinor: number;
  vatMinor: number;
  touristTaxMinor: number;
  totalMinor: number;
  depositMinor: number;
  promo: PromoApplied | null;
  cancellationPolicy: CancellationPolicy;
  priceSnapshot: PriceSnapshot;
}

export async function loadPricingUnitType(db: Db, propertyId: string, unitTypeId: string): Promise<PricingUnitType> {
  const res = await db.query(
    `SELECT id, code, slug, name_fr, name_en, name_ar, base_rate_minor, extra_adult_minor, max_occupancy, active
       FROM unit_types WHERE id = $1 AND property_id = $2`,
    [unitTypeId, propertyId],
  );
  const r = res.rows[0];
  if (!r) throw Errors.notFound('Accommodation type');
  return {
    id: r.id,
    code: r.code,
    slug: r.slug,
    name: loc(r.name_fr, r.name_en, r.name_ar),
    baseRateMinor: Number(r.base_rate_minor),
    extraAdultMinor: Number(r.extra_adult_minor),
    maxOccupancy: Number(r.max_occupancy),
    active: Boolean(r.active),
  };
}

export async function loadPricingRatePlan(db: Db, propertyId: string, ratePlanId: string): Promise<PricingRatePlan> {
  const res = await db.query(
    `SELECT id, code, name_fr, name_en, name_ar, meal_plan, modifier_percent, adjustment_minor,
            refundable, cancellation_hours, penalty_percent, min_stay, active
       FROM rate_plans WHERE id = $1 AND property_id = $2`,
    [ratePlanId, propertyId],
  );
  const r = res.rows[0];
  if (!r) throw Errors.notFound('Rate plan');
  return {
    id: r.id,
    code: r.code,
    name: loc(r.name_fr, r.name_en, r.name_ar),
    mealPlan: r.meal_plan,
    modifierPercent: Number(r.modifier_percent),
    adjustmentMinor: Number(r.adjustment_minor),
    refundable: Boolean(r.refundable),
    cancellationHours: Number(r.cancellation_hours),
    penaltyPercent: Number(r.penalty_percent),
    minStay: Number(r.min_stay),
    active: Boolean(r.active),
  };
}

/** Base plan price per room-night before calendar overrides and supplements. */
export function computedPlanNightly(unitType: { baseRateMinor: number }, plan: { modifierPercent: number; adjustmentMinor: number }): number {
  return Math.max(0, Math.round(unitType.baseRateMinor * (1 + plan.modifierPercent / 100)) + plan.adjustmentMinor);
}

/**
 * Server-authoritative pricing for one unit type + rate plan + stay range.
 * Throws AppError with code RESTRICTION_FAILED / PROMO_INVALID / OCCUPANCY_EXCEEDED / VALIDATION_ERROR.
 */
export async function computePricing(db: Db, input: PricingInput, settingsArg?: PropertySettings): Promise<PriceBreakdown> {
  const rooms = input.rooms ?? 1;
  const children = input.children ?? 0;
  const { checkIn, checkOut, adults, unitTypeId, ratePlanId, propertyId } = input;

  if (checkOut <= checkIn) throw Errors.validation([{ path: 'checkOut', message: 'Check-out must be after check-in' }]);
  const nights = daysBetween(checkIn, checkOut);
  if (nights < 1) throw Errors.validation([{ path: 'checkOut', message: 'Stay must be at least one night' }]);
  if (nights > 60) throw Errors.validation([{ path: 'checkOut', message: 'Stay cannot exceed 60 nights' }]);
  if (adults < 1) throw Errors.validation([{ path: 'adults', message: 'At least one adult is required' }]);

  const settings = settingsArg ?? (await getPropertySettings(db, propertyId));
  const unitType = await loadPricingUnitType(db, propertyId, unitTypeId);
  const plan = await loadPricingRatePlan(db, propertyId, ratePlanId);
  if (!unitType.active) throw new AppError('NOT_SELLABLE', 'This accommodation type is not currently bookable');
  if (!plan.active) throw new AppError('NOT_SELLABLE', 'This rate plan is not currently bookable');

  const totalGuests = adults + children;
  if (totalGuests > rooms * unitType.maxOccupancy) {
    throw new AppError('OCCUPANCY_EXCEEDED', `This accommodation welcomes up to ${unitType.maxOccupancy} guests per unit`, 422, {
      maxOccupancy: unitType.maxOccupancy,
    });
  }
  if (totalGuests > settings.maxGuestsPerBooking) {
    throw new AppError('OCCUPANCY_EXCEEDED', `A single booking can include at most ${settings.maxGuestsPerBooking} guests`, 422, {
      maxGuestsPerBooking: settings.maxGuestsPerBooking,
    });
  }

  if (input.enforceWindow) {
    const today = todayInTz(settings.timezone);
    if (checkIn < today) {
      throw Errors.restriction('in_past', 'The check-in date has already passed', { date: checkIn });
    }
    if (daysBetween(today, checkIn) > settings.bookingWindowDays) {
      throw Errors.restriction('beyond_window', `Bookings open ${settings.bookingWindowDays} days before arrival`, {
        maxDate: addDays(today, settings.bookingWindowDays),
      });
    }
  }

  if (nights < settings.minNights) {
    throw Errors.restriction('min_stay', `The minimum stay is ${settings.minNights} night(s)`, { minStay: settings.minNights });
  }
  if (nights > settings.maxNights) {
    throw Errors.restriction('max_stay', `The maximum stay is ${settings.maxNights} nights`, { maxStay: settings.maxNights });
  }
  if (nights < plan.minStay) {
    throw Errors.restriction('min_stay', `${plan.name.en || plan.name.fr} requires a minimum stay of ${plan.minStay} nights`, {
      minStay: plan.minStay,
    });
  }

  const calRes = await db.query(
    `SELECT to_char(stay_date, 'YYYY-MM-DD') AS stay_date, price_minor, closed, min_stay, max_stay,
            closed_to_arrival, closed_to_departure
       FROM rate_calendar
      WHERE unit_type_id = $1 AND rate_plan_id = $2 AND stay_date >= $3::date AND stay_date < $4::date`,
    [unitTypeId, ratePlanId, checkIn, checkOut],
  );
  const cal = new Map<string, (typeof calRes.rows)[number]>();
  for (const r of calRes.rows) cal.set(r.stay_date, r);

  const baseComputed = computedPlanNightly(unitType, plan);
  const adultsPerRoom = Math.ceil(adults / rooms);
  const extraAdultsPerRoom = Math.max(0, adultsPerRoom - 2);
  const supplementPerRoomNight = extraAdultsPerRoom * unitType.extraAdultMinor;

  const dates = eachDate(checkIn, checkOut);
  const nightly: PricedNight[] = [];
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const row = cal.get(date);
    if (row) {
      if (row.closed) throw Errors.restriction('closed', `The night of ${date} is closed for sale`, { date });
      const rowMin = row.min_stay ? Number(row.min_stay) : 1;
      const effectiveMin = Math.max(plan.minStay, rowMin);
      if (nights < effectiveMin) {
        throw Errors.restriction('min_stay', `A minimum stay of ${effectiveMin} nights applies on ${date}`, { date, minStay: effectiveMin });
      }
      if (row.max_stay && nights > Number(row.max_stay)) {
        throw Errors.restriction('max_stay', `A maximum stay of ${row.max_stay} nights applies on ${date}`, { date, maxStay: Number(row.max_stay) });
      }
      if (i === 0 && row.closed_to_arrival) {
        throw Errors.restriction('closed_to_arrival', `Arrival on ${date} is not available for this rate`, { date });
      }
      if (i === dates.length - 1 && row.closed_to_departure) {
        throw Errors.restriction('closed_to_departure', `Departure on ${date} is not available for this rate`, { date });
      }
    }
    const basePrice = row ? Number(row.price_minor) : baseComputed;
    nightly.push({ date, priceMinor: basePrice + supplementPerRoomNight, basePriceMinor: basePrice, source: row ? 'calendar' : 'plan' });
  }

  const roomTotalMinor = nightly.reduce((sum, n) => sum + n.priceMinor, 0) * rooms;

  // Promotion
  let promo: PromoApplied | null = null;
  let discountMinor = 0;
  const promoCode = input.promoCode?.trim();
  if (promoCode) {
    const pRes = await db.query(
      `SELECT code, name, discount_type, discount_value, valid_from, valid_to, min_nights, max_uses, used_count, active
         FROM promotions WHERE property_id = $1 AND code = $2`,
      [propertyId, promoCode],
    );
    const p = pRes.rows[0];
    const lastNight = dates[dates.length - 1];
    if (
      !p ||
      !p.active ||
      (p.valid_from && checkIn < p.valid_from) ||
      (p.valid_to && lastNight > p.valid_to) ||
      nights < Number(p.min_nights) ||
      (p.max_uses !== null && Number(p.used_count) >= Number(p.max_uses))
    ) {
      throw Errors.promoInvalid();
    }
    promo = { code: p.code, name: p.name, discountType: p.discount_type, discountValue: Number(p.discount_value) };
    discountMinor =
      p.discount_type === 'percent'
        ? Math.round((roomTotalMinor * Number(p.discount_value)) / 100)
        : Math.min(Number(p.discount_value), roomTotalMinor);
    // Clamp to the room total
    discountMinor = Math.min(discountMinor, roomTotalMinor);
  }

  const taxable = roomTotalMinor - discountMinor;
  const vatMinor = Math.round((taxable * settings.vatRatePercent) / 100);
  const touristTaxMinor = adults * nights * settings.touristTaxMinor * rooms;
  const totalMinor = taxable + vatMinor + touristTaxMinor;
  const depositMinor = Math.round((totalMinor * settings.depositPercent) / 100);

  const checkoutInstant = zonedTimeToUtc(checkIn, settings.checkInTime, settings.timezone);
  const cancellationPolicy: CancellationPolicy = {
    refundable: plan.refundable,
    cancellationHours: plan.cancellationHours,
    penaltyPercent: plan.penaltyPercent,
    freeCancelBefore: plan.refundable ? new Date(checkoutInstant.getTime() - plan.cancellationHours * 3_600_000).toISOString() : null,
  };

  const priceSnapshot: PriceSnapshot = {
    version: 1,
    computedAt: new Date().toISOString(),
    unitTypeId,
    unitTypeCode: unitType.code,
    ratePlanId,
    ratePlanCode: plan.code,
    checkIn,
    checkOut,
    nights,
    adults,
    children,
    rooms,
    currency: settings.currency,
    nightly,
    roomTotalMinor,
    discountMinor,
    promo,
    vatRatePercent: settings.vatRatePercent,
    vatMinor,
    touristTaxPerAdultNightMinor: settings.touristTaxMinor,
    touristTaxMinor,
    totalMinor,
    depositPercent: settings.depositPercent,
    depositMinor,
    cancellationPolicy,
  };

  return {
    propertyId,
    unitTypeId,
    ratePlanId,
    unitType: {
      id: unitType.id,
      code: unitType.code,
      slug: unitType.slug,
      name: unitType.name,
      baseRateMinor: unitType.baseRateMinor,
      extraAdultMinor: unitType.extraAdultMinor,
      maxOccupancy: unitType.maxOccupancy,
    },
    ratePlan: {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      mealPlan: plan.mealPlan,
      refundable: plan.refundable,
      cancellationHours: plan.cancellationHours,
      penaltyPercent: plan.penaltyPercent,
      minStay: plan.minStay,
    },
    checkIn,
    checkOut,
    nights,
    adults,
    children,
    rooms,
    currency: settings.currency,
    nightly,
    roomTotalMinor,
    discountMinor,
    vatMinor,
    touristTaxMinor,
    totalMinor,
    depositMinor,
    promo,
    cancellationPolicy,
    priceSnapshot,
  };
}
