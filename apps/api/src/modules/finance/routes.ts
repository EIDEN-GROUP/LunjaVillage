import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  PAYMENT_METHODS,
  cashShiftCloseSchema,
  cashShiftOpenSchema,
  folioLineInputSchema,
  isoDate,
  type FinanceSummary,
} from '@lunja/contracts';
import { getPool, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ensureFolio, getFolioDetail, mapPaymentRow, recalcReservationPayments } from '../../lib/folio.js';
import { ok, pagination, parse } from '../../lib/http.js';
import { addDays, zonedMidnightToUtc } from '../../lib/time.js';
import {
  CASH_SHIFT_SELECT,
  INVOICE_SELECT,
  PAYMENT_SELECT,
  formatMAD,
  getCashShiftById,
  getInvoiceSummaryById,
  mapCashShiftRow,
  mapInvoiceRow,
  num,
  resolvePeriod,
} from '../operations-shared.js';

const cancelInvoiceSchema = z.object({ reason: z.string().trim().min(2).max(500) });

const paymentsQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  direction: z.enum(['payment', 'refund']).optional(),
  search: z.string().optional(),
});

const invoicesQuerySchema = z.object({
  status: z.enum(['issued', 'cancelled']).optional(),
  search: z.string().optional(),
});

const summaryQuerySchema = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
});

export async function financeRoutes(app: FastifyInstance): Promise<void> {
  app.get('/finance/folios/:reservationId', { preHandler: [requireAuth, requirePermission('finance:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { reservationId: string };
    const db = getPool();
    const res = await db.query(`SELECT id FROM reservations WHERE id = $1 AND property_id = $2`, [params.reservationId, propertyId]);
    if (!res.rows[0]) throw Errors.notFound('Reservation');
    const folio = await getFolioDetail(db, propertyId, params.reservationId);
    return ok(folio);
  });

  app.post('/finance/folios/:reservationId/lines', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { reservationId: string };
    const input = parse(folioLineInputSchema, request.body);

    await tx(async (c) => {
      const res = await c.query(
        `SELECT id, status, reference, total_minor, currency FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`,
        [params.reservationId, propertyId],
      );
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (row.status === 'cancelled') {
        throw Errors.conflict('INVALID_TRANSITION', 'Cannot add lines to a cancelled reservation', {
          from: row.status as string,
          to: 'folio_line',
        });
      }
      const folioId = await ensureFolio(c, propertyId, params.reservationId);
      const amountMinor = input.quantity * input.unitPriceMinor;
      const affectsTotal = input.kind === 'extra' || input.kind === 'pos' || input.kind === 'adjustment';
      if (affectsTotal) {
        const newTotal = Number(row.total_minor) + amountMinor;
        if (newTotal < 0) {
          throw Errors.validation([{ path: 'unitPriceMinor', message: 'This adjustment would make the reservation total negative' }]);
        }
        await c.query(
          `UPDATE reservations
              SET extras_minor = extras_minor + $2, total_minor = total_minor + $2, updated_at = now()
            WHERE id = $1`,
          [params.reservationId, amountMinor],
        );
      }
      const lineRes = await c.query(
        `INSERT INTO folio_lines (folio_id, property_id, kind, description, quantity, unit_price_minor, amount_minor, posted_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [folioId, propertyId, input.kind, input.description, input.quantity, input.unitPriceMinor, amountMinor, user.id],
      );
      await recalcReservationPayments(c, params.reservationId);
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'folio.line_add',
        entityType: 'folio',
        entityId: folioId,
        summary: `Added "${input.description}" to folio for ${row.reference as string}`,
        diff: {
          lineId: lineRes.rows[0].id as string,
          reservationId: params.reservationId,
          kind: input.kind,
          description: input.description,
          quantity: input.quantity,
          unitPriceMinor: input.unitPriceMinor,
          amountMinor,
        },
      });
    });

    const folio = await getFolioDetail(getPool(), propertyId, params.reservationId);
    return ok(folio);
  });

  app.get('/finance/payments', { preHandler: [requireAuth, requirePermission('finance:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const q = parse(paymentsQuerySchema, request.query ?? {});
    const { from, to } = resolvePeriod(q, tz, { defaultDays: 30 });
    const { page, pageSize, offset } = pagination(request.query as Record<string, unknown>, { pageSize: 50 });
    const start = zonedMidnightToUtc(from, tz);
    const end = zonedMidnightToUtc(addDays(to, 1), tz);

    const params: unknown[] = [propertyId, start, end];
    const where: string[] = ['p.property_id = $1', 'p.received_at >= $2', 'p.received_at < $3'];
    if (q.method) {
      params.push(q.method);
      where.push(`p.method = $${params.length}`);
    }
    if (q.direction) {
      params.push(q.direction);
      where.push(`p.direction = $${params.length}`);
    }
    if (q.search && q.search.trim()) {
      params.push(`%${q.search.trim()}%`);
      where.push(
        `(r.reference ILIKE $${params.length} OR (g.first_name || ' ' || g.last_name) ILIKE $${params.length} OR COALESCE(p.reference, '') ILIKE $${params.length})`,
      );
    }
    const whereSql = where.join(' AND ');
    const db = getPool();
    const countRes = await db.query(
      `SELECT count(*)::int AS n
         FROM payments p
         JOIN reservations r ON r.id = p.reservation_id
         JOIN guests g ON g.id = r.guest_id
        WHERE ${whereSql}`,
      params,
    );
    const total = num(countRes.rows[0]?.n);
    const listRes = await db.query(
      `${PAYMENT_SELECT}
        WHERE ${whereSql}
        ORDER BY p.received_at DESC, p.created_at DESC, p.id DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return ok(listRes.rows.map(mapPaymentRow), { total, page, pageSize });
  });

  app.get('/finance/invoices', { preHandler: [requireAuth, requirePermission('finance:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const q = parse(invoicesQuerySchema, request.query ?? {});
    const { page, pageSize, offset } = pagination(request.query as Record<string, unknown>, { pageSize: 50 });
    const params: unknown[] = [propertyId];
    const where: string[] = ['i.property_id = $1'];
    if (q.status) {
      params.push(q.status);
      where.push(`i.status = $${params.length}`);
    }
    if (q.search && q.search.trim()) {
      params.push(`%${q.search.trim()}%`);
      where.push(
        `(i.invoice_number ILIKE $${params.length} OR r.reference ILIKE $${params.length} OR i.customer_name ILIKE $${params.length} OR (g.first_name || ' ' || g.last_name) ILIKE $${params.length})`,
      );
    }
    const whereSql = where.join(' AND ');
    const db = getPool();
    const countRes = await db.query(
      `SELECT count(*)::int AS n
         FROM invoices i
         JOIN reservations r ON r.id = i.reservation_id
         JOIN guests g ON g.id = r.guest_id
        WHERE ${whereSql}`,
      params,
    );
    const total = num(countRes.rows[0]?.n);
    const listRes = await db.query(
      `${INVOICE_SELECT}
        WHERE ${whereSql}
        ORDER BY i.issued_at DESC, i.id DESC
        LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    );
    return ok(listRes.rows.map(mapInvoiceRow), { total, page, pageSize });
  });

  app.post('/finance/invoices/:id/cancel', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(cancelInvoiceSchema, request.body);

    const invoice = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT id, status, invoice_number FROM invoices WHERE id = $1 AND property_id = $2 FOR UPDATE`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Invoice');
      if (cur.status !== 'issued') {
        throw Errors.conflict('INVALID_TRANSITION', `An invoice in status "${cur.status as string}" cannot be cancelled`, {
          from: cur.status as string,
          to: 'cancelled',
        });
      }
      await c.query(`UPDATE invoices SET status = 'cancelled', cancelled_reason = $2 WHERE id = $1 AND property_id = $3`, [
        params.id,
        input.reason,
        propertyId,
      ]);
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'invoice.cancel',
        entityType: 'invoice',
        entityId: params.id,
        summary: `Invoice ${cur.invoice_number as string} cancelled — ${input.reason}`,
        diff: diffOf({ status: 'issued', reason: '' }, { status: 'cancelled', reason: input.reason }),
      });
      const mapped = await getInvoiceSummaryById(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('Invoice');
      return mapped;
    });
    return ok(invoice);
  });

  app.get('/finance/cash-shifts', { preHandler: [requireAuth, requirePermission('finance:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(
      `${CASH_SHIFT_SELECT}
        WHERE cs.property_id = $1
        ORDER BY (cs.status = 'open') DESC, cs.closed_at DESC NULLS LAST, cs.opened_at DESC`,
      [user.property.id],
    );
    return ok(res.rows.map(mapCashShiftRow));
  });

  app.post('/finance/cash-shifts', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(cashShiftOpenSchema, request.body);

    const shift = await tx(async (c) => {
      await c.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`cash_shift:${propertyId}`]);
      const openRes = await c.query(`SELECT id FROM cash_shifts WHERE property_id = $1 AND status = 'open' LIMIT 1`, [propertyId]);
      if (openRes.rows[0]) {
        throw Errors.conflict('SHIFT_ALREADY_OPEN', 'A cash shift is already open for this property');
      }
      const inserted = await c.query(
        `INSERT INTO cash_shifts (property_id, status, opened_by, opened_at, opening_float_minor)
         VALUES ($1, 'open', $2, now(), $3)
         RETURNING id`,
        [propertyId, user.id, input.openingFloatMinor],
      );
      const id = inserted.rows[0].id as string;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'cash_shift.open',
        entityType: 'cash_shift',
        entityId: id,
        summary: `Cash shift opened with float ${formatMAD(input.openingFloatMinor)}`,
        diff: { after: { openingFloatMinor: input.openingFloatMinor } },
      });
      const mapped = await getCashShiftById(c, propertyId, id);
      if (!mapped) throw Errors.notFound('Cash shift');
      return mapped;
    });
    return reply.status(201).send(ok(shift));
  });

  app.post('/finance/cash-shifts/:id/close', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(cashShiftCloseSchema, request.body);

    const shift = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT id, status, opening_float_minor FROM cash_shifts WHERE id = $1 AND property_id = $2 FOR UPDATE`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Cash shift');
      if (cur.status !== 'open') {
        throw Errors.conflict('INVALID_TRANSITION', 'This cash shift is already closed', { from: cur.status as string, to: 'closed' });
      }
      const sumsRes = await c.query(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE 0 END), 0)::int AS paid,
                COALESCE(SUM(CASE WHEN direction = 'refund' THEN amount_minor ELSE 0 END), 0)::int AS refunded
           FROM payments
          WHERE cash_shift_id = $1 AND method = 'cash' AND status = 'completed'`,
        [params.id],
      );
      const paid = num(sumsRes.rows[0]?.paid);
      const refunded = num(sumsRes.rows[0]?.refunded);
      const expected = num(cur.opening_float_minor) + paid - refunded;
      const difference = input.countedCashMinor - expected;
      await c.query(
        `UPDATE cash_shifts
            SET status = 'closed', closed_by = $2, closed_at = now(), expected_cash_minor = $3,
                counted_cash_minor = $4, difference_minor = $5, notes = $6
          WHERE id = $1 AND property_id = $7`,
        [params.id, user.id, expected, input.countedCashMinor, difference, input.notes ?? null, propertyId],
      );
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'cash_shift.close',
        entityType: 'cash_shift',
        entityId: params.id,
        summary: `Cash shift closed — expected ${formatMAD(expected)}, counted ${formatMAD(input.countedCashMinor)}, difference ${formatMAD(difference)}`,
        diff: {
          before: { status: 'open', openingFloatMinor: num(cur.opening_float_minor) },
          after: {
            status: 'closed',
            expectedCashMinor: expected,
            countedCashMinor: input.countedCashMinor,
            differenceMinor: difference,
            notes: input.notes ?? null,
          },
        },
      });
      const mapped = await getCashShiftById(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('Cash shift');
      return mapped;
    });
    return ok(shift);
  });

  app.get('/finance/summary', { preHandler: [requireAuth, requirePermission('finance:read')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const q = parse(summaryQuerySchema, request.query ?? {});
    const { from, to } = resolvePeriod(q, tz, { defaultDays: 30 });
    const start = zonedMidnightToUtc(from, tz);
    const end = zonedMidnightToUtc(addDays(to, 1), tz);
    const db = getPool();

    const resAgg = (
      await db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN r.check_in BETWEEN $2::date AND $3::date
                              AND r.status IN ('confirmed', 'checked_in', 'checked_out', 'pending')
                             THEN r.room_total_minor - r.discount_minor ELSE 0 END), 0)::int AS room_revenue,
           COALESCE(SUM(CASE WHEN r.status IN ('pending', 'confirmed', 'checked_in') AND r.paid_minor < r.total_minor
                             THEN r.total_minor - r.paid_minor ELSE 0 END), 0)::int AS outstanding,
           COUNT(*) FILTER (WHERE r.status IN ('pending', 'confirmed', 'checked_in') AND r.paid_minor < r.total_minor)::int AS outstanding_count
          FROM reservations r
         WHERE r.property_id = $1`,
        [propertyId, from, to],
      )
    ).rows[0] ?? {};

    const payAgg = (
      await db.query(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net,
           COALESCE(SUM(CASE WHEN direction = 'refund' THEN amount_minor ELSE 0 END), 0)::int AS refunds
          FROM payments
         WHERE property_id = $1 AND status = 'completed' AND received_at >= $2 AND received_at < $3`,
        [propertyId, start, end],
      )
    ).rows[0] ?? {};

    const byMethodRes = await db.query(
      `SELECT method,
              COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS total_minor,
              count(*)::int AS count
         FROM payments
        WHERE property_id = $1 AND status = 'completed' AND received_at >= $2 AND received_at < $3
        GROUP BY method
        ORDER BY total_minor DESC, method ASC`,
      [propertyId, start, end],
    );

    const recentRes = await db.query(
      `${PAYMENT_SELECT}
        WHERE p.property_id = $1 AND p.received_at >= $2 AND p.received_at < $3
        ORDER BY p.received_at DESC, p.created_at DESC, p.id DESC
        LIMIT 8`,
      [propertyId, start, end],
    );

    const openFolios = num(
      (await db.query(`SELECT count(*)::int AS n FROM folios WHERE property_id = $1 AND status = 'open'`, [propertyId])).rows[0]?.n,
    );

    const invAgg = (
      await db.query(
        `SELECT count(*)::int AS cnt, COALESCE(SUM(total_minor), 0)::int AS total
           FROM invoices
          WHERE property_id = $1 AND status = 'issued' AND issued_at >= $2 AND issued_at < $3`,
        [propertyId, start, end],
      )
    ).rows[0] ?? {};

    const data: FinanceSummary = {
      period: { from, to },
      roomRevenueMinor: num(resAgg.room_revenue),
      collectedMinor: num(payAgg.net),
      refundsMinor: num(payAgg.refunds),
      outstandingMinor: num(resAgg.outstanding),
      outstandingCount: num(resAgg.outstanding_count),
      openFolios,
      paymentsByMethod: byMethodRes.rows.map((r) => ({
        method: r.method as FinanceSummary['paymentsByMethod'][number]['method'],
        totalMinor: num(r.total_minor),
        count: num(r.count),
      })),
      recentPayments: recentRes.rows.map(mapPaymentRow),
      invoicesIssued: num(invAgg.cnt),
      invoicesTotalMinor: num(invAgg.total),
    };
    return ok(data);
  });
}
