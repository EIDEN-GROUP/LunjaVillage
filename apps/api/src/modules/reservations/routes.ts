import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  assignUnitSchema,
  checkInSchema,
  checkOutSchema,
  isoDate,
  paymentInputSchema,
  reasonSchema,
  reservationCancelSchema,
  reservationCreateSchema,
  reservationUpdateSchema,
  RESERVATION_STATUSES,
  uuid,
  type ReservationCalendar,
  type ReservationCalendarDay,
  type ReservationCalendarRow,
  type ReservationSummary,
} from '@lunja/contracts';
import { getPool, isUniqueViolation, query, tx, type Db } from '../../db/pool.js';
import { emitWebhookEvent, getReservationEventData } from '../../lib/webhooks.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { findAssignableUnit, getTypeAvailability, listAssignableUnits, lockInventory } from '../../lib/availability.js';
import { randomHex } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ensureFolio, nextInvoiceNumber, postInitialFolio, recalcReservationPayments } from '../../lib/folio.js';
import { ok, parse } from '../../lib/http.js';
import { enqueueEmail, notify } from '../../lib/notify.js';
import { computePricing, getPropertySettings, loc } from '../../lib/pricing.js';
import { addDays, daysBetween, eachDate, todayInTz, zonedTimeToUtc } from '../../lib/time.js';
import {
  RESERVATION_FROM,
  getReservationDetail,
  mapInvoiceSummaryRow,
  mapReservationSummary,
  repostFolioLines,
} from './service.js';

function csvList(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function pick<T extends Record<string, unknown>>(row: Record<string, any>, keys: string[]): T {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = row[k];
  return out as T;
}

export async function reservationsRoutes(app: FastifyInstance): Promise<void> {
  // ───────────────────────── List ─────────────────────────

  app.get('/reservations', { preHandler: [requireAuth, requirePermission('reservations:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const canPii = hasPermission(request, 'guests:pii');
    const timezone = user.property.timezone;

    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const rawSize = Number.parseInt(String(q.pageSize ?? '50'), 10) || 50;
    const pageSize = Math.min(100, Math.max(1, rawSize));
    const offset = (page - 1) * pageSize;

    const where: string[] = ['r.property_id = $1'];
    const params: unknown[] = [user.property.id];

    if (q.status !== undefined && String(q.status).trim() !== '') {
      const statuses = csvList(q.status);
      const invalid = statuses.filter((s) => !(RESERVATION_STATUSES as readonly string[]).includes(s));
      if (invalid.length > 0) {
        throw Errors.validation([{ path: 'status', message: `Unknown reservation status: ${invalid.join(', ')}` }]);
      }
      if (statuses.length > 0) {
        params.push(statuses);
        where.push(`r.status = ANY($${params.length}::text[])`);
      }
    }
    if (q.channel !== undefined && String(q.channel).trim() !== '') {
      const codes = csvList(q.channel);
      if (codes.length > 0) {
        params.push(codes);
        where.push(`r.channel_code = ANY($${params.length}::text[])`);
      }
    }
    if (q.paymentStatus) {
      params.push(String(q.paymentStatus));
      where.push(`r.payment_status = $${params.length}`);
    }
    if (q.unitTypeId) {
      const id = parse(uuid, q.unitTypeId);
      params.push(id);
      where.push(`r.unit_type_id = $${params.length}`);
    }
    if (q.search !== undefined && String(q.search).trim() !== '') {
      params.push(`%${String(q.search).trim()}%`);
      const p = `$${params.length}`;
      where.push(
        `(r.reference ILIKE ${p} OR (g.first_name || ' ' || g.last_name) ILIKE ${p} OR g.first_name ILIKE ${p} OR g.last_name ILIKE ${p} OR g.email::text ILIKE ${p} OR g.phone ILIKE ${p})`,
      );
    }
    const dateType = q.dateType === 'created' ? 'created' : 'stay';
    if (q.dateType !== undefined && !['stay', 'created'].includes(String(q.dateType))) {
      throw Errors.validation([{ path: 'dateType', message: 'dateType must be stay or created' }]);
    }
    if (q.from) {
      const from = parse(isoDate, q.from);
      if (dateType === 'created') {
        params.push(timezone, from);
        where.push(`(r.created_at AT TIME ZONE $${params.length - 1})::date >= $${params.length}::date`);
      } else {
        params.push(from);
        where.push(`r.check_in >= $${params.length}::date`);
      }
    }
    if (q.to) {
      const to = parse(isoDate, q.to);
      if (dateType === 'created') {
        params.push(timezone, to);
        where.push(`(r.created_at AT TIME ZONE $${params.length - 1})::date <= $${params.length}::date`);
      } else {
        params.push(to);
        where.push(`r.check_in <= $${params.length}::date`);
      }
    }
    const whereSql = where.join(' AND ');
    const orderSql =
      q.sort === 'checkin_asc'
        ? 'ORDER BY r.check_in ASC, r.created_at ASC, r.id ASC'
        : 'ORDER BY r.created_at DESC, r.id DESC';

    const totalRes = await query(
      `SELECT count(*)::int AS n FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE ${whereSql}`,
      params,
    );
    const total = Number(totalRes.rows[0].n);

    params.push(pageSize, offset);
    const res = await query(
      `${RESERVATION_FROM} WHERE ${whereSql} ${orderSql} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const list: ReservationSummary[] = res.rows.map((r) => mapReservationSummary(r, canPii));
    return ok(list, { total, page, pageSize });
  });

  // ───────────────────────── Calendar ─────────────────────────

  app.get('/reservations/calendar', { preHandler: [requireAuth, requirePermission('reservations:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const today = todayInTz(user.property.timezone);
    const from = q.from ? parse(isoDate, q.from) : today;
    const to = q.to ? parse(isoDate, q.to) : addDays(today, 13);
    if (to < from) throw Errors.validation([{ path: 'to', message: 'to must be on or after from' }]);
    if (daysBetween(from, to) + 1 > 45) {
      throw Errors.validation([{ path: 'to', message: 'Calendar range cannot exceed 45 days' }]);
    }

    const [typesRes, resList] = await Promise.all([
      query(
        `SELECT ut.id, ut.code, ut.slug, ut.name_fr, ut.name_en, ut.name_ar,
                (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status = 'active') AS active_units
           FROM unit_types ut
          WHERE ut.property_id = $1 AND ut.active
          ORDER BY ut.sort_order, ut.code`,
        [user.property.id],
      ),
      query(
        `SELECT r.id, r.reference, r.unit_type_id, r.status, r.payment_status, r.channel_code,
                r.check_in, r.check_out, r.checked_out_at, r.rooms,
                (g.first_name || ' ' || g.last_name) AS guest_name
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
          WHERE r.property_id = $1
            AND r.status IN ('pending', 'confirmed', 'checked_in', 'checked_out')
            AND r.check_in <= $3::date AND r.check_out > $2::date
          ORDER BY r.check_in, r.id`,
        [user.property.id, from, to],
      ),
    ]);

    const dates = eachDate(from, addDays(to, 1));
    const reservations = resList.rows;

    const rows: ReservationCalendarRow[] = typesRes.rows.map((t) => {
      const totalUnits = Number(t.active_units);
      const typeRes = reservations.filter((r) => r.unit_type_id === t.id);
      const days: ReservationCalendarDay[] = dates.map((date) => {
        const covering = typeRes.filter((r) => r.check_in <= date && r.check_out > date);
        const sold = covering.reduce((sum, r) => sum + Number(r.rooms), 0);
        const arrivals = typeRes.filter((r) => r.check_in === date).length;
        const departures = typeRes.filter((r) => r.check_out === date).length;
        return {
          date,
          sold,
          arrivals,
          departures,
          occupancyPercent: totalUnits > 0 ? Math.round((sold / totalUnits) * 100) : 0,
          reservations: covering.map((r) => ({
            id: r.id,
            reference: r.reference,
            guestName: r.guest_name,
            status: r.status,
            paymentStatus: r.payment_status,
            channelCode: r.channel_code,
            checkIn: r.check_in,
            checkOut: r.check_out,
            checkedOutAt: r.checked_out_at ? new Date(r.checked_out_at).toISOString() : null,
          })),
        };
      });
      return {
        unitTypeId: t.id,
        code: t.code,
        slug: t.slug,
        name: loc(t.name_fr, t.name_en, t.name_ar),
        totalUnits,
        days,
      };
    });

    const totalUnitsAll = rows.reduce((sum, r) => sum + r.totalUnits, 0);
    const totals = dates.map((date, idx) => {
      const sold = rows.reduce((sum, r) => sum + r.days[idx].sold, 0);
      const arrivals = rows.reduce((sum, r) => sum + r.days[idx].arrivals, 0);
      const departures = rows.reduce((sum, r) => sum + r.days[idx].departures, 0);
      return {
        date,
        sold,
        totalUnits: totalUnitsAll,
        occupancyPercent: totalUnitsAll > 0 ? Math.round((sold / totalUnitsAll) * 100) : 0,
        arrivals,
        departures,
      };
    });

    const calendar: ReservationCalendar = { from, to, dates, totals, rows };
    return ok(calendar);
  });

  // ───────────────────────── Detail ─────────────────────────

  app.get('/reservations/:id', { preHandler: [requireAuth, requirePermission('reservations:read')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.notFound('Reservation');
    const detail = await getReservationDetail(
      getPool(),
      user.property.id,
      id,
      hasPermission(request, 'guests:pii'),
      user.property.timezone,
    );
    if (!detail) throw Errors.notFound('Reservation');
    return ok(detail);
  });

  // ───────────────────────── Manual create ─────────────────────────

  app.post('/reservations', { preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const input = parse(reservationCreateSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;

    let detail;
    try {
      detail = await tx(async (c) => {
        const channelRes = await c.query(
          `SELECT id, code, kind, commission_percent FROM channels WHERE code = $1 AND active`,
          [input.channelCode],
        );
        const channel = channelRes.rows[0];
        if (!channel) throw Errors.notFound('Channel');

        await lockInventory(c, input.unitTypeId);
        const settings = await getPropertySettings(c, propertyId);
        const breakdown = await computePricing(
          c,
          {
            propertyId,
            unitTypeId: input.unitTypeId,
            ratePlanId: input.ratePlanId,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
            adults: input.adults,
            children: input.children,
            rooms: input.rooms,
            promoCode: input.promoCode ?? null,
            enforceWindow: false,
          },
          settings,
        );

        let roomTotalMinor = breakdown.roomTotalMinor;
        let discountMinor = breakdown.discountMinor;
        let vatMinor = breakdown.vatMinor;
        let totalMinor = breakdown.totalMinor;
        let promo = breakdown.promo;
        let priceSnapshot: any = { ...breakdown.priceSnapshot };
        let overrideDelta = 0;

        if (input.overrideTotalMinor !== undefined && input.overrideTotalMinor !== null) {
          if (!input.overrideReason || !input.overrideReason.trim()) {
            throw Errors.validation([{ path: 'overrideReason', message: 'A reason is required when overriding the rate' }]);
          }
          const override = input.overrideTotalMinor;
          const oldRoomTotal = breakdown.roomTotalMinor;
          overrideDelta = override - oldRoomTotal;
          roomTotalMinor = override;
          discountMinor = 0;
          promo = null;
          vatMinor = Math.round((override * breakdown.priceSnapshot.vatRatePercent) / 100);
          totalMinor = override + vatMinor + breakdown.touristTaxMinor;
          priceSnapshot = {
            ...breakdown.priceSnapshot,
            roomTotalMinor: override,
            discountMinor: 0,
            promo: null,
            vatMinor,
            totalMinor,
            depositMinor: Math.round((totalMinor * breakdown.priceSnapshot.depositPercent) / 100),
            override: { totalMinor: override, reason: input.overrideReason, by: user.id },
          };
        }

        const avail = await getTypeAvailability(c, {
          propertyId,
          unitTypeId: input.unitTypeId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          channelCode: channel.code as string,
        });
        if (avail.minAvailable < input.rooms) throw Errors.soldOut();

        let unitId: string | null = null;
        if (input.unitId) {
          const assignable = await listAssignableUnits(c, {
            propertyId,
            unitTypeId: input.unitTypeId,
            checkIn: input.checkIn,
            checkOut: input.checkOut,
          });
          if (!assignable.some((u) => u.id === input.unitId)) {
            throw Errors.conflict('UNIT_UNAVAILABLE', 'That unit is not available for the selected dates');
          }
          unitId = input.unitId;
        }

        // Guest upsert by email.
        const guestEmail = input.guest.email;
        const existingGuestRes = await c.query(`SELECT * FROM guests WHERE property_id = $1 AND email = $2`, [
          propertyId,
          guestEmail,
        ]);
        let guestId: string;
        if (existingGuestRes.rows[0]) {
          const existing = existingGuestRes.rows[0];
          guestId = existing.id;
          await c.query(
            `UPDATE guests
                SET first_name = $2,
                    last_name = $3,
                    phone = COALESCE($4, phone),
                    country = COALESCE($5, country),
                    preferred_language = $6,
                    marketing_consent = marketing_consent OR $7,
                    updated_at = now()
              WHERE id = $1`,
            [
              guestId,
              input.guest.firstName,
              input.guest.lastName,
              input.guest.phone ?? null,
              input.guest.country ?? null,
              input.guest.preferredLanguage,
              Boolean(input.guest.marketingConsent),
            ],
          );
        } else {
          const insGuest = await c.query(
            `INSERT INTO guests (property_id, first_name, last_name, email, phone, country, preferred_language, marketing_consent, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
            [
              propertyId,
              input.guest.firstName,
              input.guest.lastName,
              guestEmail,
              input.guest.phone ?? null,
              input.guest.country ?? null,
              input.guest.preferredLanguage,
              Boolean(input.guest.marketingConsent),
              input.guest.notes ?? null,
            ],
          );
          guestId = insGuest.rows[0].id;
        }

        if (input.externalRef) {
          const dup = await c.query(
            `SELECT 1 FROM reservations WHERE channel_id = $1 AND external_ref = $2 LIMIT 1`,
            [channel.id, input.externalRef],
          );
          if (dup.rows[0]) throw Errors.conflict('DUPLICATE_EXTERNAL_REF', 'This channel reference already exists');
        }

        const seqRes = await c.query(`SELECT nextval('reservation_ref_seq') AS n`);
        const reference = `LJ-${input.checkIn.slice(0, 4)}-${String(Number(seqRes.rows[0].n)).padStart(6, '0')}`;
        const isChannel = ['ota', 'connector'].includes(channel.kind);
        const source = isChannel ? 'channel' : 'dashboard';
        const commissionMinor = isChannel
          ? Math.round((totalMinor * Number(channel.commission_percent)) / 100)
          : 0;
        const status = input.status;

        const resIns = await c.query(
          `INSERT INTO reservations (
             property_id, reference, public_token, channel_id, channel_code, external_ref, status, payment_status,
             guest_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, nights, adults, children, rooms,
             currency, room_total_minor, discount_minor, vat_minor, tourist_tax_minor, extras_minor, total_minor,
             paid_minor, commission_minor, promo_code, price_snapshot, special_requests, internal_notes, source,
             terms_accepted_at, declaration_status, created_by
           ) VALUES ($1,$2,NULL,$3,$4,$5,$6,'unpaid',$7,$8,$9,$10,$11::date,$12::date,$13,$14,$15,$16,$17,
             $18,$19,$20,$21,0,$22,0,$23,$24,$25::jsonb,$26,$27,$28,NULL,'pending',$29)
           RETURNING *`,
          [
            propertyId,
            reference,
            channel.id,
            channel.code,
            input.externalRef ?? null,
            status,
            guestId,
            input.unitTypeId,
            unitId,
            input.ratePlanId,
            input.checkIn,
            input.checkOut,
            breakdown.nights,
            input.adults,
            input.children,
            input.rooms,
            breakdown.currency,
            roomTotalMinor,
            discountMinor,
            vatMinor,
            breakdown.touristTaxMinor,
            totalMinor,
            commissionMinor,
            promo?.code ?? null,
            JSON.stringify(priceSnapshot),
            input.specialRequests ?? null,
            input.internalNotes ?? null,
            source,
            user.id,
          ],
        );
        const reservation = resIns.rows[0];

        await c.query(
          `INSERT INTO reservation_items (reservation_id, property_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, quantity, nightly, room_total_minor, active)
           VALUES ($1,$2,$3,$4,$5,$6::date,$7::date,$8,$9::jsonb,$10,true)`,
          [
            reservation.id,
            propertyId,
            input.unitTypeId,
            unitId,
            input.ratePlanId,
            input.checkIn,
            input.checkOut,
            input.rooms,
            JSON.stringify(breakdown.nightly),
            roomTotalMinor,
          ],
        );

        await c.query(
          `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type)
           VALUES ($1,$2,NULL,'pending','Reservation created',$3,'user')`,
          [reservation.id, propertyId, user.id],
        );
        if (status === 'confirmed') {
          await c.query(
            `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type)
             VALUES ($1,$2,'pending','confirmed','Confirmed by staff',$3,'user')`,
            [reservation.id, propertyId, user.id],
          );
        }

        const planLabel = breakdown.ratePlan.name.en || breakdown.ratePlan.name.fr;
        await postInitialFolio(c, {
          propertyId,
          reservationId: reservation.id,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          nightly: breakdown.nightly,
          ratePlanLabel: planLabel,
          rooms: input.rooms,
          discountMinor,
          promoCode: promo?.code ?? null,
          vatMinor,
          vatRatePercent: breakdown.priceSnapshot.vatRatePercent,
          touristTaxMinor: breakdown.touristTaxMinor,
          adults: input.adults,
          nights: breakdown.nights,
          postedBy: user.id,
        });
        if (input.overrideTotalMinor !== undefined && input.overrideTotalMinor !== null && overrideDelta !== 0) {
          const folioRes = await c.query(`SELECT id FROM folios WHERE reservation_id = $1`, [reservation.id]);
          if (folioRes.rows[0]) {
            await c.query(
              `INSERT INTO folio_lines (folio_id, property_id, kind, description, quantity, unit_price_minor, amount_minor, posted_by)
               VALUES ($1,$2,'adjustment','Rate override',1,$3,$3,$4)`,
              [folioRes.rows[0].id, propertyId, overrideDelta, user.id],
            );
          }
        }

        if (input.amountPaidMinor && input.amountPaidMinor > 0 && input.paymentMethod) {
          if (input.amountPaidMinor > totalMinor) {
            throw Errors.conflict('OVERPAYMENT', 'Payment exceeds the reservation total', { totalMinor });
          }
          const folioId = await ensureFolio(c, propertyId, reservation.id);
          let cashShiftId: string | null = null;
          if (input.paymentMethod === 'cash') {
            const shiftRes = await c.query(
              `SELECT id FROM cash_shifts WHERE property_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
              [propertyId],
            );
            cashShiftId = shiftRes.rows[0]?.id ?? null;
          }
          await c.query(
            `INSERT INTO payments (property_id, reservation_id, folio_id, direction, method, amount_minor, currency, status, reference, notes, received_at, recorded_by, cash_shift_id)
             VALUES ($1,$2,$3,'payment',$4,$5,$6,'completed',$7,'Payment recorded at booking',now(),$8,$9)`,
            [
              propertyId,
              reservation.id,
              folioId,
              input.paymentMethod,
              input.amountPaidMinor,
              breakdown.currency,
              input.paymentReference ?? null,
              user.id,
              cashShiftId,
            ],
          );
          await recalcReservationPayments(c, reservation.id);
        }

        if (promo) {
          await c.query(`UPDATE promotions SET used_count = used_count + 1 WHERE property_id = $1 AND code = $2`, [
            propertyId,
            promo.code,
          ]);
        }

        await writeAudit(c, {
          ...actorFromRequest(request),
          propertyId,
          action: 'reservation.create',
          entityType: 'reservation',
          entityId: reservation.id,
          summary: `Reservation ${reference} created for ${input.guest.firstName} ${input.guest.lastName}`,
          diff: {
            after: {
              reference,
              status,
              channelCode: channel.code,
              checkIn: input.checkIn,
              checkOut: input.checkOut,
              roomTotalMinor,
              totalMinor,
              overrideTotalMinor: input.overrideTotalMinor ?? null,
            },
          },
        });

        const createdHookData = await getReservationEventData(c, propertyId, reservation.id, { actor: user.email, channelCode: channel.code, source, paymentMethod: input.paymentMethod ?? null });
        if (createdHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.created', data: createdHookData });

        const today = todayInTz(timezone);
        if (input.checkIn === today) {
          await notify(c, {
            propertyId,
            roles: ['front_desk', 'housekeeping_supervisor'],
            kind: 'booking',
            severity: 'info',
            title: `Arrival today — ${reference}`,
            body: `${input.guest.firstName} ${input.guest.lastName} · ${breakdown.unitType.name.en || breakdown.unitType.name.fr} · ${input.rooms} room(s)`,
            link: `/reservations/${reservation.id}`,
          });
        }

        const detail = await getReservationDetail(c, propertyId, reservation.id, canPii, timezone);
        if (!detail) throw Errors.internal('Failed to load created reservation');
        return detail;
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('DUPLICATE_EXTERNAL_REF', 'This channel reference already exists');
      throw err;
    }

    return reply.status(201).send(ok(detail));
  });

  // ───────────────────────── Update (PATCH) ─────────────────────────

  app.patch('/reservations/:id', { preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(reservationUpdateSchema, rawBody);
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;
    const has = (key: string): boolean => key in rawBody && (input as Record<string, unknown>)[key] !== undefined;

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');

      const pricingKeys = ['unitTypeId', 'ratePlanId', 'checkIn', 'checkOut', 'adults', 'children', 'promoCode'];

      if (row.status === 'checked_in') {
        const changed = [];
        if (has('unitTypeId') && input.unitTypeId !== row.unit_type_id) changed.push('unitTypeId');
        if (has('ratePlanId') && input.ratePlanId !== row.rate_plan_id) changed.push('ratePlanId');
        if (has('checkIn') && input.checkIn !== row.check_in) changed.push('checkIn');
        if (has('checkOut') && input.checkOut !== row.check_out) changed.push('checkOut');
        if (has('promoCode') && (input.promoCode ?? null) !== (row.promo_code ?? null)) changed.push('promoCode');
        if (changed.length > 0) throw Errors.invalidTransition(row.status, 'update');
      } else if (['checked_out', 'cancelled', 'no_show'].includes(row.status)) {
        const disallowed = Object.keys(rawBody).filter(
          (k) => k !== 'specialRequests' && k !== 'internalNotes' && k !== 'reason' && rawBody[k] !== undefined,
        );
        if (disallowed.length > 0) throw Errors.invalidTransition(row.status, 'update');
      }

      const pricingChange = pricingKeys.some((k) => has(k));

      if (pricingChange) {
        const newTypeId: string = input.unitTypeId ?? row.unit_type_id;
        const newPlanId: string = input.ratePlanId ?? row.rate_plan_id;
        const newCheckIn: string = input.checkIn ?? row.check_in;
        const newCheckOut: string = input.checkOut ?? row.check_out;
        const newAdults: number = input.adults ?? Number(row.adults);
        const newChildren: number = input.children ?? Number(row.children);
        const newPromo: string | null = has('promoCode') ? (input.promoCode ?? null) : (row.promo_code ?? null);

        const typeIds = [...new Set([row.unit_type_id, newTypeId])].sort();
        for (const typeId of typeIds) await lockInventory(c, typeId);

        const settings = await getPropertySettings(c, propertyId);
        const breakdown = await computePricing(
          c,
          {
            propertyId,
            unitTypeId: newTypeId,
            ratePlanId: newPlanId,
            checkIn: newCheckIn,
            checkOut: newCheckOut,
            adults: newAdults,
            children: newChildren,
            rooms: Number(row.rooms),
            promoCode: newPromo,
            enforceWindow: false,
          },
          settings,
        );

        const datesOrTypeChanged =
          newTypeId !== row.unit_type_id || newCheckIn !== row.check_in || newCheckOut !== row.check_out;
        if (datesOrTypeChanged) {
          const avail = await getTypeAvailability(c, {
            propertyId,
            unitTypeId: newTypeId,
            checkIn: newCheckIn,
            checkOut: newCheckOut,
            excludeReservationId: id,
            channelCode: row.channel_code as string,
          });
          if (avail.minAvailable < Number(row.rooms)) throw Errors.soldOut();
        }

        let keptUnitId: string | null = row.unit_id ?? null;
        if (keptUnitId) {
          const assignable = await listAssignableUnits(c, {
            propertyId,
            unitTypeId: newTypeId,
            checkIn: newCheckIn,
            checkOut: newCheckOut,
            excludeReservationId: id,
          });
          if (!assignable.some((u) => u.id === keptUnitId)) keptUnitId = null;
        }

        await c.query(
          `UPDATE reservations
              SET unit_type_id = $2,
                  rate_plan_id = $3,
                  check_in = $4::date,
                  check_out = $5::date,
                  nights = $6,
                  adults = $7,
                  children = $8,
                  room_total_minor = $9,
                  discount_minor = $10,
                  vat_minor = $11,
                  tourist_tax_minor = $12,
                  total_minor = $13,
                  promo_code = $14,
                  price_snapshot = $15::jsonb,
                  unit_id = $16,
                  updated_at = now()
            WHERE id = $1`,
          [
            id,
            newTypeId,
            newPlanId,
            newCheckIn,
            newCheckOut,
            breakdown.nights,
            newAdults,
            newChildren,
            breakdown.roomTotalMinor,
            breakdown.discountMinor,
            breakdown.vatMinor,
            breakdown.touristTaxMinor,
            breakdown.totalMinor,
            breakdown.promo?.code ?? null,
            JSON.stringify(breakdown.priceSnapshot),
            keptUnitId,
          ],
        );
        await c.query(
          `UPDATE reservation_items
              SET unit_type_id = $2, unit_id = $3, rate_plan_id = $4, check_in = $5::date, check_out = $6::date,
                  nightly = $7::jsonb, room_total_minor = $8, quantity = $9
            WHERE reservation_id = $1 AND active`,
          [
            id,
            newTypeId,
            keptUnitId,
            newPlanId,
            newCheckIn,
            newCheckOut,
            JSON.stringify(breakdown.nightly),
            breakdown.roomTotalMinor,
            Number(row.rooms),
          ],
        );

        // Folio refresh: drop auto lines, keep manual extra/POS lines, then re-post.
        const folioRes = await c.query(`SELECT id FROM folios WHERE reservation_id = $1`, [id]);
        if (folioRes.rows[0]) {
          await c.query(
            `DELETE FROM folio_lines
              WHERE folio_id = $1
                AND (kind IN ('room', 'vat', 'tourist_tax')
                     OR (kind = 'adjustment' AND (description LIKE 'Promotion %' OR description = 'Discount')))`,
            [folioRes.rows[0].id],
          );
        }
        await repostFolioLines(c, {
          propertyId,
          reservationId: id,
          checkIn: newCheckIn,
          checkOut: newCheckOut,
          nightly: breakdown.nightly,
          ratePlanLabel: breakdown.ratePlan.name.en || breakdown.ratePlan.name.fr,
          rooms: Number(row.rooms),
          discountMinor: breakdown.discountMinor,
          promoCode: breakdown.promo?.code ?? null,
          vatMinor: breakdown.vatMinor,
          vatRatePercent: breakdown.priceSnapshot.vatRatePercent,
          touristTaxMinor: breakdown.touristTaxMinor,
          adults: newAdults,
          nights: breakdown.nights,
          postedBy: user.id,
        });

        if (has('promoCode') && newPromo !== (row.promo_code ?? null) && breakdown.promo) {
          await c.query(`UPDATE promotions SET used_count = used_count + 1 WHERE property_id = $1 AND code = $2`, [
            propertyId,
            breakdown.promo.code,
          ]);
        }
        await recalcReservationPayments(c, id);
      }

      // Free-text notes.
      if (has('specialRequests') || has('internalNotes')) {
        const sets: string[] = [];
        const params: unknown[] = [id];
        if (has('specialRequests')) {
          params.push(input.specialRequests ?? null);
          sets.push(`special_requests = $${params.length}`);
        }
        if (has('internalNotes')) {
          params.push(input.internalNotes ?? null);
          sets.push(`internal_notes = $${params.length}`);
        }
        await c.query(`UPDATE reservations SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, params);
      }

      // Explicit unit assignment / unassignment.
      if (has('unitId')) {
        const curRes = await c.query(`SELECT * FROM reservations WHERE id = $1`, [id]);
        const cur = curRes.rows[0];
        if (input.unitId === null) {
          await c.query(`UPDATE reservations SET unit_id = NULL, updated_at = now() WHERE id = $1`, [id]);
          await c.query(`UPDATE reservation_items SET unit_id = NULL WHERE reservation_id = $1 AND active`, [id]);
        } else {
          const assignable = await listAssignableUnits(c, {
            propertyId,
            unitTypeId: cur.unit_type_id,
            checkIn: cur.check_in,
            checkOut: cur.check_out,
            excludeReservationId: id,
          });
          if (!assignable.some((u) => u.id === input.unitId)) {
            throw Errors.conflict('UNIT_UNAVAILABLE', 'That unit is not available for the selected dates');
          }
          await c.query(`UPDATE reservations SET unit_id = $2, updated_at = now() WHERE id = $1`, [id, input.unitId]);
          await c.query(`UPDATE reservation_items SET unit_id = $2 WHERE reservation_id = $1 AND active`, [id, input.unitId]);
        }
      }

      const finalRes = await c.query(`SELECT * FROM reservations WHERE id = $1`, [id]);
      const finalRow = finalRes.rows[0];
      const auditKeys = [
        'unit_type_id',
        'rate_plan_id',
        'check_in',
        'check_out',
        'adults',
        'children',
        'nights',
        'room_total_minor',
        'discount_minor',
        'vat_minor',
        'tourist_tax_minor',
        'total_minor',
        'promo_code',
        'unit_id',
        'special_requests',
        'internal_notes',
      ];
      const before = pick<Record<string, unknown>>(row, auditKeys);
      const after = pick<Record<string, unknown>>(finalRow, auditKeys);
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.update',
        entityType: 'reservation',
        entityId: id,
        summary: `Reservation ${row.reference} updated`,
        diff: diffOf(before, after),
      });

      const updatedHookData = await getReservationEventData(c, propertyId, id, { actor: user.email });
      if (updatedHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.updated', data: updatedHookData });

      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });

    return ok(detail);
  });

  // ───────────────────────── Staff cancel ─────────────────────────

  app.post('/reservations/:id/cancel', { preHandler: [requireAuth, requirePermission('reservations:cancel')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(reservationCancelSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;

    const detail = await tx(async (c) => {
      const res = await c.query(
        `SELECT r.*, g.email AS guest_email, g.first_name AS guest_first_name, g.last_name AS guest_last_name
           FROM reservations r JOIN guests g ON g.id = r.guest_id
          WHERE r.id = $1 AND r.property_id = $2
          FOR UPDATE OF r`,
        [id, propertyId],
      );
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');

      if (row.status === 'cancelled') {
        const existing = await getReservationDetail(c, propertyId, id, canPii, timezone);
        if (!existing) throw Errors.notFound('Reservation');
        return existing;
      }
      if (row.status === 'checked_out' || row.status === 'no_show') {
        throw Errors.invalidTransition(row.status, 'cancelled');
      }

      await lockInventory(c, row.unit_type_id);
      const settings = await getPropertySettings(c, propertyId);
      const planRes = await c.query(
        `SELECT refundable, cancellation_hours, penalty_percent FROM rate_plans WHERE id = $1`,
        [row.rate_plan_id],
      );
      const plan = planRes.rows[0];
      const totalMinor = Number(row.total_minor);
      let penaltyMinor = 0;

      if (row.status !== 'pending' && !input.waivePenalty) {
        const penaltyPercent = Number(plan?.penalty_percent ?? 0);
        if (!plan?.refundable) {
          penaltyMinor = Math.round((totalMinor * penaltyPercent) / 100);
        } else {
          const snap: any = row.price_snapshot ?? {};
          let freeCancelBeforeMs: number;
          if (snap?.cancellationPolicy?.freeCancelBefore) {
            freeCancelBeforeMs = new Date(snap.cancellationPolicy.freeCancelBefore).getTime();
          } else {
            const checkInInstant = zonedTimeToUtc(row.check_in, settings.checkInTime, settings.timezone);
            freeCancelBeforeMs = checkInInstant.getTime() - Number(plan?.cancellation_hours ?? 0) * 3_600_000;
          }
          if (Date.now() > freeCancelBeforeMs) {
            penaltyMinor = Math.round((totalMinor * penaltyPercent) / 100);
          }
        }
      }

      const netRes = await c.query(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net
           FROM payments WHERE reservation_id = $1 AND status = 'completed'`,
        [id],
      );
      const netPaid = Number(netRes.rows[0].net);

      let refundAmount: number;
      if (input.refundAmountMinor !== undefined) {
        if (input.refundAmountMinor > netPaid) {
          throw Errors.conflict('OVERPAYMENT', 'Refund cannot exceed the net amount paid', { netPaidMinor: netPaid });
        }
        refundAmount = input.refundAmountMinor;
      } else {
        refundAmount = Math.max(0, netPaid - penaltyMinor);
      }

      await c.query(
        `UPDATE reservations
            SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = $3, updated_at = now()
          WHERE id = $1`,
        [id, user.id, input.reason],
      );
      await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [id]);
      await c.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type)
         VALUES ($1,$2,$3,'cancelled',$4,$5,'user')`,
        [id, propertyId, row.status, input.reason, user.id],
      );

      if (refundAmount > 0) {
        const methodRes = await c.query(
          `SELECT method FROM payments WHERE reservation_id = $1 AND status = 'completed'
            ORDER BY received_at DESC, created_at DESC LIMIT 1`,
          [id],
        );
        const method = methodRes.rows[0]?.method ?? 'bank_transfer';
        const folioId = await ensureFolio(c, propertyId, id);
        await c.query(
          `INSERT INTO payments (property_id, reservation_id, folio_id, direction, method, amount_minor, currency, status, reference, notes, received_at, recorded_by)
           VALUES ($1,$2,$3,'refund',$4,$5,$6,'completed',$7,'Refund on cancellation',now(),$8)`,
          [propertyId, id, folioId, method, refundAmount, String(row.currency).trim(), `RF-${randomHex(4).toUpperCase()}`, user.id],
        );
      }
      await recalcReservationPayments(c, id);

      if (penaltyMinor > 0) {
        const folioId = await ensureFolio(c, propertyId, id);
        await c.query(
          `INSERT INTO folio_lines (folio_id, property_id, kind, description, quantity, unit_price_minor, amount_minor, posted_by)
           VALUES ($1,$2,'adjustment',$3,1,$4,$4,$5)`,
          [folioId, propertyId, `Cancellation fee — ${input.reason}`, penaltyMinor, user.id],
        );
      }

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.cancel',
        entityType: 'reservation',
        entityId: id,
        summary: `Reservation ${row.reference} cancelled: ${input.reason}`,
        diff: {
          before: { status: row.status },
          after: { status: 'cancelled', reason: input.reason, penaltyMinor, refundMinor: refundAmount },
        },
      });

      const cancelledHookData = await getReservationEventData(c, propertyId, id, {
        actor: user.email,
        reason: input.reason,
        penaltyMinor,
        refundMinor: refundAmount,
        waived: input.waivePenalty,
      });
      if (cancelledHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.cancelled', data: cancelledHookData });

      await notify(c, {
        propertyId,
        roles: ['front_desk', 'reservations_manager'],
        kind: 'booking',
        severity: 'warning',
        title: `Booking cancelled — ${row.reference}`,
        body: `${row.guest_first_name} ${row.guest_last_name} · ${input.reason}`,
        link: `/reservations/${id}`,
      });

      if (row.guest_email) {
        const emailBody = [
          `Your booking at ${user.property.name} has been cancelled.`,
          '',
          `Reference: ${row.reference}`,
          `Original stay: ${row.check_in} → ${row.check_out}`,
          `Reason: ${input.reason}`,
          refundAmount > 0 ? `Refund: ${(refundAmount / 100).toFixed(2)} ${String(row.currency).trim()}` : '',
          penaltyMinor > 0 ? `Cancellation fee retained: ${(penaltyMinor / 100).toFixed(2)} ${String(row.currency).trim()}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        await enqueueEmail(c, {
          propertyId,
          to: row.guest_email,
          toName: `${row.guest_first_name} ${row.guest_last_name}`,
          subject: `Your booking at Lunja Village has been cancelled — ${row.reference}`,
          bodyText: emailBody,
        });
      }

      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });

    return ok(detail);
  });

  // ───────────────────────── No-show ─────────────────────────

  app.post('/reservations/:id/no-show', { preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(reasonSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (!['pending', 'confirmed'].includes(row.status)) throw Errors.invalidTransition(row.status, 'no_show');

      await lockInventory(c, row.unit_type_id);
      const reason = input.reason && input.reason.trim() ? input.reason.trim() : 'Guest did not arrive';
      await c.query(`UPDATE reservations SET status = 'no_show', updated_at = now() WHERE id = $1`, [id]);
      await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [id]);
      await c.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type)
         VALUES ($1,$2,$3,'no_show',$4,$5,'user')`,
        [id, propertyId, row.status, reason, user.id],
      );
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.no_show',
        entityType: 'reservation',
        entityId: id,
        summary: `Reservation ${row.reference} marked as no-show`,
        diff: { before: { status: row.status }, after: { status: 'no_show', reason } },
      });

      const noShowHookData = await getReservationEventData(c, propertyId, id, { actor: user.email, reason });
      if (noShowHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.no_show', data: noShowHookData });
      await notify(c, {
        propertyId,
        roles: ['front_desk'],
        kind: 'booking',
        severity: 'warning',
        title: `No-show marked — ${row.reference}`,
        body: reason,
        link: `/reservations/${id}`,
      });
      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });
    return ok(detail);
  });

  // ───────────────────────── Check-in ─────────────────────────

  app.post('/reservations/:id/check-in', { preHandler: [requireAuth, requirePermission('frontdesk:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(checkInSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;
    const today = todayInTz(timezone);

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (row.status !== 'confirmed') throw Errors.invalidTransition(row.status, 'checked_in');
      if (row.check_in > today) {
        throw Errors.conflict('TOO_EARLY', 'Check-in is only possible on or after the arrival date', { checkIn: row.check_in, today });
      }

      await lockInventory(c, row.unit_type_id);
      const assignable = await listAssignableUnits(c, {
        propertyId,
        unitTypeId: row.unit_type_id,
        checkIn: row.check_in,
        checkOut: row.check_out,
        excludeReservationId: id,
      });

      let unitId: string | null = null;
      if (input.unitId) {
        if (!assignable.some((u) => u.id === input.unitId)) {
          throw Errors.conflict('UNIT_UNAVAILABLE', 'That unit is not available for this stay');
        }
        unitId = input.unitId;
      } else if (row.unit_id && assignable.some((u) => u.id === row.unit_id)) {
        unitId = row.unit_id;
      } else {
        const found = await findAssignableUnit(c, {
          propertyId,
          unitTypeId: row.unit_type_id,
          checkIn: row.check_in,
          checkOut: row.check_out,
          excludeReservationId: id,
        });
        if (!found) {
          throw Errors.conflict('NO_UNIT_AVAILABLE', 'No unit of this type is currently assignable.');
        }
        unitId = found.id;
      }

      const unitRes = await c.query(
        `SELECT id, code, status, unit_type_id, property_id FROM units WHERE id = $1 AND property_id = $2`,
        [unitId, propertyId],
      );
      const unit = unitRes.rows[0];
      if (!unit || unit.status !== 'active' || unit.unit_type_id !== row.unit_type_id) {
        throw Errors.conflict('UNIT_UNAVAILABLE', 'That unit is not available for this stay');
      }

      await c.query(
        `UPDATE reservations
            SET status = 'checked_in', checked_in_at = now(), checked_in_by = $2, unit_id = $3, updated_at = now()
          WHERE id = $1`,
        [id, user.id, unitId],
      );
      await c.query(`UPDATE reservation_items SET unit_id = $2 WHERE reservation_id = $1 AND active`, [id, unitId]);
      await c.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type, metadata)
         VALUES ($1,$2,'confirmed','checked_in',$3,$4,'user',$5::jsonb)`,
        [id, propertyId, input.notes ?? 'Checked in', user.id, JSON.stringify({ idVerified: input.idVerified, unitId })],
      );
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.check_in',
        entityType: 'reservation',
        entityId: id,
        summary: `Guest checked in for ${row.reference} (unit ${unit.code})`,
        diff: { before: { status: 'confirmed' }, after: { status: 'checked_in', unitId, unitCode: unit.code, idVerified: input.idVerified } },
      });

      const checkInHookData = await getReservationEventData(c, propertyId, id, { actor: user.email, unitCode: unit.code, idVerified: input.idVerified });
      if (checkInHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.checked_in', data: checkInHookData });

      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });
    return ok(detail);
  });

  // ───────────────────────── Check-out ─────────────────────────

  app.post('/reservations/:id/check-out', { preHandler: [requireAuth, requirePermission('frontdesk:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(checkOutSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;
    const today = todayInTz(timezone);

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (row.status !== 'checked_in') throw Errors.invalidTransition(row.status, 'checked_out');

      await lockInventory(c, row.unit_type_id);
      await c.query(
        `UPDATE reservations
            SET status = 'checked_out', checked_out_at = now(), checked_out_by = $2, updated_at = now()
          WHERE id = $1`,
        [id, user.id],
      );
      await c.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type)
         VALUES ($1,$2,'checked_in','checked_out',$3,$4,'user')`,
        [id, propertyId, input.notes ?? 'Checked out', user.id],
      );
      if (row.check_out > today) {
        await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [id]);
      }

      let unitCode: string | null = null;
      if (row.unit_id) {
        const unitRes = await c.query(`UPDATE units SET housekeeping_status = 'dirty', updated_at = now() WHERE id = $1 RETURNING code`, [
          row.unit_id,
        ]);
        unitCode = unitRes.rows[0]?.code ?? null;
        if (unitCode) {
          const openTask = await c.query(
            `SELECT 1 FROM housekeeping_tasks
              WHERE property_id = $1 AND unit_id = $2 AND status IN ('pending', 'in_progress') AND due_date = $3::date
              LIMIT 1`,
            [propertyId, row.unit_id, today],
          );
          if (!openTask.rows[0]) {
            await c.query(
              `INSERT INTO housekeeping_tasks (property_id, unit_id, task_type, status, priority, due_date, reservation_id, notes)
               VALUES ($1,$2,'departure_clean','pending','high',$3::date,$4,'Departure clean after check-out')`,
              [propertyId, row.unit_id, today, id],
            );
          }
          await notify(c, {
            propertyId,
            roles: ['housekeeping_supervisor'],
            kind: 'housekeeping',
            severity: 'info',
            title: `Departure clean needed — ${unitCode}`,
            body: `Reservation ${row.reference} checked out`,
            link: '/housekeeping',
          });
        }
      }

      await c.query(
        `UPDATE folios SET status = 'closed', closed_at = now() WHERE reservation_id = $1 AND property_id = $2 AND status = 'open'`,
        [id, propertyId],
      );

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.check_out',
        entityType: 'reservation',
        entityId: id,
        summary: `Guest checked out for ${row.reference}${unitCode ? ` (unit ${unitCode})` : ''}`,
        diff: { before: { status: 'checked_in' }, after: { status: 'checked_out', unitCode } },
      });

      const checkOutHookData = await getReservationEventData(c, propertyId, id, { actor: user.email, unitCode: unitCode ?? null });
      if (checkOutHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.checked_out', data: checkOutHookData });

      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });
    return ok(detail);
  });

  // ───────────────────────── Assign unit ─────────────────────────

  app.post('/reservations/:id/assign-unit', { preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(assignUnitSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (!['pending', 'confirmed', 'checked_in'].includes(row.status)) {
        throw Errors.invalidTransition(row.status, 'assign_unit');
      }
      await lockInventory(c, row.unit_type_id);
      const assignable = await listAssignableUnits(c, {
        propertyId,
        unitTypeId: row.unit_type_id,
        checkIn: row.check_in,
        checkOut: row.check_out,
        excludeReservationId: id,
      });
      const unit = assignable.find((u) => u.id === input.unitId);
      if (!unit) throw Errors.conflict('UNIT_UNAVAILABLE', 'That unit is not available for the selected dates');

      await c.query(`UPDATE reservations SET unit_id = $2, updated_at = now() WHERE id = $1`, [id, unit.id]);
      await c.query(`UPDATE reservation_items SET unit_id = $2 WHERE reservation_id = $1 AND active`, [id, unit.id]);
      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.assign_unit',
        entityType: 'reservation',
        entityId: id,
        summary: `Unit ${unit.code} assigned to ${row.reference}`,
        diff: { before: { unitId: row.unit_id ?? null }, after: { unitId: unit.id, unitCode: unit.code } },
      });
      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });
    return ok(detail);
  });

  // ───────────────────────── Payments ─────────────────────────

  app.post('/reservations/:id/payments', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const input = parse(paymentInputSchema, request.body ?? {});
    const canPii = hasPermission(request, 'guests:pii');
    const propertyId = user.property.id;
    const timezone = user.property.timezone;

    const detail = await tx(async (c) => {
      const res = await c.query(`SELECT * FROM reservations WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, propertyId]);
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');
      if (row.status === 'cancelled') throw Errors.invalidTransition('cancelled', 'payment');

      const netRes = await c.query(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net
           FROM payments WHERE reservation_id = $1 AND status = 'completed'`,
        [id],
      );
      const netPaid = Number(netRes.rows[0].net);
      const totalMinor = Number(row.total_minor);

      if (input.direction === 'payment') {
        const balance = Math.max(0, totalMinor - netPaid);
        if (input.amountMinor > balance) {
          throw Errors.conflict('OVERPAYMENT', 'Payment exceeds the outstanding balance', { balanceMinor: balance });
        }
      } else if (input.amountMinor > netPaid) {
        throw Errors.conflict('OVERPAYMENT', 'Refund exceeds the net amount paid', { netPaidMinor: netPaid });
      }

      const folioId = await ensureFolio(c, propertyId, id);
      let cashShiftId: string | null = null;
      if (input.method === 'cash' && input.direction === 'payment') {
        const shiftRes = await c.query(
          `SELECT id FROM cash_shifts WHERE property_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1`,
          [propertyId],
        );
        cashShiftId = shiftRes.rows[0]?.id ?? null;
      }

      await c.query(
        `INSERT INTO payments (property_id, reservation_id, folio_id, direction, method, amount_minor, currency, status, reference, notes, received_at, recorded_by, cash_shift_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8,$9,now(),$10,$11)`,
        [
          propertyId,
          id,
          folioId,
          input.direction,
          input.method,
          input.amountMinor,
          String(row.currency).trim(),
          input.reference ?? null,
          input.notes ?? null,
          user.id,
          cashShiftId,
        ],
      );
      await recalcReservationPayments(c, id);

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.payment',
        entityType: 'reservation',
        entityId: id,
        summary: `${input.direction === 'refund' ? 'Refund' : 'Payment'} of ${(input.amountMinor / 100).toFixed(2)} ${String(row.currency).trim()} recorded for ${row.reference}`,
        diff: {
          after: {
            direction: input.direction,
            method: input.method,
            amountMinor: input.amountMinor,
            reference: input.reference ?? null,
          },
        },
      });

      const paymentHookData = await getReservationEventData(c, propertyId, id, {
        actor: user.email,
        payment: {
          direction: input.direction,
          method: input.method,
          amountMinor: input.amountMinor,
          reference: input.reference ?? null,
          notes: input.notes ?? null,
        },
      });
      if (paymentHookData) await emitWebhookEvent(c, { propertyId, eventType: 'payment.recorded', data: paymentHookData });

      if (input.direction === 'refund') {
        await notify(c, {
          propertyId,
          roles: ['finance'],
          kind: 'payment',
          severity: 'warning',
          title: `Refund recorded — ${row.reference}`,
          body: `${(input.amountMinor / 100).toFixed(2)} ${String(row.currency).trim()} via ${input.method}`,
          link: `/reservations/${id}`,
        });
      }

      const detail = await getReservationDetail(c, propertyId, id, canPii, timezone);
      if (!detail) throw Errors.notFound('Reservation');
      return detail;
    });
    return ok(detail);
  });

  // ───────────────────────── Invoice ─────────────────────────

  app.post('/reservations/:id/invoice', { preHandler: [requireAuth, requirePermission('finance:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const propertyId = user.property.id;

    const invoice = await tx(async (c) => {
      const res = await c.query(
        `SELECT r.*, g.first_name AS g_first_name, g.last_name AS g_last_name, g.email AS g_email,
                g.address_line AS g_address_line, g.city AS g_city, g.postal_code AS g_postal_code,
                g.country AS g_country
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
          WHERE r.id = $1 AND r.property_id = $2
          FOR UPDATE OF r`,
        [id, propertyId],
      );
      const row = res.rows[0];
      if (!row) throw Errors.notFound('Reservation');

      const existingInv = await c.query(
        `SELECT id, invoice_number FROM invoices WHERE reservation_id = $1 AND property_id = $2 AND status = 'issued' LIMIT 1`,
        [id, propertyId],
      );
      if (existingInv.rows[0]) {
        throw Errors.conflict('INVOICE_EXISTS', 'An invoice has already been issued for this reservation', {
          invoiceId: existingInv.rows[0].id,
          invoiceNumber: existingInv.rows[0].invoice_number,
        });
      }

      const settingsRes = await c.query(
        `SELECT s.invoice_series, s.invoice_footer, p.timezone
           FROM property_settings s JOIN properties p ON p.id = s.property_id
          WHERE s.property_id = $1`,
        [propertyId],
      );
      const settings = settingsRes.rows[0] ?? { invoice_series: 'FAC', invoice_footer: null, timezone: 'Africa/Casablanca' };
      const year = Number(todayInTz(settings.timezone).slice(0, 4));
      const { number, invoiceNumber } = await nextInvoiceNumber(c, propertyId, settings.invoice_series, year);

      const linesRes = await c.query(
        `SELECT fl.description, fl.quantity, fl.unit_price_minor, fl.amount_minor
           FROM folios f JOIN folio_lines fl ON fl.folio_id = f.id
          WHERE f.reservation_id = $1
          ORDER BY fl.created_at, fl.id`,
        [id],
      );
      let lines = linesRes.rows.map((l) => ({
        description: l.description as string,
        quantity: Number(l.quantity),
        unitPriceMinor: Number(l.unit_price_minor),
        amountMinor: Number(l.amount_minor),
      }));
      if (lines.length === 0) {
        const snap: any = row.price_snapshot ?? {};
        const rooms = Number(row.rooms);
        const nightly = Array.isArray(snap.nightly) ? snap.nightly : [];
        lines = nightly.map((n: any) => ({
          description: `Night of ${n.date}`,
          quantity: 1,
          unitPriceMinor: Number(n.priceMinor),
          amountMinor: Number(n.priceMinor) * rooms,
        }));
        if (Number(row.discount_minor) > 0) {
          lines.push({
            description: row.promo_code ? `Promotion ${row.promo_code}` : 'Discount',
            quantity: 1,
            unitPriceMinor: -Number(row.discount_minor),
            amountMinor: -Number(row.discount_minor),
          });
        }
        if (Number(row.vat_minor) > 0) {
          lines.push({ description: 'VAT', quantity: 1, unitPriceMinor: Number(row.vat_minor), amountMinor: Number(row.vat_minor) });
        }
        if (Number(row.tourist_tax_minor) > 0) {
          lines.push({
            description: 'Tourist tax',
            quantity: 1,
            unitPriceMinor: Number(row.tourist_tax_minor),
            amountMinor: Number(row.tourist_tax_minor),
          });
        }
      }

      const customerName = `${row.g_first_name} ${row.g_last_name}`;
      const customerAddress =
        [row.g_address_line, row.g_city, row.g_postal_code, row.g_country].filter(Boolean).join(', ') || null;

      const ins = await c.query(
        `INSERT INTO invoices (
           property_id, reservation_id, series, number, invoice_number, issued_at, issued_by, currency,
           subtotal_minor, discount_minor, vat_minor, tourist_tax_minor, total_minor, paid_minor,
           customer_name, customer_address, customer_email, customer_country, lines, legal_footer, status
         ) VALUES ($1,$2,$3,$4,$5,now(),$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,'issued')
         RETURNING id`,
        [
          propertyId,
          id,
          settings.invoice_series,
          number,
          invoiceNumber,
          user.id,
          String(row.currency).trim(),
          Number(row.room_total_minor),
          Number(row.discount_minor),
          Number(row.vat_minor),
          Number(row.tourist_tax_minor),
          Number(row.total_minor),
          Number(row.paid_minor),
          customerName,
          customerAddress,
          row.g_email ?? null,
          row.g_country ?? null,
          JSON.stringify(lines),
          settings.invoice_footer ?? null,
        ],
      );
      const invoiceId = ins.rows[0].id;

      await writeAudit(c, {
        ...actorFromRequest(request),
        propertyId,
        action: 'reservation.invoice',
        entityType: 'reservation',
        entityId: id,
        summary: `Invoice ${invoiceNumber} issued for ${row.reference}`,
        diff: { after: { invoiceId, invoiceNumber, totalMinor: Number(row.total_minor) } },
      });

      const mapped = await c.query(
        `SELECT i.*, r.reference AS reservation_reference,
                (g.first_name || ' ' || g.last_name) AS guest_name,
                u.full_name AS issued_by_name
           FROM invoices i
           JOIN reservations r ON r.id = i.reservation_id
           JOIN guests g ON g.id = r.guest_id
           LEFT JOIN users u ON u.id = i.issued_by
          WHERE i.id = $1`,
        [invoiceId],
      );
      return mapInvoiceSummaryRow(mapped.rows[0]);
    });

    return reply.status(201).send(ok(invoice));
  });
}
