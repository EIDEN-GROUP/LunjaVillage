import type { FastifyInstance } from 'fastify';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import {
  listingCreateSchema,
  listingUpdateSchema,
  mockInboundSchema,
  partnerApiUpdateSchema,
  type ChannelHealth,
  type ChannelRow,
} from '@lunja/contracts';
import { getPool, isUniqueViolation, tx } from '../../db/pool.js';
import { env } from '../../env.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { getTypeAvailability, lockInventory } from '../../lib/availability.js';
import { sha256 } from '../../lib/crypto.js';
import { AppError, Errors } from '../../lib/errors.js';
import { buildOtaInfo, exchangePartnerToken } from '../../lib/partner-api.js';
import { OTA_PROFILES, isOtaChannel, partnerApiEnvState, readApiPartnerSettings } from '../../lib/ota-channels.js';
import { emitWebhookEvent, getReservationEventData } from '../../lib/webhooks.js';
import { postInitialFolio, recalcReservationPayments } from '../../lib/folio.js';
import { ok, parse } from '../../lib/http.js';
import { notify } from '../../lib/notify.js';
import { computePricing, getPropertySettings } from '../../lib/pricing.js';
import { toIsoOrNull } from '../../lib/time.js';
import {
  LISTING_SELECT,
  getListingById,
  getReservationDetailById,
  getSyncJobById,
  mapListingRow,
  num,
} from '../operations-shared.js';

const listingsQuerySchema = z.object({ channelCode: z.string().optional() });

const CHANNEL_SELECT = `
  SELECT ch.id, ch.code, ch.name, ch.kind, ch.commission_percent, ch.connector_type, ch.active, ch.sort_order,
         COALESCE(ca.status, 'not_connected') AS account_status,
         ca.last_sync_at, ca.last_error, ca.settings,
         (SELECT count(*)::int FROM channel_listings cl
           WHERE cl.property_id = $1 AND cl.channel_id = ch.id) AS listings_count,
         (SELECT count(*)::int FROM reservations r
           WHERE r.property_id = $1 AND r.channel_code = ch.code) AS reservations_count
    FROM channels ch
    LEFT JOIN channel_accounts ca ON ca.channel_id = ch.id AND ca.property_id = $1`;

function connectorFlag(code: string): boolean | undefined {
  const map = env.connectors as Record<string, boolean>;
  return Object.prototype.hasOwnProperty.call(map, code) ? Boolean(map[code]) : undefined;
}

function mapChannelRow(r: Record<string, unknown>, now = Date.now()): ChannelRow {
  const code = r.code as string;
  const accountStatus = r.account_status as string;
  const lastSyncAt = r.last_sync_at as Date | string | null;
  let health: ChannelHealth;
  if (accountStatus === 'mock') {
    const syncMs = lastSyncAt ? new Date(lastSyncAt).getTime() : NaN;
    // Never synced yet → still "mock" (not stale); stale only when a previous sync is older than 45 minutes.
    health = !Number.isFinite(syncMs) || now - syncMs <= 45 * 60_000 ? 'mock' : 'stale';
  } else if (accountStatus === 'active' && Boolean(r.active)) {
    health = 'healthy';
  } else if (accountStatus === 'pending_approval') {
    health = 'pending';
  } else if (accountStatus === 'error') {
    health = 'error';
  } else {
    health = 'disabled';
  }
  const row: ChannelRow = {
    id: r.id as string,
    code,
    name: r.name as string,
    kind: r.kind as ChannelRow['kind'],
    commissionPercent: num(r.commission_percent),
    connectorType: r.connector_type as ChannelRow['connectorType'],
    active: Boolean(r.active),
    accountStatus,
    lastSyncAt: toIsoOrNull(lastSyncAt),
    lastError: (r.last_error as string | null) ?? null,
    health,
    listingsCount: num(r.listings_count),
    reservationsCount: num(r.reservations_count),
    ota: isOtaChannel(code) ? buildOtaInfo(code, r.settings) : null,
  };
  const flag = connectorFlag(code);
  if (flag !== undefined) row.configFlag = flag;
  return row;
}

export async function channelsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/channels', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(`${CHANNEL_SELECT} ORDER BY ch.sort_order ASC, ch.code ASC`, [user.property.id]);
    return ok(res.rows.map((r) => mapChannelRow(r)));
  });

  /**
   * Optional Partner API mode — only for OTA channels and only when the operator holds a partner agreement.
   * Enabling requires the channel's partner credentials in the server environment (never stored in the database);
   * without them the request fails with 422 PARTNER_CREDENTIALS_MISSING and the dashboard lists the missing env vars.
   */
  app.put('/channels/:code/api-partner', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { code: string };
    const input = parse(partnerApiUpdateSchema, request.body ?? {});
    if (!isOtaChannel(params.code)) {
      throw Errors.badRequest('Partner API mode is only available for OTA channels', undefined, 'NOT_AN_OTA_CHANNEL');
    }
    const code = params.code;
    const profile = OTA_PROFILES[code];
    const envState = partnerApiEnvState(code);

    return tx(async (c) => {
      const chRes = await c.query(`SELECT id, code, name FROM channels WHERE code = $1 FOR UPDATE`, [code]);
      const channel = chRes.rows[0];
      if (!channel) throw Errors.notFound('Channel');
      const accRes = await c.query(
        `SELECT id, settings, status FROM channel_accounts WHERE property_id = $1 AND channel_id = $2 FOR UPDATE`,
        [propertyId, channel.id],
      );
      const acc = accRes.rows[0];
      let existingSettings: Record<string, unknown> = {};
      if (acc?.settings) {
        existingSettings = typeof acc.settings === 'string' ? JSON.parse(acc.settings as string) : { ...(acc.settings as Record<string, unknown>) };
      }
      const prev = readApiPartnerSettings(existingSettings);
      const nowIso = new Date().toISOString();

      if (input.enabled) {
        if (!envState.configured) {
          throw new AppError(
            'PARTNER_CREDENTIALS_MISSING',
            `Partner API for ${profile.label} needs partner credentials in the server environment before it can be enabled. Missing: ${envState.missing.join(', ')}.`,
            422,
            { missingEnv: envState.missing, requiredEnv: envState.requiredEnv, docsUrl: profile.api.docsUrl },
          );
        }
        const nextSettings = {
          ...existingSettings,
          manualImport: true,
          apiPartner: {
            enabled: true,
            partnerId: input.partnerId ?? prev.partnerId ?? null,
            enabledAt: nowIso,
            enabledBy: user.email,
            lastCheck: prev.lastCheck ?? null,
          },
        };
        if (acc) {
          await c.query(
            `UPDATE channel_accounts SET settings = $3::jsonb, status = 'active', last_error = NULL, updated_at = now()
              WHERE property_id = $1 AND channel_id = $2`,
            [propertyId, channel.id, JSON.stringify(nextSettings)],
          );
        } else {
          await c.query(
            `INSERT INTO channel_accounts (property_id, channel_id, status, settings, last_error) VALUES ($1, $2, 'active', $3::jsonb, NULL)`,
            [propertyId, channel.id, JSON.stringify(nextSettings)],
          );
        }
        await c.query(`UPDATE channels SET connector_type = 'api' WHERE id = $1`, [channel.id]);
        await writeAudit(c, {
          propertyId,
          ...actorFromRequest(request),
          action: 'channel.api_partner_enable',
          entityType: 'channel',
          entityId: channel.id as string,
          summary: `Partner API enabled for ${profile.label}`,
          diff: { before: { enabled: prev.enabled, connectorType: 'none' }, after: { enabled: true, partnerId: nextSettings.apiPartner.partnerId, connectorType: 'api' } },
        });
      } else {
        const nextSettings = {
          ...existingSettings,
          manualImport: true,
          apiPartner: { enabled: false, partnerId: prev.partnerId, enabledAt: null, enabledBy: null, lastCheck: prev.lastCheck ?? null },
        };
        if (acc) {
          await c.query(
            `UPDATE channel_accounts SET settings = $3::jsonb, status = 'pending_approval', last_error = $4, updated_at = now()
              WHERE property_id = $1 AND channel_id = $2`,
            [propertyId, channel.id, JSON.stringify(nextSettings), profile.manualLastError],
          );
        } else {
          await c.query(
            `INSERT INTO channel_accounts (property_id, channel_id, status, settings, last_error) VALUES ($1, $2, 'pending_approval', $3::jsonb, $4)`,
            [propertyId, channel.id, JSON.stringify(nextSettings), profile.manualLastError],
          );
        }
        await c.query(`UPDATE channels SET connector_type = 'none' WHERE id = $1`, [channel.id]);
        await writeAudit(c, {
          propertyId,
          ...actorFromRequest(request),
          action: 'channel.api_partner_disable',
          entityType: 'channel',
          entityId: channel.id as string,
          summary: `Partner API disabled for ${profile.label} — manual import / email capture remains available`,
          diff: { before: { enabled: prev.enabled, connectorType: 'api' }, after: { enabled: false, connectorType: 'none' } },
        });
      }
      const updated = await c.query(`${CHANNEL_SELECT} WHERE ch.code = $2`, [propertyId, code]);
      return ok(mapChannelRow(updated.rows[0]));
    });
  });

  app.post('/channels/:code/sync', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { code: string };
    const channelRes = await getPool().query(
      `SELECT ch.id, ch.code, ch.name, ch.connector_type, COALESCE(ca.status, 'not_connected') AS account_status, ca.settings
         FROM channels ch
         LEFT JOIN channel_accounts ca ON ca.channel_id = ch.id AND ca.property_id = $2
        WHERE ch.code = $1`,
      [params.code, propertyId],
    );
    const channel = channelRes.rows[0];
    if (!channel) throw Errors.notFound('Channel');
    const code = channel.code as string;
    const flag = connectorFlag(code);

    // ── Optional Partner API: only when the channel is approved for API mode and credentials exist ──
    if (channel.connector_type === 'api') {
      if (!isOtaChannel(code)) throw Errors.conflict('CONNECTOR_NOT_APPROVED', `${channel.name as string} has no partner API connector`);
      const partner = readApiPartnerSettings(channel.settings);
      if (!partner.enabled) {
        throw Errors.conflict('CONNECTOR_NOT_APPROVED', `Partner API is not enabled for ${channel.name as string}. Enable it with partner credentials or use manual import.`);
      }
      const check = await exchangePartnerToken(code);
      const nowIso = new Date();
      const job = await tx(async (c) => {
        const result = {
          mode: 'partner_api',
          tokenObtained: check.tokenObtained,
          latencyMs: check.latencyMs,
          expiresInSeconds: check.expiresInSeconds,
          note: check.ok
            ? 'Partner credentials verified against the documented token endpoint — no OTA data was modified.'
            : check.message,
        };
        const inserted = await c.query(
          `INSERT INTO sync_jobs
             (property_id, channel_id, direction, operation, status, payload, result, last_error, attempts, started_at, finished_at, created_at)
           VALUES ($1, $2, 'inbound', 'partner_api_verify', $3, $4::jsonb, $5::jsonb, $6, 1, now(), now(), now())
           RETURNING id`,
          [propertyId, channel.id, check.ok ? 'succeeded' : 'failed', JSON.stringify({ mode: 'partner_api' }), JSON.stringify(result), check.ok ? null : check.message],
        );
        const jobId = inserted.rows[0].id as string;
        const settingsRes = await c.query(`SELECT settings FROM channel_accounts WHERE property_id = $1 AND channel_id = $2`, [propertyId, channel.id]);
        let settings: Record<string, unknown> = {};
        if (settingsRes.rows[0]?.settings) {
          const raw = settingsRes.rows[0].settings;
          settings = typeof raw === 'string' ? JSON.parse(raw as string) : { ...(raw as Record<string, unknown>) };
        }
        const prev = readApiPartnerSettings(settings);
        const nextSettings = {
          ...settings,
          apiPartner: {
            enabled: true,
            partnerId: prev.partnerId,
            enabledAt: prev.enabledAt,
            enabledBy: prev.enabledBy,
            lastCheck: { at: nowIso.toISOString(), ok: check.ok, message: check.message },
          },
        };
        await c.query(
          `UPDATE channel_accounts
              SET settings = $3::jsonb, last_error = $4,
                  last_sync_at = CASE WHEN $5 THEN now() ELSE last_sync_at END,
                  updated_at = now()
            WHERE property_id = $1 AND channel_id = $2`,
          [propertyId, channel.id, JSON.stringify(nextSettings), check.ok ? null : check.message, check.ok],
        );
        await writeAudit(c, {
          propertyId,
          ...actorFromRequest(request),
          action: 'channel.sync',
          entityType: 'sync_job',
          entityId: jobId,
          summary: `Partner API check ${check.ok ? 'succeeded' : 'failed'} for ${channel.name as string}`,
          diff: { channelCode: code, result },
        });
        const mapped = await getSyncJobById(c, propertyId, jobId);
        if (!mapped) throw Errors.notFound('Sync job');
        return mapped;
      });
      return reply.status(201).send(ok(job));
    }

    if (channel.connector_type !== 'mock' || flag !== true) {
      const suffix = isOtaChannel(code) ? ' Use manual import / email capture, or enable Partner API with a partner agreement.' : '';
      throw Errors.conflict('CONNECTOR_NOT_APPROVED', `${channel.name as string} is not an approved connector for live sync.${suffix}`);
    }

    const job = await tx(async (c) => {
      const countsRes = await c.query(
        `SELECT (SELECT count(*)::int FROM unit_types WHERE property_id = $1 AND active) AS types,
                (SELECT count(*)::int FROM rate_plans WHERE property_id = $1 AND active) AS plans`,
        [propertyId],
      );
      const types = num(countsRes.rows[0]?.types);
      const plans = num(countsRes.rows[0]?.plans);
      const result = {
        pulled: 0,
        pushedAvailability: types,
        pushedRates: types * plans,
        mode: 'mock',
        note: 'Simulated sync — no external system contacted',
      };
      const inserted = await c.query(
        `INSERT INTO sync_jobs
           (property_id, channel_id, direction, operation, status, payload, result, attempts, started_at, finished_at, created_at)
         VALUES ($1, $2, 'inbound', 'mock_sync', 'succeeded', $3::jsonb, $4::jsonb, 1, now(), now(), now())
         RETURNING id`,
        [propertyId, channel.id, JSON.stringify({ mode: 'mock' }), JSON.stringify(result)],
      );
      const jobId = inserted.rows[0].id as string;
      const updated = await c.query(
        `UPDATE channel_accounts SET last_sync_at = now(), last_error = NULL, updated_at = now()
          WHERE property_id = $1 AND channel_id = $2`,
        [propertyId, channel.id],
      );
      if (updated.rowCount === 0) {
        await c.query(
          `INSERT INTO channel_accounts (property_id, channel_id, status, last_sync_at) VALUES ($1, $2, 'mock', now())`,
          [propertyId, channel.id],
        );
      }
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'channel.sync',
        entityType: 'sync_job',
        entityId: jobId,
        summary: `Mock sync completed for ${channel.name as string}`,
        diff: { channelCode: code, result },
      });
      const mapped = await getSyncJobById(c, propertyId, jobId);
      if (!mapped) throw Errors.notFound('Sync job');
      return mapped;
    });
    return reply.status(201).send(ok(job));
  });

  app.post('/channels/:code/mock-inbound', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const tz = user.property.timezone;
    const params = request.params as { code: string };
    const canPii = hasPermission(request, 'guests:pii');
    const input = parse(mockInboundSchema, request.body);
    const db = getPool();

    const channelRes = await db.query(
      `SELECT id, code, name, kind, connector_type, commission_percent FROM channels WHERE code = $1`,
      [params.code],
    );
    const channel = channelRes.rows[0];
    if (!channel) throw Errors.notFound('Channel');
    if (channel.connector_type !== 'mock' || channel.kind !== 'connector') {
      throw Errors.conflict('CONNECTOR_NOT_APPROVED', `${channel.name as string} does not accept mock inbound bookings`);
    }

    const externalRef = input.externalRef ?? `MOC-${randomInt(100000, 1000000)}`;

    const findExisting = async (dbHandle: typeof db): Promise<string | null> => {
      const r = await dbHandle.query(
        `SELECT id FROM reservations WHERE property_id = $1 AND channel_id = $2 AND external_ref = $3 LIMIT 1`,
        [propertyId, channel.id, externalRef],
      );
      return (r.rows[0]?.id as string | undefined) ?? null;
    };

    const existingId = await findExisting(db);
    if (existingId) {
      const detail = await getReservationDetailById(db, propertyId, existingId, canPii);
      if (!detail) throw Errors.notFound('Reservation');
      return reply.status(200).send(ok(detail, { duplicate: true }));
    }

    const webhookPayload = { ...input, channelCode: channel.code as string, externalRef };

    let reservationId: string;
    try {
      reservationId = await tx(async (c) => {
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
            rooms: 1,
            promoCode: null,
            enforceWindow: false,
          },
          settings,
        );
        const avail = await getTypeAvailability(c, {
          propertyId,
          unitTypeId: input.unitTypeId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          channelCode: channel.code as string,
        });
        if (avail.minAvailable < 1) throw Errors.soldOut();

        // Guest upsert by lowercased email.
        let guestId: string;
        const guestRes = await c.query(`SELECT id FROM guests WHERE property_id = $1 AND email = $2`, [propertyId, input.guestEmail]);
        if (guestRes.rows[0]) {
          guestId = guestRes.rows[0].id as string;
          await c.query(
            `UPDATE guests
                SET first_name = $2, last_name = $3, phone = COALESCE($4, phone), updated_at = now()
              WHERE id = $1`,
            [guestId, input.guestFirstName, input.guestLastName, input.guestPhone ?? null],
          );
        } else {
          const insertedGuest = await c.query(
            `INSERT INTO guests (property_id, first_name, last_name, email, phone, preferred_language)
             VALUES ($1, $2, $3, $4, $5, 'fr')
             RETURNING id`,
            [propertyId, input.guestFirstName, input.guestLastName, input.guestEmail, input.guestPhone ?? null],
          );
          guestId = insertedGuest.rows[0].id as string;
        }

        const seqRes = await c.query(`SELECT nextval('reservation_ref_seq') AS n`);
        const seq = Number(seqRes.rows[0].n);
        const reference = `LJ-${input.checkIn.slice(0, 4)}-${String(seq).padStart(6, '0')}`;
        const commissionMinor = Math.round((breakdown.totalMinor * num(channel.commission_percent)) / 100);
        const priceSnapshot = {
          ...breakdown.priceSnapshot,
          importedFrom: { provider: channel.code as string, externalRef },
        };

        const resInsert = await c.query(
          `INSERT INTO reservations
             (property_id, reference, public_token, channel_id, channel_code, external_ref, status, payment_status,
              guest_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out, nights, adults, children, rooms,
              currency, room_total_minor, discount_minor, vat_minor, tourist_tax_minor, extras_minor, total_minor,
              paid_minor, commission_minor, promo_code, price_snapshot, source, declaration_status, created_by,
              created_at, updated_at)
           VALUES ($1, $2, NULL, $3, $4, $5, 'confirmed', 'unpaid',
                   $6, $7, NULL, $8, $9::date, $10::date, $11, $12, $13, 1,
                   $14, $15, $16, $17, $18, 0, $19,
                   0, $20, NULL, $21::jsonb, 'channel', 'pending', NULL,
                   now(), now())
           RETURNING id`,
          [
            propertyId,
            reference,
            channel.id,
            channel.code,
            externalRef,
            guestId,
            input.unitTypeId,
            input.ratePlanId,
            input.checkIn,
            input.checkOut,
            breakdown.nights,
            input.adults,
            input.children,
            settings.currency,
            breakdown.roomTotalMinor,
            breakdown.discountMinor,
            breakdown.vatMinor,
            breakdown.touristTaxMinor,
            breakdown.totalMinor,
            commissionMinor,
            JSON.stringify(priceSnapshot),
          ],
        );
        const resId = resInsert.rows[0].id as string;

        await c.query(
          `INSERT INTO reservation_items
             (reservation_id, property_id, unit_type_id, unit_id, rate_plan_id, check_in, check_out,
              quantity, nightly, room_total_minor, active)
           VALUES ($1, $2, $3, NULL, $4, $5::date, $6::date, 1, $7::jsonb, $8, true)`,
          [
            resId,
            propertyId,
            input.unitTypeId,
            input.ratePlanId,
            input.checkIn,
            input.checkOut,
            JSON.stringify(breakdown.nightly),
            breakdown.roomTotalMinor,
          ],
        );

        await c.query(
          `INSERT INTO reservation_status_events
             (reservation_id, property_id, from_status, to_status, reason, actor_user_id, actor_type, created_at)
           VALUES ($1, $2, NULL, 'pending', $3, NULL, 'connector', now()),
                  ($1, $2, 'pending', 'confirmed', $4, NULL, 'connector', now())`,
          [resId, propertyId, `Imported from ${channel.name as string}`, `Confirmed from ${channel.name as string}`],
        );

        await postInitialFolio(c, {
          propertyId,
          reservationId: resId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          nightly: breakdown.nightly,
          ratePlanLabel: breakdown.ratePlan.name.en || breakdown.ratePlan.name.fr,
          rooms: 1,
          discountMinor: breakdown.discountMinor,
          promoCode: null,
          vatMinor: breakdown.vatMinor,
          vatRatePercent: breakdown.priceSnapshot.vatRatePercent,
          touristTaxMinor: breakdown.touristTaxMinor,
          adults: input.adults,
          nights: breakdown.nights,
          postedBy: null,
        });

        await c.query(
          `INSERT INTO payments
             (property_id, reservation_id, folio_id, direction, method, amount_minor, currency, status,
              reference, notes, received_at, recorded_by, created_at)
           VALUES ($1, $2, (SELECT id FROM folios WHERE reservation_id = $2 LIMIT 1),
                   'payment', 'ota_collect', $3, $4, 'completed', $5, 'OTA collect', now(), NULL, now())`,
          [propertyId, resId, breakdown.totalMinor, settings.currency, externalRef],
        );
        await recalcReservationPayments(c, resId);

        await c.query(
          `INSERT INTO webhook_inbox (provider, event_id, payload_hash, payload, status, processed_at)
           VALUES ($1, $2, $3, $4::jsonb, 'processed', now())
           ON CONFLICT (provider, event_id) DO NOTHING`,
          [channel.code, externalRef, sha256(JSON.stringify(webhookPayload)), JSON.stringify(webhookPayload)],
        );

        await writeAudit(c, {
          propertyId,
          ...actorFromRequest(request),
          actorUserId: null,
          actorEmail: channel.code as string,
          actorType: 'connector',
          action: 'channel.mock_inbound',
          entityType: 'reservation',
          entityId: resId,
          summary: `Mock inbound booking ${reference} from ${channel.name as string}`,
          diff: {
            after: {
              channelCode: channel.code as string,
              externalRef,
              totalMinor: breakdown.totalMinor,
              commissionMinor,
            },
          },
        });

        const inboundHookData = await getReservationEventData(c, propertyId, resId, { actor: channel.code as string, channelCode: channel.code as string, externalRef, source: 'channel' });
        if (inboundHookData) await emitWebhookEvent(c, { propertyId, eventType: 'reservation.created', data: inboundHookData });

        await notify(c, {
          propertyId,
          roles: ['front_desk'],
          kind: 'booking',
          severity: 'info',
          title: `New booking from ${channel.name as string} — ${reference}`,
          body: `${input.guestFirstName} ${input.guestLastName} · ${breakdown.unitType.name.en} · ${input.checkIn} → ${input.checkOut}`,
          link: `/reservations/${resId}`,
        });

        return resId;
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        const existing = await findExisting(db);
        if (existing) {
          const detail = await getReservationDetailById(db, propertyId, existing, canPii);
          if (!detail) throw Errors.notFound('Reservation');
          return reply.status(200).send(ok(detail, { duplicate: true }));
        }
      }
      throw err;
    }

    const detail = await getReservationDetailById(db, propertyId, reservationId, canPii);
    if (!detail) throw Errors.notFound('Reservation');
    return reply.status(201).send(ok(detail, { duplicate: false }));
  });

  app.get('/channels/listings', { preHandler: [requireAuth, requirePermission('channels:read')] }, async (request) => {
    const user = sessionOf(request);
    const q = parse(listingsQuerySchema, request.query ?? {});
    const params: unknown[] = [user.property.id];
    let sql = `${LISTING_SELECT} WHERE cl.property_id = $1`;
    if (q.channelCode) {
      params.push(q.channelCode);
      sql += ` AND c.code = $${params.length}`;
    }
    sql += ` ORDER BY c.sort_order ASC, ut.sort_order ASC, cl.created_at ASC`;
    const res = await getPool().query(sql, params);
    return ok(res.rows.map(mapListingRow));
  });

  app.post('/channels/listings', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request, reply) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const input = parse(listingCreateSchema, request.body);

    const listing = await tx(async (c) => {
      const chRes = await c.query(`SELECT id, code, name FROM channels WHERE code = $1`, [input.channelCode]);
      const channel = chRes.rows[0];
      if (!channel) throw Errors.notFound('Channel');
      const typeRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2`, [input.unitTypeId, propertyId]);
      if (!typeRes.rows[0]) throw Errors.notFound('Accommodation type');
      const inserted = await c.query(
        `INSERT INTO channel_listings
           (property_id, channel_id, unit_type_id, external_listing_id, external_room_name, external_rate_name, active, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
          propertyId,
          channel.id,
          input.unitTypeId,
          input.externalListingId ?? null,
          input.externalRoomName,
          input.externalRateName ?? null,
          input.active,
          input.notes ?? null,
        ],
      );
      const id = inserted.rows[0].id as string;
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'channel.listing_create',
        entityType: 'channel_listing',
        entityId: id,
        summary: `Listing created for ${channel.name as string} — ${input.externalRoomName}`,
        diff: {
          after: {
            channelCode: input.channelCode,
            unitTypeId: input.unitTypeId,
            externalListingId: input.externalListingId ?? null,
            externalRoomName: input.externalRoomName,
            externalRateName: input.externalRateName ?? null,
            active: input.active,
            notes: input.notes ?? null,
          },
        },
      });
      const mapped = await getListingById(c, propertyId, id);
      if (!mapped) throw Errors.notFound('Channel listing');
      return mapped;
    });
    return reply.status(201).send(ok(listing));
  });

  app.patch('/channels/listings/:id', { preHandler: [requireAuth, requirePermission('channels:write')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const params = request.params as { id: string };
    const input = parse(listingUpdateSchema, request.body);

    const listing = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT id, unit_type_id, external_listing_id, external_room_name, external_rate_name, active, notes
           FROM channel_listings
          WHERE id = $1 AND property_id = $2
          FOR UPDATE`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('Channel listing');
      if (input.unitTypeId) {
        const typeRes = await c.query(`SELECT id FROM unit_types WHERE id = $1 AND property_id = $2`, [input.unitTypeId, propertyId]);
        if (!typeRes.rows[0]) throw Errors.notFound('Accommodation type');
      }
      const sets: string[] = ['updated_at = now()'];
      const vals: unknown[] = [params.id, propertyId];
      const push = (col: string, value: unknown) => {
        vals.push(value);
        sets.push(`${col} = $${vals.length}`);
      };
      if (input.externalListingId !== undefined) push('external_listing_id', input.externalListingId);
      if (input.externalRoomName !== undefined) push('external_room_name', input.externalRoomName);
      if (input.externalRateName !== undefined) push('external_rate_name', input.externalRateName);
      if (input.unitTypeId !== undefined) push('unit_type_id', input.unitTypeId);
      if (input.active !== undefined) push('active', input.active);
      if (input.notes !== undefined) push('notes', input.notes);
      await c.query(`UPDATE channel_listings SET ${sets.join(', ')} WHERE id = $1 AND property_id = $2`, vals);

      const before = {
        unitTypeId: cur.unit_type_id,
        externalListingId: cur.external_listing_id ?? null,
        externalRoomName: cur.external_room_name,
        externalRateName: cur.external_rate_name ?? null,
        active: Boolean(cur.active),
        notes: cur.notes ?? null,
      };
      const after = {
        unitTypeId: input.unitTypeId ?? cur.unit_type_id,
        externalListingId: input.externalListingId !== undefined ? input.externalListingId : (cur.external_listing_id ?? null),
        externalRoomName: input.externalRoomName ?? cur.external_room_name,
        externalRateName: input.externalRateName !== undefined ? input.externalRateName : (cur.external_rate_name ?? null),
        active: input.active !== undefined ? input.active : Boolean(cur.active),
        notes: input.notes !== undefined ? input.notes : (cur.notes ?? null),
      };
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'channel.listing_update',
        entityType: 'channel_listing',
        entityId: params.id,
        summary: `Listing updated — ${after.externalRoomName}`,
        diff: diffOf(before, after),
      });
      const mapped = await getListingById(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('Channel listing');
      return mapped;
    });
    return ok(listing);
  });
}
