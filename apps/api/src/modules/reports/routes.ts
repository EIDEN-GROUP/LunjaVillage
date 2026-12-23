import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isoDate } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { ok, parse, sendCsv } from '../../lib/http.js';
import { toIso } from '../../lib/time.js';
import { csvMoney, divRound, num, resolvePeriod, safePct } from '../operations-shared.js';
import { buildReportData } from './service.js';

const summaryQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

const exportQuerySchema = z.object({
  report: z.enum(['reservations', 'revenue', 'occupancy', 'channels']),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export async function reportsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/reports/summary', { preHandler: [requireAuth, requirePermission('reports:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(summaryQuerySchema, request.query ?? {});
    const { from, to } = resolvePeriod(q, user.property.timezone, { defaultDays: 30, maxSpanDays: 365 });
    const data = await buildReportData(user.property.id, user.property.timezone, from, to);
    return ok(data.summary);
  });

  app.get('/reports/export', { preHandler: [requireAuth, requirePermission('reports:export')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const q = parse(exportQuerySchema, request.query ?? {});
    const { from, to } = resolvePeriod(q, tz, { defaultDays: 30, maxSpanDays: 365 });
    const db = getPool();

    let headers: string[];
    let rows: unknown[][];

    if (q.report === 'reservations') {
      headers = [
        'Reference',
        'Status',
        'Payment status',
        'Channel',
        'Guest',
        'Unit type',
        'Check-in',
        'Check-out',
        'Nights',
        'Adults',
        'Children',
        'Total',
        'Paid',
        'Balance',
        'Currency',
        'Created',
      ];
      const res = await db.query(
        `SELECT r.reference, r.status, r.payment_status, r.channel_code,
                (g.first_name || ' ' || g.last_name) AS guest_name,
                ut.code AS unit_type_code, r.check_in, r.check_out, r.nights, r.adults, r.children,
                r.total_minor, r.paid_minor, r.currency, r.created_at
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
           JOIN unit_types ut ON ut.id = r.unit_type_id
          WHERE r.property_id = $1 AND r.check_in BETWEEN $2::date AND $3::date
          ORDER BY r.check_in ASC, r.reference ASC`,
        [propertyId, from, to],
      );
      rows = res.rows.map((r) => {
        const total = num(r.total_minor);
        const paid = num(r.paid_minor);
        return [
          r.reference as string,
          r.status as string,
          r.payment_status as string,
          r.channel_code as string,
          r.guest_name as string,
          r.unit_type_code as string,
          r.check_in as string,
          r.check_out as string,
          num(r.nights),
          num(r.adults),
          num(r.children),
          csvMoney(total),
          csvMoney(paid),
          csvMoney(total - paid),
          String(r.currency).trim(),
          toIso(r.created_at),
        ];
      });
    } else if (q.report === 'revenue') {
      const data = await buildReportData(propertyId, tz, from, to);
      headers = ['Date', 'Arrivals', 'Departures', 'Room nights sold', 'Occupancy %', 'Room revenue', 'ADR', 'RevPAR'];
      rows = data.daily.map((d) => [
        d.date,
        d.arrivals,
        d.departures,
        d.soldNights,
        d.occupancyPercent,
        csvMoney(d.roomRevenueMinor),
        csvMoney(divRound(d.roomRevenueMinor, d.soldNights)),
        csvMoney(divRound(d.roomRevenueMinor, data.activeUnits)),
      ]);
    } else if (q.report === 'occupancy') {
      headers = ['Date', 'Unit type', 'Units', 'Sold', 'Occupancy %', 'Arrivals', 'Departures'];
      const res = await db.query(
        `WITH days AS (
           SELECT gs::date AS date FROM generate_series($2::date, $3::date, interval '1 day') gs
         ),
         types AS (
           SELECT ut.id, ut.code, ut.sort_order,
                  (SELECT count(*)::int FROM units u
                    WHERE u.property_id = $1 AND u.unit_type_id = ut.id AND u.status = 'active') AS units
             FROM unit_types ut
            WHERE ut.property_id = $1
         ),
         grid AS (
           SELECT d.date, t.id AS type_id, t.code, t.units, t.sort_order
             FROM days d CROSS JOIN types t
         )
         SELECT to_char(g.date, 'YYYY-MM-DD') AS date, g.code, g.units,
                COALESCE(SUM(CASE WHEN r.check_in <= g.date AND r.check_out > g.date THEN r.rooms ELSE 0 END), 0)::int AS sold,
                COALESCE(SUM(CASE WHEN r.check_in = g.date THEN 1 ELSE 0 END), 0)::int AS arrivals,
                COALESCE(SUM(CASE WHEN r.check_out = g.date THEN 1 ELSE 0 END), 0)::int AS departures
           FROM grid g
           LEFT JOIN reservations r ON r.property_id = $1 AND r.unit_type_id = g.type_id
             AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
             AND r.check_in <= $3::date AND r.check_out >= $2::date
          GROUP BY g.date, g.code, g.units, g.sort_order
          ORDER BY g.date ASC, g.sort_order ASC, g.code ASC`,
        [propertyId, from, to],
      );
      rows = res.rows.map((r) => {
        const units = num(r.units);
        const sold = num(r.sold);
        return [r.date as string, r.code as string, units, sold, safePct(sold, units), num(r.arrivals), num(r.departures)];
      });
    } else {
      const data = await buildReportData(propertyId, tz, from, to);
      headers = ['Channel', 'Bookings', 'Room nights', 'Room revenue', 'Commission', 'Net revenue', 'Share %'];
      rows = data.summary.revenueByChannel.map((c) => [
        c.channelName,
        c.bookings,
        c.roomNights,
        csvMoney(c.roomRevenueMinor),
        csvMoney(c.commissionMinor),
        csvMoney(c.netRevenueMinor),
        c.sharePercent,
      ]);
    }

    await writeAudit(db, {
      propertyId,
      ...actorFromRequest(request),
      action: 'reports.export',
      entityType: 'report',
      entityId: q.report,
      summary: `Exported ${q.report} CSV for ${from} → ${to}`,
      diff: { report: q.report, from, to, rows: rows.length },
    });

    return sendCsv(reply, `lunja-${q.report}-${from}-${to}.csv`, headers, rows);
  });
}
