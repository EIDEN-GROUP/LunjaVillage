import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Db } from '../db/pool.js';
import { loc } from './pricing.js';
import { enqueueJob } from './notify.js';
import { toIso, toIsoOrNull } from './time.js';

/**
 * Outbound webhook outbox (n8n automation).
 *
 * Mutations call `emitWebhookEvent(tx, …)` inside the same transaction: one `webhook_deliveries` row is
 * created per subscribed endpoint and a `webhook.deliver` job is enqueued. The worker signs and POSTs
 * each delivery with HMAC-SHA256 + retries with backoff (see worker-lib.ts → deliverWebhooks).
 */

export const WEBHOOK_DELIVERY_JOB = 'webhook.deliver';

/** HMAC-SHA256 of `${timestamp}.${body}` — the same scheme used by Stripe-style webhooks. */
export function signWebhookPayload(secret: string, timestamp: string, body: string): string {
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

/**
 * Verification token sent in `X-Lunja-Token`. It is derived from the signing secret with a one-way HMAC so a
 * receiver (or anyone who captures a delivery) can check authenticity WITHOUT ever seeing the signing secret
 * that produces `X-Lunja-Signature`. The legacy behaviour (sending the raw secret) is intentionally gone.
 */
export function deriveWebhookToken(secret: string): string {
  return crypto.createHmac('sha256', secret).update('lunja.webhook.token.v1').digest('hex');
}

export function maskSecret(secret: string): string {
  return `••••••••${secret.slice(-4)}`;
}

/* ───────────────────────── Callback URL safety (SSRF guard) ───────────────────────── */

const BLOCKED_HOSTNAMES = new Set(['metadata.google.internal', 'metadata.goog', 'instance-data', 'metadata']);

function mappedIpv4(ip: string): string | null {
  const dotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return null;
}

export type WebhookTargetCheck = { ok: true; url: string } | { ok: false; reason: string };

/**
 * Validates a subscriber-supplied callback URL before it is stored or contacted (OWASP webhook SSRF guidance):
 * - http(s) only, no credentials in the URL;
 * - plain http:// only for loopback receivers (local n8n), remote receivers must use https://;
 * - metadata / instance hostnames and link-local, unspecified and carrier-grade-NAT addresses are always blocked;
 * - loopback, RFC1918 and IPv6 ULA are additionally blocked when `allowPrivate` is false.
 * The hostname is resolved and every returned address is checked; redirects are never followed by the worker.
 */
export async function checkWebhookTarget(url: string, opts: { allowPrivate: boolean }): Promise<WebhookTargetCheck> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return { ok: false, reason: 'Invalid URL' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'Only http:// and https:// URLs are supported' };
  if (u.username || u.password) return { ok: false, reason: 'Credentials in the URL are not allowed' };
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_HOSTNAMES.has(host)) return { ok: false, reason: 'Cloud metadata / instance hostnames are blocked' };
  const loopbackHost = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '::1';
  if (u.protocol === 'http:' && !loopbackHost) {
    return { ok: false, reason: 'Plain http:// is only allowed for loopback receivers (localhost / 127.0.0.1); remote receivers must use https://' };
  }

  let addresses: { address: string; family: number }[];
  if (net.isIP(host)) {
    addresses = [{ address: host, family: net.isIP(host) }];
  } else {
    try {
      addresses = await dns.lookup(host, { all: true, verbatim: true });
    } catch {
      return { ok: false, reason: 'Hostname cannot be resolved' };
    }
  }
  if (addresses.length === 0) return { ok: false, reason: 'Hostname cannot be resolved' };

  for (const entry of addresses) {
    const ip = entry.address;
    const v4 = mappedIpv4(ip) ?? (net.isIPv4(ip) ? ip : null);
    if (v4) {
      const [a, b] = v4.split('.').map(Number);
      if (a === 169 && b === 254) return { ok: false, reason: 'Link-local / cloud metadata addresses (169.254.0.0/16) are blocked' };
      if (a === 0) return { ok: false, reason: 'Unspecified addresses (0.0.0.0/8) are blocked' };
      if (a === 100 && b >= 64 && b <= 127) return { ok: false, reason: 'Carrier-grade NAT addresses (100.64.0.0/10) are blocked' };
      if (!opts.allowPrivate) {
        if (a === 127) return { ok: false, reason: 'Loopback receivers are blocked (WEBHOOK_ALLOW_PRIVATE_NETWORKS=false)' };
        if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
          return { ok: false, reason: 'Private network receivers are blocked (WEBHOOK_ALLOW_PRIVATE_NETWORKS=false)' };
        }
      }
    } else if (net.isIPv6(ip)) {
      const l = ip.toLowerCase();
      if (/^fe[89ab][0-9a-f]?:/.test(l)) return { ok: false, reason: 'IPv6 link-local addresses (fe80::/10) are blocked' };
      if (l === '::') return { ok: false, reason: 'Unspecified addresses (::) are blocked' };
      if (!opts.allowPrivate) {
        if (l === '::1') return { ok: false, reason: 'Loopback receivers are blocked (WEBHOOK_ALLOW_PRIVATE_NETWORKS=false)' };
        if (/^f[cd][0-9a-f]{0,2}:/.test(l)) return { ok: false, reason: 'Private IPv6 (fc00::/7) receivers are blocked (WEBHOOK_ALLOW_PRIVATE_NETWORKS=false)' };
      }
    }
  }
  return { ok: true, url: u.toString() };
}

export interface EmitWebhookArgs {
  propertyId: string;
  eventType: string;
  data: Record<string, unknown>;
  /** Stable id shared by all deliveries of the same event (retries keep it). */
  eventId?: string;
}

/**
 * Queue one delivery per active endpoint subscribed to `eventType` (or '*') and wake the worker.
 * Must be called inside the same transaction as the business mutation. Returns the number of deliveries queued.
 */
export async function emitWebhookEvent(db: Db, args: EmitWebhookArgs): Promise<number> {
  const endpoints = await db.query(
    `SELECT id FROM webhook_endpoints
      WHERE property_id = $1 AND active AND ('*' = ANY(events) OR $2 = ANY(events))`,
    [args.propertyId, args.eventType],
  );
  if (!endpoints.rowCount) return 0;

  const propRes = await db.query(`SELECT code, name, currency, timezone FROM properties WHERE id = $1`, [args.propertyId]);
  const p = propRes.rows[0] ?? {};
  const eventId = args.eventId ?? crypto.randomUUID();
  const payload = {
    id: `evt_${eventId}`,
    type: args.eventType,
    createdAt: new Date().toISOString(),
    property: {
      code: (p.code as string | null) ?? null,
      name: (p.name as string | null) ?? null,
      currency: p.currency ? String(p.currency).trim() : null,
      timezone: (p.timezone as string | null) ?? null,
    },
    data: args.data,
  };
  const payloadJson = JSON.stringify(payload);
  for (const ep of endpoints.rows) {
    await db.query(
      `INSERT INTO webhook_deliveries (endpoint_id, property_id, event_id, event_type, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [ep.id, args.propertyId, eventId, args.eventType, payloadJson],
    );
  }
  await enqueueJob(db, WEBHOOK_DELIVERY_JOB, {}, { dedupeKey: WEBHOOK_DELIVERY_JOB });
  return endpoints.rowCount ?? 0;
}

export interface ReservationEventRow {
  [key: string]: unknown;
}

/**
 * Canonical reservation payload for webhook consumers (n8n): flat, camelCase and self-describing.
 * Returns null when the reservation does not exist in the property.
 */
export async function getReservationEventData(
  db: Db,
  propertyId: string,
  reservationId: string,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown> | null> {
  const res = await db.query(
    `SELECT r.id, r.reference, r.status, r.payment_status, r.source, r.channel_code, r.external_ref,
            r.promo_code, r.check_in, r.check_out, r.nights, r.adults, r.children, r.rooms, r.currency,
            r.room_total_minor, r.discount_minor, r.vat_minor, r.tourist_tax_minor, r.extras_minor,
            r.total_minor, r.paid_minor, r.commission_minor, r.special_requests, r.internal_notes,
            r.checked_in_at, r.checked_out_at, r.cancelled_at, r.cancel_reason, r.created_at, r.updated_at,
            g.first_name, g.last_name, g.email, g.phone, g.country, g.preferred_language,
            ut.code AS ut_code, ut.slug AS ut_slug, ut.name_fr, ut.name_en, ut.name_ar,
            rp.code AS rp_code, rp.name_fr AS rp_fr, rp.name_en AS rp_en, rp.name_ar AS rp_ar, rp.meal_plan,
            u.code AS unit_code
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN unit_types ut ON ut.id = r.unit_type_id
       JOIN rate_plans rp ON rp.id = r.rate_plan_id
       LEFT JOIN units u ON u.id = r.unit_id
      WHERE r.id = $1 AND r.property_id = $2`,
    [reservationId, propertyId],
  );
  const r = res.rows[0];
  if (!r) return null;
  const totalMinor = Number(r.total_minor);
  const paidMinor = Number(r.paid_minor);
  const reservation = {
    id: r.id as string,
    reference: r.reference as string,
    status: r.status as string,
    paymentStatus: r.payment_status as string,
    source: r.source as string,
    channelCode: r.channel_code as string,
    externalRef: (r.external_ref as string | null) ?? null,
    promoCode: (r.promo_code as string | null) ?? null,
    checkIn: r.check_in as string,
    checkOut: r.check_out as string,
    nights: Number(r.nights),
    adults: Number(r.adults),
    children: Number(r.children),
    rooms: Number(r.rooms),
    unitType: {
      id: undefined as string | undefined,
      code: r.ut_code as string,
      slug: r.ut_slug as string,
      name: loc(r.name_fr as string, r.name_en as string, r.name_ar as string),
    },
    ratePlan: {
      code: r.rp_code as string,
      name: loc(r.rp_fr as string, r.rp_en as string, r.rp_ar as string),
      mealPlan: r.meal_plan as string,
    },
    unit: r.unit_code ? { code: r.unit_code as string } : null,
    guest: {
      firstName: r.first_name as string,
      lastName: r.last_name as string,
      fullName: `${r.first_name as string} ${r.last_name as string}`,
      email: (r.email as string | null) ?? null,
      phone: (r.phone as string | null) ?? null,
      country: (r.country as string | null) ?? null,
      preferredLanguage: r.preferred_language as string,
    },
    currency: String(r.currency).trim(),
    roomTotalMinor: Number(r.room_total_minor),
    discountMinor: Number(r.discount_minor),
    vatMinor: Number(r.vat_minor),
    touristTaxMinor: Number(r.tourist_tax_minor),
    extrasMinor: Number(r.extras_minor),
    totalMinor,
    paidMinor,
    balanceMinor: Math.max(0, totalMinor - paidMinor),
    commissionMinor: Number(r.commission_minor),
    specialRequests: (r.special_requests as string | null) ?? null,
    internalNotes: (r.internal_notes as string | null) ?? null,
    checkedInAt: toIsoOrNull(r.checked_in_at),
    checkedOutAt: toIsoOrNull(r.checked_out_at),
    cancelledAt: toIsoOrNull(r.cancelled_at),
    cancelReason: (r.cancel_reason as string | null) ?? null,
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  };
  return { reservation, ...extra };
}
