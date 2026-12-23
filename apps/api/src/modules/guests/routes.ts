import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { isoDate } from '@lunja/contracts';
import { getPool, isUniqueViolation, query, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { hasPermission, requireAuth, requirePermission, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { getGuestDetail, mapGuestSummary, maskDocumentNumber } from './service.js';

const guestPatchSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().toLowerCase().email('Invalid email address').optional().nullable(),
  phone: z.string().trim().min(5).max(40).optional().nullable(),
  country: z.string().trim().min(2).max(2).toUpperCase().optional().nullable(),
  city: z.string().trim().max(80).optional().nullable(),
  addressLine: z.string().trim().max(200).optional().nullable(),
  postalCode: z.string().trim().max(20).optional().nullable(),
  preferredLanguage: z.enum(['fr', 'en', 'ar']).optional(),
  marketingConsent: z.boolean().optional(),
  vip: z.boolean().optional(),
  notes: z.string().trim().max(2000).optional().nullable(),
  documentType: z.enum(['cin', 'passport', 'other']).optional().nullable(),
  documentNumber: z.string().trim().min(3).max(40).optional().nullable(),
  documentNationality: z.string().trim().min(2).max(2).toUpperCase().optional().nullable(),
  documentExpiresOn: isoDate.optional().nullable(),
});

/**
 * Guest reads are normally guarded by `guests:read`. Housekeeping staff (specifically the
 * housekeeper role, per contract §21) may also read the guest directory, but their
 * responses are always PII-masked because they lack `guests:pii`.
 */
function requireGuestRead(request: FastifyRequest): void {
  const user = request.sessionUser;
  if (!user) throw Errors.unauthorized();
  if (hasPermission(request, 'guests:read')) return;
  if (user.roles.includes('housekeeper')) return;
  throw Errors.forbidden('Missing permission: guests:read', { required: 'guests:read' });
}

const guestReadGuards = {
  preHandler: [
    requireAuth,
    async (request: FastifyRequest) => {
      requireGuestRead(request);
    },
  ],
};

export async function guestsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/guests', guestReadGuards, async (request) => {
    const user = sessionOf(request);
    const q = (request.query ?? {}) as Record<string, unknown>;
    const page = Math.max(1, Number.parseInt(String(q.page ?? '1'), 10) || 1);
    const rawSize = Number.parseInt(String(q.pageSize ?? '50'), 10) || 50;
    const pageSize = Math.min(100, Math.max(1, rawSize));
    const offset = (page - 1) * pageSize;
    const canPii = hasPermission(request, 'guests:pii');

    const where: string[] = ['g.property_id = $1'];
    const params: unknown[] = [user.property.id];
    if (q.search !== undefined && String(q.search).trim() !== '') {
      params.push(`%${String(q.search).trim()}%`);
      const p = `$${params.length}`;
      where.push(
        `((g.first_name || ' ' || g.last_name) ILIKE ${p} OR g.first_name ILIKE ${p} OR g.last_name ILIKE ${p} OR g.email::text ILIKE ${p} OR g.phone ILIKE ${p})`,
      );
    }
    if (q.vip !== undefined && q.vip !== '') {
      const vip = ['true', '1'].includes(String(q.vip).toLowerCase());
      params.push(vip);
      where.push(`g.vip = $${params.length}`);
    }
    if (q.marketingConsent !== undefined && q.marketingConsent !== '') {
      const consent = ['true', '1'].includes(String(q.marketingConsent).toLowerCase());
      params.push(consent);
      where.push(`g.marketing_consent = $${params.length}`);
    }
    const whereSql = where.join(' AND ');

    const totalRows = await query(`SELECT count(*)::int AS n FROM guests g WHERE ${whereSql}`, params);
    const total = Number(totalRows.rows[0].n);

    const listParams = [...params, pageSize, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;
    const res = await query(
      `SELECT g.*,
              COALESCE(a.stays, 0)::int AS stays,
              COALESCE(a.total_spent_minor, 0)::int AS total_spent_minor,
              a.last_stay_check_in
         FROM guests g
         LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE r.status <> 'cancelled')::int AS stays,
                  COALESCE(SUM(r.total_minor) FILTER (WHERE r.status = 'checked_out'), 0)::int AS total_spent_minor,
                  MAX(r.check_in) FILTER (WHERE r.status <> 'cancelled') AS last_stay_check_in
             FROM reservations r
            WHERE r.guest_id = g.id AND r.property_id = g.property_id
         ) a ON true
        WHERE ${whereSql}
        ORDER BY g.created_at DESC, g.id DESC
        LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
      listParams,
    );
    return ok(
      res.rows.map((r) => mapGuestSummary(r, canPii)),
      { total, page, pageSize },
    );
  });

  app.get('/guests/:id', guestReadGuards, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const canPii = hasPermission(request, 'guests:pii');
    const detail = await getGuestDetail(getPool(), user.property.id, id, canPii);
    if (!detail) throw Errors.notFound('Guest');
    return ok(detail);
  });

  app.patch('/guests/:id', { preHandler: [requireAuth, requirePermission('guests:write')] }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const rawBody = (request.body ?? {}) as Record<string, unknown>;
    const input = parse(guestPatchSchema, rawBody);
    const canPii = hasPermission(request, 'guests:pii');

    const columns: Record<string, string> = {
      firstName: 'first_name',
      lastName: 'last_name',
      email: 'email',
      phone: 'phone',
      country: 'country',
      city: 'city',
      addressLine: 'address_line',
      postalCode: 'postal_code',
      preferredLanguage: 'preferred_language',
      marketingConsent: 'marketing_consent',
      vip: 'vip',
      notes: 'notes',
      documentType: 'document_type',
      documentNationality: 'document_nationality',
      documentExpiresOn: 'document_expires_on',
    };

    try {
      await tx(async (c) => {
        const existingRes = await c.query(`SELECT * FROM guests WHERE id = $1 AND property_id = $2 FOR UPDATE`, [id, user.property.id]);
        const existing = existingRes.rows[0];
        if (!existing) throw Errors.notFound('Guest');

        const sets: string[] = [];
        const params: unknown[] = [];
        const after: Record<string, unknown> = {};
        const before: Record<string, unknown> = {};
        const diffKeys = Object.keys(input).filter((k) => k in rawBody && (input as Record<string, unknown>)[k] !== undefined);

        for (const key of diffKeys) {
          if (key === 'documentNumber') continue;
          const col = columns[key];
          if (!col) continue;
          const value = (input as Record<string, unknown>)[key];
          params.push(value ?? null);
          sets.push(`${col} = $${params.length}`);
          after[key] = value ?? null;
          before[key] = (existing as Record<string, unknown>)[col] ?? null;
        }

        // documentNumber is never stored raw: only the masked last 4 digits are persisted.
        if ('documentNumber' in rawBody && input.documentNumber !== undefined) {
          if (input.documentNumber === null) {
            params.push(null);
            sets.push(`document_number_masked = $${params.length}`);
            after.documentNumberMasked = null;
            before.documentNumberMasked = existing.document_number_masked ?? null;
          } else {
            const masked = maskDocumentNumber(input.documentNumber);
            params.push(masked);
            sets.push(`document_number_masked = $${params.length}`);
            after.documentNumberMasked = masked;
            before.documentNumberMasked = existing.document_number_masked ?? null;
          }
        }

        if (input.email !== undefined && input.email !== null && input.email !== existing.email) {
          const dup = await c.query(
            `SELECT id FROM guests WHERE property_id = $1 AND email = $2 AND id <> $3 LIMIT 1`,
            [user.property.id, input.email, id],
          );
          if (dup.rows[0]) throw Errors.conflict('DUPLICATE', 'Another guest already uses this email address');
        }

        if (sets.length > 0) {
          params.push(id, user.property.id);
          const idIdx = params.length - 1;
          const propIdx = params.length;
          await c.query(
            `UPDATE guests SET ${sets.join(', ')}, updated_at = now() WHERE id = $${idIdx} AND property_id = $${propIdx}`,
            params,
          );
        }

        await writeAudit(c, {
          ...actorFromRequest(request),
          propertyId: user.property.id,
          action: 'guest.update',
          entityType: 'guest',
          entityId: id,
          summary: `Guest ${existing.first_name} ${existing.last_name} updated`,
          // documentNumber is deliberately excluded from the audit diff (only masked storage is kept).
          diff: diffOf(before, after),
        });
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw Errors.conflict('DUPLICATE', 'Another guest already uses this email address');
      throw err;
    }

    const detail = await getGuestDetail(getPool(), user.property.id, id, canPii);
    if (!detail) throw Errors.notFound('Guest');
    return ok(detail);
  });
}
