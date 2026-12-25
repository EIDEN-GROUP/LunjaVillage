import type { FastifyInstance } from 'fastify';
import { bookingComCommitSchema, bookingComEmailSchema, bookingComPreviewSchema } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { commitBookingComImport, OTA_LABELS, previewBookingComImport, type OtaChannelCode } from '../../lib/bookingcom-import.js';
import { OTA_SLUG_TO_CHANNEL } from '../../lib/ota-channels.js';
import { importBookingComEmail, listEmailImports, previewBookingComEmail } from '../../lib/bookingcom-email-import.js';
import { ok, parse } from '../../lib/http.js';

/**
 * Manual-mode OTA imports for every OTA channel: Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee.
 *
 * None of these OTAs gives a single property self-serve API access (their APIs are for certified partners /
 * connectivity providers only), so the platform consumes the reservations report exported from the partner
 * extranet and the notification emails (new booking / cancellation) — no scraping, no extranet automation.
 *
 * Routes are exposed under `/imports/{slug}/*` for every OTA slug: bookingcom, expedia, airbnb, agoda, accor, ezee.
 * Permissions: `reservations:write` (preview/commit), `reservations:read` (email log).
 */

const SLUG_CHANNEL: Record<string, OtaChannelCode> = { ...OTA_SLUG_TO_CHANNEL };

export async function importsRoutes(app: FastifyInstance): Promise<void> {
  for (const [slug, channelCode] of Object.entries(SLUG_CHANNEL)) {
    const label = OTA_LABELS[channelCode];

    // Per-route 4 MB limit: a 2 MB CSV plus JSON escaping must fit (the global JSON body limit is 1 MB).
    app.post(`/imports/${slug}/preview`, { bodyLimit: 4_000_000, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
      const user = sessionOf(request);
      const input = parse(bookingComPreviewSchema, request.body);
      const preview = await previewBookingComImport(getPool(), user.property.id, { ...input, channelCode });
      return ok(preview);
    });

    app.post(`/imports/${slug}/commit`, { bodyLimit: 4_000_000, config: { rateLimit: { max: 30, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
      const user = sessionOf(request);
      const input = parse(bookingComCommitSchema, request.body);
      const result = await commitBookingComImport(getPool(), user.property.id, { id: user.id, email: user.email }, { ...input, channelCode });
      return ok(result);
    });

    /** OTA email tracking — parse a pasted / uploaded notification email (no writes). Channel is detected from the email. */
    app.post(`/imports/${slug}/email/preview`, { bodyLimit: 2_000_000, config: { rateLimit: { max: 120, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
      const user = sessionOf(request);
      const input = parse(bookingComEmailSchema, request.body);
      return ok(await previewBookingComEmail(getPool(), user.property.id, input));
    });

    /** OTA email tracking — import the booking / apply the cancellation from a notification email. */
    app.post(`/imports/${slug}/email/commit`, { bodyLimit: 2_000_000, config: { rateLimit: { max: 60, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('reservations:write')] }, async (request) => {
      const user = sessionOf(request);
      const input = parse(bookingComEmailSchema, request.body);
      const outcome = await importBookingComEmail(getPool(), user.property.id, { id: user.id, email: user.email }, { ...input, source: 'api' });
      return ok(outcome);
    });

    /** Log of every notification email handled for this channel (dashboard/API, inbox folder, IMAP, automation). */
    app.get(`/imports/${slug}/emails`, { config: { rateLimit: { max: 240, timeWindow: '1 minute' } }, preHandler: [requireAuth, requirePermission('reservations:read')] }, async (request) => {
      const user = sessionOf(request);
      const q = (request.query ?? {}) as { limit?: string };
      const limit = Math.min(Math.max(Number(q.limit) || 25, 1), 100);
      const rows = await listEmailImports(getPool(), user.property.id, limit, channelCode);
      return ok(rows, { total: rows.length });
    });

    void label;
  }
}
