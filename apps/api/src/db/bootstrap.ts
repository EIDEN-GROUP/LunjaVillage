import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations } from './migrate.js';
import { closePool, tx, type Tx } from './pool.js';
import { env } from '../env.js';
import { hashPassword, randomToken } from '../lib/crypto.js';
import { addDays, todayInTz } from '../lib/time.js';
import { writeAudit } from '../lib/audit.js';
import { ROLE_SEED, SEED_RATE_PLANS, SEED_UNIT_TYPES } from './seed-data.js';
import { PROD_CHANNELS, PROD_LEGAL_TEXTS, PROD_LISTINGS } from './bootstrap-data.js';

/**
 * Production bootstrap (pnpm db:bootstrap).
 *
 * Creates ONLY real property configuration:
 *   - roles (static RBAC matrix), the organisation and the property (from env),
 *   - property settings (check-in/out, VAT, tourist tax, deposit, booking window, legal texts),
 *   - the initial administrator account (ADMIN_EMAIL / ADMIN_PASSWORD; a strong password is generated if unset),
 *   - the 2 unit categories (Bungalow, Appartement), 284 physical units, 4 rate plans and the seasonal rate calendar for the booking window,
 *   - the channel registry (direct channels active; OTAs recorded as not connected), Booking.com listing names,
 *   - the default outbound webhook endpoint when N8N_WEBHOOK_URL is configured.
 *
 * It creates NO guests, reservations, payments, invoices, tasks, tickets, notifications, promotions or demo staff
 * accounts. The synthetic demo dataset is a separate, explicit tool (pnpm db:seed:demo) for local development/E2E.
 */

class PgArray {
  constructor(readonly value: string[]) {}
}

function toSqlValue(v: unknown): unknown {
  if (v === undefined || v === null) return null;
  if (v instanceof PgArray) return v.value;
  if (Array.isArray(v)) return JSON.stringify(v);
  if (typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) return JSON.stringify(v);
  return v;
}

async function insertRow(client: Tx, table: string, data: Record<string, unknown>): Promise<Record<string, any>> {
  const keys = Object.keys(data);
  const cols = keys.join(', ');
  const ph = keys.map((_, i) => `$${i + 1}`).join(', ');
  const vals = keys.map((k) => toSqlValue(data[k]));
  const res = await client.query(`INSERT INTO ${table} (${cols}) VALUES (${ph}) RETURNING *`, vals);
  return res.rows[0];
}

const ALL_TABLES = [
  'allocation_transfers', 'allocation_settings', 'channel_allocations', 'allocation_days', 'email_imports', 'worker_heartbeats', 'rate_limit_counters',
  'audit_events', 'notifications', 'notification_reads', 'jobs', 'email_outbox', 'sync_jobs', 'webhook_inbox',
  'webhook_deliveries', 'webhook_endpoints', 'ical_feeds', 'contact_messages',
  'housekeeping_tasks', 'maintenance_tickets', 'invoice_counters', 'invoices', 'payments', 'cash_shifts', 'folio_lines', 'folios',
  'reservation_status_events', 'reservation_items', 'reservations', 'inventory_holds', 'idempotency_keys', 'guests',
  'availability_blocks', 'rate_calendar', 'rate_plans', 'promotions', 'channel_listings', 'channel_accounts', 'channels',
  'units', 'buildings', 'zones', 'unit_types', 'sessions', 'mfa_challenges', 'user_property_roles', 'users', 'roles',
  'property_settings', 'properties', 'organizations',
];

async function truncateAll(client: Tx): Promise<void> {
  await client.query(`TRUNCATE TABLE ${ALL_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  await client.query(`ALTER SEQUENCE reservation_ref_seq RESTART WITH 1`);
}

function envText(key: string, fallback: string): string {
  const v = process.env[key];
  return v !== undefined && v.trim() !== '' ? v.trim() : fallback;
}

export interface BootstrapOptions {
  /** Wipe every table first (destructive). */
  reset?: boolean;
  admin?: { email?: string; password?: string; name?: string; phone?: string };
}

export interface BootstrapSummary {
  organization: string;
  propertyCode: string;
  propertyName: string;
  timezone: string;
  currency: string;
  adminEmail: string;
  generatedPassword: string | null;
  roles: number;
  unitTypes: number;
  units: number;
  zones: number;
  buildings: number;
  ratePlans: number;
  rateCalendarRows: number;
  channels: number;
  listings: number;
  webhookEndpoint: boolean;
}

export async function bootstrapDatabase(opts: BootstrapOptions = {}): Promise<BootstrapSummary> {
  await runMigrations();

  const adminEmailRaw = (opts.admin?.email ?? process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  if (!adminEmailRaw) {
    throw new Error('ADMIN_EMAIL is required (set it in .env or pass it in the environment). Example: ADMIN_EMAIL=admin@lunjavillage.com pnpm db:bootstrap');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmailRaw)) throw new Error(`ADMIN_EMAIL is not a valid email address: ${adminEmailRaw}`);
  let adminPassword = (opts.admin?.password ?? process.env.ADMIN_PASSWORD ?? '').trim();
  let generatedPassword: string | null = null;
  if (!adminPassword) {
    adminPassword = randomToken(12); // 16 URL-safe characters
    generatedPassword = adminPassword;
  }
  if (adminPassword.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters long.');
  const adminName = (opts.admin?.name ?? envText('ADMIN_NAME', 'Property Administrator')).trim();
  const adminPhone = (opts.admin?.phone ?? envText('ADMIN_PHONE', '')).trim() || null;

  const orgName = envText('ORG_NAME', 'EIDEN Group');
  const propertyCode = envText('PROPERTY_CODE', 'LUNJA').toUpperCase().slice(0, 20);
  const propertyName = envText('PROPERTY_NAME', 'Lunja Village');
  const propertyLegalName = envText('PROPERTY_LEGAL_NAME', propertyName);
  const addressLine = envText('PROPERTY_ADDRESS', "Km 30, Route d'Essaouira, BP 117 Poste d'Aourir, N1");
  const city = envText('PROPERTY_CITY', 'Imi Ouaddar');
  const region = envText('PROPERTY_REGION', 'Souss-Massa');
  const postalCode = envText('PROPERTY_POSTAL_CODE', '80750');
  const country = envText('PROPERTY_COUNTRY', 'MA').toUpperCase().slice(0, 2);
  const phone = envText('PROPERTY_PHONE', '05 28 29 67 67');
  const email = envText('PROPERTY_EMAIL', 'reservations@lunjavillage.com');
  const ice = envText('PROPERTY_ICE', '');
  const timezone = env.propertyTimezone;
  const currency = env.defaultCurrency;
  const defaultLocale = env.defaultLocale;
  const today = todayInTz(timezone);
  const passwordHash = await hashPassword(adminPassword);
  const bookingWindowDays = 540;
  const invoiceFooter = `${propertyLegalName}, ${addressLine}, ${city} ${postalCode}${ice ? `, ICE ${ice}` : ''}. TVA 10 %.`;
  const n8nUrl = (process.env.N8N_WEBHOOK_URL ?? '').trim();

  const summary: BootstrapSummary = {
    organization: orgName,
    propertyCode,
    propertyName,
    timezone,
    currency,
    adminEmail: adminEmailRaw,
    generatedPassword,
    roles: 0,
    unitTypes: SEED_UNIT_TYPES.length,
    units: 0,
    zones: 0,
    buildings: 0,
    ratePlans: SEED_RATE_PLANS.length,
    rateCalendarRows: 0,
    channels: PROD_CHANNELS.length,
    listings: 0,
    webhookEndpoint: false,
  };

  await tx(async (c) => {
    const existing = await c.query(`SELECT count(*)::int AS n FROM properties`);
    if (Number(existing.rows[0]?.n ?? 0) > 0) {
      if (!opts.reset) {
        throw new Error('This database is already initialised. Bootstrap is meant for a fresh database: run `pnpm db:reset` (or `db:bootstrap --reset`) to wipe it first.');
      }
      await truncateAll(c);
    }

    // ── Organisation & property ──
    const org = await insertRow(c, 'organizations', { name: orgName, legal_name: orgName });
    const prop = await insertRow(c, 'properties', {
      organization_id: org.id,
      code: propertyCode,
      name: propertyName,
      legal_name: propertyLegalName,
      address_line: addressLine,
      city,
      region,
      postal_code: postalCode,
      country,
      phone,
      email,
      latitude: Number(envText('PROPERTY_LATITUDE', '30.59006')),
      longitude: Number(envText('PROPERTY_LONGITUDE', '-9.75344')),
      timezone,
      currency,
      default_locale: defaultLocale,
      supported_locales: new PgArray(['fr', 'en', 'ar']),
    });
    const propertyId = prop.id as string;

    await insertRow(c, 'property_settings', {
      property_id: propertyId,
      check_in_time: envText('CHECK_IN_TIME', '15:00'),
      check_out_time: envText('CHECK_OUT_TIME', '11:00'),
      vat_rate_percent: Number(envText('VAT_RATE_PERCENT', '10')),
      tourist_tax_minor: Math.round(Number(envText('TOURIST_TAX_MINOR', '2200'))),
      deposit_percent: Number(envText('DEPOSIT_PERCENT', '20')),
      hold_ttl_minutes: Number(envText('HOLD_TTL_MINUTES', '20')),
      pending_booking_ttl_hours: Number(envText('PENDING_BOOKING_TTL_HOURS', '24')),
      free_cancel_hours: Number(envText('FREE_CANCEL_HOURS', '48')),
      booking_window_days: bookingWindowDays,
      min_nights: 1,
      max_nights: 21,
      max_guests_per_booking: 8,
      invoice_series: envText('INVOICE_SERIES', 'FAC'),
      invoice_footer: invoiceFooter,
      terms_fr: PROD_LEGAL_TEXTS.termsFr,
      terms_en: PROD_LEGAL_TEXTS.termsEn,
      terms_ar: PROD_LEGAL_TEXTS.termsAr,
      privacy_fr: PROD_LEGAL_TEXTS.privacyFr,
      privacy_en: PROD_LEGAL_TEXTS.privacyEn,
      privacy_ar: PROD_LEGAL_TEXTS.privacyAr,
      cancellation_policy_fr: PROD_LEGAL_TEXTS.cancelFr,
      cancellation_policy_en: PROD_LEGAL_TEXTS.cancelEn,
      cancellation_policy_ar: PROD_LEGAL_TEXTS.cancelAr,
    });

    // ── Roles + initial administrator ──
    const roleIdByCode = new Map<string, string>();
    for (let i = 0; i < ROLE_SEED.length; i++) {
      const r = ROLE_SEED[i];
      const row = await insertRow(c, 'roles', { code: r.code, name: r.name, description: r.description, sort_order: i + 1 });
      roleIdByCode.set(r.code, row.id as string);
    }
    summary.roles = ROLE_SEED.length;

    const admin = await insertRow(c, 'users', {
      email: adminEmailRaw,
      password_hash: passwordHash,
      full_name: adminName,
      phone: adminPhone,
      status: 'active',
    });
    await insertRow(c, 'user_property_roles', { user_id: admin.id, property_id: propertyId, role_id: roleIdByCode.get('general_manager') });

    // ── Zones, buildings, unit categories, physical units ──
    const zoneIdByCode = new Map<string, string>();
    for (const tSeed of SEED_UNIT_TYPES) {
      await insertRow(c, 'unit_types', {
        id: tSeed.id,
        property_id: propertyId,
        code: tSeed.code,
        slug: tSeed.slug,
        name_fr: tSeed.nameFr,
        name_en: tSeed.nameEn,
        name_ar: tSeed.nameAr,
        short_desc_fr: tSeed.shortFr,
        short_desc_en: tSeed.shortEn,
        short_desc_ar: tSeed.shortAr,
        description_fr: tSeed.descFr,
        description_en: tSeed.descEn,
        description_ar: tSeed.descAr,
        capacity_adults: tSeed.maxOccupancy,
        capacity_children: Math.max(tSeed.maxOccupancy - 2, 0),
        max_occupancy: tSeed.maxOccupancy,
        bedrooms: tSeed.bedrooms,
        beds: tSeed.beds,
        size_sqm: tSeed.sizeSqm,
        amenities: tSeed.amenities,
        photos: tSeed.photos,
        base_rate_minor: tSeed.baseRateMinor,
        extra_adult_minor: 25000,
        allocation_mode: 'pooled',
        sort_order: tSeed.sortOrder,
        active: true,
      });

      let zoneId = zoneIdByCode.get(tSeed.zoneCode);
      if (!zoneId) {
        const zone = await insertRow(c, 'zones', { property_id: propertyId, code: tSeed.zoneCode, name: tSeed.zoneName, kind: tSeed.zoneKind, sort_order: tSeed.sortOrder });
        zoneId = zone.id as string;
        zoneIdByCode.set(tSeed.zoneCode, zoneId);
        summary.zones += 1;
      }

      const perBuilding = Math.ceil(tSeed.unitCount / tSeed.buildingCount);
      const buildingIds: string[] = [];
      for (let b = 0; b < tSeed.buildingCount; b++) {
        const row = await insertRow(c, 'buildings', {
          property_id: propertyId,
          zone_id: zoneId,
          code: `${tSeed.unitPrefix.replace(/-/g, '')}-B${b + 1}`,
          name: `${tSeed.category === 'bungalow' ? 'Chalet block' : 'Residence'} ${b + 1}`,
        });
        buildingIds.push(row.id as string);
        summary.buildings += 1;
      }
      for (let u = 0; u < tSeed.unitCount; u++) {
        const bIdx = Math.min(tSeed.buildingCount - 1, Math.floor(u / perBuilding));
        await insertRow(c, 'units', {
          property_id: propertyId,
          unit_type_id: tSeed.id,
          building_id: buildingIds[bIdx],
          zone_id: zoneId,
          code: `${tSeed.unitPrefix}-${String(u + 1).padStart(3, '0')}`,
          floor: tSeed.category === 'bungalow' ? 'Ground floor' : `Floor ${(u % 2) + 1}`,
          view_name: tSeed.zoneName,
          status: 'active',
          housekeeping_status: 'clean',
        });
        summary.units += 1;
      }
    }

    // ── Rate plans ──
    const planList: { id: string; modifierPercent: number; adjustmentMinor: number }[] = [];
    for (const p of SEED_RATE_PLANS) {
      await insertRow(c, 'rate_plans', {
        id: p.id,
        property_id: propertyId,
        code: p.code,
        name_fr: p.nameFr,
        name_en: p.nameEn,
        name_ar: p.nameAr,
        description_fr: p.descFr,
        description_en: p.descEn,
        description_ar: p.descAr,
        meal_plan: p.mealPlan,
        modifier_percent: p.modifierPercent,
        adjustment_minor: p.adjustmentMinor,
        refundable: p.refundable,
        cancellation_hours: p.cancellationHours,
        penalty_percent: p.penaltyPercent,
        min_stay: p.minStay,
        active: true,
        sort_order: p.sortOrder,
      });
      planList.push({ id: p.id, modifierPercent: p.modifierPercent, adjustmentMinor: p.adjustmentMinor });
    }

    // ── Seasonal rate calendar (baseline pricing policy for the booking window) ──
    const calRows: { unit_type_id: string; rate_plan_id: string; stay_date: string; price_minor: number; closed: boolean }[] = [];
    for (let offset = 0; offset < bookingWindowDays; offset++) {
      const date = addDays(today, offset);
      const month = Number(date.slice(5, 7));
      const day = Number(date.slice(8, 10));
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      let factor = 1;
      if (month >= 6 && month <= 8) factor = 1.25;
      else if (month === 12 || month === 1) factor = month === 12 && day >= 20 ? 1.35 : 1.12;
      else if (month === 4 || month === 5 || month === 9) factor = 1.1;
      if (dow === 5 || dow === 6) factor *= 1.08;
      if (factor === 1) continue;
      for (const tSeed of SEED_UNIT_TYPES) {
        for (const p of planList) {
          const computed = Math.max(0, Math.round(tSeed.baseRateMinor * (1 + p.modifierPercent / 100)) + p.adjustmentMinor);
          const price = Math.round((computed * factor) / 100) * 100;
          calRows.push({ unit_type_id: tSeed.id, rate_plan_id: p.id, stay_date: date, price_minor: price, closed: false });
        }
      }
    }
    for (let i = 0; i < calRows.length; i += 400) {
      const chunk = calRows.slice(i, i + 400);
      const values: string[] = [];
      const params: unknown[] = [];
      chunk.forEach((r, idx) => {
        const b = idx * 5;
        values.push(`($${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6})`);
        params.push(r.unit_type_id, r.rate_plan_id, r.stay_date, r.price_minor, r.closed);
      });
      await c.query(
        `INSERT INTO rate_calendar (property_id, unit_type_id, rate_plan_id, stay_date, price_minor, closed)
         SELECT $1::uuid, v.unit_type_id::uuid, v.rate_plan_id::uuid, v.stay_date::date, v.price_minor::int, v.closed::boolean
         FROM (VALUES ${values.join(', ')}) AS v(unit_type_id, rate_plan_id, stay_date, price_minor, closed)`,
        [propertyId, ...params],
      );
    }
    summary.rateCalendarRows = calRows.length;

    // ── Channels, accounts, listings ──
    const channelByCode = new Map<string, (typeof PROD_CHANNELS)[number]>();
    for (const ch of PROD_CHANNELS) {
      await insertRow(c, 'channels', {
        id: ch.id,
        code: ch.code,
        name: ch.name,
        kind: ch.kind,
        commission_percent: ch.commissionPercent,
        connector_type: ch.connectorType,
        active: true,
        sort_order: ch.sortOrder,
      });
      await insertRow(c, 'channel_accounts', {
        property_id: propertyId,
        channel_id: ch.id,
        status: ch.accountStatus,
        external_hotel_id:
          ch.code === 'booking_com'
            ? envText('BOOKING_COM_HOTEL_ID', 'lunja-village')
            : ch.code === 'expedia'
              ? envText('EXPEDIA_HOTEL_ID', '') || null
              : ch.code === 'accor'
                ? envText('ACCOR_HOTEL_ID', 'C477') || null
                : ch.code === 'yanolja_ezee'
                  ? envText('YANOLJA_EZEE_HOTEL_ID', '46558') || null
                  : null,
        last_error: ch.lastError,
        settings: ch.kind === 'ota' ? { manualImport: true } : {},
      });
      channelByCode.set(ch.code, ch);
    }
    const typeIdByCode = new Map(SEED_UNIT_TYPES.map((t) => [t.code, t.id]));
    for (const l of PROD_LISTINGS) {
      const ch = channelByCode.get(l.channelCode);
      if (!ch) continue;
      await insertRow(c, 'channel_listings', {
        property_id: propertyId,
        channel_id: ch.id,
        unit_type_id: typeIdByCode.get(l.unitTypeCode),
        external_listing_id: l.externalListingId,
        external_room_name: l.externalRoomName,
        external_rate_name: l.externalRateName,
        active: true,
        notes: l.notes,
      });
      summary.listings += 1;
    }

    // ── Default outbound webhook endpoint (only when N8N_WEBHOOK_URL is configured) ──
    if (n8nUrl) {
      await insertRow(c, 'webhook_endpoints', {
        property_id: propertyId,
        name: 'n8n — booking automation',
        url: n8nUrl,
        secret: env.n8nWebhookSecret,
        events: new PgArray(['reservation.created', 'reservation.updated', 'reservation.cancelled', 'reservation.checked_in', 'reservation.checked_out', 'reservation.no_show', 'payment.recorded']),
        description: 'Outbound booking events delivered to the n8n workflow (POST /webhook/lunja-booking). Signed with HMAC-SHA256 and retried by the worker.',
        active: true,
        created_by: admin.id,
      });
      summary.webhookEndpoint = true;
    }

    await writeAudit(c, {
      propertyId,
      actorType: 'system',
      actorEmail: 'system@lunja.local',
      action: 'system.bootstrap',
      entityType: 'property',
      entityId: propertyId,
      summary: `Production bootstrap: ${propertyName}, ${summary.units} units in ${summary.unitTypes} categories, ${summary.ratePlans} rate plans, ${summary.channels} channels, initial administrator ${adminEmailRaw}`,
      diff: { propertyCode, timezone, currency, units: summary.units, rateCalendarRows: summary.rateCalendarRows, webhookEndpoint: summary.webhookEndpoint },
    });
  });

  return summary;
}

async function main(): Promise<void> {
  const reset = process.argv.includes('--reset');
  try {
    const s = await bootstrapDatabase({ reset });
    console.log(`[bootstrap] ${s.propertyName} (${s.propertyCode}) initialised in ${s.timezone} · ${s.units} units in ${s.unitTypes} categories · ${s.ratePlans} rate plans · ${s.rateCalendarRows} rate calendar rows · ${s.channels} channels · ${s.listings} channel listings (Booking.com, Expedia, Airbnb, Agoda, Accor, Yanolja/eZee)`);
    console.log(`[bootstrap] outbound webhook endpoint: ${s.webhookEndpoint ? 'created (N8N_WEBHOOK_URL)' : 'not created (N8N_WEBHOOK_URL empty)'}`);
    console.log(`[bootstrap] administrator: ${s.adminEmail}${s.generatedPassword ? ` · generated password (shown once): ${s.generatedPassword}` : ' · password from ADMIN_PASSWORD'}`);
    console.log('[bootstrap] start the app with `pnpm dev` and sign in at the dashboard (/login). Add staff accounts from Settings → Users.');
  } catch (err) {
    console.error(`[bootstrap] ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main();
}
