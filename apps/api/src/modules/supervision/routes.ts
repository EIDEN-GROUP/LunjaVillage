import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { isoDate } from '@lunja/contracts';
import { getPool } from '../../db/pool.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import { avatarUrlOf, requireSupervisor, sessionOf } from '../../lib/auth.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { addDays, zonedMidnightToUtc } from '../../lib/time.js';
import { likePattern } from '../operations-shared.js';

/*
 * Eiden Group supervision space: who did what, who signed in from where, and what needs a look.
 * Read-only over audit_events (append-only), plus one action: sign a person out everywhere.
 * Hidden from hotel staff: every route answers 404 unless the account is an Eiden Group supervisor.
 */

const KIND_SQL: Record<string, string> = {
  reservations: `(a.action LIKE 'reservation.%' OR a.action LIKE 'invoice.%' OR a.action LIKE 'folio.%' OR a.action LIKE 'block.%' OR a.action LIKE 'declarations.%')`,
  team: `(a.action LIKE 'user.%' OR a.action LIKE 'settings.%' OR a.action LIKE 'supervision.%' OR a.action LIKE 'allocation%')`,
  logins: `(a.action LIKE 'auth.%')`,
  auto: `(a.action LIKE 'import.%' OR a.action LIKE 'channel.%' OR a.action LIKE 'webhook.%' OR a.action LIKE 'system.%' OR a.action LIKE 'sync.%')`,
};
// Technical noise nobody needs to read: short booking holds on the website.
const NOISE = `a.action NOT LIKE 'hold.%' AND a.action <> 'notifications.read'`;

const rangeSchema = z.object({ from: isoDate, to: isoDate });
const journalSchema = rangeSchema.extend({
  kind: z.enum(['all', 'reservations', 'team', 'logins', 'auto']).optional(),
  userId: z.string().uuid().optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
  pageSize: z.coerce.number().int().min(1).max(300).optional(),
});

function bounds(from: string, to: string, tz: string) {
  return { start: zonedMidnightToUtc(from, tz).toISOString(), end: zonedMidnightToUtc(addDays(to, 1), tz).toISOString() };
}

// Events of this property, plus sign-in events that are not yet tied to a property (failed attempts).
const SCOPE = `(a.property_id = $1 OR (a.property_id IS NULL AND a.action LIKE 'auth.%'))`;

const ROLE_OF_USER = `(SELECT r.code FROM user_property_roles upr JOIN roles r ON r.id = upr.role_id
                        WHERE upr.user_id = u.id AND upr.property_id = $1 ORDER BY r.sort_order LIMIT 1)`;

export async function supervisionRoutes(app: FastifyInstance): Promise<void> {
  const pre = { preHandler: [requireSupervisor] };

  /* Journal: every event, newest first, with the person and the reservation it touched. */
  app.get('/supervision/journal', pre, async (request) => {
    const me = sessionOf(request);
    const q = parse(journalSchema, request.query ?? {});
    const { start, end } = bounds(q.from, q.to, me.property.timezone);
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 60;
    const params: unknown[] = [me.property.id, start, end];
    const where = [SCOPE, `a.created_at >= $2::timestamptz`, `a.created_at < $3::timestamptz`, NOISE];
    if (q.kind && q.kind !== 'all') where.push(KIND_SQL[q.kind]!);
    if (q.userId) {
      params.push(q.userId);
      where.push(`a.actor_user_id = $${params.length}`);
    }
    if (q.search) {
      params.push(likePattern(q.search));
      const p = `$${params.length}`;
      where.push(`(a.summary ILIKE ${p} ESCAPE '\\' OR a.actor_email ILIKE ${p} ESCAPE '\\' OR res.reference ILIKE ${p} ESCAPE '\\'
                  OR (g.first_name || ' ' || g.last_name) ILIKE ${p} ESCAPE '\\' OR u.full_name ILIKE ${p} ESCAPE '\\')`);
    }
    const from = `
      FROM audit_events a
      LEFT JOIN users u ON u.id = a.actor_user_id
      LEFT JOIN reservations res ON a.entity_type = 'reservation' AND res.id::text = a.entity_id
      LEFT JOIN guests g ON g.id = res.guest_id
      WHERE ${where.join(' AND ')}`;
    const db = getPool();
    const total = await db.query(`SELECT count(*)::int AS n ${from}`, params);
    const rows = await db.query(
      `SELECT a.id, a.created_at, a.action, a.actor_type, a.actor_user_id, a.actor_email, a.entity_type, a.entity_id, a.summary, a.diff, a.ip, a.user_agent,
              u.full_name, u.avatar_updated_at, ${ROLE_OF_USER} AS role,
              res.id AS res_id, res.reference AS res_ref, g.first_name AS g_first, g.last_name AS g_last,
              (a.action = 'auth.login' AND a.user_agent IS NOT NULL AND NOT EXISTS (
                 SELECT 1 FROM audit_events b WHERE b.action = 'auth.login' AND b.actor_user_id = a.actor_user_id
                   AND b.user_agent = a.user_agent AND b.id < a.id)) AS new_device
       ${from}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    );
    return ok(
      rows.rows.map((r) => ({
        id: Number(r.id),
        at: new Date(r.created_at).toISOString(),
        action: r.action as string,
        actorType: r.actor_type as string,
        actor: r.actor_user_id
          ? { id: r.actor_user_id as string, name: (r.full_name as string) ?? r.actor_email, email: r.actor_email as string, role: (r.role as string) ?? null, avatarUrl: avatarUrlOf(r.actor_user_id, r.avatar_updated_at) }
          : r.actor_email
            ? { id: null, name: r.actor_email as string, email: r.actor_email as string, role: null, avatarUrl: null }
            : null,
        entityType: r.entity_type as string,
        entityId: (r.entity_id as string) ?? null,
        reservation: r.res_id ? { id: r.res_id as string, reference: r.res_ref as string, guestName: `${r.g_first ?? ''} ${r.g_last ?? ''}`.trim() } : null,
        summary: (r.summary as string) ?? null,
        diff: r.diff ?? null,
        ip: (r.ip as string) ?? null,
        userAgent: (r.user_agent as string) ?? null,
        newDevice: Boolean(r.new_device),
      })),
      { total: Number(total.rows[0]?.n ?? 0), page, pageSize },
    );
  });

  /* Overview: totals, activity per day, each person, and what needs a look. */
  app.get('/supervision/overview', pre, async (request) => {
    const me = sessionOf(request);
    const q = parse(rangeSchema, request.query ?? {});
    const tz = me.property.timezone;
    const { start, end } = bounds(q.from, q.to, tz);
    const db = getPool();
    const P3 = [me.property.id, start, end];
    const P = [...P3, tz];
    const inRange = `${SCOPE} AND a.created_at >= $2::timestamptz AND a.created_at < $3::timestamptz`;

    const totals = await db.query(
      `SELECT
         count(*) FILTER (WHERE a.actor_type = 'user' AND a.action NOT LIKE 'auth.%' AND ${NOISE})::int AS staff_actions,
         count(*) FILTER (WHERE a.action = 'auth.login')::int AS logins,
         count(*) FILTER (WHERE a.action = 'auth.login_failed')::int AS failed_logins,
         count(*) FILTER (WHERE a.action = 'auth.account_locked')::int AS locked,
         count(*) FILTER (WHERE a.action IN ('reservation.create', 'reservation.import'))::int AS bookings,
         count(*) FILTER (WHERE a.action = 'reservation.cancel' OR (a.action = 'reservation.import_status_sync' AND a.summary ILIKE '%cancelled%'))::int AS cancellations,
         count(*) FILTER (WHERE a.action = 'reservation.check_in')::int AS check_ins,
         count(*) FILTER (WHERE a.action = 'reservation.check_out')::int AS check_outs,
         count(*) FILTER (WHERE a.action = 'reservation.payment')::int AS payments,
         count(*) FILTER (WHERE a.action = 'reservation.invoice')::int AS invoices,
         count(*) FILTER (WHERE a.action = 'reservation.update')::int AS changes
       FROM audit_events a WHERE ${inRange}`,
      P3,
    );

    const byDay = await db.query(
      `SELECT to_char((a.created_at AT TIME ZONE $4)::date, 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE a.actor_type = 'user' AND a.action NOT LIKE 'auth.%' AND ${NOISE})::int AS staff,
              count(*) FILTER (WHERE a.actor_type IN ('guest', 'connector', 'system') AND a.action IN ('reservation.create', 'reservation.import'))::int AS bookings,
              count(*) FILTER (WHERE a.action = 'auth.login_failed')::int AS failed
         FROM audit_events a WHERE ${inRange}
        GROUP BY 1 ORDER BY 1`,
      P,
    );

    const people = await db.query(
      `SELECT u.id, u.full_name, u.email, u.job_title, u.status, u.last_login_at, u.avatar_updated_at, u.locked_until, ${ROLE_OF_USER} AS role,
              (SELECT count(*)::int FROM audit_events a WHERE a.actor_user_id = u.id AND a.action NOT LIKE 'auth.%' AND ${NOISE}
                  AND a.created_at >= $2::timestamptz AND a.created_at < $3::timestamptz) AS actions,
              (SELECT count(*)::int FROM audit_events a WHERE a.actor_user_id = u.id AND a.action = 'auth.login'
                  AND a.created_at >= $2::timestamptz AND a.created_at < $3::timestamptz) AS logins,
              (SELECT count(*)::int FROM audit_events a WHERE a.entity_id = u.id::text AND a.action = 'auth.login_failed'
                  AND a.created_at >= $2::timestamptz AND a.created_at < $3::timestamptz) AS failed,
              (SELECT a.action FROM audit_events a WHERE a.actor_user_id = u.id AND a.action NOT LIKE 'auth.%' AND ${NOISE}
                  ORDER BY a.created_at DESC LIMIT 1) AS last_action,
              (SELECT a.created_at FROM audit_events a WHERE a.actor_user_id = u.id AND a.action NOT LIKE 'auth.%' AND ${NOISE}
                  ORDER BY a.created_at DESC LIMIT 1) AS last_action_at,
              COALESCE((SELECT json_agg(json_build_object('id', s.id, 'ip', s.ip, 'userAgent', s.user_agent, 'createdAt', s.created_at, 'lastUsedAt', s.last_used_at) ORDER BY s.last_used_at DESC)
                  FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now()), '[]'::json) AS sessions
         FROM users u
        WHERE EXISTS (SELECT 1 FROM user_property_roles upr WHERE upr.user_id = u.id AND upr.property_id = $1)
        ORDER BY u.status ASC, u.full_name ASC`,
      [me.property.id, start, end],
    );

    // What needs a look, worst first.
    const alerts: { level: 'danger' | 'warn' | 'info'; kind: string; at: string; email: string | null; text: string; ip: string | null }[] = [];
    const failed = await db.query(
      `SELECT a.actor_email, count(*)::int AS n, max(a.created_at) AS last, (array_agg(a.ip ORDER BY a.created_at DESC))[1] AS ip
         FROM audit_events a WHERE ${inRange} AND a.action = 'auth.login_failed'
        GROUP BY a.actor_email HAVING count(*) >= 3 ORDER BY max(a.created_at) DESC`,
      P3,
    );
    for (const r of failed.rows) alerts.push({ level: 'danger', kind: 'failed', at: new Date(r.last).toISOString(), email: r.actor_email, ip: r.ip, text: `${r.n} mots de passe faux` });
    const locked = await db.query(`SELECT a.actor_email, a.created_at, a.ip FROM audit_events a WHERE ${inRange} AND a.action = 'auth.account_locked' ORDER BY a.created_at DESC`, P3);
    for (const r of locked.rows) alerts.push({ level: 'danger', kind: 'locked', at: new Date(r.created_at).toISOString(), email: r.actor_email, ip: r.ip, text: 'Compte bloqué 15 minutes' });
    const night = await db.query(
      `SELECT a.actor_email, a.created_at, a.ip FROM audit_events a
        WHERE ${inRange} AND a.action = 'auth.login' AND extract(hour FROM a.created_at AT TIME ZONE $4) < 6
        ORDER BY a.created_at DESC LIMIT 20`,
      P,
    );
    for (const r of night.rows) alerts.push({ level: 'warn', kind: 'night', at: new Date(r.created_at).toISOString(), email: r.actor_email, ip: r.ip, text: 'Connexion en pleine nuit' });
    const newDev = await db.query(
      `SELECT a.actor_email, a.created_at, a.ip FROM audit_events a
        WHERE ${inRange} AND a.action = 'auth.login' AND a.user_agent IS NOT NULL
          AND EXISTS (SELECT 1 FROM audit_events c WHERE c.action = 'auth.login' AND c.actor_user_id = a.actor_user_id AND c.id < a.id)
          AND NOT EXISTS (SELECT 1 FROM audit_events b WHERE b.action = 'auth.login' AND b.actor_user_id = a.actor_user_id AND b.user_agent = a.user_agent AND b.id < a.id)
        ORDER BY a.created_at DESC LIMIT 20`,
      P3,
    );
    for (const r of newDev.rows) alerts.push({ level: 'info', kind: 'device', at: new Date(r.created_at).toISOString(), email: r.actor_email, ip: r.ip, text: 'Connexion depuis un nouvel appareil' });
    const acct = await db.query(
      `SELECT a.actor_email, a.created_at, a.action, a.summary FROM audit_events a
        WHERE ${inRange} AND a.action IN ('user.create', 'user.update', 'auth.password_changed', 'auth.sessions_revoked', 'supervision.logout_user')
        ORDER BY a.created_at DESC LIMIT 30`,
      P3,
    );
    for (const r of acct.rows) {
      const text =
        r.action === 'user.create' ? 'Nouveau compte créé'
        : r.action === 'user.update' ? 'Compte de l’équipe modifié'
        : r.action === 'auth.password_changed' ? 'Mot de passe changé'
        : r.action === 'supervision.logout_user' ? 'Personne déconnectée par Eiden Group'
        : 'Appareils déconnectés';
      alerts.push({ level: 'info', kind: 'account', at: new Date(r.created_at).toISOString(), email: r.actor_email, ip: null, text });
    }
    const rank = { danger: 0, warn: 1, info: 2 } as const;
    alerts.sort((a, b) => rank[a.level] - rank[b.level] || b.at.localeCompare(a.at));

    // Sales: bookings made in the period, by channel, and for the website by origin (UTM).
    const channels = await db.query(
      `SELECT r.channel_code AS code,
              count(*) FILTER (WHERE r.status <> 'cancelled')::int AS bookings,
              count(*) FILTER (WHERE r.status = 'cancelled')::int AS cancelled,
              COALESCE(sum(r.nights) FILTER (WHERE r.status <> 'cancelled'), 0)::int AS nights,
              COALESCE(sum(r.total_minor) FILTER (WHERE r.status <> 'cancelled'), 0)::bigint AS revenue
         FROM reservations r
        WHERE r.property_id = $1 AND r.created_at >= $2::timestamptz AND r.created_at < $3::timestamptz
        GROUP BY r.channel_code`,
      P3,
    );
    const origins = await db.query(
      `SELECT COALESCE(NULLIF(lower(r.attribution->>'source'), ''),
                       CASE WHEN r.attribution->>'referrer' ~ '^https?://' THEN regexp_replace(r.attribution->>'referrer', '^https?://(www\\.)?([^/:]+).*$', '\\2') END,
                       'direct') AS source,
              COALESCE(NULLIF(lower(r.attribution->>'medium'), ''), CASE WHEN r.attribution->>'referrer' ~ '^https?://' THEN 'referral' ELSE 'none' END) AS medium,
              NULLIF(r.attribution->>'campaign', '') AS campaign,
              count(*) FILTER (WHERE r.status <> 'cancelled')::int AS bookings,
              COALESCE(sum(r.total_minor) FILTER (WHERE r.status <> 'cancelled'), 0)::bigint AS revenue,
              count(*) FILTER (WHERE r.attribution IS NULL)::int AS untracked
         FROM reservations r
        WHERE r.property_id = $1 AND r.channel_code = 'website' AND r.created_at >= $2::timestamptz AND r.created_at < $3::timestamptz
        GROUP BY 1, 2, 3
        ORDER BY bookings DESC, revenue DESC`,
      P3,
    );
    const t = totals.rows[0] ?? {};
    return ok({
      from: q.from,
      to: q.to,
      totals: {
        staffActions: t.staff_actions ?? 0,
        logins: t.logins ?? 0,
        failedLogins: t.failed_logins ?? 0,
        locked: t.locked ?? 0,
        bookings: t.bookings ?? 0,
        cancellations: t.cancellations ?? 0,
        checkIns: t.check_ins ?? 0,
        checkOuts: t.check_outs ?? 0,
        payments: t.payments ?? 0,
        invoices: t.invoices ?? 0,
        changes: t.changes ?? 0,
      },
      byDay: byDay.rows.map((r) => ({ date: r.day as string, staff: r.staff as number, bookings: r.bookings as number, failed: r.failed as number })),
      people: people.rows.map((r) => ({
        id: r.id as string,
        name: r.full_name as string,
        email: r.email as string,
        jobTitle: (r.job_title as string) ?? null,
        role: (r.role as string) ?? null,
        status: r.status as string,
        avatarUrl: avatarUrlOf(r.id, r.avatar_updated_at),
        lastLoginAt: r.last_login_at ? new Date(r.last_login_at).toISOString() : null,
        lockedUntil: r.locked_until && new Date(r.locked_until).getTime() > Date.now() ? new Date(r.locked_until).toISOString() : null,
        actions: r.actions as number,
        logins: r.logins as number,
        failedLogins: r.failed as number,
        lastAction: (r.last_action as string) ?? null,
        lastActionAt: r.last_action_at ? new Date(r.last_action_at).toISOString() : null,
        sessions: (r.sessions as { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastUsedAt: string }[]) ?? [],
      })),
      alerts,
      channels: channels.rows.map((r) => ({ code: r.code as string, bookings: r.bookings as number, cancelled: r.cancelled as number, nights: r.nights as number, revenueMinor: Number(r.revenue) })),
      origins: origins.rows.map((r) => ({ source: r.source as string, medium: r.medium as string, campaign: (r.campaign as string) ?? null, bookings: r.bookings as number, revenueMinor: Number(r.revenue), untracked: r.untracked as number })),
      currency: me.property.currency,
    });
  });

  /* Bookings made in the period, with their channel and website origin. */
  app.get('/supervision/bookings', pre, async (request) => {
    const me = sessionOf(request);
    const q = parse(rangeSchema, request.query ?? {});
    const { start, end } = bounds(q.from, q.to, me.property.timezone);
    const rows = await getPool().query(
      `SELECT r.id, r.reference, r.channel_code, r.status, r.check_in, r.check_out, r.nights, r.total_minor, r.created_at, r.attribution,
              g.first_name, g.last_name, ut.name_fr AS unit_name
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
         JOIN unit_types ut ON ut.id = r.unit_type_id
        WHERE r.property_id = $1 AND r.created_at >= $2::timestamptz AND r.created_at < $3::timestamptz
        ORDER BY r.created_at DESC
        LIMIT 300`,
      [me.property.id, start, end],
    );
    return ok(
      rows.rows.map((r) => ({
        id: r.id as string,
        reference: r.reference as string,
        channelCode: r.channel_code as string,
        status: r.status as string,
        checkIn: String(r.check_in instanceof Date ? r.check_in.toISOString().slice(0, 10) : r.check_in).slice(0, 10),
        checkOut: String(r.check_out instanceof Date ? r.check_out.toISOString().slice(0, 10) : r.check_out).slice(0, 10),
        nights: Number(r.nights),
        totalMinor: Number(r.total_minor),
        createdAt: new Date(r.created_at).toISOString(),
        guestName: `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
        unitName: (r.unit_name as string | null) ?? '',
        attribution: (r.attribution as Record<string, string> | null) ?? null,
      })),
    );
  });

  /* Sign a person out of every device (lost phone, someone leaving). */
  app.post('/supervision/users/:id/logout', pre, async (request) => {
    const me = sessionOf(request);
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params);
    const db = getPool();
    const u = await db.query(
      `SELECT u.id, u.full_name FROM users u JOIN user_property_roles upr ON upr.user_id = u.id AND upr.property_id = $1 WHERE u.id = $2 LIMIT 1`,
      [me.property.id, id],
    );
    if (!u.rows[0]) throw Errors.notFound('User');
    const res = await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()`, [id]);
    await writeAudit(db, {
      ...actorFromRequest(request),
      propertyId: me.property.id,
      action: 'supervision.logout_user',
      entityType: 'user',
      entityId: id,
      summary: `${u.rows[0].full_name} signed out of ${res.rowCount ?? 0} device(s) by Eiden Group`,
    });
    return ok({ revoked: res.rowCount ?? 0 });
  });
}
