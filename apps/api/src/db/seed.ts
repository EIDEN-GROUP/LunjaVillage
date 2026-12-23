import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runMigrations } from './migrate.js';
import { closePool, getPool, query, tx, type Tx } from './pool.js';
import { env } from '../env.js';
import { hashPassword, randomHex, randomToken } from '../lib/crypto.js';
import { addDays, daysBetween, eachDate, todayInTz, zonedTimeToUtc } from '../lib/time.js';
import { getPropertySettings, type PropertySettings } from '../lib/pricing.js';
import { findAssignableUnit, getTypeAvailability } from '../lib/availability.js';
import { nextInvoiceNumber, postInitialFolio, recalcReservationPayments } from '../lib/folio.js';
import { writeAudit } from '../lib/audit.js';
import { enqueueJob } from '../lib/notify.js';
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  GUEST_COUNTRIES,
  GUEST_FIRST_NAMES,
  GUEST_LAST_NAMES,
  LEGAL_TEXTS,
  ROLE_SEED,
  SEED_CHANNELS,
  SEED_LISTINGS,
  SEED_PROMOTIONS,
  SEED_RATE_PLANS,
  SEED_UNIT_TYPES,
  type SeedUnitType,
} from './seed-data.js';

const TZ = 'Africa/Casablanca';

const ID = {
  org: '00000000-0000-4000-8000-000000000001',
  property: '00000000-0000-4000-8000-000000000010',
  zone: (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  building: (n: number) => `41000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  role: (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  user: (n: number) => `60000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  unit: (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  guest: (n: number) => `80000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  promo: (n: number) => `90000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
};

// ───────────────────────── helpers ─────────────────────────

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(rng: () => number, items: T[], weights: number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

/** Wrapper to pass a native PostgreSQL text[] array (plain JS arrays are sent as JSON for jsonb columns). */
class PgArray {
  constructor(readonly value: string[]) {}
}

function toSqlValue(v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null) return null;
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

async function truncateAll(client: Tx): Promise<void> {
  const tables = [
    'allocation_transfers', 'allocation_settings', 'channel_allocations', 'allocation_days', 'email_imports', 'worker_heartbeats', 'rate_limit_counters',
    'audit_events', 'notifications', 'notification_reads', 'jobs', 'email_outbox', 'sync_jobs', 'webhook_inbox', 'webhook_deliveries', 'webhook_endpoints', 'ical_feeds', 'contact_messages',
    'housekeeping_tasks', 'maintenance_tickets', 'invoice_counters', 'invoices', 'payments', 'cash_shifts', 'folio_lines', 'folios',
    'reservation_status_events', 'reservation_items', 'reservations', 'inventory_holds', 'idempotency_keys', 'guests',
    'availability_blocks', 'rate_calendar', 'rate_plans', 'promotions', 'channel_listings', 'channel_accounts', 'channels',
    'units', 'buildings', 'zones', 'unit_types', 'sessions', 'mfa_challenges', 'user_property_roles', 'users', 'roles',
    'property_settings', 'properties', 'organizations',
  ];
  await client.query(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
  await client.query(`ALTER SEQUENCE reservation_ref_seq RESTART WITH 1`);
}

// ───────────────────────── seed pricing (mirrors lib/pricing.ts using an in-memory calendar) ─────────────────────────

interface SeedPlan {
  id: string;
  code: string;
  nameEn: string;
  nameFr: string;
  modifierPercent: number;
  adjustmentMinor: number;
  refundable: boolean;
  cancellationHours: number;
  penaltyPercent: number;
  mealPlan: string;
}

interface SeedPromo {
  code: string;
  name: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minNights: number;
  validFrom: string | null;
  validTo: string | null;
}

interface SeedTypeInfo {
  seed: SeedUnitType;
  activeUnits: number;
  popWeight: number;
}

function priceStay(
  settings: PropertySettings,
  calMap: Map<string, number>,
  type: SeedUnitType,
  plan: SeedPlan,
  promoList: SeedPromo[],
  input: { checkIn: string; checkOut: string; adults: number; children: number; promoCode: string | null },
) {
  const nights = daysBetween(input.checkIn, input.checkOut);
  const dates = eachDate(input.checkIn, input.checkOut);
  const baseComputed = Math.max(0, Math.round(type.baseRateMinor * (1 + plan.modifierPercent / 100)) + plan.adjustmentMinor);
  const nightly = dates.map((date) => {
    const override = calMap.get(`${type.id}|${plan.id}|${date}`);
    const base = override ?? baseComputed;
    return { date, priceMinor: base, basePriceMinor: base, source: override !== undefined ? ('calendar' as const) : ('plan' as const) };
  });
  const roomTotalMinor = nightly.reduce((s, n) => s + n.priceMinor, 0);
  let discountMinor = 0;
  let promo: { code: string; name: string; discountType: 'percent' | 'fixed'; discountValue: number } | null = null;
  if (input.promoCode) {
    const p = promoList.find((x) => x.code === input.promoCode);
    const lastNight = dates[dates.length - 1];
    if (p && nights >= p.minNights && (!p.validFrom || input.checkIn >= p.validFrom) && (!p.validTo || lastNight <= p.validTo)) {
      discountMinor = p.discountType === 'percent' ? Math.round((roomTotalMinor * p.discountValue) / 100) : Math.min(p.discountValue, roomTotalMinor);
      promo = { code: p.code, name: p.name, discountType: p.discountType, discountValue: p.discountValue };
    }
  }
  const vatMinor = Math.round(((roomTotalMinor - discountMinor) * settings.vatRatePercent) / 100);
  const touristTaxMinor = input.adults * nights * settings.touristTaxMinor;
  const totalMinor = roomTotalMinor - discountMinor + vatMinor + touristTaxMinor;
  const depositMinor = Math.round((totalMinor * settings.depositPercent) / 100);
  const checkInInstant = zonedTimeToUtc(input.checkIn, settings.checkInTime, settings.timezone);
  const cancellationPolicy = {
    refundable: plan.refundable,
    cancellationHours: plan.cancellationHours,
    penaltyPercent: plan.penaltyPercent,
    freeCancelBefore: plan.refundable ? new Date(checkInInstant.getTime() - plan.cancellationHours * 3_600_000).toISOString() : null,
  };
  return {
    nights,
    nightly,
    roomTotalMinor,
    discountMinor,
    vatMinor,
    touristTaxMinor,
    totalMinor,
    depositMinor,
    promo,
    cancellationPolicy,
    priceSnapshot: {
      version: 1 as const,
      computedAt: new Date().toISOString(),
      unitTypeId: type.id,
      unitTypeCode: type.code,
      ratePlanId: plan.id,
      ratePlanCode: plan.code,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      nights,
      adults: input.adults,
      children: input.children,
      rooms: 1,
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
    },
  };
}

// ───────────────────────── main seed ─────────────────────────

export interface SeedSummary {
  users: number;
  units: number;
  unitTypes: number;
  rateCalendarDays: number;
  reservations: number;
  payments: number;
  invoices: number;
  tasks: number;
  tickets: number;
}

export async function seedDatabase(): Promise<SeedSummary> {
  if (env.isProduction && process.env.FORCE_SEED !== '1') {
    throw new Error('Refusing to seed a production database (set FORCE_SEED=1 to override).');
  }
  await runMigrations();

  const rng = makeRng(20261222);
  const today = todayInTz(TZ);
  const now = new Date();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const summary: SeedSummary = { users: 0, units: 0, unitTypes: 5, rateCalendarDays: 0, reservations: 0, payments: 0, invoices: 0, tasks: 0, tickets: 0 };

  await tx(async (c) => {
    await truncateAll(c);

    // ── Organisation, property, settings ──
    await insertRow(c, 'organizations', { id: ID.org, name: 'EIDEN Group (demo)', legal_name: 'EIDEN Group — demonstration tenant' });
    await insertRow(c, 'properties', {
      id: ID.property,
      organization_id: ID.org,
      code: 'LUNJA',
      name: 'Lunja Village',
      legal_name: 'Lunja Village — Imi Ouaddar (demonstration)',
      address_line: "Km 30, Route d'Essaouira, BP 117 Poste d'Aourir, N1",
      city: 'Imi Ouaddar',
      region: 'Souss-Massa',
      postal_code: '80750',
      country: 'MA',
      phone: '05 28 29 67 67',
      email: 'reservations@lunjavillage.com',
      latitude: 30.59006,
      longitude: -9.75344,
      timezone: TZ,
      currency: 'MAD',
      default_locale: 'fr',
      supported_locales: new PgArray(['fr', 'en', 'ar']),
    });
    await insertRow(c, 'property_settings', {
      property_id: ID.property,
      check_in_time: '15:00',
      check_out_time: '11:00',
      vat_rate_percent: 10,
      tourist_tax_minor: 2200,
      deposit_percent: 20,
      hold_ttl_minutes: 20,
      pending_booking_ttl_hours: 24,
      free_cancel_hours: 48,
      booking_window_days: 540,
      min_nights: 1,
      max_nights: 21,
      max_guests_per_booking: 8,
      invoice_series: 'FAC',
      invoice_footer: 'Lunja Village — Km 30, Route d’Essaouira, Imi Ouaddar 80750 — ICE 000000000000000 (démonstration) — TVA 10 % — Données synthétiques.',
      terms_fr: LEGAL_TEXTS.termsFr,
      terms_en: LEGAL_TEXTS.termsEn,
      terms_ar: LEGAL_TEXTS.termsAr,
      privacy_fr: LEGAL_TEXTS.privacyFr,
      privacy_en: LEGAL_TEXTS.privacyEn,
      privacy_ar: LEGAL_TEXTS.privacyAr,
      cancellation_policy_fr: LEGAL_TEXTS.cancelFr,
      cancellation_policy_en: LEGAL_TEXTS.cancelEn,
      cancellation_policy_ar: LEGAL_TEXTS.cancelAr,
    });

    // ── Roles & users ──
    const roleIdByCode = new Map<string, string>();
    for (let i = 0; i < ROLE_SEED.length; i++) {
      const r = ROLE_SEED[i];
      const row = await insertRow(c, 'roles', { id: ID.role(i + 1), code: r.code, name: r.name, description: r.description, sort_order: i + 1 });
      roleIdByCode.set(r.code, row.id);
    }
    const userIdByRole = new Map<string, string>();
    for (let i = 0; i < DEMO_USERS.length; i++) {
      const u = DEMO_USERS[i];
      const row = await insertRow(c, 'users', {
        id: ID.user(i + 1),
        email: u.email,
        password_hash: passwordHash,
        full_name: u.fullName,
        phone: u.phone,
        status: 'active',
      });
      await insertRow(c, 'user_property_roles', { user_id: row.id, property_id: ID.property, role_id: roleIdByCode.get(u.role) });
      userIdByRole.set(u.role, row.id);
      summary.users += 1;
    }
    const gmId = userIdByRole.get('general_manager')!;
    const frontDeskId = userIdByRole.get('front_desk')!;
    const financeId = userIdByRole.get('finance')!;
    const housekeeperId = userIdByRole.get('housekeeper')!;
    const housekeepingSupId = userIdByRole.get('housekeeping_supervisor')!;
    const maintenanceId = userIdByRole.get('maintenance_manager')!;

    // ── Zones, buildings, unit types, units ──
    const zoneIdByCode = new Map<string, string>();
    let zoneSeq = 1;
    let buildingSeq = 1;
    let unitSeq = 1;
    const unitIdByCode = new Map<string, string>();
    const typeInfoById = new Map<string, SeedTypeInfo>();
    const popWeights: Record<string, number> = { 'BUNG-GDN': 1.0, 'BUNG-POOL': 0.94, 'BUNG-SEA': 0.9, 'APT-GDN': 0.8, 'APT-SEA': 0.76 };

    for (let t = 0; t < SEED_UNIT_TYPES.length; t++) {
      const tSeed = SEED_UNIT_TYPES[t];
      await insertRow(c, 'unit_types', {
        id: tSeed.id,
        property_id: ID.property,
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
        capacity_children: tSeed.maxOccupancy - 2,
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
        zoneId = ID.zone(zoneSeq++);
        await insertRow(c, 'zones', { id: zoneId, property_id: ID.property, code: tSeed.zoneCode, name: tSeed.zoneName, kind: tSeed.zoneKind, sort_order: tSeed.sortOrder });
        zoneIdByCode.set(tSeed.zoneCode, zoneId);
      }
      // Buildings: distribute units evenly
      const perBuilding = Math.ceil(tSeed.unitCount / tSeed.buildingCount);
      const buildingIds: string[] = [];
      for (let b = 0; b < tSeed.buildingCount; b++) {
        const bCode = `${tSeed.unitPrefix.replace(/-/g, '')}-B${b + 1}`;
        const row = await insertRow(c, 'buildings', {
          id: ID.building(buildingSeq++),
          property_id: ID.property,
          zone_id: zoneId,
          code: bCode,
          name: `${tSeed.category === 'bungalow' ? 'Chalet block' : 'Residence'} ${b + 1}`,
        });
        buildingIds.push(row.id);
      }
      for (let u = 0; u < tSeed.unitCount; u++) {
        const code = `${tSeed.unitPrefix}-${String(u + 1).padStart(3, '0')}`;
        const bIdx = Math.min(tSeed.buildingCount - 1, Math.floor(u / perBuilding));
        const unitId = ID.unit(unitSeq++);
        const hkStatus = rng() < 0.62 ? 'clean' : rng() < 0.75 ? 'inspected' : 'dirty';
        await insertRow(c, 'units', {
          id: unitId,
          property_id: ID.property,
          unit_type_id: tSeed.id,
          building_id: buildingIds[bIdx],
          zone_id: zoneId,
          code,
          floor: tSeed.category === 'bungalow' ? 'Ground floor' : `Floor ${(u % 2) + 1}`,
          view_name: tSeed.zoneName,
          status: 'active',
          housekeeping_status: hkStatus,
        });
        unitIdByCode.set(code, unitId);
        summary.units += 1;
      }
      typeInfoById.set(tSeed.id, { seed: tSeed, activeUnits: tSeed.unitCount, popWeight: popWeights[tSeed.code] ?? 0.9 });
    }

    // ── Rate plans & rate calendar ──
    const planList: SeedPlan[] = [];
    for (const p of SEED_RATE_PLANS) {
      await insertRow(c, 'rate_plans', {
        id: p.id,
        property_id: ID.property,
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
      planList.push({ id: p.id, code: p.code, nameEn: p.nameEn, nameFr: p.nameFr, modifierPercent: p.modifierPercent, adjustmentMinor: p.adjustmentMinor, refundable: p.refundable, cancellationHours: p.cancellationHours, penaltyPercent: p.penaltyPercent, mealPlan: p.mealPlan });
    }

    // Seasonal overrides for [today-45, today+190]
    const calMap = new Map<string, number>();
    const calRows: { unit_type_id: string; rate_plan_id: string; stay_date: string; price_minor: number; closed: boolean }[] = [];
    for (let offset = -45; offset <= 190; offset++) {
      const date = addDays(today, offset);
      const month = Number(date.slice(5, 7));
      const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
      let factor = 1;
      if (month >= 6 && month <= 8) factor = 1.25;
      else if (month === 12 || month === 1) factor = month === 12 && Number(date.slice(8, 10)) >= 20 ? 1.35 : 1.12;
      else if (month === 4 || month === 5 || month === 9) factor = 1.1;
      if (dow === 5 || dow === 6) factor *= 1.08;
      if (factor === 1) continue;
      for (const tSeed of SEED_UNIT_TYPES) {
        for (const p of planList) {
          const computed = Math.max(0, Math.round(tSeed.baseRateMinor * (1 + p.modifierPercent / 100)) + p.adjustmentMinor);
          const price = Math.round((computed * factor) / 100) * 100;
          calRows.push({ unit_type_id: tSeed.id, rate_plan_id: p.id, stay_date: date, price_minor: price, closed: false });
          calMap.set(`${tSeed.id}|${p.id}|${date}`, price);
        }
      }
    }
    for (let i = 0; i < calRows.length; i += 400) {
      const chunk = calRows.slice(i, i + 400);
      const values: string[] = [];
      const params: unknown[] = [];
      chunk.forEach((r, idx) => {
        const b = idx * 5;
        values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`);
        params.push(r.unit_type_id, r.rate_plan_id, r.stay_date, r.price_minor, r.closed);
      });
      await c.query(
        `INSERT INTO rate_calendar (property_id, unit_type_id, rate_plan_id, stay_date, price_minor, closed)
         SELECT $1::uuid, v.unit_type_id::uuid, v.rate_plan_id::uuid, v.stay_date::date, v.price_minor::int, v.closed::boolean
         FROM (VALUES ${values.join(', ').replace(/\$(\d+)/g, (_, n) => `$${Number(n) + 1}`)}) AS v(unit_type_id, rate_plan_id, stay_date, price_minor, closed)`,
        [ID.property, ...params],
      );
    }
    summary.rateCalendarDays = calRows.length;

    // ── Promotions ──
    const promoList: SeedPromo[] = [];
    for (let i = 0; i < SEED_PROMOTIONS.length; i++) {
      const p = SEED_PROMOTIONS[i];
      const validFrom = p.code === 'SUMMER15' ? addDays(today, 45) : null;
      const validTo = p.code === 'SUMMER15' ? addDays(today, 165) : null;
      await insertRow(c, 'promotions', {
        id: ID.promo(i + 1),
        property_id: ID.property,
        code: p.code,
        name: p.name,
        description: p.description,
        discount_type: p.discountType,
        discount_value: p.discountValue,
        valid_from: validFrom,
        valid_to: validTo,
        min_nights: p.minNights,
        max_uses: p.maxUses,
        used_count: 0,
        active: true,
      });
      promoList.push({ code: p.code, name: p.name, discountType: p.discountType as 'percent' | 'fixed', discountValue: p.discountValue, minNights: p.minNights, validFrom, validTo });
    }

    // ── Channels, accounts, listings ──
    const channelByCode = new Map<string, (typeof SEED_CHANNELS)[number]>();
    for (const ch of SEED_CHANNELS) {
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
        property_id: ID.property,
        channel_id: ch.id,
        status: ch.accountStatus,
        external_hotel_id: ch.code === 'booking_com' ? 'lunja-village' : ch.code === 'accor' ? 'C477' : ch.code === 'yanolja_ezee' ? '46558' : null,
        last_sync_at: ch.code === 'mock_ota' ? new Date(now.getTime() - 6 * 60_000).toISOString() : null,
        last_error: ch.lastError,
        settings: ch.code === 'mock_ota' ? { mode: 'mock', intervalMinutes: 15 } : ch.code === 'booking_com' || ch.code === 'expedia' ? { manualImport: true } : {},
      });
      channelByCode.set(ch.code, ch);
    }
    const typeIdByCode = new Map(SEED_UNIT_TYPES.map((t) => [t.code, t.id]));
    for (const l of SEED_LISTINGS) {
      const ch = channelByCode.get(l.channelCode)!;
      await insertRow(c, 'channel_listings', {
        property_id: ID.property,
        channel_id: ch.id,
        unit_type_id: typeIdByCode.get(l.unitTypeCode)!,
        external_listing_id: l.externalListingId,
        external_room_name: l.externalRoomName,
        external_rate_name: l.externalRateName,
        active: true,
        notes: l.notes,
      });
    }
    await insertRow(c, 'ical_feeds', {
      property_id: ID.property,
      channel_id: channelByCode.get('mock_ota')!.id,
      unit_type_id: null,
      direction: 'export',
      name: 'Resort availability — all categories (iCal export)',
      token: randomHex(20),
      active: true,
    });

    // ── Default outbound webhook endpoint → local n8n workflow (signed, retried by the worker) ──
    await insertRow(c, 'webhook_endpoints', {
      property_id: ID.property,
      name: 'n8n — booking automation',
      url: env.n8nWebhookUrl,
      secret: env.n8nWebhookSecret,
      events: new PgArray([
        'reservation.created',
        'reservation.updated',
        'reservation.cancelled',
        'reservation.checked_in',
        'reservation.checked_out',
        'reservation.no_show',
        'payment.recorded',
      ]),
      description: 'Outbound booking events delivered to the local n8n workflow (POST /webhook/lunja-booking). Signed with HMAC-SHA256; retried by the worker.',
      active: true,
      created_by: gmId,
    });

    // ── Blocks & maintenance conditions ──
    const blockOutOfOrder = await insertRow(c, 'availability_blocks', {
      property_id: ID.property,
      unit_type_id: typeIdByCode.get('BUNG-GDN'),
      unit_id: unitIdByCode.get('B-G-038'),
      start_date: addDays(today, -2),
      end_date: addDays(today, 5),
      kind: 'maintenance',
      reason: 'Air-conditioning compressor replacement',
      source: 'maintenance',
    });
    await c.query(`UPDATE units SET status = 'maintenance', notes_internal = 'AC compressor replacement (ticket MNT-0001)' WHERE code = 'B-G-038'`);
    await insertRow(c, 'availability_blocks', {
      property_id: ID.property,
      unit_type_id: typeIdByCode.get('APT-GDN'),
      unit_id: unitIdByCode.get('A-G-110'),
      start_date: addDays(today, 1),
      end_date: addDays(today, 9),
      kind: 'out_of_order',
      reason: 'Bathroom leak — floor repair',
      source: 'maintenance',
    });
    await c.query(`UPDATE units SET status = 'out_of_order', notes_internal = 'Bathroom leak (ticket MNT-0002)' WHERE code = 'A-G-110'`);
    await insertRow(c, 'availability_blocks', {
      property_id: ID.property,
      unit_type_id: typeIdByCode.get('APT-SEA'),
      unit_id: unitIdByCode.get('A-S-069'),
      start_date: addDays(today, 5),
      end_date: addDays(today, 12),
      kind: 'owner_use',
      reason: 'Owner stay — confirmed with management',
      source: 'dashboard',
      created_by: gmId,
    });
    await insertRow(c, 'availability_blocks', {
      property_id: ID.property,
      unit_type_id: typeIdByCode.get('BUNG-SEA'),
      unit_id: null,
      start_date: addDays(today, 20),
      end_date: addDays(today, 27),
      kind: 'renovation',
      reason: 'Terrace resurfacing — 1 bungalow out of pool',
      source: 'dashboard',
      created_by: gmId,
    });

    // ── Guests pool (synthetic) ──
    const guestIds: string[] = [];
    const guestEmails: string[] = [];
    for (let i = 0; i < 180; i++) {
      const first = GUEST_FIRST_NAMES[i % GUEST_FIRST_NAMES.length];
      const last = GUEST_LAST_NAMES[(i * 7 + 3) % GUEST_LAST_NAMES.length];
      const country = GUEST_COUNTRIES[Math.floor(rng() * GUEST_COUNTRIES.length)];
      const email = `guest${String(i + 1).padStart(3, '0')}@example.test`;
      const row = await insertRow(c, 'guests', {
        id: ID.guest(i + 1),
        property_id: ID.property,
        first_name: first,
        last_name: last,
        email,
        phone: `+2126${String(randInt(rng, 10000000, 99999999))}`,
        country,
        city: country === 'MA' ? ['Agadir', 'Casablanca', 'Marrakech', 'Rabat', 'Taroudant'][i % 5] : ['Paris', 'Lyon', 'London', 'Madrid', 'Berlin', 'Brussels'][i % 6],
        preferred_language: country === 'MA' ? (rng() < 0.5 ? 'fr' : 'ar') : country === 'FR' || country === 'BE' ? 'fr' : 'en',
        marketing_consent: rng() < 0.35,
        vip: rng() < 0.06,
        notes: rng() < 0.12 ? 'Returning guest — prefers a quiet unit away from the pool.' : null,
        created_at: new Date(now.getTime() - randInt(rng, 20, 700) * 86_400_000).toISOString(),
      });
      guestIds.push(row.id);
      guestEmails.push(email);
    }

    // ── Cash shift (today) ──
    const shiftRow = await insertRow(c, 'cash_shifts', {
      property_id: ID.property,
      status: 'open',
      opened_by: financeId,
      opened_at: zonedTimeToUtc(today, '08:00', TZ).toISOString(),
      opening_float_minor: 200000,
    });
    const openShiftId: string = shiftRow.id;

    // ── Synthetic reservations ──
    const settings = await getPropertySettings(c, ID.property);
    type ReservationStatus2 = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'no_show' | 'pending';
    const channelWeights: [string, number][] = [
      ['website', 32],
      ['front_desk', 17],
      ['phone', 9],
      ['booking_com', 22],
      ['expedia', 8],
      ['mock_ota', 6],
      ['accor', 4],
      ['airbnb', 2],
    ];
    const planWeights = [45, 25, 20, 10]; // flex, nonref, bb, hb
    const paymentCount = { n: 0 };
    const assignedUnitsByDayKey = new Map<string, string>(); // reserved for future use

    async function createReservation(params: {
      typeId: string;
      planIdx: number;
      checkIn: string;
      checkOut: string;
      status: ReservationStatus2;
      channelCode: string;
      forceUnassigned?: boolean;
      cancelledAt?: Date;
      createdAt?: Date;
      noShow?: boolean;
      declaration?: string;
    }): Promise<{ id: string; reference: string; unitId: string | null; totalMinor: number; status: ReservationStatus2 }> {
      const info = typeInfoById.get(params.typeId)!;
      const type = info.seed;
      const plan = planList[params.planIdx];
      const nightsPreview = daysBetween(params.checkIn, params.checkOut);
      const adults = (() => {
        const r = rng();
        return r < 0.55 ? 2 : r < 0.8 ? 3 : 4;
      })();
      const children = adults >= 4 ? 0 : rng() < 0.22 ? 1 : 0;
      // promo selection respecting min nights and validity
      let promoCode: string | null = null;
      const rPromo = rng();
      if (nightsPreview >= 5 && rPromo < 0.08) promoCode = 'EARLYBIRD';
      else if (nightsPreview >= 3 && rPromo < 0.24) promoCode = 'LUNJA10';
      const priced = priceStay(settings, calMap, type, plan, promoList, { checkIn: params.checkIn, checkOut: params.checkOut, adults, children, promoCode });
      const channel = channelByCode.get(params.channelCode)!;
      const commissionMinor = channel.kind === 'ota' || channel.kind === 'connector' ? Math.round((priced.totalMinor * channel.commissionPercent) / 100) : 0;

      const seq = Number((await c.query(`SELECT nextval('reservation_ref_seq') AS n`)).rows[0].n);
      const reference = `LJ-${params.checkIn.slice(0, 4)}-${String(seq).padStart(6, '0')}`;
      const guestIdx = Math.floor(rng() * guestIds.length);
      const guestId = guestIds[guestIdx];
      const source = params.channelCode === 'website' ? 'website' : channel.kind === 'ota' || channel.kind === 'connector' ? 'channel' : 'dashboard';

      // Determine timestamps
      let createdAt: Date;
      if (params.createdAt) createdAt = params.createdAt;
      else {
        const checkInNoon = Date.parse(`${params.checkIn}T12:00:00Z`);
        const lead = randInt(rng, 2, 38);
        let ms = checkInNoon - lead * 86_400_000;
        if (ms > now.getTime() - 3_600_000) ms = now.getTime() - randInt(rng, 1, 48) * 3_600_000;
        if (now.getTime() - ms > 95 * 86_400_000) ms = now.getTime() - randInt(rng, 5, 70) * 86_400_000;
        createdAt = new Date(ms);
      }

      const consumes = params.status === 'confirmed' || params.status === 'checked_in' || params.status === 'checked_out' || params.status === 'pending';
      let unitId: string | null = null;
      if (consumes && (params.status === 'checked_in' || params.status === 'checked_out' || params.status === 'pending')) {
        if (!params.forceUnassigned) {
          const assignChance = params.status === 'pending' ? 0.5 : 1;
          if (rng() < assignChance) {
            const u = await findAssignableUnit(c, { propertyId: ID.property, unitTypeId: params.typeId, checkIn: params.checkIn, checkOut: params.checkOut });
            unitId = u?.id ?? null;
          }
        }
      } else if (consumes && rng() < 0.12) {
        const u = await findAssignableUnit(c, { propertyId: ID.property, unitTypeId: params.typeId, checkIn: params.checkIn, checkOut: params.checkOut });
        unitId = u?.id ?? null;
      }

      const checkInAt = params.checkIn === today ? new Date(now.getTime() - randInt(rng, 5, 50) * 60_000) : zonedTimeToUtc(params.checkIn, `15:${String(randInt(rng, 0, 45)).padStart(2, '0')}`, TZ);
      const checkOutAt = params.checkOut === today ? new Date(now.getTime() - randInt(rng, 10, 70) * 60_000) : zonedTimeToUtc(params.checkOut, `10:${String(randInt(rng, 0, 40)).padStart(2, '0')}`, TZ);
      const checkedInAt = params.status === 'checked_in' || params.status === 'checked_out' ? checkInAt : null;
      const checkedOutAt = params.status === 'checked_out' ? checkOutAt : null;
      const cancelledAt = params.status === 'cancelled' ? params.cancelledAt ?? new Date(Math.min(now.getTime() - 3600_000, createdAt.getTime() + randInt(rng, 1, 4) * 86_400_000)) : null;
      const declaration = params.declaration ?? (params.status === 'checked_out' ? (daysBetween(params.checkOut, today) > 2 ? 'reconciled' : 'exported') : params.status === 'checked_in' ? (rng() < 0.5 ? 'exported' : 'pending') : 'pending');

      const resRow = await insertRow(c, 'reservations', {
        property_id: ID.property,
        reference,
        public_token: source === 'website' ? randomToken(24) : null,
        channel_id: channel.id,
        channel_code: channel.code,
        external_ref: channel.kind === 'ota' || channel.kind === 'connector' ? `${channel.code.slice(0, 3).toUpperCase()}-${randInt(rng, 100000, 999999)}` : null,
        status: params.status === 'pending' ? 'pending' : params.status,
        payment_status: 'unpaid',
        guest_id: guestId,
        unit_type_id: params.typeId,
        unit_id: unitId,
        rate_plan_id: plan.id,
        check_in: params.checkIn,
        check_out: params.checkOut,
        nights: priced.nights,
        adults,
        children,
        rooms: 1,
        currency: settings.currency,
        room_total_minor: priced.roomTotalMinor,
        discount_minor: priced.discountMinor,
        vat_minor: priced.vatMinor,
        tourist_tax_minor: priced.touristTaxMinor,
        extras_minor: 0,
        total_minor: priced.totalMinor,
        commission_minor: commissionMinor,
        promo_code: priced.promo?.code ?? null,
        price_snapshot: priced.priceSnapshot,
        special_requests: rng() < 0.18 ? ['Quiet unit if possible', 'Late arrival around 22:00', 'Baby cot requested', 'High floor preferred'][randInt(rng, 0, 3)] : null,
        internal_notes: rng() < 0.08 ? 'VIP returning guest — welcome basket.' : null,
        source,
        idempotency_key: null,
        terms_accepted_at: source === 'website' ? createdAt.toISOString() : null,
        declaration_status: params.status === 'cancelled' ? 'not_required' : params.status === 'no_show' ? 'not_required' : declaration,
        checked_in_at: checkedInAt,
        checked_in_by: checkedInAt ? frontDeskId : null,
        checked_out_at: checkedOutAt,
        checked_out_by: checkedOutAt ? frontDeskId : null,
        cancelled_at: params.status === 'cancelled' ? cancelledAt!.toISOString() : null,
        cancelled_by: params.status === 'cancelled' ? (source === 'website' ? null : gmId) : null,
        cancel_reason: params.status === 'cancelled' ? ['Guest changed plans', 'Found another accommodation', 'Flight cancelled', 'Duplicate booking on OTA'][randInt(rng, 0, 3)] : params.status === 'no_show' ? 'Guest did not arrive' : null,
        created_by: source === 'website' ? null : frontDeskId,
        created_at: createdAt.toISOString(),
        updated_at: (checkedOutAt ?? cancelledAt ?? checkInAt ?? createdAt).toISOString(),
      });

      await insertRow(c, 'reservation_items', {
        reservation_id: resRow.id,
        property_id: ID.property,
        unit_type_id: params.typeId,
        unit_id: unitId,
        rate_plan_id: plan.id,
        check_in: params.checkIn,
        check_out: params.checkOut,
        quantity: 1,
        nightly: priced.nightly,
        room_total_minor: priced.roomTotalMinor,
        active: consumes,
      });

      // status history
      const ev = async (from: string | null, to: string, at: Date, reason: string | null, actorType: string, actorId: string | null) => {
        await insertRow(c, 'reservation_status_events', {
          reservation_id: resRow.id,
          property_id: ID.property,
          from_status: from,
          to_status: to,
          reason,
          actor_user_id: actorId,
          actor_type: actorType,
          created_at: at.toISOString(),
        });
      };
      await ev(null, 'pending', createdAt, 'Reservation created', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
      if (params.status === 'pending') {
        // stays pending; nothing more
      } else if (params.status === 'cancelled') {
        await ev('pending', 'confirmed', createdAt, 'Booking confirmed', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
        await ev('confirmed', 'cancelled', cancelledAt!, resRow.cancel_reason as string, source === 'website' ? 'guest' : 'user', source === 'website' ? null : gmId);
      } else if (params.status === 'no_show') {
        await ev('pending', 'confirmed', createdAt, 'Booking confirmed', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
        await ev('confirmed', 'no_show', checkInAt, 'Guest did not arrive', 'user', frontDeskId);
      } else if (params.status === 'checked_out') {
        await ev('pending', 'confirmed', createdAt, 'Booking confirmed', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
        if (checkedInAt) await ev('confirmed', 'checked_in', checkedInAt, checkedInAt.toISOString().slice(0, 10) === today ? 'Checked in at front desk' : 'Checked in', 'user', frontDeskId);
        await ev('checked_in', 'checked_out', checkedOutAt!, 'Checked out', 'user', frontDeskId);
      } else if (params.status === 'checked_in') {
        await ev('pending', 'confirmed', createdAt, 'Booking confirmed', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
        await ev('confirmed', 'checked_in', checkedInAt!, 'Checked in', 'user', frontDeskId);
      } else {
        await ev('pending', 'confirmed', createdAt, 'Booking confirmed', source === 'website' ? 'guest' : 'user', source === 'website' ? null : frontDeskId);
      }

      // Order a confirmed reservation is confirmed immediately (no separate pending state except bank transfer)
      if (params.status !== 'pending' && params.status !== 'cancelled' && params.status !== 'no_show') {
        await c.query(`UPDATE reservations SET status = $2 WHERE id = $1`, [resRow.id, params.status]);
      }

      // Folio (charges posted for every non-cancelled reservation)
      if (params.status !== 'cancelled') {
        await postInitialFolio(c, {
          propertyId: ID.property,
          reservationId: resRow.id,
          checkIn: params.checkIn,
          checkOut: params.checkOut,
          nightly: priced.nightly,
          ratePlanLabel: `${plan.nameEn}`,
          rooms: 1,
          discountMinor: priced.discountMinor,
          promoCode: priced.promo?.code ?? null,
          vatMinor: priced.vatMinor,
          vatRatePercent: settings.vatRatePercent,
          touristTaxMinor: priced.touristTaxMinor,
          adults,
          nights: priced.nights,
          postedBy: source === 'website' ? null : frontDeskId,
        });
      }

      // Payments
      const addPayment = async (direction: 'payment' | 'refund', method: string, amountMinor: number, receivedAt: Date, reference?: string | null) => {
        const folioRow = params.status !== 'cancelled' ? await c.query(`SELECT id FROM folios WHERE reservation_id = $1`, [resRow.id]) : { rows: [] as any[] };
        const folioId = folioRow.rows[0]?.id ?? null;
        const isToday = receivedAt.toISOString().slice(0, 10) === today;
        await insertRow(c, 'payments', {
          property_id: ID.property,
          reservation_id: resRow.id,
          folio_id: folioId,
          direction,
          method,
          amount_minor: amountMinor,
          currency: settings.currency,
          status: 'completed',
          reference: reference ?? (direction === 'refund' ? `RF-${randInt(rng, 10000, 99999)}` : method === 'ota_collect' ? resRow.external_ref : `${method.slice(0, 3).toUpperCase()}-${randInt(rng, 100000, 999999)}`),
          notes: null,
          received_at: receivedAt.toISOString(),
          recorded_by: method === 'ota_collect' ? null : financeId,
          cash_shift_id: method === 'cash' && isToday ? openShiftId : null,
          created_at: receivedAt.toISOString(),
        });
        paymentCount.n += 1;
      };

      const payTime = (base: Date) => new Date(Math.min(now.getTime() - 60_000, base.getTime()));
      const otaCollect = channel.kind === 'ota' || channel.kind === 'connector';
      const directMethod = () => pickWeighted(rng, ['cash', 'card_terminal', 'bank_transfer'], [32, 46, 22]);
      let paidFully = false;

      if (params.status === 'checked_out') {
        if (otaCollect) await addPayment('payment', 'ota_collect', priced.totalMinor, payTime(createdAt));
        else await addPayment('payment', directMethod(), priced.totalMinor, payTime(new Date(checkInAt.getTime() + 3 * 3_600_000)));
        paidFully = true;
      } else if (params.status === 'checked_in') {
        const r = rng();
        if (otaCollect) await addPayment('payment', 'ota_collect', priced.totalMinor, payTime(createdAt));
        else if (r < 0.55) {
          await addPayment('payment', directMethod(), priced.totalMinor, payTime(new Date(checkInAt.getTime() + 20 * 60_000)));
          paidFully = true;
        } else if (r < 0.8) {
          await addPayment('payment', rng() < 0.5 ? 'cash' : 'bank_transfer', Math.max(10000, Math.round(priced.totalMinor * (0.3 + rng() * 0.3))), payTime(new Date(checkInAt.getTime() + 25 * 60_000)));
        }
      } else if (params.status === 'confirmed') {
        const r = rng();
        if (otaCollect) await addPayment('payment', 'ota_collect', priced.totalMinor, payTime(createdAt));
        else if (r < 0.28) {
          await addPayment('payment', 'bank_transfer', Math.max(10000, Math.round(priced.totalMinor * (0.25 + rng() * 0.2))), payTime(new Date(createdAt.getTime() + randInt(rng, 2, 30) * 3_600_000)));
        } else if (r < 0.5) {
          await addPayment('payment', rng() < 0.4 ? 'card_terminal' : 'bank_transfer', priced.totalMinor, payTime(new Date(createdAt.getTime() + randInt(rng, 2, 40) * 3_600_000)));
          paidFully = true;
        }
      } else if (params.status === 'no_show') {
        // charged first night as no-show fee, unpaid
      }

      if (params.status !== 'cancelled' && paidFully) void 0;
      if (params.status === 'cancelled' && rng() < 0.35) {
        // Some cancelled bookings had a deposit that was refunded.
        const dep = Math.max(10000, Math.round(priced.depositMinor));
        await c.query(
          `INSERT INTO payments (property_id, reservation_id, direction, method, amount_minor, currency, status, reference, received_at, recorded_by, created_at)
           VALUES ($1, $2, 'payment', 'bank_transfer', $3, $4, 'completed', $5, $6, $7, $6)`,
          [ID.property, resRow.id, dep, settings.currency, `DEP-${randInt(rng, 100000, 999999)}`, cancelledAt!.toISOString(), financeId],
        );
        await c.query(
          `INSERT INTO payments (property_id, reservation_id, direction, method, amount_minor, currency, status, reference, received_at, recorded_by, created_at)
           VALUES ($1, $2, 'refund', 'bank_transfer', $3, $4, 'completed', $5, $6, $7, $6)`,
          [ID.property, resRow.id, dep, settings.currency, `RF-${randInt(rng, 100000, 999999)}`, new Date(Math.min(now.getTime(), cancelledAt!.getTime() + 86_400_000)).toISOString(), financeId],
        );
        paymentCount.n += 2;
      }

      await recalcReservationPayments(c, resRow.id);
      summary.reservations += 1;
      return { id: resRow.id, reference, unitId, totalMinor: priced.totalMinor, status: params.status };
    }

    function targetOccupancy(offset: number, weekday: number): number {
      const weekend = weekday === 5 || weekday === 6;
      if (offset < -7) return weekend ? 0.68 : 0.5;
      if (offset < 0) return weekend ? 0.74 : 0.56;
      if (offset === 0) return weekend ? 0.8 : 0.64;
      if (offset <= 3) return weekend ? 0.82 : 0.6;
      return weekend ? 0.8 : 0.58;
    }

    /**
     * Seed-only occupancy check: counts every stay that still occupies a night, including historical
     * checked-out stays (the live availability engine only counts pending/confirmed/checked-in).
     * Returns { soldFirstNight, minRemaining } for [checkIn, checkOut).
     */
    async function seedOccupancy(typeId: string, checkIn: string, checkOut: string): Promise<{ soldFirst: number; minRemaining: number }> {
      const res = await c.query(
        `WITH nights AS (
           SELECT d::date AS stay_date FROM generate_series($3::date, $4::date - 1, interval '1 day') AS d
         ),
         active_units AS (
           SELECT count(*)::int AS n FROM units u
            WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
         ),
         blocked AS (
           SELECT n.stay_date,
             (SELECT count(DISTINCT u.id)::int FROM units u
                WHERE u.property_id = $1 AND u.unit_type_id = $2 AND u.status = 'active'
                  AND EXISTS (SELECT 1 FROM availability_blocks b
                              WHERE b.property_id = $1 AND b.unit_type_id = $2 AND b.unit_id = u.id
                                AND b.start_date <= n.stay_date AND b.end_date > n.stay_date))
             + (SELECT count(*)::int FROM availability_blocks b
                  WHERE b.property_id = $1 AND b.unit_type_id = $2 AND b.unit_id IS NULL
                    AND b.start_date <= n.stay_date AND b.end_date > n.stay_date) AS blocked
           FROM nights n
         ),
         sold AS (
           SELECT n.stay_date, COALESCE(SUM(x.quantity), 0)::int AS sold
           FROM nights n
           LEFT JOIN (
             SELECT ri.quantity, ri.check_in, ri.check_out
             FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
             WHERE ri.property_id = $1 AND ri.unit_type_id = $2 AND ri.active
               AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
           ) x ON x.check_in <= n.stay_date AND x.check_out > n.stay_date
           GROUP BY n.stay_date
         )
         SELECT to_char(n.stay_date, 'YYYY-MM-DD') AS date,
                s.sold,
                GREATEST(a.n - b.blocked - s.sold, 0)::int AS remaining
         FROM nights n
         CROSS JOIN active_units a
         JOIN blocked b ON b.stay_date = n.stay_date
         JOIN sold s ON s.stay_date = n.stay_date
         ORDER BY n.stay_date`,
        [ID.property, typeId, checkIn, checkOut],
      );
      const soldFirst = res.rows[0]?.sold ?? 0;
      const minRemaining = res.rows.length ? Math.min(...res.rows.map((r) => Number(r.remaining))) : 0;
      return { soldFirst, minRemaining };
    }

    for (let offset = -18; offset <= 15; offset++) {
      const date = addDays(today, offset);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const factor = targetOccupancy(offset, weekday);
      for (const tSeed of SEED_UNIT_TYPES) {
        const info = typeInfoById.get(tSeed.id)!;
        const target = Math.max(0, Math.min(info.activeUnits - 3, Math.round(info.activeUnits * factor * info.popWeight)));
        for (let guard = 0; guard < 45; guard++) {
          const night = await seedOccupancy(tSeed.id, date, addDays(date, 1));
          if (night.soldFirst >= target) break;
          const los = randInt(rng, 2, 5);
          const checkIn = date;
          const checkOut = addDays(date, los);
          const stay = await seedOccupancy(tSeed.id, checkIn, checkOut);
          if (stay.minRemaining < 1) break;
          let status: ReservationStatus2;
          if (checkOut <= today) status = 'checked_out';
          else if (checkIn < today) status = 'checked_in';
          else if (checkIn === today) status = rng() < 0.22 ? 'checked_in' : 'confirmed';
          else status = 'confirmed';
          const channelCode = pickWeighted(rng, channelWeights.map((x) => x[0]), channelWeights.map((x) => x[1]));
          const planIdx = pickWeighted(rng, [0, 1, 2, 3], planWeights);
          await createReservation({ typeId: tSeed.id, planIdx, checkIn, checkOut, status, channelCode });
        }
      }
    }

    // A few pending bank-transfer reservations (consume inventory, awaiting payment)
    {
      const pendingTargets = [
        { typeId: typeIdByCode.get('BUNG-SEA')!, planIdx: 0, start: addDays(today, 3), los: 3 },
        { typeId: typeIdByCode.get('APT-GDN')!, planIdx: 2, start: addDays(today, 4), los: 2 },
        { typeId: typeIdByCode.get('BUNG-POOL')!, planIdx: 0, start: addDays(today, 6), los: 4 },
      ];
      for (const t of pendingTargets) {
        const checkIn = t.start;
        const checkOut = addDays(t.start, t.los);
        const av = await getTypeAvailability(c, { propertyId: ID.property, unitTypeId: t.typeId, checkIn, checkOut });
        if (av.minAvailable >= 1) {
          await createReservation({ typeId: t.typeId, planIdx: t.planIdx, checkIn, checkOut, status: 'pending', channelCode: 'website', createdAt: new Date(now.getTime() - 5 * 3_600_000) });
        }
      }
    }

    // Cancelled / no-show history (non-consuming)
    {
      for (let i = 0; i < 14; i++) {
        const tSeed = SEED_UNIT_TYPES[i % SEED_UNIT_TYPES.length];
        const start = addDays(today, i < 8 ? -randInt(rng, 1, 18) : randInt(rng, 1, 12));
        const los = randInt(rng, 2, 5);
        const channelCode = pickWeighted(rng, ['website', 'booking_com', 'expedia', 'front_desk', 'phone'], [34, 26, 14, 16, 10]);
        await createReservation({ typeId: tSeed.id, planIdx: randInt(rng, 0, 3), checkIn: start, checkOut: addDays(start, los), status: 'cancelled', channelCode });
      }
      for (let i = 0; i < 5; i++) {
        const tSeed = SEED_UNIT_TYPES[(i + 2) % SEED_UNIT_TYPES.length];
        const start = i < 3 ? addDays(today, -randInt(rng, 1, 10)) : today;
        await createReservation({ typeId: tSeed.id, planIdx: randInt(rng, 0, 3), checkIn: start, checkOut: addDays(start, randInt(rng, 2, 4)), status: 'no_show', channelCode: i % 2 === 0 ? 'website' : 'booking_com', forceUnassigned: true });
      }
    }
    summary.payments = paymentCount.n;

    // ── Housekeeping tasks for today ──
    const departuresToday = await query(
      `SELECT r.id, r.unit_id, r.reference, r.checked_out_at FROM reservations r
        WHERE r.property_id = $1 AND r.check_out = $2::date AND r.status IN ('checked_in','checked_out','confirmed') AND r.unit_id IS NOT NULL
        ORDER BY r.unit_id`,
      [ID.property, today],
      c,
    );
    const unitHasTaskToday = new Set<string>();
    let taskIdx = 0;
    for (const dep of departuresToday.rows) {
      if (unitHasTaskToday.has(dep.unit_id)) continue;
      unitHasTaskToday.add(dep.unit_id);
      const mode = taskIdx % 4;
      const status = mode === 0 ? 'inspected' : mode === 1 ? 'done' : mode === 2 ? 'in_progress' : 'pending';
      const hk = status === 'inspected' ? 'inspected' : status === 'done' ? 'clean' : status === 'in_progress' ? 'in_progress' : 'dirty';
      const startedAt = status === 'pending' ? null : new Date(now.getTime() - randInt(rng, 40, 110) * 60_000).toISOString();
      const completedAt = status === 'done' || status === 'inspected' ? new Date(now.getTime() - randInt(rng, 5, 35) * 60_000).toISOString() : null;
      await insertRow(c, 'housekeeping_tasks', {
        property_id: ID.property,
        unit_id: dep.unit_id,
        task_type: 'departure_clean',
        status,
        priority: 'high',
        due_date: today,
        assigned_to: housekeeperId,
        reservation_id: dep.id,
        notes: taskIdx % 5 === 0 ? 'Deep clean requested before arrival.' : null,
        created_by: housekeepingSupId,
        created_at: new Date(now.getTime() - 6 * 3_600_000).toISOString(),
        started_at: startedAt,
        completed_at: completedAt,
        inspected_by: status === 'inspected' ? housekeepingSupId : null,
        inspected_at: status === 'inspected' ? new Date(now.getTime() - 2 * 60_000).toISOString() : null,
      });
      await c.query(`UPDATE units SET housekeeping_status = $2, updated_at = now() WHERE id = $1`, [dep.unit_id, hk]);
      taskIdx += 1;
      summary.tasks += 1;
    }

    // In-house stayovers
    const inHouseToday = await query(
      `SELECT r.id, r.unit_id FROM reservations r
        WHERE r.property_id = $1 AND r.status = 'checked_in' AND r.check_in < $2::date AND r.check_out > $2::date AND r.unit_id IS NOT NULL
        ORDER BY random() LIMIT 14`,
      [ID.property, today],
      c,
    );
    for (const r of inHouseToday.rows) {
      if (unitHasTaskToday.has(r.unit_id)) continue;
      unitHasTaskToday.add(r.unit_id);
      const done = rng() < 0.45;
      await insertRow(c, 'housekeeping_tasks', {
        property_id: ID.property,
        unit_id: r.unit_id,
        task_type: 'stayover',
        status: done ? 'done' : 'pending',
        priority: 'normal',
        due_date: today,
        assigned_to: housekeeperId,
        reservation_id: r.id,
        created_by: housekeepingSupId,
        created_at: new Date(now.getTime() - 5 * 3_600_000).toISOString(),
        started_at: done ? new Date(now.getTime() - 100 * 60_000).toISOString() : null,
        completed_at: done ? new Date(now.getTime() - 60 * 60_000).toISOString() : null,
      });
      if (done) await c.query(`UPDATE units SET housekeeping_status = 'clean' WHERE id = $1 AND housekeeping_status NOT IN ('out_of_service')`, [r.unit_id]);
      summary.tasks += 1;
    }

    // Arrivals today: ensure high-priority readiness task exists for their assigned units
    const arrivalsToday = await query(
      `SELECT r.id, r.unit_id FROM reservations r
        WHERE r.property_id = $1 AND r.check_in = $2::date AND r.status = 'confirmed' AND r.unit_id IS NOT NULL`,
      [ID.property, today],
      c,
    );
    for (const r of arrivalsToday.rows) {
      if (unitHasTaskToday.has(r.unit_id)) continue;
      unitHasTaskToday.add(r.unit_id);
      await insertRow(c, 'housekeeping_tasks', {
        property_id: ID.property,
        unit_id: r.unit_id,
        task_type: 'inspection',
        status: 'pending',
        priority: 'urgent',
        due_date: today,
        assigned_to: housekeepingSupId,
        reservation_id: r.id,
        notes: 'Arrival today — readiness check before check-in.',
        created_by: housekeepingSupId,
        created_at: new Date(now.getTime() - 3 * 3_600_000).toISOString(),
      });
      await c.query(`UPDATE units SET housekeeping_status = 'dirty' WHERE id = $1 AND housekeeping_status IN ('inspected','clean')`, [r.unit_id]);
      summary.tasks += 1;
    }

    // ── Maintenance tickets ──
    const tickets = [
      { unitId: unitIdByCode.get('B-G-038'), location: 'Bungalow B-G-038', title: 'Air-conditioning compressor failure', description: 'Guest reported warm air only. Technican diagnosed compressor failure; replacement unit ordered.', category: 'hvac', priority: 'high', status: 'in_progress', assigned_to: maintenanceId, cost_minor: 480000, due_date: addDays(today, 3), block_id: blockOutOfOrder.id, created_at: new Date(now.getTime() - 3 * 86_400_000).toISOString() },
      { unitId: unitIdByCode.get('A-G-110'), location: 'Apartment A-G-110', title: 'Bathroom leak — floor repair', description: 'Water leak from shower trap; floor tiles lifted. Unit taken out of order.', category: 'plumbing', priority: 'urgent', status: 'in_progress', assigned_to: maintenanceId, cost_minor: 650000, due_date: addDays(today, 6), created_at: new Date(now.getTime() - 2 * 86_400_000).toISOString() },
      { unitId: null, location: 'Main pool', title: 'Pool pump #2 noisy bearing', description: 'Grinding noise reported by lifeguard in the morning. Pump running at reduced flow.', category: 'pool', priority: 'normal', status: 'open', assigned_to: maintenanceId, due_date: addDays(today, 2), created_at: new Date(now.getTime() - 9 * 3_600_000).toISOString() },
      { unitId: unitIdByCode.get('B-P-014'), location: 'Bungalow B-P-014', title: 'Bedroom electrical socket loose', description: 'Socket beside the bed does not hold plugs. Guest moved to another unit.', category: 'electrical', priority: 'high', status: 'open', assigned_to: null, due_date: addDays(today, 1), created_at: new Date(now.getTime() - 4 * 3_600_000).toISOString() },
      { unitId: null, location: 'Reception', title: 'Wi-Fi access point offline', description: 'Guest Wi-Fi AP in reception corridor not responding to ping.', category: 'it', priority: 'normal', status: 'resolved', assigned_to: maintenanceId, cost_minor: 0, resolution_notes: 'PoE switch port reset and firmware updated.', resolved_at: new Date(now.getTime() - 26 * 3_600_000).toISOString(), created_at: new Date(now.getTime() - 30 * 3_600_000).toISOString() },
      { unitId: unitIdByCode.get('A-S-012'), location: 'Apartment A-S-012', title: 'Balcony door handle broken', description: 'Handle snapped; door can still be locked from inside.', category: 'furniture', priority: 'low', status: 'closed', assigned_to: maintenanceId, cost_minor: 45000, resolution_notes: 'Handle replaced.', resolved_at: new Date(now.getTime() - 4 * 86_400_000).toISOString(), created_at: new Date(now.getTime() - 6 * 86_400_000).toISOString() },
    ];
    for (const t of tickets) {
      await insertRow(c, 'maintenance_tickets', {
        property_id: ID.property,
        unit_id: t.unitId,
        location: t.location,
        title: t.title,
        description: t.description,
        category: t.category,
        priority: t.priority,
        status: t.status,
        reported_by: t.category === 'pool' ? frontDeskId : housekeepingSupId,
        assigned_to: t.assigned_to,
        cost_minor: t.cost_minor ?? 0,
        resolution_notes: t.resolution_notes ?? null,
        block_id: t.block_id ?? null,
        due_date: t.due_date ?? null,
        resolved_at: t.resolved_at ?? null,
        created_at: t.created_at,
        updated_at: new Date(now.getTime() - 3600_000).toISOString(),
      });
      summary.tickets += 1;
    }

    // ── Invoices for a few recent checked-out stays ──
    {
      const recentPaid = await c.query(
        `SELECT r.id, r.reference, r.check_in, r.check_out, r.nights, r.room_total_minor, r.discount_minor, r.vat_minor, r.tourist_tax_minor, r.total_minor, r.paid_minor, r.promo_code, r.currency, r.price_snapshot,
                g.first_name, g.last_name, g.email, g.country, g.address_line, g.city, g.postal_code,
                rp.name_en AS plan_name
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
           JOIN rate_plans rp ON rp.id = r.rate_plan_id
          WHERE r.property_id = $1 AND r.status = 'checked_out' AND r.payment_status = 'paid'
          ORDER BY r.check_out DESC LIMIT 5`,
        [ID.property],
      );
      for (const r of recentPaid.rows) {
        const year = Number(today.slice(0, 4));
        const num = await nextInvoiceNumber(c, ID.property, 'FAC', year);
        const snap = r.price_snapshot as { nightly: { date: string; priceMinor: number }[] };
        const lines: { description: string; quantity: number; unitPriceMinor: number; amountMinor: number }[] = [];
        for (const n of snap.nightly) lines.push({ description: `Night of ${n.date} — ${r.plan_name}`, quantity: 1, unitPriceMinor: n.priceMinor, amountMinor: n.priceMinor });
        if (Number(r.discount_minor) > 0) lines.push({ description: r.promo_code ? `Promotion ${r.promo_code}` : 'Discount', quantity: 1, unitPriceMinor: -Number(r.discount_minor), amountMinor: -Number(r.discount_minor) });
        if (Number(r.vat_minor) > 0) lines.push({ description: 'VAT 10% on accommodation', quantity: 1, unitPriceMinor: Number(r.vat_minor), amountMinor: Number(r.vat_minor) });
        if (Number(r.tourist_tax_minor) > 0) lines.push({ description: 'Tourist tax', quantity: 1, unitPriceMinor: Number(r.tourist_tax_minor), amountMinor: Number(r.tourist_tax_minor) });
        await insertRow(c, 'invoices', {
          property_id: ID.property,
          reservation_id: r.id,
          series: 'FAC',
          number: num.number,
          invoice_number: num.invoiceNumber,
          issued_at: new Date(now.getTime() - randInt(rng, 2, 60) * 3_600_000).toISOString(),
          issued_by: financeId,
          currency: String(r.currency).trim(),
          subtotal_minor: Number(r.room_total_minor),
          discount_minor: Number(r.discount_minor),
          vat_minor: Number(r.vat_minor),
          tourist_tax_minor: Number(r.tourist_tax_minor),
          total_minor: Number(r.total_minor),
          paid_minor: Number(r.paid_minor),
          customer_name: `${r.first_name} ${r.last_name}`,
          customer_address: [r.address_line, r.postal_code, r.city, r.country].filter(Boolean).join(', ') || r.country,
          customer_email: r.email,
          customer_country: r.country,
          lines,
          legal_footer: 'Lunja Village — Km 30, Route d’Essaouira, Imi Ouaddar 80750 — ICE 000000000000000 (démonstration) — TVA 10 %',
        });
        summary.invoices += 1;
      }
    }

    // ── Contact messages ──
    const contacts = [
      { name: 'Amina Berrada', email: 'amina.berrada@example.test', topic: 'wedding', message: 'We are planning a 90-guest wedding next September and would love a proposal for the garden terrace, catering and rooms for two nights.', locale: 'fr', status: 'new' },
      { name: 'Jonas & Lea Weber', email: 'jonas.leweber@example.test', topic: 'yoga', message: 'We are two yoga teachers looking for a 6-day retreat for 18 participants in May. Could you share rates for half board and a meeting space?', locale: 'en', status: 'in_progress' },
      { name: 'Groupe Atlas Randonnée', email: 'contact@atlasrandonnee.example.test', topic: 'group', message: 'Bonjour, nous cherchons 12 bungalows pour un séjour de 4 nuits en mars, demi-pension, avec départ groupé vers Taghazout.', locale: 'fr', status: 'new' },
      { name: 'Martin Hoffmann', email: 'martin.hoffmann@example.test', topic: 'nomads', message: 'Hi! Do the sea-view apartments have a proper desk and reliable Wi-Fi for a 3-week remote work stay in November?', locale: 'en', status: 'resolved' },
    ];
    for (const m of contacts) {
      await insertRow(c, 'contact_messages', {
        property_id: ID.property,
        name: m.name,
        email: m.email,
        phone: null,
        topic: m.topic,
        preferred_dates: null,
        message: m.message,
        locale: m.locale,
        status: m.status,
        created_at: new Date(now.getTime() - randInt(rng, 2, 72) * 3_600_000).toISOString(),
        handled_at: m.status === 'resolved' ? new Date(now.getTime() - 24 * 3_600_000).toISOString() : null,
      });
    }

    // ── Notifications ──
    const notifs = [
      { kind: 'booking', severity: 'success', title: 'New direct booking from the website', body: 'A new reservation was confirmed online. Check today’s arrivals timeline.', link: '/reservations', roles: ['general_manager', 'reservations_manager', 'front_desk'] },
      { kind: 'channel', severity: 'warning', title: 'Booking.com is not connected', body: 'New connectivity providers are paused. Bookings from this channel are handled in manual mode.', link: '/distribution', roles: ['general_manager', 'integration_admin'] },
      { kind: 'maintenance', severity: 'critical', title: 'Urgent ticket: bathroom leak in A-G-110', body: 'The unit is out of order until the floor repair is completed.', link: '/maintenance', roles: ['general_manager', 'maintenance_manager', 'front_desk'] },
      { kind: 'payment', severity: 'warning', title: 'Outstanding balances need attention', body: 'Several checked-in and arriving reservations still carry a balance.', link: '/finance', roles: ['general_manager', 'finance', 'front_desk'] },
      { kind: 'housekeeping', severity: 'info', title: 'Departure cleaning queue ready', body: 'Today’s departure tasks have been assigned. Inspections are pending sign-off.', link: '/housekeeping', roles: ['general_manager', 'housekeeping_supervisor', 'housekeeper'] },
    ];
    for (const n of notifs) {
      await insertRow(c, 'notifications', {
        property_id: ID.property,
        audience_roles: new PgArray(n.roles),
        kind: n.kind,
        severity: n.severity,
        title: n.title,
        body: n.body,
        link: n.link,
        created_at: new Date(now.getTime() - randInt(rng, 1, 20) * 3_600_000).toISOString(),
      });
    }

    // ── Sync jobs & webhook inbox (mock activity) ──
    const mockCh = channelByCode.get('mock_ota')!;
    const bcCh = channelByCode.get('booking_com')!;
    const syncJobs = [
      { ch: mockCh, direction: 'inbound', operation: 'pull_reservations', status: 'succeeded', result: { imported: 2, checkedAt: new Date(now.getTime() - 6 * 60_000).toISOString() }, error: null, started: new Date(now.getTime() - 6 * 60_000) },
      { ch: mockCh, direction: 'outbound', operation: 'push_availability', status: 'succeeded', result: { pushed: 5, mode: 'mock' }, error: null, started: new Date(now.getTime() - 6 * 60_000) },
      { ch: mockCh, direction: 'outbound', operation: 'push_rates', status: 'succeeded', result: { pushed: 20, mode: 'mock' }, error: null, started: new Date(now.getTime() - 3 * 3600_000) },
      { ch: bcCh, direction: 'outbound', operation: 'push_availability', status: 'skipped', result: { reason: 'Connector disabled — provider approval required' }, error: 'Connector not approved for live sync.', started: new Date(now.getTime() - 24 * 3600_000) },
    ];
    for (const j of syncJobs) {
      await insertRow(c, 'sync_jobs', {
        property_id: ID.property,
        channel_id: j.ch.id,
        direction: j.direction,
        operation: j.operation,
        status: j.status,
        payload: { mock: true },
        result: j.result,
        attempts: 1,
        last_error: j.error,
        started_at: j.started.toISOString(),
        finished_at: new Date(j.started.getTime() + 900).toISOString(),
        created_at: j.started.toISOString(),
      });
    }
    await insertRow(c, 'webhook_inbox', {
      provider: 'mock_ota',
      event_id: `evt_${randomHex(6)}`,
      payload_hash: randomHex(32),
      payload: { type: 'reservation.created', externalRef: 'MOC-000001' },
      status: 'processed',
      received_at: new Date(now.getTime() - 6 * 60_000).toISOString(),
      processed_at: new Date(now.getTime() - 6 * 60_000 + 400).toISOString(),
    });
    await insertRow(c, 'webhook_inbox', {
      provider: 'booking_com',
      event_id: `evt_${randomHex(6)}`,
      payload_hash: randomHex(32),
      payload: { type: 'ping' },
      status: 'rejected',
      received_at: new Date(now.getTime() - 26 * 3600_000).toISOString(),
      error: 'No signing secret configured — provider not connected.',
    });

    // ── Email outbox samples ──
    await c.query(
      `INSERT INTO email_outbox (property_id, to_email, to_name, subject, body_text, kind, status, attempts, created_at, sent_at)
       VALUES
       ($1, 'guest001@example.test', 'Guest 001', 'Your stay at Lunja Village — welcome information', 'Dear guest, we look forward to welcoming you. Check-in from 15:00, check-out before 11:00.', 'transactional', 'sent', 1, now() - interval '2 days', now() - interval '2 days'),
       ($1, 'guest002@example.test', 'Guest 002', 'Your booking confirmation', 'Thank you for booking directly with Lunja Village. Your booking is confirmed.', 'transactional', 'sent', 1, now() - interval '1 day', now() - interval '1 day')`,
      [ID.property],
    );

    // ── Sample audit trail ──
    const audits = [
      { action: 'rate_calendar.update', entityType: 'rate_calendar', summary: 'Seasonal summer rates applied to all unit types', email: 'reservations@lunja.local' },
      { action: 'block.create', entityType: 'availability_block', summary: 'Owner-use block created for A-S-069', email: 'gm@lunja.local' },
      { action: 'ticket.update', entityType: 'maintenance_ticket', summary: 'Ticket moved to in progress', email: 'maintenance@lunja.local' },
      { action: 'reservation.payment', entityType: 'reservation', summary: 'Payment recorded at the front desk', email: 'finance@lunja.local' },
      { action: 'settings.update', entityType: 'property_settings', summary: 'Invoice footer updated', email: 'gm@lunja.local' },
    ];
    for (const a of audits) {
      await writeAudit(c, {
        propertyId: ID.property,
        actorEmail: a.email,
        actorType: 'user',
        action: a.action,
        entityType: a.entityType,
        summary: a.summary,
        diff: { note: 'seeded audit entry' },
        createdAt: new Date(now.getTime() - randInt(rng, 2, 50) * 3_600_000).toISOString(),
      });
    }

    // ── Jobs ──
    await enqueueJob(c, 'email.send', {}, { dedupeKey: 'email.send' });
    await enqueueJob(c, 'housekeeping.plan', {}, { dedupeKey: 'housekeeping.plan', runAt: new Date(now.getTime() + 60_000) });

    await writeAudit(c, {
      propertyId: ID.property,
      actorEmail: 'system@lunja.local',
      actorType: 'system',
      action: 'system.seed',
      entityType: 'property',
      entityId: ID.property,
      summary: `Synthetic seed complete: ${summary.units} units, ${summary.reservations} reservations, ${summary.payments} payments`,
    });
  });

  return summary;
}

// Allow running directly: `tsx src/db/seed.ts`
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  seedDatabase()
    .then((s) => {
      console.log('[seed] complete:', JSON.stringify(s));
      console.log(`[seed] demo staff accounts (password: ${DEMO_PASSWORD}):`);
      for (const u of DEMO_USERS) console.log(`  ${u.role.padEnd(24)} ${u.email}`);
    })
    .catch((err) => {
      console.error('[seed] failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closePool();
    });
}
