import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isoDate, type AlertItem, type OverviewData } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { num, ok, parse } from '../../lib/http.js';
import { addDays, daysBetween, todayInTz, zonedMidnightToUtc } from '../../lib/time.js';
import {
  divRound,
  formatMAD,
  queryReservationSummaries,
  resolvePeriod,
  safePct,
} from '../operations-shared.js';

const querySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

const SEVERITY_RANK: Record<AlertItem['severity'], number> = { critical: 0, warning: 1, info: 2 };

export async function overviewRoutes(app: FastifyInstance): Promise<void> {
  app.get('/overview', { preHandler: [requireAuth, requirePermission('overview:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const canPii = hasPermission(request, 'guests:pii');
    const q = parse(querySchema, request.query ?? {});
    const { from, to } = resolvePeriod(q, tz, { defaultDays: 30, maxSpanDays: 92 });
    const today = todayInTz(tz);
    const daysInPeriod = daysBetween(from, to) + 1;
    const db = getPool();

    const propRes = await db.query(`SELECT name, currency FROM properties WHERE id = $1`, [propertyId]);
    const prop = propRes.rows[0];
    if (!prop) throw Errors.notFound('Property');

    const activeUnits = num(
      (await db.query(`SELECT count(*)::int AS n FROM units WHERE property_id = $1 AND status = 'active'`, [propertyId])).rows[0]?.n,
    );

    const todaySold = num(
      (
        await db.query(
          `SELECT COALESCE(SUM(ri.quantity), 0)::int AS sold
             FROM reservation_items ri
             JOIN reservations r ON r.id = ri.reservation_id
            WHERE ri.property_id = $1 AND ri.active
              AND r.status IN ('pending', 'confirmed', 'checked_in')
              AND ri.check_in <= $2::date AND ri.check_out > $2::date`,
          [propertyId, today],
        )
      ).rows[0]?.sold,
    );

    const agg = (
      await db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN r.check_in BETWEEN $2::date AND $3::date
                              AND r.status IN ('confirmed', 'checked_in', 'checked_out', 'pending')
                             THEN r.room_total_minor - r.discount_minor ELSE 0 END), 0)::int AS room_revenue,
           COALESCE(SUM(CASE WHEN r.check_in BETWEEN $2::date AND $3::date
                              AND r.status IN ('confirmed', 'checked_in', 'checked_out', 'pending')
                             THEN r.nights * r.rooms ELSE 0 END), 0)::int AS room_nights,
           COUNT(*) FILTER (WHERE r.check_in = $4::date AND r.status IN ('pending', 'confirmed'))::int AS arrivals_today,
           COUNT(*) FILTER (WHERE r.check_out = $4::date AND r.status IN ('confirmed', 'checked_in'))::int AS departures_today,
           COUNT(*) FILTER (WHERE r.status = 'checked_in' AND r.check_in <= $4::date AND r.check_out > $4::date)::int AS in_house_today,
           COUNT(*) FILTER (WHERE r.status = 'confirmed' AND r.check_in > $4::date)::int AS confirmed_future,
           COUNT(*) FILTER (WHERE r.status = 'cancelled' AND r.cancelled_at IS NOT NULL
                              AND (r.cancelled_at AT TIME ZONE $5)::date BETWEEN $2::date AND $3::date)::int AS cancelled_period,
           COUNT(*) FILTER (WHERE r.status = 'no_show' AND r.check_in BETWEEN $2::date AND $3::date)::int AS no_show_period,
           COUNT(*) FILTER (WHERE r.status IN ('confirmed', 'checked_in') AND r.paid_minor < r.total_minor)::int AS unpaid_count,
           COALESCE(SUM(CASE WHEN r.status IN ('pending', 'confirmed', 'checked_in') AND r.paid_minor < r.total_minor
                             THEN r.total_minor - r.paid_minor ELSE 0 END), 0)::int AS outstanding
          FROM reservations r
         WHERE r.property_id = $1`,
        [propertyId, from, to, today, tz],
      )
    ).rows[0] ?? {};

    const periodStart = zonedMidnightToUtc(from, tz);
    const periodEnd = zonedMidnightToUtc(addDays(to, 1), tz);
    const collected = num(
      (
        await db.query(
          `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net
             FROM payments
            WHERE property_id = $1 AND status = 'completed'
              AND received_at >= $2 AND received_at < $3`,
          [propertyId, periodStart, periodEnd],
        )
      ).rows[0]?.net,
    );

    // Revenue series: cap at the last 60 days when the period is longer.
    let seriesFrom = from;
    if (daysInPeriod > 60) seriesFrom = addDays(to, -59);
    const seriesRes = await db.query(
      `WITH days AS (
         SELECT gs::date AS date FROM generate_series($2::date, $3::date, interval '1 day') gs
       ),
       sold AS (
         SELECT n.date, COALESCE(SUM(x.quantity), 0)::int AS sold
           FROM days n
           LEFT JOIN (
             SELECT ri.quantity, ri.check_in, ri.check_out
               FROM reservation_items ri
               JOIN reservations r ON r.id = ri.reservation_id
              WHERE ri.property_id = $1 AND ri.active
                AND r.status IN ('pending', 'confirmed', 'checked_in')
                AND ri.check_in <= $3::date AND ri.check_out > $2::date
           ) x ON x.check_in <= n.date AND x.check_out > n.date
          GROUP BY n.date
       ),
       rev AS (
         SELECT r.check_in AS date,
                COALESCE(SUM(r.room_total_minor - r.discount_minor), 0)::int AS revenue
           FROM reservations r
          WHERE r.property_id = $1
            AND r.check_in BETWEEN $2::date AND $3::date
            AND r.status IN ('confirmed', 'checked_in', 'checked_out', 'pending')
          GROUP BY r.check_in
       )
       SELECT to_char(s.date, 'YYYY-MM-DD') AS date, s.sold, COALESCE(rv.revenue, 0)::int AS revenue
         FROM sold s
         LEFT JOIN rev rv ON rv.date = s.date
        ORDER BY s.date`,
      [propertyId, seriesFrom, to],
    );
    const revenueSeries = seriesRes.rows.map((r) => ({
      date: r.date as string,
      revenueMinor: num(r.revenue),
      occupancyPercent: safePct(num(r.sold), activeUnits),
    }));

    const channelRes = await db.query(
      `SELECT r.channel_code,
              COALESCE(ch.name, r.channel_code) AS channel_name,
              count(*)::int AS bookings,
              COALESCE(SUM(r.room_total_minor - r.discount_minor), 0)::int AS revenue_minor
         FROM reservations r
         LEFT JOIN channels ch ON ch.id = r.channel_id
        WHERE r.property_id = $1
          AND r.check_in BETWEEN $2::date AND $3::date
          AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
        GROUP BY r.channel_code, COALESCE(ch.name, r.channel_code)
        ORDER BY revenue_minor DESC, channel_name ASC`,
      [propertyId, from, to],
    );
    const channelMix = channelRes.rows.map((r) => ({
      channelCode: r.channel_code as string,
      channelName: r.channel_name as string,
      bookings: num(r.bookings),
      revenueMinor: num(r.revenue_minor),
    }));

    const hkStatusRes = await db.query(
      `SELECT housekeeping_status, count(*)::int AS n FROM units WHERE property_id = $1 GROUP BY housekeeping_status`,
      [propertyId],
    );
    const hkCounts: Record<string, number> = {};
    for (const row of hkStatusRes.rows) hkCounts[row.housekeeping_status as string] = num(row.n);
    const housekeeping = {
      dirty: hkCounts.dirty ?? 0,
      inProgress: hkCounts.in_progress ?? 0,
      clean: hkCounts.clean ?? 0,
      inspected: hkCounts.inspected ?? 0,
      outOfService: hkCounts.out_of_service ?? 0,
    };

    const housekeepingPending = num(
      (
        await db.query(
          `SELECT count(*)::int AS n FROM housekeeping_tasks
            WHERE property_id = $1 AND due_date = $2::date AND status IN ('pending', 'in_progress')`,
          [propertyId, today],
        )
      ).rows[0]?.n,
    );

    const ticketsRes = await db.query(
      `SELECT title, description, location, category, priority
         FROM maintenance_tickets
        WHERE property_id = $1 AND status IN ('open', 'in_progress')
        ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
                 created_at DESC`,
      [propertyId],
    );
    const maintenanceOpen = ticketsRes.rows.length;

    const channelStats = (
      await db.query(
        `SELECT
           count(*) FILTER (WHERE ca.status = 'pending_approval')::int AS pending_count,
           count(*) FILTER (
             WHERE ca.status = 'mock' AND ch.connector_type = 'mock'
               AND (ca.last_sync_at IS NULL OR ca.last_sync_at < now() - interval '45 minutes')
           )::int AS stale_mock_count
           FROM channel_accounts ca
           JOIN channels ch ON ch.id = ca.channel_id
          WHERE ca.property_id = $1`,
        [propertyId],
      )
    ).rows[0] ?? {};
    const pendingChannels = num(channelStats.pending_count);
    const staleMock = num(channelStats.stale_mock_count);

    const reservations = await Promise.all([
      queryReservationSummaries(db, propertyId, canPii, {
        where: `r.check_in = $2::date AND r.status IN ('pending', 'confirmed', 'checked_in')`,
        params: [today],
        orderBy: `r.check_in ASC, g.last_name ASC, g.first_name ASC`,
      }),
      queryReservationSummaries(db, propertyId, canPii, {
        where: `r.check_out = $2::date AND r.status IN ('confirmed', 'checked_in')`,
        params: [today],
        orderBy: `r.check_out ASC, g.last_name ASC, g.first_name ASC`,
      }),
      queryReservationSummaries(db, propertyId, canPii, {
        where: `r.status IN ('pending', 'confirmed', 'checked_in') AND r.paid_minor < r.total_minor`,
        orderBy: `r.check_in ASC, r.created_at ASC`,
        limit: 6,
      }),
    ]);
    const [arrivalsList, departuresList, outstandingList] = reservations;

    const unpaidCount = num(agg.unpaid_count);
    const outstandingMinor = num(agg.outstanding);
    const alerts: AlertItem[] = [];
    if (unpaidCount > 0) {
      alerts.push({
        kind: 'payment',
        severity: 'warning',
        title: `${unpaidCount} reservations with an outstanding balance`,
        body: `${formatMAD(outstandingMinor)} to collect`,
        link: '/finance',
      });
    }
    const urgentHigh = ticketsRes.rows.filter((t) => t.priority === 'urgent' || t.priority === 'high').slice(0, 2);
    for (const t of urgentHigh) {
      const urgent = t.priority === 'urgent';
      alerts.push({
        kind: 'maintenance',
        severity: urgent ? 'critical' : 'warning',
        title: `${urgent ? 'Urgent' : 'High-priority'} maintenance — ${String(t.title)}`,
        body: t.location ? `${String(t.location)} · ${String(t.category)} ticket still open` : `${String(t.category)} ticket still open`,
        link: '/maintenance',
      });
    }
    if (pendingChannels > 0) {
      alerts.push({
        kind: 'channel',
        severity: 'info',
        title: `${pendingChannels} distribution channels are not connected — manual mode only`,
        body: 'Provider approval is still pending for these channels.',
        link: '/distribution',
      });
    }
    if (staleMock > 0) {
      alerts.push({
        kind: 'channel',
        severity: 'warning',
        title: 'Mock channel sync is stale',
        body: 'The mock connector has not synchronised in the last 45 minutes.',
        link: '/distribution',
      });
    }
    if (housekeeping.dirty > 0) {
      alerts.push({
        kind: 'housekeeping',
        severity: 'info',
        title: `${housekeeping.dirty} units waiting to be cleaned`,
        body: 'Housekeeping still has dirty units to turn over.',
        link: '/housekeeping',
      });
    }
    alerts.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

    const roomRevenueMinor = num(agg.room_revenue);
    const roomNights = num(agg.room_nights);
    const data: OverviewData = {
      date: today,
      period: { from, to },
      propertyName: prop.name as string,
      kpis: {
        occupancyPercent: safePct(todaySold, activeUnits),
        unitsSold: todaySold,
        unitsAvailable: activeUnits,
        adrMinor: divRound(roomRevenueMinor, roomNights),
        revparMinor: divRound(roomRevenueMinor, activeUnits * daysInPeriod),
        roomRevenueMinor,
        collectedMinor: collected,
        outstandingMinor,
        arrivalsToday: num(agg.arrivals_today),
        departuresToday: num(agg.departures_today),
        inHouseToday: num(agg.in_house_today),
        confirmedFuture: num(agg.confirmed_future),
        cancelledPeriod: num(agg.cancelled_period),
        noShowPeriod: num(agg.no_show_period),
        unpaidCount,
        housekeepingPending,
        maintenanceOpen,
      },
      revenueSeries,
      channelMix,
      arrivalsList,
      departuresList,
      housekeeping,
      alerts: alerts.slice(0, 6),
      outstandingList,
    };
    return ok(data);
  });
}
