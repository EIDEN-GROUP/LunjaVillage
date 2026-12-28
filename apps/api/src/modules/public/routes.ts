import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  contactSchema,
  createBookingSchema,
  holdInputSchema,
  isoDate,
  publicCancelSchema,
  quoteInputSchema,
  type AvailabilityOffer,
  type AvailabilityResponse,
  type PlanOffer,
  type PublicBookingResult,
  type Quote,
} from '@lunja/contracts';
import { getPool, isUniqueViolation, query, tx, type Db } from '../../db/pool.js';
import { env } from '../../env.js';
import { writeAudit } from '../../lib/audit.js';
import { getTypeAvailability, lockInventory } from '../../lib/availability.js';
import { randomHex, randomToken } from '../../lib/crypto.js';
import { AppError, Errors, isAppError } from '../../lib/errors.js';
import { emitWebhookEvent, getReservationEventData } from '../../lib/webhooks.js';
import { recalcReservationPayments, postInitialFolio } from '../../lib/folio.js';
import { ok, parse } from '../../lib/http.js';
import { enqueueEmail, enqueueJob, notify } from '../../lib/notify.js';
import { computePricing, getPropertySettings, loc } from '../../lib/pricing.js';
import { addDays, daysBetween, todayInTz, zonedTimeToUtc } from '../../lib/time.js';
import {
  getPublicBookingByHoldToken,
  getPublicBookingByToken,
  loadPublicPropertyRow,
  mapPublicHold,
  mapPublicProperty,
  mapPublicRatePlan,
  mapPublicUnitType,
} from './service.js';

const availabilityQuerySchema = z
  .object({
    check_in: isoDate,
    check_out: isoDate,
    adults: z.coerce.number().int().min(1).max(12),
    children: z.coerce.number().int().min(0).max(8).default(0),
    promo_code: z.string().trim().max(40).optional(),
  })
  .refine((v) => v.check_out > v.check_in, { message: 'Check-out must be after check-in', path: ['check_out'] });

const lookupSchema = z.object({
  reference: z.string().trim().min(4).max(40),
  email: z.string().trim().toLowerCase().email('Invalid email address'),
});

const emptyToNull = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null);

function icsDate(isoDateStr: string): string {
  return isoDateStr.replace(/-/g, '');
}

function icsStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

async function activeProperty(db: Db): Promise<any> {
  return loadPublicPropertyRow(db);
}

export async function publicRoutes(app: FastifyInstance): Promise<void> {
  // ───────────────────────── Catalogue ─────────────────────────

  app.get('/property', async () => {
    const row = await activeProperty(getPool());
    return ok(mapPublicProperty(row));
  });

  app.get('/unit-types', async () => {
    const prop = await activeProperty(getPool());
    const currency = String(prop.currency).trim();
    const res = await query(
      `SELECT ut.*,
              (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status = 'active') AS unit_count
         FROM unit_types ut
        WHERE ut.property_id = $1 AND ut.active
        ORDER BY ut.sort_order, ut.code`,
      [prop.id],
    );
    return ok(res.rows.map((r) => mapPublicUnitType(r, currency)));
  });

  app.get('/unit-types/:slug', async (request) => {
    const prop = await activeProperty(getPool());
    const currency = String(prop.currency).trim();
    const { slug } = request.params as { slug: string };
    const res = await query(
      `SELECT ut.*,
              (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status = 'active') AS unit_count
         FROM unit_types ut
        WHERE ut.property_id = $1 AND ut.slug = $2 AND ut.active`,
      [prop.id, slug],
    );
    if (!res.rows[0]) throw Errors.notFound('Accommodation type');
    return ok(mapPublicUnitType(res.rows[0], currency));
  });

  app.get('/rate-plans', async () => {
    const prop = await activeProperty(getPool());
    const res = await query(
      `SELECT * FROM rate_plans WHERE property_id = $1 AND active ORDER BY sort_order, code`,
      [prop.id],
    );
    return ok(res.rows.map(mapPublicRatePlan));
  });

  // ───────────────────────── Availability & quote ─────────────────────────

  app.get('/availability', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (request) => {
    const input = parse(availabilityQuerySchema, request.query ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;
    const settings = await getPropertySettings(getPool(), propertyId);

    const [typesRes, plansRes] = await Promise.all([
      query(
        `SELECT ut.*,
                (SELECT count(*)::int FROM units u WHERE u.unit_type_id = ut.id AND u.status = 'active') AS unit_count
           FROM unit_types ut
          WHERE ut.property_id = $1 AND ut.active
          ORDER BY ut.sort_order, ut.code`,
        [propertyId],
      ),
      query(`SELECT * FROM rate_plans WHERE property_id = $1 AND active ORDER BY sort_order, code`, [propertyId]),
    ]);

    const offers: AvailabilityOffer[] = [];
    for (const ut of typesRes.rows) {
      const avail = await getTypeAvailability(getPool(), {
        propertyId,
        unitTypeId: ut.id,
        checkIn: input.check_in,
        checkOut: input.check_out,
        channelCode: 'website',
      });
      const remaining = avail.nights.length > 0 ? avail.minAvailable : 0;

      const plans: PlanOffer[] = [];
      for (const plan of plansRes.rows) {
        const baseOffer = {
          ratePlanId: plan.id,
          code: plan.code,
          name: loc(plan.name_fr, plan.name_en, plan.name_ar),
          description: loc(plan.description_fr, plan.description_en, plan.description_ar),
          mealPlan: plan.meal_plan,
          refundable: Boolean(plan.refundable),
          cancellationHours: Number(plan.cancellation_hours),
        };
        const unavailable = (reason: string): PlanOffer => ({
          ...baseOffer,
          available: false,
          reason,
          totalMinor: null,
          nightlyMinor: [],
          nightly: [],
          roomTotalMinor: 0,
          discountMinor: 0,
          vatMinor: 0,
          touristTaxMinor: 0,
        });

        if (remaining < 1) {
          plans.push(unavailable('Sold out for these dates'));
          continue;
        }

        const pricingInput = {
          propertyId,
          unitTypeId: ut.id,
          ratePlanId: plan.id,
          checkIn: input.check_in,
          checkOut: input.check_out,
          adults: input.adults,
          children: input.children,
          rooms: 1,
          enforceWindow: true,
        };
        let breakdown;
        try {
          breakdown = await computePricing(
            getPool(),
            { ...pricingInput, promoCode: input.promo_code ?? null },
            settings,
          );
        } catch (err) {
          if (isAppError(err) && err.code === 'PROMO_INVALID' && input.promo_code) {
            try {
              breakdown = await computePricing(getPool(), { ...pricingInput, promoCode: null }, settings);
            } catch (retryErr) {
              if (isAppError(retryErr)) {
                plans.push(unavailable(retryErr.message));
                continue;
              }
              throw retryErr;
            }
          } else if (isAppError(err)) {
            plans.push(unavailable(err.message));
            continue;
          } else {
            throw err;
          }
        }

        plans.push({
          ...baseOffer,
          available: true,
          totalMinor: breakdown.totalMinor,
          nightlyMinor: breakdown.nightly.map((n) => n.priceMinor),
          nightly: breakdown.nightly.map((n) => ({ date: n.date, priceMinor: n.priceMinor })),
          roomTotalMinor: breakdown.roomTotalMinor,
          discountMinor: breakdown.discountMinor,
          vatMinor: breakdown.vatMinor,
          touristTaxMinor: breakdown.touristTaxMinor,
        });
      }

      const availablePlans = plans.filter((p) => p.available && p.totalMinor !== null);
      const bestTotalMinor =
        availablePlans.length > 0 ? Math.min(...availablePlans.map((p) => p.totalMinor as number)) : null;
      const pu = mapPublicUnitType(ut, String(prop.currency).trim());

      offers.push({
        unitTypeId: ut.id,
        slug: ut.slug,
        name: pu.name,
        shortDesc: pu.shortDesc,
        photos: pu.photos,
        maxOccupancy: pu.maxOccupancy,
        available: remaining > 0 && availablePlans.length > 0,
        remaining,
        bestTotalMinor,
        plans,
      });
    }

    const body: AvailabilityResponse = {
      checkIn: input.check_in,
      checkOut: input.check_out,
      nights: daysBetween(input.check_in, input.check_out),
      adults: input.adults,
      children: input.children,
      currency: String(prop.currency).trim(),
      offers,
    };
    return ok(body);
  });

  app.post('/quote', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request) => {
    const input = parse(quoteInputSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;
    const settings = await getPropertySettings(getPool(), propertyId);
    const b = await computePricing(
      getPool(),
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
        enforceWindow: true,
      },
      settings,
    );
    const quote: Quote = {
      unitTypeId: b.unitTypeId,
      ratePlanId: b.ratePlanId,
      unitType: { id: b.unitType.id, slug: b.unitType.slug, name: b.unitType.name },
      ratePlan: {
        id: b.ratePlan.id,
        code: b.ratePlan.code,
        name: b.ratePlan.name,
        mealPlan: b.ratePlan.mealPlan as Quote['ratePlan']['mealPlan'],
        refundable: b.ratePlan.refundable,
        cancellationHours: b.ratePlan.cancellationHours,
        penaltyPercent: b.ratePlan.penaltyPercent,
      },
      checkIn: b.checkIn,
      checkOut: b.checkOut,
      nights: b.nights,
      adults: b.adults,
      children: b.children,
      rooms: b.rooms,
      currency: b.currency,
      nightly: b.nightly.map((n) => ({ date: n.date, priceMinor: n.priceMinor })),
      roomTotalMinor: b.roomTotalMinor,
      discountMinor: b.discountMinor,
      vatMinor: b.vatMinor,
      touristTaxMinor: b.touristTaxMinor,
      totalMinor: b.totalMinor,
      depositMinor: b.depositMinor,
      promo: b.promo ? { code: b.promo.code, name: b.promo.name } : null,
      cancellationPolicy: b.cancellationPolicy,
      expiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    };
    return ok(quote);
  });

  // ───────────────────────── Holds ─────────────────────────

  app.post('/holds', { config: { rateLimit: { max: 30, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const input = parse(holdInputSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;
    const scope = `hold:${propertyId}`;

    if (input.idempotencyKey) {
      const existing = await query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
        scope,
        input.idempotencyKey,
      ]);
      if (existing.rows[0]) {
        return reply.status(existing.rows[0].status_code).send(existing.rows[0].response);
      }
    }

    const outcome = await tx(async (c) => {
      await lockInventory(c, input.unitTypeId);

      if (input.idempotencyKey) {
        const existing = await c.query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
          scope,
          input.idempotencyKey,
        ]);
        if (existing.rows[0]) {
          return { status: existing.rows[0].status_code as number, envelope: existing.rows[0].response };
        }
      }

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
          enforceWindow: true,
        },
        settings,
      );
      const avail = await getTypeAvailability(c, {
        propertyId,
        unitTypeId: input.unitTypeId,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        channelCode: 'website',
      });
      if (avail.minAvailable < input.rooms) throw Errors.soldOut();

      const now = new Date();
      const expiresAt = new Date(now.getTime() + settings.holdTtlMinutes * 60_000);
      const token = randomToken(24);
      const priceSnapshot = {
        ...breakdown.priceSnapshot,
        specialRequests: input.specialRequests ?? null,
      };

      const ins = await c.query(
        `INSERT INTO inventory_holds (
           property_id, token, unit_type_id, rate_plan_id, check_in, check_out, nights, adults, children, rooms,
           status, guest_first_name, guest_last_name, guest_email, guest_phone, guest_country, preferred_language,
           promo_code, currency, room_total_minor, discount_minor, vat_minor, tourist_tax_minor, total_minor,
           price_snapshot, idempotency_key, expires_at
         ) VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10,'active',$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24::jsonb,$25,$26)
         RETURNING *`,
        [
          propertyId,
          token,
          input.unitTypeId,
          input.ratePlanId,
          input.checkIn,
          input.checkOut,
          breakdown.nights,
          input.adults,
          input.children,
          input.rooms,
          input.guest.firstName,
          input.guest.lastName,
          input.guest.email,
          input.guest.phone ?? null,
          input.guest.country ?? null,
          input.guest.preferredLanguage,
          breakdown.promo?.code ?? null,
          breakdown.currency,
          breakdown.roomTotalMinor,
          breakdown.discountMinor,
          breakdown.vatMinor,
          breakdown.touristTaxMinor,
          breakdown.totalMinor,
          JSON.stringify(priceSnapshot),
          input.idempotencyKey ?? null,
          expiresAt.toISOString(),
        ],
      );
      const holdRow = ins.rows[0];

      await enqueueJob(c, 'hold.expire', { holdId: holdRow.id }, { dedupeKey: `hold.expire:${holdRow.id}`, runAt: expiresAt });
      await writeAudit(c, {
        propertyId,
        actorType: 'guest',
        actorEmail: input.guest.email,
        action: 'hold.create',
        entityType: 'inventory_hold',
        entityId: holdRow.id,
        summary: `Hold created for ${breakdown.unitType.code} ${input.checkIn}→${input.checkOut}`,
        diff: { after: { unitTypeId: input.unitTypeId, ratePlanId: input.ratePlanId, checkIn: input.checkIn, checkOut: input.checkOut, rooms: input.rooms, totalMinor: breakdown.totalMinor } },
      });

      const view = mapPublicHold(holdRow, {
        unitType: breakdown.unitType,
        ratePlan: breakdown.ratePlan,
      });
      const envelope = { data: view };

      if (input.idempotencyKey) {
        const stored = await c.query(
          `INSERT INTO idempotency_keys (scope, key, status_code, response)
           VALUES ($1,$2,201,$3::jsonb)
           ON CONFLICT (scope, key) DO NOTHING
           RETURNING key`,
          [scope, input.idempotencyKey, JSON.stringify(envelope)],
        );
        if (stored.rowCount === 0) {
          const existing = await c.query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
            scope,
            input.idempotencyKey,
          ]);
          if (existing.rows[0]) {
            return { status: existing.rows[0].status_code as number, envelope: existing.rows[0].response };
          }
        }
      }

      return { status: 201, envelope };
    });

    return reply.status(outcome.status).send(outcome.envelope);
  });

  // ───────────────────────── Bookings ─────────────────────────

  app.post('/bookings', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request, reply) => {
    const input = parse(createBookingSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;
    const bookingScope = `booking:${propertyId}`;

    if (input.idempotencyKey) {
      const existing = await query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
        bookingScope,
        input.idempotencyKey,
      ]);
      if (existing.rows[0]) {
        return reply.status(existing.rows[0].status_code).send(existing.rows[0].response);
      }
    }

    // Replay-safe by hold token: a converted hold always returns its reservation.
    const holdPeek = await query(`SELECT status, reservation_id FROM inventory_holds WHERE token = $1 AND property_id = $2`, [
      input.holdToken,
      propertyId,
    ]);
    if (holdPeek.rows[0]?.status === 'converted' && holdPeek.rows[0]?.reservation_id) {
      const booking = await getPublicBookingByHoldToken(getPool(), propertyId, input.holdToken);
      if (booking) return reply.status(200).send(ok(booking));
    }

    let outcome: { status: number; envelope: unknown } | { expired: true } | { notFound: true };
    try {
      outcome = await tx(async (c) => {
        const holdRes = await c.query(`SELECT * FROM inventory_holds WHERE token = $1 AND property_id = $2 FOR UPDATE`, [
          input.holdToken,
          propertyId,
        ]);
        const hold = holdRes.rows[0];
        if (!hold) return { notFound: true as const };

        if (hold.status === 'converted') {
          const existingBooking = await getPublicBookingByHoldToken(c, propertyId, input.holdToken);
          if (!existingBooking) throw Errors.notFound('Booking');
          return { status: 200, envelope: ok(existingBooking) };
        }
        const expiredByTime = hold.status === 'active' && new Date(hold.expires_at).getTime() <= Date.now();
        if (hold.status !== 'active' || expiredByTime) {
          if (expiredByTime) {
            await c.query(`UPDATE inventory_holds SET status = 'expired' WHERE id = $1`, [hold.id]);
          }
          return { expired: true as const };
        }

        await lockInventory(c, hold.unit_type_id);

        if (input.idempotencyKey) {
          const existingKey = await c.query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
            bookingScope,
            input.idempotencyKey,
          ]);
          if (existingKey.rows[0]) {
            return { status: existingKey.rows[0].status_code as number, envelope: existingKey.rows[0].response };
          }
        }

        const settings = await getPropertySettings(c, propertyId);
        const breakdown = await computePricing(c, {
          propertyId,
          unitTypeId: hold.unit_type_id,
          ratePlanId: hold.rate_plan_id,
          checkIn: hold.check_in,
          checkOut: hold.check_out,
          adults: Number(hold.adults),
          children: Number(hold.children),
          rooms: Number(hold.rooms),
          promoCode: hold.promo_code ?? null,
          enforceWindow: true,
        });

        const avail = await getTypeAvailability(c, {
          propertyId,
          unitTypeId: hold.unit_type_id,
          checkIn: hold.check_in,
          checkOut: hold.check_out,
          excludeHoldId: hold.id,
          channelCode: 'website',
        });
        if (avail.minAvailable < Number(hold.rooms)) throw Errors.soldOut();

        // Upsert guest by lowercased email.
        const guestEmail = String(hold.guest_email ?? '').toLowerCase();
        const existingGuest = await c.query(`SELECT id FROM guests WHERE property_id = $1 AND email = $2`, [
          propertyId,
          guestEmail,
        ]);
        let guestId: string;
        if (existingGuest.rows[0]) {
          guestId = existingGuest.rows[0].id;
          await c.query(
            `UPDATE guests
                SET phone = COALESCE(phone, $2),
                    country = COALESCE(country, $3),
                    preferred_language = COALESCE(NULLIF($4, ''), preferred_language),
                    updated_at = now()
              WHERE id = $1`,
            [guestId, hold.guest_phone ?? null, hold.guest_country ?? null, hold.preferred_language ?? ''],
          );
        } else {
          const insGuest = await c.query(
            `INSERT INTO guests (property_id, first_name, last_name, email, phone, country, preferred_language)
             VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
            [
              propertyId,
              hold.guest_first_name ?? '',
              hold.guest_last_name ?? '',
              guestEmail,
              hold.guest_phone ?? null,
              hold.guest_country ?? null,
              hold.preferred_language ?? 'fr',
            ],
          );
          guestId = insGuest.rows[0].id;
        }

        // Website channel.
        let channelRes = await c.query(`SELECT id, code FROM channels WHERE code = 'website' AND active LIMIT 1`);
        if (!channelRes.rows[0]) {
          channelRes = await c.query(`SELECT id, code FROM channels WHERE kind = 'direct' AND active ORDER BY sort_order LIMIT 1`);
        }
        if (!channelRes.rows[0]) throw Errors.internal('No website channel configured');
        const channel = channelRes.rows[0];

        const seqRes = await c.query(`SELECT nextval('reservation_ref_seq') AS n`);
        const reference = `LJ-${hold.check_in.slice(0, 4)}-${String(Number(seqRes.rows[0].n)).padStart(6, '0')}`;
        const publicToken = randomToken(24);
        const status = input.paymentMethod === 'bank_transfer' ? 'pending' : 'confirmed';
        const snapshotSpecial = (hold.price_snapshot as any)?.specialRequests ?? null;
        const specialRequests = input.specialRequests ?? snapshotSpecial ?? null;
        const priceSnapshot = { ...breakdown.priceSnapshot, paymentMethod: input.paymentMethod };

        const resIns = await c.query(
          `INSERT INTO reservations (
             property_id, reference, public_token, channel_id, channel_code, status, payment_status, guest_id,
             unit_type_id, unit_id, rate_plan_id, check_in, check_out, nights, adults, children, rooms, currency,
             room_total_minor, discount_minor, vat_minor, tourist_tax_minor, extras_minor, total_minor, paid_minor,
             commission_minor, promo_code, price_snapshot, special_requests, source, hold_id, idempotency_key,
             terms_accepted_at, declaration_status, created_by
           ) VALUES ($1,$2,$3,$4,$5,$6,'unpaid',$7,$8,NULL,$9,$10::date,$11::date,$12,$13,$14,$15,$16,
             $17,$18,$19,$20,0,$21,0,$22,$23,$24::jsonb,$25,'website',$26,$27,now(),'pending',NULL)
           RETURNING *`,
          [
            propertyId,
            reference,
            publicToken,
            channel.id,
            channel.code,
            status,
            guestId,
            hold.unit_type_id,
            hold.rate_plan_id,
            hold.check_in,
            hold.check_out,
            breakdown.nights,
            Number(hold.adults),
            Number(hold.children),
            Number(hold.rooms),
            breakdown.currency,
            breakdown.roomTotalMinor,
            breakdown.discountMinor,
            breakdown.vatMinor,
            breakdown.touristTaxMinor,
            breakdown.totalMinor,
            0,
            breakdown.promo?.code ?? null,
            JSON.stringify(priceSnapshot),
            specialRequests,
            hold.id,
            input.idempotencyKey ?? null,
          ],
        );
        const reservation = resIns.rows[0];
        if (input.attribution && Object.values(input.attribution).some(Boolean)) {
          await c.query(`UPDATE reservations SET attribution = $2::jsonb WHERE id = $1`, [reservation.id, JSON.stringify(input.attribution)]);
        }

        await c.query(
          `INSERT INTO reservation_items (reservation_id, property_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, quantity, nightly, room_total_minor, active)
           VALUES ($1,$2,$3,NULL,$4,$5::date,$6::date,$7,$8::jsonb,$9,true)`,
          [
            reservation.id,
            propertyId,
            hold.unit_type_id,
            hold.rate_plan_id,
            hold.check_in,
            hold.check_out,
            Number(hold.rooms),
            JSON.stringify(breakdown.nightly),
            breakdown.roomTotalMinor,
          ],
        );

        await c.query(
          `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_type)
           VALUES ($1,$2,NULL,'pending','Booking created','guest')`,
          [reservation.id, propertyId],
        );
        if (status === 'confirmed') {
          await c.query(
            `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_type)
             VALUES ($1,$2,'pending','confirmed','Payment at property selected','guest')`,
            [reservation.id, propertyId],
          );
        }

        await c.query(`UPDATE inventory_holds SET status = 'converted', reservation_id = $2 WHERE id = $1`, [
          hold.id,
          reservation.id,
        ]);

        const planLabel = breakdown.ratePlan.name.en || breakdown.ratePlan.name.fr;
        await postInitialFolio(c, {
          propertyId,
          reservationId: reservation.id,
          checkIn: hold.check_in,
          checkOut: hold.check_out,
          nightly: breakdown.nightly,
          ratePlanLabel: planLabel,
          rooms: Number(hold.rooms),
          discountMinor: breakdown.discountMinor,
          promoCode: breakdown.promo?.code ?? null,
          vatMinor: breakdown.vatMinor,
          vatRatePercent: breakdown.priceSnapshot.vatRatePercent,
          touristTaxMinor: breakdown.touristTaxMinor,
          adults: Number(hold.adults),
          nights: breakdown.nights,
          postedBy: null,
        });

        if (breakdown.promo) {
          await c.query(`UPDATE promotions SET used_count = used_count + 1 WHERE property_id = $1 AND code = $2`, [
            propertyId,
            breakdown.promo.code,
          ]);
        }

        const guestName = `${hold.guest_first_name ?? ''} ${hold.guest_last_name ?? ''}`.trim();
        const totalFormatted = `${(breakdown.totalMinor / 100).toFixed(2)} ${breakdown.currency}`;
        const paymentLine =
          input.paymentMethod === 'bank_transfer'
            ? 'Payment method: bank transfer. Please transfer the total amount before arrival using your booking reference.'
            : 'Payment method: pay at the property. The total amount is due on arrival.';
        const emailBody = [
          `Thank you for your booking at ${prop.name}.`,
          '',
          `Reference: ${reference}`,
          `Stay: ${hold.check_in} → ${hold.check_out} (${breakdown.nights} night${breakdown.nights > 1 ? 's' : ''})`,
          `Total: ${totalFormatted}`,
          paymentLine,
          '',
          `Manage your booking: ${env.appUrl}/booking/${publicToken}`,
          '',
          `Check-in: from ${prop.check_in_time} · Check-out: until ${prop.check_out_time}`,
          `${prop.name}${prop.address_line ? ` · ${prop.address_line}` : ''}${prop.city ? `, ${prop.city}` : ''}`,
          [prop.phone, prop.email].filter(Boolean).join(' · '),
        ]
          .filter((line) => line !== undefined)
          .join('\n');

        await enqueueEmail(c, {
          propertyId,
          to: guestEmail,
          toName: guestName,
          subject: `Your booking at Lunja Village — ${reference}`,
          bodyText: emailBody,
        });

        await notify(c, {
          propertyId,
          roles: ['front_desk', 'reservations_manager', 'general_manager'],
          kind: 'booking',
          severity: 'success',
          title: `New direct booking — ${reference}`,
          body: `${guestName} · ${breakdown.unitType.name.en || breakdown.unitType.name.fr} · ${hold.check_in} → ${hold.check_out}`,
          link: `/reservations/${reservation.id}`,
        });

        await writeAudit(c, {
          propertyId,
          actorType: 'guest',
          actorEmail: guestEmail,
          action: 'reservation.create',
          entityType: 'reservation',
          entityId: reservation.id,
          summary: `Direct booking ${reference} (${input.paymentMethod})`,
          diff: { after: { reference, status, totalMinor: breakdown.totalMinor, checkIn: hold.check_in, checkOut: hold.check_out } },
        });

        // Outbound automation (n8n): signed webhook delivery queued in the same transaction.
        const bookingHookData = await getReservationEventData(c, propertyId, reservation.id, { actor: 'guest', channelCode: 'website', paymentMethod: input.paymentMethod });
        if (bookingHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.created', data: bookingHookData });

        const booking = await getPublicBookingByToken(c, propertyId, publicToken);
        if (!booking) throw Errors.internal('Failed to load created booking');
        const envelope = ok(booking);

        if (input.idempotencyKey) {
          const stored = await c.query(
            `INSERT INTO idempotency_keys (scope, key, status_code, response)
             VALUES ($1,$2,201,$3::jsonb)
             ON CONFLICT (scope, key) DO NOTHING
             RETURNING key`,
            [bookingScope, input.idempotencyKey, JSON.stringify(envelope)],
          );
          if (stored.rowCount === 0) {
            const existingKey = await c.query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
              bookingScope,
              input.idempotencyKey,
            ]);
            if (existingKey.rows[0]) {
              return { status: existingKey.rows[0].status_code as number, envelope: existingKey.rows[0].response };
            }
          }
        }

        return { status: 201, envelope };
      });
    } catch (err) {
      // Concurrent replay with the same idempotency key that raced past the in-tx check.
      if (input.idempotencyKey && isUniqueViolation(err)) {
        const existing = await query(`SELECT status_code, response FROM idempotency_keys WHERE scope = $1 AND key = $2`, [
          bookingScope,
          input.idempotencyKey,
        ]);
        if (existing.rows[0]) {
          return reply.status(existing.rows[0].status_code).send(existing.rows[0].response);
        }
      }
      throw err;
    }

    if ('notFound' in outcome) throw Errors.notFound('Hold');
    if ('expired' in outcome) throw Errors.holdExpired();
    return reply.status(outcome.status).send(outcome.envelope);
  });

  app.post('/bookings/lookup', { config: { rateLimit: { max: 20, timeWindow: '15 minutes' } } }, async (request) => {
    const input = parse(lookupSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const res = await query(
      `SELECT r.public_token
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
        WHERE r.property_id = $1 AND upper(r.reference) = upper($2) AND lower(g.email::text) = lower($3)
          AND r.public_token IS NOT NULL
        LIMIT 1`,
      [prop.id, input.reference, input.email],
    );
    if (!res.rows[0]) {
      throw new AppError('NOT_FOUND', 'No booking matches that reference and email address', 404);
    }
    return ok({ publicToken: res.rows[0].public_token as string });
  });

  app.get('/bookings/:publicToken', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (request) => {
    const prop = await activeProperty(getPool());
    const { publicToken } = request.params as { publicToken: string };
    const booking = await getPublicBookingByToken(getPool(), prop.id, publicToken);
    if (!booking) throw Errors.notFound('Booking');
    return ok(booking);
  });

  app.post('/bookings/:publicToken/cancel', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (request) => {
    const input = parse(publicCancelSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;
    const { publicToken } = request.params as { publicToken: string };

    const result: PublicBookingResult = await tx(async (c) => {
      const res = await c.query(
        `SELECT r.*, g.email AS guest_email, g.first_name AS guest_first_name, g.last_name AS guest_last_name
           FROM reservations r
           JOIN guests g ON g.id = r.guest_id
          WHERE r.public_token = $1 AND r.property_id = $2
          FOR UPDATE OF r`,
        [publicToken, propertyId],
      );
      const r = res.rows[0];
      if (!r) throw Errors.notFound('Booking');

      const hotelDetails = { hotelEmail: prop.email ?? null, hotelPhone: prop.phone ?? null };

      if (r.status === 'cancelled') {
        const booking = await getPublicBookingByToken(c, propertyId, publicToken);
        if (!booking) throw Errors.notFound('Booking');
        return { booking, refund: null };
      }
      if (['checked_in', 'checked_out', 'no_show'].includes(r.status)) {
        throw Errors.notCancellable('This booking can no longer be cancelled online. Please contact the hotel.', hotelDetails);
      }

      if (r.status === 'confirmed') {
        const planRes = await c.query(
          `SELECT refundable, cancellation_hours, penalty_percent FROM rate_plans WHERE id = $1`,
          [r.rate_plan_id],
        );
        const plan = planRes.rows[0];
        const settings = await getPropertySettings(c, propertyId);
        const refundable = Boolean(plan?.refundable);
        const cancellationHours = Number(plan?.cancellation_hours ?? 0);
        const checkInInstant = zonedTimeToUtc(r.check_in, settings.checkInTime, settings.timezone);
        const freeCancelBefore = new Date(checkInInstant.getTime() - cancellationHours * 3_600_000);
        if (!refundable) {
          throw Errors.notCancellable('Non-refundable rate — please contact the hotel', {
            ...hotelDetails,
            freeCancelBefore: null,
            refundable: false,
          });
        }
        if (Date.now() > freeCancelBefore.getTime()) {
          throw Errors.notCancellable('The free cancellation period has passed — please contact the hotel', {
            ...hotelDetails,
            freeCancelBefore: freeCancelBefore.toISOString(),
            refundable: true,
          });
        }
      }

      await lockInventory(c, r.unit_type_id);

      const cancelReason = input.reason && input.reason.trim() ? input.reason.trim() : 'Cancelled online by guest';
      await c.query(
        `UPDATE reservations SET status = 'cancelled', cancelled_at = now(), cancel_reason = $2, updated_at = now() WHERE id = $1`,
        [r.id, cancelReason],
      );
      await c.query(`UPDATE reservation_items SET active = false WHERE reservation_id = $1`, [r.id]);
      await c.query(
        `INSERT INTO reservation_status_events (reservation_id, property_id, from_status, to_status, reason, actor_type)
         VALUES ($1,$2,$3,'cancelled',$4,'guest')`,
        [r.id, propertyId, r.status, cancelReason],
      );

      const netRes = await c.query(
        `SELECT COALESCE(SUM(CASE WHEN direction = 'payment' THEN amount_minor ELSE -amount_minor END), 0)::int AS net
           FROM payments WHERE reservation_id = $1 AND status = 'completed'`,
        [r.id],
      );
      const netPaid = Number(netRes.rows[0].net);

      if (netPaid > 0) {
        const methodRes = await c.query(
          `SELECT method FROM payments WHERE reservation_id = $1 AND status = 'completed'
            ORDER BY received_at DESC, created_at DESC LIMIT 1`,
          [r.id],
        );
        const method = methodRes.rows[0]?.method ?? 'bank_transfer';
        const folioRes = await c.query(`SELECT id FROM folios WHERE reservation_id = $1`, [r.id]);
        await c.query(
          `INSERT INTO payments (property_id, reservation_id, folio_id, direction, method, amount_minor, currency, status, reference, notes, received_at)
           VALUES ($1,$2,$3,'refund',$4,$5,$6,'completed',$7,'Refund on free cancellation',now())`,
          [propertyId, r.id, folioRes.rows[0]?.id ?? null, method, netPaid, String(r.currency).trim(), `RF-${randomHex(4).toUpperCase()}`],
        );
        await recalcReservationPayments(c, r.id);
      }

      await writeAudit(c, {
        propertyId,
        actorType: 'guest',
        actorEmail: r.guest_email,
        action: 'reservation.cancel',
        entityType: 'reservation',
        entityId: r.id,
        summary: `Booking ${r.reference} cancelled online by guest`,
        diff: { before: { status: r.status }, after: { status: 'cancelled', reason: cancelReason, refundMinor: netPaid } },
      });

      const cancelHookData = await getReservationEventData(c, propertyId, r.id, { actor: 'guest', reason: cancelReason, refundMinor: netPaid });
      if (cancelHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.cancelled', data: cancelHookData });

      await notify(c, {
        propertyId,
        roles: ['front_desk', 'reservations_manager'],
        kind: 'booking',
        severity: 'warning',
        title: `Booking cancelled online — ${r.reference}`,
        body: `${r.guest_first_name} ${r.guest_last_name} · ${cancelReason}`,
        link: `/reservations/${r.id}`,
      });

      const emailBody = [
        `Your booking at ${prop.name} has been cancelled.`,
        '',
        `Reference: ${r.reference}`,
        `Original stay: ${r.check_in} → ${r.check_out}`,
        netPaid > 0 ? `Refund: ${(netPaid / 100).toFixed(2)} ${String(r.currency).trim()} (being refunded via the original payment method)` : '',
        `Cancellation reason: ${cancelReason}`,
        '',
        `If you have any questions, please contact ${prop.email ?? 'the hotel'}${prop.phone ? ` or ${prop.phone}` : ''}.`,
      ]
        .filter((line) => line !== '')
        .join('\n');

      await enqueueEmail(c, {
        propertyId,
        to: String(r.guest_email ?? ''),
        toName: `${r.guest_first_name} ${r.guest_last_name}`,
        subject: `Your booking at Lunja Village has been cancelled — ${r.reference}`,
        bodyText: emailBody,
      });

      const booking = await getPublicBookingByToken(c, propertyId, publicToken);
      if (!booking) throw Errors.notFound('Booking');
      return { booking, refund: netPaid > 0 ? { amountMinor: netPaid, status: 'recorded' } : null };
    });

    return ok(result);
  });

  // ───────────────────────── Contact ─────────────────────────

  app.post('/contact', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const input = parse(contactSchema, request.body ?? {});
    const prop = await activeProperty(getPool());
    const propertyId = prop.id as string;

    await tx(async (c) => {
      const ins = await c.query(
        `INSERT INTO contact_messages (property_id, name, email, phone, topic, preferred_dates, message, locale, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'new') RETURNING id`,
        [
          propertyId,
          input.name,
          input.email,
          emptyToNull(input.phone),
          input.topic,
          emptyToNull(input.preferredDates),
          input.message,
          input.locale,
        ],
      );
      const id = ins.rows[0].id;
      await notify(c, {
        propertyId,
        roles: ['general_manager', 'reservations_manager'],
        kind: 'info',
        severity: 'info',
        title: `New enquiry — ${input.topic}`,
        body: input.message.slice(0, 140),
        link: '/contact-messages',
      });
      await writeAudit(c, {
        propertyId,
        actorType: 'guest',
        actorEmail: input.email,
        action: 'contact.create',
        entityType: 'contact_message',
        entityId: id,
        summary: `Contact enquiry from ${input.name} (${input.topic})`,
      });
    });

    return reply.status(201).send(ok({ received: true }));
  });

  // ───────────────────────── iCal export ─────────────────────────

  app.get('/ical/:token', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
    const params = request.params as { token: string };
    const raw = params.token ?? '';
    const token = raw.endsWith('.ics') ? raw.slice(0, -4) : raw;
    const feedRes = await query(
      `SELECT f.*, p.timezone FROM ical_feeds f JOIN properties p ON p.id = f.property_id
        WHERE f.token = $1 AND f.active AND f.direction = 'export'`,
      [token],
    );
    const feed = feedRes.rows[0];
    if (!feed) {
      return reply.status(404).header('Content-Type', 'text/plain; charset=utf-8').send('Calendar not found');
    }

    const today = todayInTz(feed.timezone);
    const windowStart = addDays(today, -90);
    const windowEnd = addDays(today, 365);

    const [resRes, blockRes] = await Promise.all([
      query(
        `SELECT DISTINCT r.id, r.check_in, r.check_out
           FROM reservations r
           JOIN reservation_items ri ON ri.reservation_id = r.id AND ri.active
          WHERE r.property_id = $1
            AND r.status IN ('pending', 'confirmed', 'checked_in')
            AND r.check_out >= $2::date AND r.check_in <= $3::date
            AND ($4::uuid IS NULL OR ri.unit_type_id = $4::uuid)`,
        [feed.property_id, windowStart, windowEnd, feed.unit_type_id ?? null],
      ),
      query(
        `SELECT id, start_date, end_date, kind
           FROM availability_blocks
          WHERE property_id = $1
            AND end_date > $2::date AND start_date <= $3::date
            AND ($4::uuid IS NULL OR unit_type_id = $4::uuid)`,
        [feed.property_id, windowStart, windowEnd, feed.unit_type_id ?? null],
      ),
    ]);

    const stamp = icsStamp();
    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Lunja Village//PMS//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:Lunja Village availability',
    ];
    for (const r of resRes.rows) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:res-${r.id}@lunjavillage.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(r.check_in)}`,
        `DTEND;VALUE=DATE:${icsDate(r.check_out)}`,
        'SUMMARY:Booked — Lunja Village',
        'STATUS:CONFIRMED',
        'END:VEVENT',
      );
    }
    for (const b of blockRes.rows) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:block-${b.id}@lunjavillage.local`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${icsDate(b.start_date)}`,
        `DTEND;VALUE=DATE:${icsDate(b.end_date)}`,
        `SUMMARY:Unavailable — ${b.kind}`,
        'STATUS:CONFIRMED',
        'END:VEVENT',
      );
    }
    lines.push('END:VCALENDAR');
    const ics = lines.join('\r\n') + '\r\n';
    return reply
      .header('Content-Type', 'text/calendar; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(ics);
  });
}
