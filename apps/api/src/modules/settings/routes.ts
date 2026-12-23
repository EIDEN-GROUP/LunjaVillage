import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { propertyUpdateSchema, settingsUpdateSchema, type PropertySettingsAdmin } from '@lunja/contracts';
import type { Db } from '../../db/pool.js';
import { getPool, tx } from '../../db/pool.js';
import { env } from '../../env.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { toIso } from '../../lib/time.js';

const patchBodySchema = z.object({
  property: propertyUpdateSchema.optional(),
  settings: settingsUpdateSchema.optional(),
});

const PROPERTY_COLUMNS: Record<string, string> = {
  name: 'name',
  legalName: 'legal_name',
  addressLine: 'address_line',
  city: 'city',
  region: 'region',
  postalCode: 'postal_code',
  phone: 'phone',
  email: 'email',
};

const SETTINGS_COLUMNS: Record<string, string> = {
  checkInTime: 'check_in_time',
  checkOutTime: 'check_out_time',
  vatRatePercent: 'vat_rate_percent',
  touristTaxMinor: 'tourist_tax_minor',
  depositPercent: 'deposit_percent',
  holdTtlMinutes: 'hold_ttl_minutes',
  pendingBookingTtlHours: 'pending_booking_ttl_hours',
  freeCancelHours: 'free_cancel_hours',
  bookingWindowDays: 'booking_window_days',
  minNights: 'min_nights',
  maxNights: 'max_nights',
  maxGuestsPerBooking: 'max_guests_per_booking',
  invoiceSeries: 'invoice_series',
  invoiceFooter: 'invoice_footer',
  termsFr: 'terms_fr',
  termsEn: 'terms_en',
  termsAr: 'terms_ar',
  privacyFr: 'privacy_fr',
  privacyEn: 'privacy_en',
  privacyAr: 'privacy_ar',
  cancellationPolicyFr: 'cancellation_policy_fr',
  cancellationPolicyEn: 'cancellation_policy_en',
  cancellationPolicyAr: 'cancellation_policy_ar',
};

async function loadSettingsAdmin(db: Db, propertyId: string): Promise<PropertySettingsAdmin | null> {
  const res = await db.query(
    `SELECT p.id, p.code, p.name, p.legal_name, p.address_line, p.city, p.region, p.postal_code, p.country,
            p.phone, p.email, p.currency, p.timezone, p.default_locale, p.supported_locales,
            s.check_in_time, s.check_out_time, s.vat_rate_percent, s.tourist_tax_minor, s.deposit_percent,
            s.hold_ttl_minutes, s.pending_booking_ttl_hours, s.free_cancel_hours, s.booking_window_days,
            s.min_nights, s.max_nights, s.max_guests_per_booking, s.invoice_series, s.invoice_footer,
            s.mfa_enforced_roles, s.card_gateway_enabled,
            s.terms_fr, s.terms_en, s.terms_ar,
            s.privacy_fr, s.privacy_en, s.privacy_ar,
            s.cancellation_policy_fr, s.cancellation_policy_en, s.cancellation_policy_ar,
            s.updated_at
       FROM properties p
       JOIN property_settings s ON s.property_id = p.id
      WHERE p.id = $1`,
    [propertyId],
  );
  const r = res.rows[0];
  if (!r) return null;
  return {
    property: {
      id: r.id as string,
      code: r.code as string,
      name: r.name as string,
      legalName: (r.legal_name as string | null) ?? null,
      addressLine: (r.address_line as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      region: (r.region as string | null) ?? null,
      postalCode: (r.postal_code as string | null) ?? null,
      country: r.country as string,
      phone: (r.phone as string | null) ?? null,
      email: (r.email as string | null) ?? null,
      currency: String(r.currency).trim(),
      timezone: r.timezone as string,
      defaultLocale: r.default_locale as string,
      supportedLocales: Array.isArray(r.supported_locales) ? (r.supported_locales as string[]) : [],
    },
    settings: {
      checkInTime: r.check_in_time as string,
      checkOutTime: r.check_out_time as string,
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
      invoiceSeries: r.invoice_series as string,
      invoiceFooter: (r.invoice_footer as string | null) ?? null,
      mfaEnforcedRoles: Array.isArray(r.mfa_enforced_roles) ? (r.mfa_enforced_roles as string[]) : [],
      cardGatewayEnabled: Boolean(r.card_gateway_enabled) && env.paymentsCardEnabled,
      termsFr: (r.terms_fr as string | null) ?? null,
      termsEn: (r.terms_en as string | null) ?? null,
      termsAr: (r.terms_ar as string | null) ?? null,
      privacyFr: (r.privacy_fr as string | null) ?? null,
      privacyEn: (r.privacy_en as string | null) ?? null,
      privacyAr: (r.privacy_ar as string | null) ?? null,
      cancellationPolicyFr: (r.cancellation_policy_fr as string | null) ?? null,
      cancellationPolicyEn: (r.cancellation_policy_en as string | null) ?? null,
      cancellationPolicyAr: (r.cancellation_policy_ar as string | null) ?? null,
      updatedAt: toIso(r.updated_at),
    },
  };
}

function rawBeforeFlat(prop: Record<string, unknown>, settings: Record<string, unknown>): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const key of Object.keys(PROPERTY_COLUMNS)) {
    const col = PROPERTY_COLUMNS[key];
    flat[key] = prop[col] ?? null;
  }
  for (const key of Object.keys(SETTINGS_COLUMNS)) {
    const col = SETTINGS_COLUMNS[key];
    flat[key] = settings[col] ?? null;
  }
  return flat;
}

export async function settingsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/settings/property', { preHandler: [requireAuth, requirePermission('settings:manage')] }, async (request) => {
    const user = sessionOf(request);
    const admin = await loadSettingsAdmin(getPool(), user.property.id);
    if (!admin) throw Errors.notFound('Property');
    return ok(admin);
  });

  app.patch('/settings/property', { preHandler: [requireAuth, requirePermission('settings:manage')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(patchBodySchema, request.body);

    const admin = await tx(async (c) => {
      const paramRes = await c.query(`SELECT id FROM properties WHERE id = $1 FOR UPDATE`, [propertyId]);
      if (!paramRes.rows[0]) throw Errors.notFound('Property');
      const settingsRes = await c.query(`SELECT * FROM property_settings WHERE property_id = $1 FOR UPDATE`, [propertyId]);
      if (!settingsRes.rows[0]) throw Errors.notFound('Property settings');

      const propRow = (await c.query(`SELECT * FROM properties WHERE id = $1`, [propertyId])).rows[0] as Record<string, unknown>;
      const before = rawBeforeFlat(propRow, settingsRes.rows[0] as Record<string, unknown>);
      const changes: Record<string, unknown> = {};

      if (input.property) {
        const sets: string[] = [];
        const vals: unknown[] = [];
        const push = (col: string, value: unknown) => {
          vals.push(value);
          sets.push(`${col} = $${vals.length}`);
        };
        for (const key of Object.keys(PROPERTY_COLUMNS)) {
          const value = (input.property as Record<string, unknown>)[key];
          if (value !== undefined) {
            push(PROPERTY_COLUMNS[key], value);
            changes[key] = value;
          }
        }
        if (sets.length > 0) {
          sets.push('updated_at = now()');
          vals.push(propertyId);
          await c.query(`UPDATE properties SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
        }
      }

      if (input.settings) {
        const sets: string[] = [];
        const vals: unknown[] = [];
        const push = (col: string, value: unknown) => {
          vals.push(value);
          sets.push(`${col} = $${vals.length}`);
        };
        for (const key of Object.keys(SETTINGS_COLUMNS)) {
          const value = (input.settings as Record<string, unknown>)[key];
          if (value !== undefined) {
            push(SETTINGS_COLUMNS[key], value);
            changes[key] = value;
          }
        }
        if (sets.length > 0) {
          sets.push('updated_at = now()');
          vals.push(propertyId);
          await c.query(`UPDATE property_settings SET ${sets.join(', ')} WHERE property_id = $${vals.length}`, vals);
        }
      }

      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'settings.update',
        entityType: 'property_settings',
        entityId: propertyId,
        summary: changes && Object.keys(changes).length > 0 ? `Property settings updated (${Object.keys(changes).join(', ')})` : 'Property settings update requested',
        diff: diffOf(before, changes),
      });

      const updated = await loadSettingsAdmin(c, propertyId);
      if (!updated) throw Errors.notFound('Property');
      return updated;
    });
    return ok(admin);
  });
}
