import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app.js';
import { runMigrations } from '../src/db/migrate.js';
import { closePool, getPool, query, tx } from '../src/db/pool.js';
import { hashPassword } from '../src/lib/crypto.js';
import { DEMO_PASSWORD } from '../src/db/seed-data.js';

export const TEST_ORIGIN = 'http://localhost:5174';
export const TEST_PASSWORD = DEMO_PASSWORD;

export const FIXTURE = {
  orgId: '00000000-0000-4000-8000-000000000001',
  propertyId: '00000000-0000-4000-8000-000000000010',
  unitTypeId: '10000000-0000-4000-8000-000000000101',
  unitTypeId2: '10000000-0000-4000-8000-000000000102',
  rateFlexId: '20000000-0000-4000-8000-000000000201',
  rateNonRefId: '20000000-0000-4000-8000-000000000202',
  channelWebsiteId: '30000000-0000-4000-8000-000000000501',
  channelFrontDeskId: '30000000-0000-4000-8000-000000000502',
  channelMockId: '30000000-0000-4000-8000-000000000504',
  channelPhoneId: '30000000-0000-4000-8000-000000000503',
  channelBookingComId: '30000000-0000-4000-8000-000000000505',
  gmId: '60000000-0000-4000-8000-000000000001',
  resMgrId: '60000000-0000-4000-8000-000000000002',
  frontDeskId: '60000000-0000-4000-8000-000000000003',
  housekeepingSupId: '60000000-0000-4000-8000-000000000004',
  housekeeperId: '60000000-0000-4000-8000-000000000005',
  maintenanceId: '60000000-0000-4000-8000-000000000006',
  financeId: '60000000-0000-4000-8000-000000000007',
  integrationsId: '60000000-0000-4000-8000-000000000008',
  auditorId: '60000000-0000-4000-8000-000000000009',
  ownerId: '60000000-0000-4000-8000-000000000010',
} as const;

export type TestUserKey = 'gm' | 'resMgr' | 'frontDesk' | 'housekeepingSup' | 'housekeeper' | 'maintenance' | 'finance' | 'integrations' | 'auditor' | 'owner';

const USERS: { key: TestUserKey; id: string; email: string; name: string; role: string }[] = [
  { key: 'gm', id: FIXTURE.gmId, email: 'gm@lunja.local', name: 'Test GM', role: 'general_manager' },
  { key: 'resMgr', id: FIXTURE.resMgrId, email: 'reservations@lunja.local', name: 'Test Reservations', role: 'reservations_manager' },
  { key: 'frontDesk', id: FIXTURE.frontDeskId, email: 'frontdesk@lunja.local', name: 'Test Front Desk', role: 'front_desk' },
  { key: 'housekeepingSup', id: FIXTURE.housekeepingSupId, email: 'housekeeping@lunja.local', name: 'Test HK Supervisor', role: 'housekeeping_supervisor' },
  { key: 'housekeeper', id: FIXTURE.housekeeperId, email: 'housekeeper@lunja.local', name: 'Test Housekeeper', role: 'housekeeper' },
  { key: 'maintenance', id: FIXTURE.maintenanceId, email: 'maintenance@lunja.local', name: 'Test Maintenance', role: 'maintenance_manager' },
  { key: 'finance', id: FIXTURE.financeId, email: 'finance@lunja.local', name: 'Test Finance', role: 'finance' },
  { key: 'integrations', id: FIXTURE.integrationsId, email: 'integrations@lunja.local', name: 'Test Integrations', role: 'integration_admin' },
  { key: 'auditor', id: FIXTURE.auditorId, email: 'auditor@lunja.local', name: 'Test Auditor', role: 'auditor' },
  { key: 'owner', id: FIXTURE.ownerId, email: 'owner@lunja.local', name: 'Test Owner', role: 'owner' },
];

let migrated = false;
let appInstance: FastifyInstance | null = null;

export async function ensureTestDb(): Promise<void> {
  if (migrated) return;
  await runMigrations();
  migrated = true;
}

export async function getTestApp(): Promise<FastifyInstance> {
  await ensureTestDb();
  if (!appInstance) appInstance = await buildApp({ logger: false });
  return appInstance;
}

export async function closeTestApp(): Promise<void> {
  if (appInstance) {
    await appInstance.close();
    appInstance = null;
  }
  await closePool();
}

/** Wipe every table and install a small deterministic fixture (property + 8 + 4 units, 2 rate plans, users, channels). */
export async function resetTestDatabase(opts: { units?: number; unitsType2?: number } = {}): Promise<void> {
  await ensureTestDb();
  const units = opts.units ?? 8;
  const units2 = opts.unitsType2 ?? 4;
  const passwordHash = await hashPassword(TEST_PASSWORD);

  await tx(async (c) => {
    const tables = [
      'allocation_transfers', 'allocation_settings', 'channel_allocations', 'allocation_days', 'email_imports', 'worker_heartbeats', 'rate_limit_counters',
      'audit_events', 'notifications', 'notification_reads', 'jobs', 'email_outbox', 'sync_jobs', 'webhook_inbox', 'webhook_deliveries', 'webhook_endpoints', 'ical_feeds', 'contact_messages',
      'housekeeping_tasks', 'maintenance_tickets', 'invoice_counters', 'invoices', 'payments', 'cash_shifts', 'folio_lines', 'folios',
      'reservation_status_events', 'reservation_items', 'reservations', 'inventory_holds', 'idempotency_keys', 'guests',
      'availability_blocks', 'rate_calendar', 'rate_plans', 'promotions', 'channel_listings', 'channel_accounts', 'channels',
      'units', 'buildings', 'zones', 'unit_types', 'sessions', 'mfa_challenges', 'user_property_roles', 'users', 'roles',
      'property_settings', 'properties', 'organizations',
    ];
    await c.query(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
    await c.query(`ALTER SEQUENCE reservation_ref_seq RESTART WITH 1`);

    await c.query(`INSERT INTO organizations (id, name) VALUES ($1, 'Test Org')`, [FIXTURE.orgId]);
    await c.query(
      `INSERT INTO properties (id, organization_id, code, name, city, country, timezone, currency, default_locale, supported_locales)
       VALUES ($1, $2, 'LUNJA', 'Lunja Village Test', 'Imi Ouaddar', 'MA', 'Africa/Casablanca', 'MAD', 'fr', ARRAY['fr','en','ar'])`,
      [FIXTURE.propertyId, FIXTURE.orgId],
    );
    await c.query(
      `INSERT INTO property_settings (property_id, check_in_time, check_out_time, vat_rate_percent, tourist_tax_minor, deposit_percent, hold_ttl_minutes,
         pending_booking_ttl_hours, free_cancel_hours, booking_window_days, min_nights, max_nights, max_guests_per_booking, invoice_series, invoice_footer,
         terms_fr, terms_en, terms_ar, privacy_fr, privacy_en, privacy_ar, cancellation_policy_fr, cancellation_policy_en, cancellation_policy_ar)
       VALUES ($1, '15:00', '11:00', 10, 2200, 20, 20, 24, 48, 540, 1, 21, 8, 'FAC', 'Test footer',
         'Conditions FR', 'Terms EN', 'الشروط', 'Confidentialité FR', 'Privacy EN', 'الخصوصية', 'Annulation FR', 'Cancellation EN', 'الإلغاء')`,
      [FIXTURE.propertyId],
    );

    const roleRows: [string, string][] = [
      ['general_manager', FIXTURE.gmId], ['reservations_manager', FIXTURE.resMgrId], ['front_desk', FIXTURE.frontDeskId],
      ['housekeeping_supervisor', FIXTURE.housekeepingSupId], ['housekeeper', FIXTURE.housekeeperId], ['maintenance_manager', FIXTURE.maintenanceId],
      ['finance', FIXTURE.financeId], ['integration_admin', FIXTURE.integrationsId], ['auditor', FIXTURE.auditorId], ['owner', FIXTURE.ownerId],
    ];
    let i = 0;
    for (const [code] of roleRows) {
      i += 1;
      await c.query(`INSERT INTO roles (id, code, name, sort_order) VALUES ($1, $2, $3, $4)`, [`50000000-0000-4000-8000-${String(i).padStart(12, '0')}`, code, code, i]);
    }
    for (const u of USERS) {
      await c.query(`INSERT INTO users (id, email, password_hash, full_name, status) VALUES ($1, $2, $3, $4, 'active')`, [u.id, u.email, passwordHash, u.name]);
      await c.query(
        `INSERT INTO user_property_roles (user_id, property_id, role_id) SELECT $1, $2, id FROM roles WHERE code = $3`,
        [u.id, FIXTURE.propertyId, u.role],
      );
    }

    // Unit types
    const types = [
      { id: FIXTURE.unitTypeId, code: 'BUNG-GDN', slug: 'bungalow-garden', fr: 'Bungalow Jardin', en: 'Garden bungalow', base: 100000, n: units, prefix: 'B-G' },
      { id: FIXTURE.unitTypeId2, code: 'BUNG-POOL', slug: 'bungalow-pool', fr: 'Bungalow Piscine', en: 'Pool bungalow', base: 130000, n: units2, prefix: 'B-P' },
    ];
    for (const t of types) {
      await c.query(
        `INSERT INTO unit_types (id, property_id, code, slug, name_fr, name_en, name_ar, short_desc_fr, short_desc_en, short_desc_ar,
           capacity_adults, capacity_children, max_occupancy, bedrooms, beds, size_sqm, amenities, photos, base_rate_minor, extra_adult_minor, allocation_mode, active)
         VALUES ($1, $2, $3, $4, $5, $6, 'نوع', 'court', 'short', 'قصير', 4, 2, 4, 2, '1 queen + 2 twin', 75, '["air_conditioning"]', '[]', $7, 0, 'pooled', true)`,
        [t.id, FIXTURE.propertyId, t.code, t.slug, t.fr, t.en, t.base],
      );
      for (let k = 1; k <= t.n; k++) {
        await c.query(
          `INSERT INTO units (property_id, unit_type_id, code, status, housekeeping_status) VALUES ($1, $2, $3, 'active', 'clean')`,
          [FIXTURE.propertyId, t.id, `${t.prefix}-${String(k).padStart(3, '0')}`],
        );
      }
    }

    // Rate plans: flex (refundable, 48h) at base, nonref (-10%, non-refundable)
    await c.query(
      `INSERT INTO rate_plans (id, property_id, code, name_fr, name_en, name_ar, meal_plan, modifier_percent, adjustment_minor, refundable, cancellation_hours, penalty_percent, min_stay, active, sort_order)
       VALUES ($1, $2, 'flex', 'Flexible', 'Flexible', 'مرن', 'room_only', 0, 0, true, 48, 0, 1, true, 1),
              ($3, $2, 'nonref', 'Non remboursable', 'Non-refundable', 'غير قابل', 'room_only', -10, 0, false, 0, 100, 1, true, 2)`,
      [FIXTURE.rateFlexId, FIXTURE.propertyId, FIXTURE.rateNonRefId],
    );

    // Channels
    await c.query(
      `INSERT INTO channels (id, code, name, kind, commission_percent, connector_type, sort_order) VALUES
        ($1, 'website', 'Direct website', 'direct', 0, 'none', 1),
        ($2, 'front_desk', 'Front desk', 'manual', 0, 'none', 2),
        ($5, 'phone', 'Phone / email', 'manual', 0, 'none', 3),
        ($3, 'mock_ota', 'Mock OTA', 'connector', 12, 'mock', 4),
        ($4, 'booking_com', 'Booking.com', 'ota', 15, 'none', 5)`,
      [FIXTURE.channelWebsiteId, FIXTURE.channelFrontDeskId, FIXTURE.channelMockId, FIXTURE.channelBookingComId, FIXTURE.channelPhoneId],
    );
    await c.query(
      `INSERT INTO channel_accounts (property_id, channel_id, status) VALUES ($1, $2, 'active'), ($1, $3, 'active'), ($1, $4, 'mock'), ($1, $5, 'pending_approval'), ($1, $6, 'active')`,
      [FIXTURE.propertyId, FIXTURE.channelWebsiteId, FIXTURE.channelFrontDeskId, FIXTURE.channelMockId, FIXTURE.channelBookingComId, FIXTURE.channelPhoneId],
    );
    await c.query(
      `INSERT INTO channel_listings (property_id, channel_id, unit_type_id, external_listing_id, external_room_name)
       VALUES ($1, $2, $3, 'MOCK-1', 'Garden bungalow (mock)'),
              ($1, $4, $5, 'lunja-village', 'Bungalow-Garden View'),
              ($1, $4, $6, 'lunja-village', 'Bungalow-Pool View')`,
      [FIXTURE.propertyId, FIXTURE.channelMockId, FIXTURE.unitTypeId, FIXTURE.channelBookingComId, FIXTURE.unitTypeId, FIXTURE.unitTypeId2],
    );
    await c.query(
      `INSERT INTO ical_feeds (property_id, channel_id, name, token, direction) VALUES ($1, $2, 'Test iCal export', 'test-ical-token-1234567890', 'export')`,
      [FIXTURE.propertyId, FIXTURE.channelMockId],
    );
  });
}

export interface Session {
  cookie: string;
  headers: Record<string, string>;
  user: { id: string; email: string; roles: string[]; propertyId: string };
}

/** Sign in through the real /auth/login endpoint and return cookie + CSRF-safe headers. */
export async function loginAs(app: FastifyInstance, user: TestUserKey): Promise<Session> {
  const entry = USERS.find((u) => u.key === user)!;
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: TEST_ORIGIN, 'content-type': 'application/json' },
    payload: { email: entry.email, password: TEST_PASSWORD },
  });
  if (res.statusCode !== 200) throw new Error(`loginAs(${user}) failed: ${res.statusCode} ${res.body}`);
  const setCookie = res.headers['set-cookie'];
  const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  const cookie = String(cookieHeader ?? '').split(';')[0];
  return { cookie, headers: { cookie, origin: TEST_ORIGIN }, user: { id: entry.id, email: entry.email, roles: [entry.role], propertyId: FIXTURE.propertyId } };
}

export interface ApiCallOptions {
  as?: Session | null;
  body?: unknown;
  headers?: Record<string, string>;
  /** Override origin (defaults to TEST_ORIGIN for dashboard sessions, or APP origin for public calls). */
  origin?: string;
}

export async function call(app: FastifyInstance, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS', url: string, opts: ApiCallOptions = {}): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = {};
  if (opts.as) {
    headers.cookie = opts.as.cookie;
    headers.origin = opts.origin ?? TEST_ORIGIN;
  } else if (opts.origin) {
    headers.origin = opts.origin;
  }
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  Object.assign(headers, opts.headers ?? {});
  const injectOpts: InjectOptions = { method, url, headers };
  if (opts.body !== undefined) injectOpts.payload = opts.body as InjectOptions['payload'];
  return app.inject(injectOpts);
}

/** Parse a JSON body from an inject response. */
export function json<T = any>(res: LightMyRequestResponse): T {
  return JSON.parse(res.body) as T;
}

/** Days from today (property timezone) as YYYY-MM-DD. */
export function dayOffset(offset: number): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offset));
  return dt.toISOString().slice(0, 10);
}

/** Count rows helper for assertions. */
export async function countRows(table: string, where = '1=1', params: unknown[] = []): Promise<number> {
  const res = await query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, params);
  return Number(res.rows[0].n);
}

export function getDb() {
  return getPool();
}
