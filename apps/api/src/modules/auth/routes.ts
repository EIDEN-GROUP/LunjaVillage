import type { FastifyInstance, FastifyRequest } from 'fastify';
import { permissionsForRoles, ROLE_CODES, type Locale, type LoginResponse, type RoleCode, type SessionUser, type UserSession } from '@lunja/contracts';
import {
  avatarUploadSchema,
  profileUpdateSchema,
  loginSchema,
  mfaDisableSchema,
  mfaEnableSchema,
  mfaVerifySchema,
  passwordChangeSchema,
} from '@lunja/contracts';
import { getPool, query, tx } from '../../db/pool.js';
import { env } from '../../env.js';
import { actorFromRequest, writeAudit } from '../../lib/audit.js';
import {
  avatarUrlOf,
  clearSessionCookie,
  createSession,
  hasPermission,
  requireAuth,
  revokeAllUserSessions,
  revokeSessionByToken,
  SESSION_COOKIE,
  sessionOf,
  setSessionCookie,
} from '../../lib/auth.js';
import {
  generateTotpSecret,
  hashPassword,
  otpauthUri,
  randomToken,
  sha256,
  verifyPassword,
  verifyTotp,
  encryptSecret,
  decryptSecret,
  isEncryptedSecret,
} from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';

const LOCKOUT_THRESHOLD = 5;
const LOCKOUT_MINUTES = 15;
const MAX_CHALLENGE_ATTEMPTS = 5;

async function loadSessionUserById(userId: string): Promise<SessionUser> {
  const roleRes = await query(
    `SELECT r.code, upr.property_id
       FROM user_property_roles upr JOIN roles r ON r.id = upr.role_id
      WHERE upr.user_id = $1 ORDER BY r.sort_order, r.code`,
    [userId],
  );
  const propertyId = roleRes.rows[0]?.property_id;
  if (!propertyId) throw Errors.forbidden('This account has no property assignment');
  const roles = roleRes.rows
    .filter((r) => r.property_id === propertyId && (ROLE_CODES as readonly string[]).includes(r.code))
    .map((r) => r.code as RoleCode);
  const userRes = await query(`SELECT id, email, full_name, phone, totp_enabled, job_title, avatar_updated_at FROM users WHERE id = $1`, [userId]);
  const u = userRes.rows[0];
  const propRes = await query(`SELECT id, code, name, timezone, currency, default_locale FROM properties WHERE id = $1`, [propertyId]);
  const p = propRes.rows[0];
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    phone: u.phone ?? null,
    jobTitle: u.job_title ?? null,
    avatarUrl: avatarUrlOf(u.id, u.avatar_updated_at),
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
    mfaEnabled: Boolean(u.totp_enabled),
  };
}

async function issueSession(request: FastifyRequest, reply: import('fastify').FastifyReply, userId: string) {
  const pool = getPool();
  const created = await createSession(pool, {
    userId,
    ip: request.ip,
    userAgent: typeof request.headers['user-agent'] === 'string' ? request.headers['user-agent'] : null,
  });
  await query(`UPDATE users SET last_login_at = now(), failed_attempts = 0, locked_until = NULL WHERE id = $1`, [userId]);
  setSessionCookie(reply, created.token);
  return { ...created, user: await loadSessionUserById(userId) };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  // Brute-force layering: per-account lockout in DB + per-IP rate limit + generic errors.
  app.post('/login', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const input = parse(loginSchema, request.body);
    const actor = actorFromRequest(request);
    const res = await query(
      `SELECT id, email, password_hash, full_name, status, totp_secret, totp_enabled, failed_attempts, locked_until
         FROM users WHERE email = $1`,
      [input.email],
    );
    const user = res.rows[0];

    // Constant-ish work even for unknown emails to reduce account enumeration through timing.
    if (!user) {
      await verifyPassword(input.password, 'scrypt$32768$8$1$00$00');
      throw Errors.invalidCredentials();
    }
    if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
      throw Errors.accountLocked(new Date(user.locked_until).toISOString());
    }

    const passwordOk = await verifyPassword(input.password, user.password_hash);
    if (!passwordOk) {
      const attempts = Number(user.failed_attempts) + 1;
      if (attempts >= LOCKOUT_THRESHOLD) {
        const until = new Date(Date.now() + LOCKOUT_MINUTES * 60_000).toISOString();
        await query(`UPDATE users SET failed_attempts = 0, locked_until = $2 WHERE id = $1`, [user.id, until]);
        await writeAudit(getPool(), {
          ...actor,
          propertyId: null,
          actorEmail: input.email,
          action: 'auth.account_locked',
          entityType: 'user',
          entityId: user.id,
          summary: `Account locked for ${LOCKOUT_MINUTES} minutes after ${LOCKOUT_THRESHOLD} failed attempts`,
        });
        throw Errors.accountLocked(until);
      }
      await query(`UPDATE users SET failed_attempts = $2 WHERE id = $1`, [user.id, attempts]);
      await writeAudit(getPool(), {
        ...actor,
        actorEmail: input.email,
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user.id,
        summary: `Failed sign-in attempt (${attempts}/${LOCKOUT_THRESHOLD})`,
      });
      throw Errors.invalidCredentials();
    }
    if (user.status !== 'active') throw Errors.accountDisabled();

    // MFA: if enrolled, require a valid TOTP code or create a short-lived challenge ticket.
    if (user.totp_enabled && user.totp_secret) {
      const totpSecret = decryptSecret(user.totp_secret);
      if (!totpSecret) throw Errors.invalidCode();
      if (!input.totp) {
        const challengeToken = randomToken(24);
        await query(
          `INSERT INTO mfa_challenges (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
          [sha256(challengeToken), user.id, new Date(Date.now() + 5 * 60_000).toISOString()],
        );
        const body: LoginResponse = { mfaRequired: true, challengeToken };
        return ok(body);
      }
      if (!verifyTotp(totpSecret, input.totp)) throw Errors.invalidCode();
      // Upgrade legacy plaintext TOTP secrets to encrypted-at-rest on the next successful login.
      if (!isEncryptedSecret(user.totp_secret)) {
        await query(`UPDATE users SET totp_secret = $2 WHERE id = $1`, [user.id, encryptSecret(totpSecret)]);
      }
    }

    const { user: sessionUser } = await issueSession(request, reply, user.id);
    await writeAudit(getPool(), {
      ...actor,
      propertyId: sessionUser.property.id,
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      summary: 'Signed in',
    });
    const body: LoginResponse = { mfaRequired: false, user: sessionUser };
    return ok(body);
  });

  app.post('/mfa/verify', { config: { rateLimit: { max: 30, timeWindow: '15 minutes' } } }, async (request, reply) => {
    const input = parse(mfaVerifySchema, request.body);
    const hash = sha256(input.challengeToken);
    const cRes = await query(
      `SELECT c.token_hash, c.user_id, c.expires_at, c.attempts, u.totp_secret, u.totp_enabled, u.status, u.email
         FROM mfa_challenges c JOIN users u ON u.id = c.user_id
        WHERE c.token_hash = $1`,
      [hash],
    );
    const challenge = cRes.rows[0];
    if (!challenge || new Date(challenge.expires_at).getTime() < Date.now() || challenge.attempts >= MAX_CHALLENGE_ATTEMPTS) {
      throw Errors.invalidCode();
    }
    const totpSecret = decryptSecret(challenge.totp_secret);
    if (challenge.status !== 'active' || !challenge.totp_enabled || !totpSecret) throw Errors.accountDisabled();
    if (!verifyTotp(totpSecret, input.code)) {
      await query(`UPDATE mfa_challenges SET attempts = attempts + 1 WHERE token_hash = $1`, [hash]);
      throw Errors.invalidCode();
    }
    await query(`DELETE FROM mfa_challenges WHERE token_hash = $1`, [hash]);
    if (challenge.totp_secret && !isEncryptedSecret(challenge.totp_secret)) {
      await query(`UPDATE users SET totp_secret = $2 WHERE id = $1`, [challenge.user_id, encryptSecret(totpSecret)]);
    }
    const { user } = await issueSession(request, reply, challenge.user_id);
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.login_mfa',
      entityType: 'user',
      entityId: user.id,
      summary: 'Signed in with TOTP',
    });
    const body: LoginResponse = { mfaRequired: false, user };
    return ok(body);
  });

  app.post('/logout', async (request, reply) => {
    const token = request.cookies?.[SESSION_COOKIE];
    if (token) await revokeSessionByToken(getPool(), token);
    clearSessionCookie(reply);
    return ok({ loggedOut: true });
  });

  app.post('/logout-all', { preHandler: requireAuth }, async (request, reply) => {
    const user = sessionOf(request);
    await revokeAllUserSessions(getPool(), user.id);
    clearSessionCookie(reply);
    return ok({ loggedOut: true });
  });

  app.get('/me', async (request) => {
    if (!request.sessionUser) throw Errors.unauthorized();
    return ok({ user: request.sessionUser });
  });

  app.post('/mfa/setup', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    if (user.mfaEnabled) {
      throw Errors.conflict('MFA_ALREADY_ENABLED', 'Two-factor authentication is already enabled on this account');
    }
    const secret = generateTotpSecret();
    await query(`UPDATE users SET totp_secret = $2, updated_at = now() WHERE id = $1`, [user.id, encryptSecret(secret)]);
    return ok({ secret, otpauthUri: otpauthUri({ secret, email: user.email }) });
  });

  app.post('/mfa/enable', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const input = parse(mfaEnableSchema, request.body);
    const res = await query(`SELECT totp_secret, email FROM users WHERE id = $1`, [user.id]);
    const row = res.rows[0];
    const pendingSecret = decryptSecret(row?.totp_secret);
    if (!pendingSecret) throw Errors.badRequest('Request a new authenticator secret first', undefined, 'MFA_NOT_STARTED');
    if (!verifyTotp(pendingSecret, input.code)) throw Errors.invalidCode();
    await query(`UPDATE users SET totp_enabled = true, totp_secret = $2, updated_at = now() WHERE id = $1`, [user.id, encryptSecret(pendingSecret)]);
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      action: 'auth.mfa_enabled',
      entityType: 'user',
      entityId: user.id,
      summary: 'Enabled TOTP two-factor authentication',
    });
    return ok({ enabled: true });
  });

  app.post('/mfa/disable', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const input = parse(mfaDisableSchema, request.body);
    const enforced = env.mfaEnforcedRoles.some((r) => user.roles.includes(r as RoleCode));
    const res = await query(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
    if (!(await verifyPassword(input.password, res.rows[0].password_hash))) throw Errors.invalidCredentials();
    if (enforced) {
      throw Errors.forbidden('Two-factor authentication is enforced for your role and cannot be disabled');
    }
    await query(`UPDATE users SET totp_enabled = false, totp_secret = NULL, updated_at = now() WHERE id = $1`, [user.id]);
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      action: 'auth.mfa_disabled',
      entityType: 'user',
      entityId: user.id,
      summary: 'Disabled TOTP two-factor authentication',
    });
    return ok({ enabled: false });
  });

  /* ───────────── My profile: name, job title, phone, photo, devices ───────────── */

  app.patch('/profile', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const input = parse(profileUpdateSchema, request.body);
    const phone = input.phone ? input.phone : null;
    const jobTitle = input.jobTitle ? input.jobTitle : null;
    await query(`UPDATE users SET full_name = $2, phone = $3, job_title = $4, updated_at = now() WHERE id = $1`, [user.id, input.fullName, phone, jobTitle]);
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      action: 'user.profile_updated',
      entityType: 'user',
      entityId: user.id,
      summary: 'Updated own profile',
    });
    return ok({ user: await loadSessionUserById(user.id) });
  });

  app.put('/avatar', { preHandler: requireAuth, bodyLimit: 1_000_000 }, async (request) => {
    const user = sessionOf(request);
    const input = parse(avatarUploadSchema, request.body);
    const [, type, b64] = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(input.image) ?? [];
    const bytes = Buffer.from(b64 ?? '', 'base64');
    // Trust the bytes, not the label: check the file signature.
    const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP';
    const real = isPng ? 'image/png' : isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : null;
    if (!real || real !== type || bytes.length < 100 || bytes.length > 600_000) {
      throw Errors.badRequest('The photo must be a PNG, JPEG or WebP image under 600 KB', undefined, 'INVALID_IMAGE');
    }
    await query(`UPDATE users SET avatar = $2, avatar_type = $3, avatar_updated_at = now(), updated_at = now() WHERE id = $1`, [user.id, bytes, real]);
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      action: 'user.avatar_updated',
      entityType: 'user',
      entityId: user.id,
      summary: 'Changed profile photo',
    });
    return ok({ user: await loadSessionUserById(user.id) });
  });

  app.delete('/avatar', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    await query(`UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_updated_at = NULL, updated_at = now() WHERE id = $1`, [user.id]);
    return ok({ user: await loadSessionUserById(user.id) });
  });

  app.get('/sessions', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const mine = request.cookies?.[SESSION_COOKIE] ? sha256(request.cookies[SESSION_COOKIE]) : '';
    const res = await query(
      `SELECT id, token_hash, user_agent, ip, created_at, last_used_at
         FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
        ORDER BY (token_hash = $2) DESC, last_used_at DESC
        LIMIT 20`,
      [user.id, mine],
    );
    const sessions: UserSession[] = res.rows.map((r) => ({
      id: r.id as string,
      current: r.token_hash === mine,
      userAgent: (r.user_agent as string | null) ?? null,
      ip: (r.ip as string | null) ?? null,
      createdAt: new Date(r.created_at as string).toISOString(),
      lastUsedAt: new Date(r.last_used_at as string).toISOString(),
    }));
    return ok({ sessions });
  });

  /* Sign out one of my devices, or every device except this one (id = "others"). */
  app.delete('/sessions/:id', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const { id } = request.params as { id: string };
    const mine = request.cookies?.[SESSION_COOKIE] ? sha256(request.cookies[SESSION_COOKIE]) : '';
    let count = 0;
    if (id === 'others') {
      const r = await query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`, [user.id, mine]);
      count = r.rowCount ?? 0;
    } else {
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.notFound('Session');
      const r = await query(`UPDATE sessions SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND token_hash <> $3`, [id, user.id, mine]);
      count = r.rowCount ?? 0;
      if (!count) throw Errors.notFound('Session');
    }
    await writeAudit(getPool(), {
      ...actorFromRequest(request),
      propertyId: user.property.id,
      action: 'auth.sessions_revoked',
      entityType: 'user',
      entityId: user.id,
      summary: `Signed out ${count} other device(s)`,
    });
    return ok({ revoked: count });
  });

  app.post('/password', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const input = parse(passwordChangeSchema, request.body);
    const res = await query(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
    if (!(await verifyPassword(input.currentPassword, res.rows[0].password_hash))) throw Errors.invalidCredentials();
    const hash = await hashPassword(input.newPassword);
    const tokenHash = request.cookies?.[SESSION_COOKIE] ? sha256(request.cookies[SESSION_COOKIE]) : null;
    await tx(async (client) => {
      await client.query(`UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1`, [user.id, hash]);
      if (tokenHash) {
        await client.query(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2`, [user.id, tokenHash]);
      }
      await writeAudit(client, {
        ...actorFromRequest(request),
        propertyId: user.property.id,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: user.id,
        summary: 'Changed password; other sessions revoked',
      });
    });
    return ok({ changed: true });
  });
}

// hasPermission re-exported for convenience of modules importing from auth routes is unnecessary; keep import used.
void hasPermission;
