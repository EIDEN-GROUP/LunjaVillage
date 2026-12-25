import type { FastifyInstance, FastifyRequest } from 'fastify';
import { bookingComEmailAutomationSchema } from '@lunja/contracts';
import { importBookingComEmail } from '../../lib/bookingcom-email-import.js';
import { parse } from '../../lib/http.js';
import { getPool } from '../../db/pool.js';
import { env } from '../../env.js';
import { timingSafeEqualString } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ok } from '../../lib/http.js';
import { loc } from '../../lib/pricing.js';
import { addDays, daysBetween, todayInTz } from '../../lib/time.js';
import { getAllocationBoard } from '../../lib/allocations.js';

/**
 * Machine-to-machine automation endpoints (used by n8n workflows: schedule, HTTP Request node).
 * Authentication: `Authorization: Bearer <AUTOMATION_TOKEN>` — not a staff session, no cookies/CSRF.
 */

function requireAutomationToken(request: FastifyRequest): void {
  const header = request.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token || !timingSafeEqualString(token, env.automationToken)) {
    throw Errors.unauthorized('A valid automation token is required');
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function automationRoutes(app: FastifyInstance): Promise<void> {
  app.get('/automation/ping', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (request) => {
    requireAutomationToken(request);
    return ok({ ok: true, service: 'lunja-automation', time: new Date().toISOString() });
  });

  /**
   * Daily operations briefing for n8n (arrivals, departures, occupancy, unpaid balances, housekeeping,
   * maintenance, alerts). Returns the next 7 days summary counts as well. `?date=YYYY-MM-DD` defaults to
   * today in the property timezone.
   */
  app.get('/automation/briefing', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (request) => {
    requireAutomationToken(request);
    const q = (request.query ?? {}) as { date?: string };
    if (q.date && !DATE_RE.test(q.date)) throw Errors.validation([{ path: 'date', message: 'Expected YYYY-MM-DD' }]);

    const db = getPool();
    const propRes = await db.query(`SELECT id, code, name, timezone, currency FROM properties WHERE status = 'active' ORDER BY created_at LIMIT 1`);
    const prop = propRes.rows[0];
    if (!prop) throw Errors.notFound('Property');
    const propertyId = prop.id as string;
    const tz = prop.timezone as string;
    const currency = String(prop.currency).trim();
    const date = q.date ?? todayInTz(tz);
    const next7 = addDays(date, 7);

    const [arrivalsRes, departuresRes, countersRes, unpaidRes, hkRes, ticketsRes, availRes] = await Promise.all([
      db.query(
        `SELECT r.reference, r.status, r.payment_status, r.nights, r.adults, r.children, r.total_minor, r.paid_minor,
                g.first_name || ' ' || g.last_name AS guest_name,
                ut.name_fr, ut.name_en, ut.name_ar,
                (r.unit_id IS NOT NULL) AS unit_assigned,
                (SELECT u.code FROM units u WHERE u.id = r.unit_id) AS unit_code
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
           JOIN unit_types ut ON ut.id = r.unit_type_id
          WHERE r.property_id = $1 AND r.check_in = $2::date AND r.status IN ('pending', 'confirmed', 'checked_in')
          ORDER BY guest_name`,
        [propertyId, date],
      ),
      db.query(
        `SELECT r.reference, r.status, r.payment_status, r.nights, r.total_minor, r.paid_minor,
                g.first_name || ' ' || g.last_name AS guest_name,
                ut.name_fr, ut.name_en, ut.name_ar
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
           JOIN unit_types ut ON ut.id = r.unit_type_id
          WHERE r.property_id = $1 AND r.check_out = $2::date AND r.status IN ('confirmed', 'checked_in', 'checked_out')
          ORDER BY guest_name`,
        [propertyId, date],
      ),
      db.query(
        `SELECT
           (SELECT count(*)::int FROM reservations WHERE property_id = $1 AND status = 'checked_in' AND check_in <= $2::date AND check_out > $2::date) AS in_house,
           (SELECT count(*)::int FROM units WHERE property_id = $1 AND status = 'active') AS active_units,
           (SELECT COALESCE(SUM(ri.quantity), 0)::int FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
             WHERE ri.property_id = $1 AND ri.active AND r.status IN ('pending', 'confirmed', 'checked_in')
               AND ri.check_in <= $2::date AND ri.check_out > $2::date) AS sold_tonight`,
        [propertyId, date],
      ),
      db.query(
        `SELECT count(*)::int AS n, COALESCE(SUM(total_minor - paid_minor), 0)::int AS total
           FROM reservations
          WHERE property_id = $1 AND status IN ('pending', 'confirmed', 'checked_in') AND total_minor > paid_minor`,
        [propertyId],
      ),
      db.query(
        `SELECT
           (SELECT count(*)::int FROM housekeeping_tasks WHERE property_id = $1 AND due_date <= $2::date AND status IN ('pending', 'in_progress')) AS pending_tasks,
           (SELECT count(*)::int FROM units WHERE property_id = $1 AND housekeeping_status = 'dirty') AS dirty_units,
           (SELECT count(*)::int FROM units WHERE property_id = $1 AND housekeeping_status = 'in_progress') AS in_progress_units`,
        [propertyId, date],
      ),
      db.query(
        `SELECT count(*) FILTER (WHERE status IN ('open', 'in_progress'))::int AS open_tickets,
                count(*) FILTER (WHERE status IN ('open', 'in_progress') AND priority = 'urgent')::int AS urgent_tickets
           FROM maintenance_tickets WHERE property_id = $1`,
        [propertyId],
      ),
      db.query(
        `WITH sold AS (
           SELECT ri.unit_type_id, d::date AS night, SUM(ri.quantity)::int AS qty
             FROM reservation_items ri
             JOIN reservations rr ON rr.id = ri.reservation_id
             CROSS JOIN LATERAL generate_series(GREATEST(ri.check_in, $2::date), LEAST(ri.check_out, $3::date) - 1, interval '1 day') d
            WHERE ri.property_id = $1 AND ri.active AND rr.status IN ('pending', 'confirmed', 'checked_in')
              AND ri.check_in < $3::date AND ri.check_out > $2::date
            GROUP BY ri.unit_type_id, d
         ), capacity AS (
           SELECT unit_type_id, count(*)::int AS units FROM units
            WHERE property_id = $1 AND status = 'active' GROUP BY unit_type_id
         ), over_nights AS (
           SELECT s.unit_type_id, s.night
             FROM sold s JOIN capacity c ON c.unit_type_id = s.unit_type_id
            WHERE s.qty > c.units
         )
         SELECT count(DISTINCT r.id)::int AS n
           FROM over_nights o
           JOIN reservations r ON r.property_id = $1 AND r.unit_type_id = o.unit_type_id
            AND r.status IN ('pending', 'confirmed', 'checked_in')
            AND r.check_in <= o.night AND r.check_out > o.night`,
        [propertyId, date, next7],
      ),
    ]);

    const arrivalsList = arrivalsRes.rows.map((r) => ({
      reference: r.reference as string,
      guestName: r.guest_name as string,
      unitType: loc(r.name_fr, r.name_en, r.name_ar),
      nights: Number(r.nights),
      adults: Number(r.adults),
      children: Number(r.children),
      status: r.status as string,
      paymentStatus: r.payment_status as string,
      balanceMinor: Math.max(0, Number(r.total_minor) - Number(r.paid_minor)),
      unitAssigned: Boolean(r.unit_assigned),
      unitCode: (r.unit_code as string | null) ?? null,
    }));
    const departuresList = departuresRes.rows.map((r) => ({
      reference: r.reference as string,
      guestName: r.guest_name as string,
      unitType: loc(r.name_fr, r.name_en, r.name_ar),
      status: r.status as string,
      paymentStatus: r.payment_status as string,
      balanceMinor: Math.max(0, Number(r.total_minor) - Number(r.paid_minor)),
    }));

    const cRow = countersRes.rows[0];
    const activeUnits = Number(cRow.active_units);
    const soldTonight = Number(cRow.sold_tonight);
    const unpaid = unpaidRes.rows[0];
    const hk = hkRes.rows[0];
    const tickets = ticketsRes.rows[0];

    // Operating Model B pace: pools at/above the suggestion or critical threshold over the next 7 nights.
    const allocationBoard = await getAllocationBoard(db, propertyId, { from: date, to: next7 });
    let allocationSuggestPools = 0;
    let allocationCriticalPools = 0;
    for (const day of allocationBoard.days) {
      for (const t of day.types) {
        if (t.mode !== 'allocated') continue;
        for (const p of t.pools) {
          if (p.level === 'suggest') allocationSuggestPools += 1;
          else if (p.level === 'critical' || (p.level === 'stop_sell' && p.consumed > 0)) allocationCriticalPools += 1;
        }
      }
    }

    const alerts: string[] = [];
    if (allocationCriticalPools > 0) {
      alerts.push(`${allocationCriticalPools} channel pool(s) at critical occupancy (≥ ${allocationBoard.settings.criticalPercent}%) — consider stop-sell or a transfer.`);
    }
    if (Number(unpaid.n) > 0) alerts.push(`${unpaid.n} reservation(s) with an outstanding balance (${(Number(unpaid.total) / 100).toFixed(2)} ${currency}).`);
    if (Number(tickets.urgent_tickets) > 0) alerts.push(`${tickets.urgent_tickets} urgent maintenance ticket(s) still open.`);
    if (Number(hk.dirty_units) > 0) alerts.push(`${hk.dirty_units} unit(s) waiting to be cleaned.`);
    if (availRes.rows[0] && Number(availRes.rows[0].n) > 0) alerts.push(`${availRes.rows[0].n} reservation(s) flagged as overbooking risk in the next 7 days.`);

    return ok({
      date,
      generatedAt: new Date().toISOString(),
      property: { code: prop.code as string, name: prop.name as string, timezone: tz, currency },
      summary: {
        arrivals: arrivalsList.length,
        departures: departuresList.length,
        inHouse: Number(cRow.in_house),
        occupancyPercent: activeUnits > 0 ? Math.round((soldTonight / activeUnits) * 100) : 0,
        unpaidCount: Number(unpaid.n),
        unpaidTotalMinor: Number(unpaid.total),
        housekeepingPending: Number(hk.pending_tasks),
        dirtyUnits: Number(hk.dirty_units),
        inProgressUnits: Number(hk.in_progress_units),
        maintenanceOpen: Number(tickets.open_tickets),
        urgentTickets: Number(tickets.urgent_tickets),
        allocationSuggestPools,
        allocationCriticalPools,
      },
      arrivalsList,
      departuresList,
      alerts,
      lookahead: { until: next7, overbookingRisk: Number(availRes.rows[0]?.n ?? 0) },
    });
  });

  /**
   * OTA (Booking.com / Expedia) email tracking for automation (e.g. an n8n Gmail/IMAP trigger → HTTP Request node).
   * Body: `{ raw }` (full RFC 5322 email source) or `{ from?, subject?, text }` (email fields from the mail node).
   * Idempotent per Message-ID and per Booking.com booking number.
   */
  const inboundEmail = async (request: FastifyRequest) => {
    requireAutomationToken(request);
    const input = parse(bookingComEmailAutomationSchema, request.body ?? {});
    const raw = input.raw ?? `From: ${input.from ?? 'noreply@booking.com'}\nSubject: ${input.subject ?? 'Booking.com notification'}\n\n${input.text ?? ''}`;
    const prop = await getPool().query(`SELECT id FROM properties WHERE status = 'active' ORDER BY created_at LIMIT 1`);
    const propertyId = prop.rows[0]?.id as string | undefined;
    if (!propertyId) throw Errors.notFound('Property');
    const outcome = await importBookingComEmail(getPool(), propertyId, { id: null, email: 'automation@lunja.local' }, {
      raw,
      defaultUnitTypeId: input.defaultUnitTypeId ?? null,
      defaultRatePlanId: input.defaultRatePlanId ?? null,
      source: 'automation',
    });
    return ok(outcome);
  };
  // OTA email tracking for n8n / mail rules. The channel (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee) is detected from the email.
  for (const path of ['/automation/inbox/ota', '/automation/inbox/bookingcom', '/automation/inbox/expedia', '/automation/inbox/airbnb', '/automation/inbox/agoda', '/automation/inbox/accor', '/automation/inbox/ezee']) {
    app.post(path, { bodyLimit: 2_000_000, config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, inboundEmail);
  }

}

void daysBetween;
