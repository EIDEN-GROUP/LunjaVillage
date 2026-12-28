import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { permissionsForRoles, ROLE_CODES, type Locale, type Permission, type RoleCode, type SessionUser } from '@lunja/contracts';
import type { Db } from '../db/pool.js';
import { env } from '../env.js';
import { randomToken, sha256 } from './crypto.js';
import { Errors } from './errors.js';

export const SESSION_COOKIE = 'lunja_session';

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.isProduction,
    path: '/',
    maxAge: env.sessionTtlHours * 3600,
    // Optional parent-domain cookie (e.g. .lunjavillage.com) so the login subdomain and the dashboard share the session.
    ...(env.cookieDomain ? { domain: env.cookieDomain } : {}),
  });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/', ...(env.cookieDomain ? { domain: env.cookieDomain } : {}) });
}

export interface CreatedSession {
  token: string;
  sessionId: string;
  expiresAt: string;
}

/** Create a server-side session. The raw token is returned once; only its SHA-256 hash is stored. */
export async function createSession(
  db: Db,
  args: { userId: string; ip?: string | null; userAgent?: string | null },
): Promise<CreatedSession> {
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + env.sessionTtlHours * 3_600_000).toISOString();
  const res = await db.query(
    `INSERT INTO sessions (user_id, token_hash, ip, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [args.userId, sha256(token), args.ip ?? null, args.userAgent?.slice(0, 300) ?? null, expiresAt],
  );
  return { token, sessionId: res.rows[0].id, expiresAt };
}

export async function revokeSessionByToken(db: Db, token: string): Promise<void> {
  await db.query(`UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`, [sha256(token)]);
}

export async function revokeAllUserSessions(db: Db, userId: string, exceptTokenHash?: string | null): Promise<void> {
  if (exceptTokenHash) {
    await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`, [userId, exceptTokenHash]);
  } else {
    await db.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, [userId]);
  }
}

/* The photo URL changes when the photo changes, so browsers can keep it in cache. */
export function avatarUrlOf(userId: string, updatedAt: Date | string | null | undefined): string | null {
  if (!updatedAt) return null;
  return `/api/v1/users/${userId}/avatar?v=${new Date(updatedAt).getTime()}`;
}

/**
 * Resolve a session cookie token into a SessionUser (user + property roles + permissions).
 * Implements sliding expiry capped by the absolute session lifetime. Returns null when invalid.
 */
export async function loadSessionUser(db: Db, token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const res = await db.query(
      `SELECT s.id AS session_id, s.created_at AS session_created_at, s.last_used_at,
              u.id AS user_id, u.email, u.full_name, u.phone, u.status, u.totp_enabled,
              u.job_title, u.avatar_updated_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
        LIMIT 1`,
      [sha256(token)],
    );
    const row = res.rows[0];
    if (!row || row.status !== 'active') return null;

    const roleRes = await db.query(
      `SELECT r.code, upr.property_id
         FROM user_property_roles upr
         JOIN roles r ON r.id = upr.role_id
        WHERE upr.user_id = $1
        ORDER BY r.sort_order, r.code`,
      [row.user_id],
    );
    if (roleRes.rows.length === 0) return null;
    const propertyId = roleRes.rows[0].property_id as string;
    const roles = roleRes.rows
      .filter((r) => r.property_id === propertyId && (ROLE_CODES as readonly string[]).includes(r.code))
      .map((r) => r.code as RoleCode);
    if (roles.length === 0) return null;

    const propRes = await db.query(
      `SELECT id, code, name, timezone, currency, default_locale FROM properties WHERE id = $1 AND status = 'active'`,
      [propertyId],
    );
    const p = propRes.rows[0];
    if (!p) return null;

    // Sliding expiry, capped by absolute lifetime measured from session creation.
    const absExpiryMs = new Date(row.session_created_at).getTime() + env.sessionAbsoluteTtlDays * 86_400_000;
    const slidingMs = Date.now() + env.sessionTtlHours * 3_600_000;
    const newExpiry = new Date(Math.min(absExpiryMs, slidingMs));
    if (Date.now() - new Date(row.last_used_at).getTime() > 60_000) {
      await db.query(`UPDATE sessions SET last_used_at = now(), expires_at = $2 WHERE id = $1`, [row.session_id, newExpiry.toISOString()]);
    }

    return {
      id: row.user_id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone ?? null,
      jobTitle: row.job_title ?? null,
      avatarUrl: avatarUrlOf(row.user_id, row.avatar_updated_at),
      roles,
      permissions: permissionsForRoles(roles),
      property: {
        id: p.id,
        code: p.code,
        name: p.name,
        timezone: p.timezone,
        currency: String(p.currency).trim(),
        defaultLocale: p.default_locale as Locale,
      },
      mfaEnabled: Boolean(row.totp_enabled),
      // Only present on Eiden Group accounts: hotel accounts never see the word.
      ...(isSupervisorEmail(row.email) ? { supervisor: true } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * SQL condition that leaves Eiden Group accounts out, so the hotel never sees them
 * (team list, history). Built from server config only, never from a request.
 */
export function notSupervisorSql(col: string): string {
  const pats = env.supervisors.map((x) => {
    const esc = x.replace(/[\\%_]/g, (m) => `\\${m}`).replace(/'/g, "''");
    return `'${x.startsWith('@') ? `%${esc}` : esc}'`;
  });
  if (!pats.length) return 'TRUE';
  return `NOT (lower(COALESCE(${col}, '')) LIKE ANY (ARRAY[${pats.join(', ')}]::text[]))`;
}

/** Eiden Group accounts (env SUPERVISORS: emails or '@domain'). */
export function isSupervisorEmail(email: string | null | undefined): boolean {
  const e = String(email ?? '').toLowerCase();
  if (!e) return false;
  return env.supervisors.some((s) => (s.startsWith('@') ? e.endsWith(s) : e === s));
}

/** Fastify preHandler: only Eiden Group supervisors. Answers 404 to everyone else, so the space stays invisible. */
export const requireSupervisor: preHandlerAsyncHookHandler = async (request: FastifyRequest) => {
  const user = request.sessionUser;
  if (!user) throw Errors.unauthorized();
  if (!isSupervisorEmail(user.email)) throw Errors.notFound();
};

/** Fastify preHandler: requires a valid session. */
export const requireAuth: preHandlerAsyncHookHandler = async (request: FastifyRequest) => {
  if (!request.sessionUser) throw Errors.unauthorized();
};

/** Fastify preHandler factory: requires a session holding the given permission. */
export function requirePermission(permission: Permission): preHandlerAsyncHookHandler {
  return async (request: FastifyRequest) => {
    const user = request.sessionUser;
    if (!user) throw Errors.unauthorized();
    if (!user.permissions.includes(permission)) {
      throw Errors.forbidden(`Missing permission: ${permission}`, { required: permission });
    }
  };
}

export function hasPermission(request: FastifyRequest, permission: Permission): boolean {
  return Boolean(request.sessionUser?.permissions.includes(permission));
}

/** Typed accessor for handlers that run behind requireAuth. */
export function sessionOf(request: FastifyRequest): SessionUser {
  if (!request.sessionUser) throw Errors.unauthorized();
  return request.sessionUser;
}
