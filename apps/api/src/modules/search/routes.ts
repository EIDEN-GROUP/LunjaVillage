import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { GuestSummary, SearchResults } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { maskEmail, maskPhone } from '../../lib/crypto.js';
import { ok, parse } from '../../lib/http.js';
import { loc } from '../../lib/pricing.js';
import { toIso, toIsoOrNull } from '../../lib/time.js';
import { likePattern, queryReservationSummaries } from '../operations-shared.js';

const querySchema = z.object({
  q: z.string().trim().max(120).optional(),
});

export async function searchRoutes(app: FastifyInstance): Promise<void> {
  app.get('/search', { preHandler: [requireAuth, requirePermission('search:use')] }, async (request) => {
    const user = sessionOf(request);
    const propertyId = user.property.id;
    const canPii = hasPermission(request, 'guests:pii');
    const { q } = parse(querySchema, request.query ?? {});
    const term = (q ?? '').trim();
    const empty: SearchResults = { reservations: [], guests: [], units: [], tickets: [] };
    if (term.length < 2) return ok(empty);

    const db = getPool();
    const pattern = likePattern(term);

    // Reservations: reference, guest name, email, phone
    const reservations = await queryReservationSummaries(db, propertyId, canPii, {
      where: `(r.reference ILIKE $2 ESCAPE '\\' OR g.first_name ILIKE $2 ESCAPE '\\' OR g.last_name ILIKE $2 ESCAPE '\\'
               OR (g.first_name || ' ' || g.last_name) ILIKE $2 ESCAPE '\\' OR g.email ILIKE $2 ESCAPE '\\' OR g.phone ILIKE $2 ESCAPE '\\')`,
      params: [pattern],
      orderBy: 'r.created_at DESC, r.id DESC',
      limit: 6,
    });

    // Guests with stay aggregates
    const guestRes = await db.query(
      `SELECT g.id, g.first_name, g.last_name, g.email, g.phone, g.country, g.preferred_language, g.vip,
              g.marketing_consent, g.document_type, g.document_number_masked, g.document_nationality, g.notes, g.created_at,
              (SELECT count(*)::int FROM reservations r WHERE r.guest_id = g.id AND r.status <> 'cancelled') AS stays,
              (SELECT COALESCE(SUM(r.total_minor), 0)::int FROM reservations r WHERE r.guest_id = g.id AND r.status = 'checked_out') AS total_spent,
              (SELECT max(r.check_in) FROM reservations r WHERE r.guest_id = g.id AND r.status <> 'cancelled') AS last_stay
         FROM guests g
        WHERE g.property_id = $1
          AND (g.first_name ILIKE $2 ESCAPE '\\' OR g.last_name ILIKE $2 ESCAPE '\\'
               OR (g.first_name || ' ' || g.last_name) ILIKE $2 ESCAPE '\\' OR g.email ILIKE $2 ESCAPE '\\' OR g.phone ILIKE $2 ESCAPE '\\')
        ORDER BY g.created_at DESC
        LIMIT 6`,
      [propertyId, pattern],
    );
    const guests: GuestSummary[] = guestRes.rows.map((g) => ({
      id: g.id,
      firstName: g.first_name,
      lastName: g.last_name,
      email: canPii ? (g.email ?? null) : null,
      emailMasked: maskEmail(g.email),
      phone: canPii ? (g.phone ?? null) : null,
      phoneMasked: maskPhone(g.phone),
      country: g.country ?? null,
      preferredLanguage: g.preferred_language,
      vip: Boolean(g.vip),
      marketingConsent: Boolean(g.marketing_consent),
      documentType: g.document_type ?? null,
      documentNumberMasked: g.document_number_masked ?? null,
      documentNationality: g.document_nationality ?? null,
      notes: canPii ? (g.notes ?? null) : null,
      createdAt: toIso(g.created_at),
      stays: Number(g.stays ?? 0),
      totalSpentMinor: Number(g.total_spent ?? 0),
      lastStayCheckIn: toIsoOrNull(g.last_stay)?.slice(0, 10) ?? null,
    }));

    // Units
    const unitRes = await db.query(
      `SELECT u.id, u.code, u.status, ut.name_fr, ut.name_en, ut.name_ar
         FROM units u JOIN unit_types ut ON ut.id = u.unit_type_id
        WHERE u.property_id = $1 AND u.code ILIKE $2 ESCAPE '\\'
        ORDER BY u.code
        LIMIT 5`,
      [propertyId, pattern],
    );

    // Maintenance tickets
    const ticketRes = await db.query(
      `SELECT id, title, status FROM maintenance_tickets
        WHERE property_id = $1 AND title ILIKE $2 ESCAPE '\\'
        ORDER BY created_at DESC
        LIMIT 4`,
      [propertyId, pattern],
    );

    const results: SearchResults = {
      reservations,
      guests,
      units: unitRes.rows.map((u) => ({
        id: u.id,
        code: u.code,
        unitTypeName: loc(u.name_fr, u.name_en, u.name_ar),
        status: u.status,
      })),
      tickets: ticketRes.rows.map((t) => ({ id: t.id, title: t.title, status: t.status })),
    };
    return ok(results);
  });
}
