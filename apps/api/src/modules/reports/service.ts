import type { ReportSummary } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { Errors } from '../../lib/errors.js';
import { loc } from '../../lib/pricing.js';
import { addDays, daysBetween, zonedMidnightToUtc } from '../../lib/time.js';
import { divRound, num, round1, safePct, safePct1 } from '../operations-shared.js';

export interface DailyReportRow {
  date: string;
  occupancyPercent: number;
  roomRevenueMinor: number;
  arrivals: number;
  departures: number;
  soldNights: number;
}

export interface ReportData {
  summary: ReportSummary;
  daily: DailyReportRow[];
  activeUnits: number;
}

export const REPORT_DEFINITIONS: Record<string, string> = {
  roomNightsSold:
    'Total stay nights falling inside the selected period for stays that are not cancelled or no-show (check-in on/before the period end and check-out after the period start).',
  roomNightsAvailable: 'Active units multiplied by the number of days in the period.',
  occupancyPercent: 'Room nights sold divided by room nights available, rounded to the nearest whole percent.',
  roomRevenueMinor: 'Accommodation revenue (room total minus discount) for stays arriving in the period (excluding cancelled and no-show).',
  adrMinor: 'Average daily rate: room revenue divided by room nights sold.',
  revparMinor: 'Revenue per available room: room revenue divided by room nights available.',
  totalRevenueMinor: 'Total reservation value (accommodation, VAT and tourist tax) for stays arriving in the period.',
  collectedMinor: 'Net completed payments received in the period (payments minus refunds), bucketed in the property timezone.',
  outstandingMinor: 'Balance still due on pending, confirmed and checked-in reservations.',
  bookings: 'Reservations created in the period (property timezone), any status.',
  cancelled: 'Reservations cancelled in the period (property timezone).',
  noShows: 'Reservations marked as no-show with an arrival date in the period.',
  cancellationPercent: 'Cancelled reservations divided by bookings created in the period.',
  avgLeadTimeDays: 'Average days between booking creation and arrival for bookings created in the period.',
  avgLengthOfStay: 'Average stay length in nights for stays arriving in the period.',
};

export async function buildReportData(propertyId: string, timezone: string, from: string, to: string): Promise<ReportData> {
  const db = getPool();
  const propRes = await db.query(`SELECT currency FROM properties WHERE id = $1`, [propertyId]);
  const prop = propRes.rows[0];
  if (!prop) throw Errors.notFound('Property');
  const currency = String(prop.currency).trim();

  const activeUnits = num(
    (await db.query(`SELECT count(*)::int AS n FROM units WHERE property_id = $1 AND status = 'active'`, [propertyId])).rows[0]?.n,
  );
  const daysInPeriod = daysBetween(from, to) + 1;
  const roomNightsAvailable = activeUnits * daysInPeriod;
  const periodStart = zonedMidnightToUtc(from, timezone);
  const periodEnd = zonedMidnightToUtc(addDays(to, 1), timezone);

  const cohortAgg =
    (
      await db.query(
        `SELECT
           COALESCE(SUM(LEAST(r.check_out, $3::date + 1) - GREATEST(r.check_in, $2::date)), 0)::int AS room_nights_sold,
           COALESCE(SUM(CASE WHEN r.check_in BETWEEN $2::date AND $3::date
                             THEN r.room_total_minor - r.discount_minor ELSE 0 END), 0)::int AS room_revenue,
           COALESCE(SUM(CASE WHEN r.check_in BETWEEN $2::date AND $3::date
                             THEN r.total_minor ELSE 0 END), 0)::int AS total_revenue
          FROM reservations r
         WHERE r.property_id = $1
           AND r.status NOT IN ('cancelled', 'no_show')
           AND r.check_in <= $3::date AND r.check_out > $2::date`,
        [propertyId, from, to],
      )
    ).rows[0] ?? {};

  const payAgg =
    (
      await db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net,
           COALESCE(SUM(CASE WHEN direction = 'refund' THEN amount_minor ELSE 0 END), 0)::int AS refunds
          FROM payments
         WHERE property_id = $1 AND status = 'completed' AND received_at >= $2 AND received_at < $3`,
        [propertyId, periodStart, periodEnd],
      )
    ).rows[0] ?? {};

  const outAgg =
    (
      await db.query(
        `SELECT COALESCE(SUM(total_minor - paid_minor), 0)::int AS outstanding
           FROM reservations
          WHERE property_id = $1 AND status IN ('pending', 'confirmed', 'checked_in') AND paid_minor < total_minor`,
        [propertyId],
      )
    ).rows[0] ?? {};

  const bookingAgg =
    (
      await db.query(
        `SELECT count(*)::int AS bookings,
                AVG((r.check_in - (r.created_at AT TIME ZONE $2)::date)::numeric) AS avg_lead
           FROM reservations r
          WHERE r.property_id = $1
            AND (r.created_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`,
        [propertyId, timezone, from, to],
      )
    ).rows[0] ?? {};

  const cancelledCount = num(
    (
      await db.query(
        `SELECT count(*)::int AS n FROM reservations
          WHERE property_id = $1 AND status = 'cancelled' AND cancelled_at IS NOT NULL
            AND (cancelled_at AT TIME ZONE $2)::date BETWEEN $3::date AND $4::date`,
        [propertyId, timezone, from, to],
      )
    ).rows[0]?.n,
  );

  const noShowCount = num(
    (
      await db.query(
        `SELECT count(*)::int AS n FROM reservations
          WHERE property_id = $1 AND status = 'no_show' AND check_in BETWEEN $2::date AND $3::date`,
        [propertyId, from, to],
      )
    ).rows[0]?.n,
  );

  const losAgg =
    (
      await db.query(
        `SELECT AVG(r.nights)::numeric AS avg_los
           FROM reservations r
          WHERE r.property_id = $1
            AND r.status NOT IN ('cancelled', 'no_show')
            AND r.check_in BETWEEN $2::date AND $3::date`,
        [propertyId, from, to],
      )
    ).rows[0] ?? {};

  const channelRows = (
    await db.query(
      `SELECT r.channel_code,
              COALESCE(c.name, r.channel_code) AS channel_name,
              count(*)::int AS bookings,
              COALESCE(SUM(r.nights), 0)::int AS room_nights,
              COALESCE(SUM(r.room_total_minor - r.discount_minor), 0)::int AS room_revenue,
              COALESCE(SUM(r.commission_minor), 0)::int AS commission
         FROM reservations r
         LEFT JOIN channels c ON c.id = r.channel_id
        WHERE r.property_id = $1
          AND r.status NOT IN ('cancelled', 'no_show')
          AND r.check_in BETWEEN $2::date AND $3::date
        GROUP BY r.channel_code, COALESCE(c.name, r.channel_code)
        ORDER BY room_revenue DESC, channel_name ASC`,
      [propertyId, from, to],
    )
  ).rows;
  const channelRevenueTotal = channelRows.reduce((s, r) => s + num(r.room_revenue), 0);
  const revenueByChannel = channelRows.map((r) => {
    const roomRevenue = num(r.room_revenue);
    const commission = num(r.commission);
    return {
      channelCode: r.channel_code as string,
      channelName: r.channel_name as string,
      bookings: num(r.bookings),
      roomNights: num(r.room_nights),
      roomRevenueMinor: roomRevenue,
      commissionMinor: commission,
      netRevenueMinor: roomRevenue - commission,
      sharePercent: safePct1(roomRevenue, channelRevenueTotal),
    };
  });

  const typeRes = await db.query(
    `SELECT ut.id, ut.code, ut.name_fr, ut.name_en, ut.name_ar,
            count(*)::int AS bookings,
            COALESCE(SUM(r.nights), 0)::int AS room_nights,
            COALESCE(SUM(r.room_total_minor - r.discount_minor), 0)::int AS room_revenue
       FROM reservations r
       JOIN unit_types ut ON ut.id = r.unit_type_id
      WHERE r.property_id = $1
        AND r.status NOT IN ('cancelled', 'no_show')
        AND r.check_in BETWEEN $2::date AND $3::date
      GROUP BY ut.id, ut.code, ut.name_fr, ut.name_en, ut.name_ar, ut.sort_order
      ORDER BY room_revenue DESC, ut.sort_order ASC`,
    [propertyId, from, to],
  );
  const revenueByUnitType = typeRes.rows.map((r) => {
    const roomRevenue = num(r.room_revenue);
    const roomNights = num(r.room_nights);
    return {
      unitTypeId: r.id as string,
      code: r.code as string,
      name: loc(r.name_fr as string, r.name_en as string, r.name_ar as string),
      bookings: num(r.bookings),
      roomNights,
      roomRevenueMinor: roomRevenue,
      adrMinor: divRound(roomRevenue, roomNights),
    };
  });

  const planRes = await db.query(
    `SELECT rp.code, rp.name_fr, rp.name_en, rp.name_ar,
            count(*)::int AS bookings,
            COALESCE(SUM(r.room_total_minor - r.discount_minor), 0)::int AS revenue
       FROM reservations r
       JOIN rate_plans rp ON rp.id = r.rate_plan_id
      WHERE r.property_id = $1
        AND r.status NOT IN ('cancelled', 'no_show')
        AND r.check_in BETWEEN $2::date AND $3::date
      GROUP BY rp.code, rp.name_fr, rp.name_en, rp.name_ar
      ORDER BY revenue DESC, rp.code ASC`,
    [propertyId, from, to],
  );
  const revenueByRatePlan = planRes.rows.map((r) => ({
    ratePlanCode: r.code as string,
    name: loc(r.name_fr as string, r.name_en as string, r.name_ar as string),
    bookings: num(r.bookings),
    revenueMinor: num(r.revenue),
  }));

  const dailyRes = await db.query(
    `WITH days AS (
       SELECT gs::date AS date FROM generate_series($2::date, $3::date, interval '1 day') gs
     ),
     cover AS (
       SELECT d.date,
              COALESCE(SUM(r.rooms), 0)::int AS sold,
              COALESCE(SUM(ROUND((r.room_total_minor - r.discount_minor)::numeric / r.nights)), 0)::int AS revenue
         FROM days d
         LEFT JOIN reservations r ON r.property_id = $1
           AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
           AND r.check_in <= d.date AND r.check_out > d.date
        GROUP BY d.date
     ),
     arr AS (
       SELECT r.check_in AS date, count(*)::int AS n
         FROM reservations r
        WHERE r.property_id = $1
          AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
          AND r.check_in BETWEEN $2::date AND $3::date
        GROUP BY r.check_in
     ),
     dep AS (
       SELECT r.check_out AS date, count(*)::int AS n
         FROM reservations r
        WHERE r.property_id = $1
          AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
          AND r.check_out BETWEEN $2::date AND $3::date
        GROUP BY r.check_out
     )
     SELECT to_char(c.date, 'YYYY-MM-DD') AS date, c.sold, c.revenue,
            COALESCE(a.n, 0)::int AS arrivals, COALESCE(dp.n, 0)::int AS departures
       FROM cover c
       LEFT JOIN arr a ON a.date = c.date
       LEFT JOIN dep dp ON dp.date = c.date
      ORDER BY c.date`,
    [propertyId, from, to],
  );
  const daily: DailyReportRow[] = dailyRes.rows.map((r) => {
    const soldNights = num(r.sold);
    return {
      date: r.date as string,
      occupancyPercent: safePct(soldNights, activeUnits),
      roomRevenueMinor: num(r.revenue),
      arrivals: num(r.arrivals),
      departures: num(r.departures),
      soldNights,
    };
  });

  const roomNightsSold = num(cohortAgg.room_nights_sold);
  const roomRevenueMinor = num(cohortAgg.room_revenue);
  const bookings = num(bookingAgg.bookings);
  const cancelled = cancelledCount;

  const summary: ReportSummary = {
    period: { from, to },
    generatedAt: new Date().toISOString(),
    currency,
    kpis: {
      roomNightsSold,
      roomNightsAvailable,
      occupancyPercent: safePct(roomNightsSold, roomNightsAvailable),
      roomRevenueMinor,
      adrMinor: divRound(roomRevenueMinor, roomNightsSold),
      revparMinor: divRound(roomRevenueMinor, roomNightsAvailable),
      totalRevenueMinor: num(cohortAgg.total_revenue),
      collectedMinor: num(payAgg.net),
      outstandingMinor: num(outAgg.outstanding),
      bookings,
      cancelled,
      noShows: noShowCount,
      cancellationPercent: safePct(cancelled, Math.max(bookings, 1)),
      avgLeadTimeDays: round1(num(bookingAgg.avg_lead)),
      avgLengthOfStay: round1(num(losAgg.avg_los)),
    },
    revenueByChannel,
    revenueByUnitType,
    revenueByRatePlan,
    daily: daily.map((d) => ({
      date: d.date,
      occupancyPercent: d.occupancyPercent,
      roomRevenueMinor: d.roomRevenueMinor,
      arrivals: d.arrivals,
      departures: d.departures,
    })),
    definitions: { ...REPORT_DEFINITIONS },
  };

  return { summary, daily, activeUnits };
}
