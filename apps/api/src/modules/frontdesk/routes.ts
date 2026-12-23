import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isoDate, type FrontDeskLists, type GuestDeclarationRow, type ReservationSummary } from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { ok, parse, sendCsv } from '../../lib/http.js';
import { todayInTz } from '../../lib/time.js';
import { queryReservationSummaries } from '../operations-shared.js';

const dateQuerySchema = z.object({ date: isoDate.optional() });

function resolveDate(query: { date?: string }, timezone: string): string {
  return query.date ?? todayInTz(timezone);
}

async function loadDeclarations(
  propertyId: string,
  date: string,
): Promise<GuestDeclarationRow[]> {
  const res = await getPool().query(
    `SELECT r.id AS reservation_id, r.reference,
            (g.first_name || ' ' || g.last_name) AS guest_name,
            COALESCE(g.document_nationality, g.country) AS nationality,
            g.document_type, g.document_number_masked,
            r.check_in, r.check_out, r.adults, r.children, r.declaration_status,
            ut.code AS unit_type_code
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN unit_types ut ON ut.id = r.unit_type_id
      WHERE r.property_id = $1
        AND r.status IN ('confirmed', 'checked_in', 'checked_out')
        AND r.check_in <= $2::date
        AND (r.check_out > $2::date OR r.check_in = $2::date)
      ORDER BY r.check_in ASC, g.last_name ASC, g.first_name ASC`,
    [propertyId, date],
  );
  return res.rows.map((r) => ({
    reservationId: r.reservation_id as string,
    reference: r.reference as string,
    guestName: r.guest_name as string,
    nationality: (r.nationality as string | null) ?? null,
    documentType: (r.document_type as string | null) ?? null,
    documentNumberMasked: (r.document_number_masked as string | null) ?? null,
    checkIn: r.check_in as string,
    checkOut: r.check_out as string,
    adults: Number(r.adults),
    children: Number(r.children),
    declarationStatus: r.declaration_status as GuestDeclarationRow['declarationStatus'],
    unitTypeCode: r.unit_type_code as string,
  }));
}

export async function frontdeskRoutes(app: FastifyInstance): Promise<void> {
  app.get('/frontdesk/arrivals', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request) => {
    const user = sessionOf(request);
    const canPii = hasPermission(request, 'guests:pii');
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const rows = await queryReservationSummaries(getPool(), user.property.id, canPii, {
      where: `r.check_in = $2::date AND r.status IN ('pending', 'confirmed', 'checked_in')`,
      params: [date],
      orderBy: `r.check_in ASC, g.last_name ASC, g.first_name ASC`,
    });
    return ok(rows);
  });

  app.get('/frontdesk/in-house', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request) => {
    const user = sessionOf(request);
    const canPii = hasPermission(request, 'guests:pii');
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const rows = await queryReservationSummaries(getPool(), user.property.id, canPii, {
      where: `r.status = 'checked_in' AND r.check_in <= $2::date AND r.check_out > $2::date`,
      params: [date],
      orderBy: `r.check_out ASC, g.last_name ASC, g.first_name ASC`,
    });
    return ok(rows);
  });

  app.get('/frontdesk/departures', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request) => {
    const user = sessionOf(request);
    const canPii = hasPermission(request, 'guests:pii');
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const rows = await queryReservationSummaries(getPool(), user.property.id, canPii, {
      where: `r.check_out = $2::date AND r.status IN ('confirmed', 'checked_in', 'checked_out')`,
      params: [date],
      orderBy: `g.last_name ASC, g.first_name ASC, r.check_in ASC`,
    });
    return ok(rows);
  });

  app.get('/frontdesk/declarations/export', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request, reply) => {
    const user = sessionOf(request);
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const declarations = await loadDeclarations(user.property.id, date);

    const headers = [
      'Reference',
      'Guest',
      'Nationality',
      'Document type',
      'Document number',
      'Check-in',
      'Check-out',
      'Adults',
      'Children',
      'Unit type',
      'Status',
    ];
    const rows = declarations.map((d) => [
      d.reference,
      d.guestName,
      d.nationality,
      d.documentType,
      d.documentNumberMasked,
      d.checkIn,
      d.checkOut,
      d.adults,
      d.children,
      d.unitTypeCode,
      d.declarationStatus,
    ]);

    const ids = declarations.map((d) => d.reservationId);
    await tx(async (c) => {
      if (ids.length > 0) {
        await c.query(
          `UPDATE reservations SET declaration_status = 'exported', updated_at = now()
            WHERE property_id = $1 AND id = ANY($2::uuid[]) AND declaration_status = 'pending'`,
          [user.property.id, ids],
        );
      }
      await writeAudit(c, {
        propertyId: user.property.id,
        ...actorFromRequest(request),
        action: 'declarations.export',
        entityType: 'declaration',
        entityId: null,
        summary: `Guest declaration export for ${date} (${declarations.length} rows)`,
        diff: { date, rowCount: declarations.length },
      });
    });

    return sendCsv(reply, `guest-declarations-${date}.csv`, headers, rows);
  });

  app.get('/frontdesk/declarations', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const rows = await loadDeclarations(user.property.id, date);
    return ok(rows);
  });

  app.get('/frontdesk/lists', { preHandler: [requireAuth, requirePermission('frontdesk:read')] }, async (request) => {
    const user = sessionOf(request);
    const canPii = hasPermission(request, 'guests:pii');
    const q = parse(dateQuerySchema, request.query ?? {});
    const date = resolveDate(q, user.property.timezone);
    const db = getPool();
    const [arrivals, inHouse, departures]: [ReservationSummary[], ReservationSummary[], ReservationSummary[]] = await Promise.all([
      queryReservationSummaries(db, user.property.id, canPii, {
        where: `r.check_in = $2::date AND r.status IN ('pending', 'confirmed', 'checked_in')`,
        params: [date],
        orderBy: `r.check_in ASC, g.last_name ASC, g.first_name ASC`,
      }),
      queryReservationSummaries(db, user.property.id, canPii, {
        where: `r.status = 'checked_in' AND r.check_in <= $2::date AND r.check_out > $2::date`,
        params: [date],
        orderBy: `r.check_out ASC, g.last_name ASC, g.first_name ASC`,
      }),
      queryReservationSummaries(db, user.property.id, canPii, {
        where: `r.check_out = $2::date AND r.status IN ('confirmed', 'checked_in', 'checked_out')`,
        params: [date],
        orderBy: `g.last_name ASC, g.first_name ASC, r.check_in ASC`,
      }),
    ]);
    const data: FrontDeskLists = { date, arrivals, inHouse, departures };
    return ok(data);
  });
}
