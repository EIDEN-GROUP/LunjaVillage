import type { PromotionRow, RatePlanAdmin } from '@lunja/contracts';
import { loc } from '../../lib/pricing.js';

export function mapRatePlanAdmin(r: Record<string, any>): RatePlanAdmin {
  return {
    id: r.id,
    code: r.code,
    name: loc(r.name_fr, r.name_en, r.name_ar),
    description: loc(r.description_fr, r.description_en, r.description_ar),
    mealPlan: r.meal_plan,
    modifierPercent: Number(r.modifier_percent),
    adjustmentMinor: Number(r.adjustment_minor),
    refundable: Boolean(r.refundable),
    cancellationHours: Number(r.cancellation_hours),
    penaltyPercent: Number(r.penalty_percent),
    minStay: Number(r.min_stay),
    active: Boolean(r.active),
    sortOrder: Number(r.sort_order),
  };
}

export function mapPromotionRow(r: Record<string, any>): PromotionRow {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description ?? null,
    discountType: r.discount_type,
    discountValue: Number(r.discount_value),
    validFrom: r.valid_from ?? null,
    validTo: r.valid_to ?? null,
    minNights: Number(r.min_nights),
    maxUses: r.max_uses === null || r.max_uses === undefined ? null : Number(r.max_uses),
    usedCount: Number(r.used_count),
    active: Boolean(r.active),
  };
}
