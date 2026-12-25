import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { query } from '../src/db/pool.js';
import { totpCode } from '../src/lib/crypto.js';
import { FIXTURE, TEST_ORIGIN, TEST_PASSWORD, call, closeTestApp, getTestApp, json, loginAs, resetTestDatabase } from './helpers.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await getTestApp();
});

beforeEach(async () => {
  await resetTestDatabase();
});

afterAll(async () => {
  await closeTestApp();
});

const loginBody = (email: string, extra: Record<string, unknown> = {}) => ({ email, password: TEST_PASSWORD, ...extra });

describe('authentication hardening', () => {
  it('locks an account after five failed attempts and returns a generic error', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: { email: 'auditor@lunja.local', password: 'wrong-password' } });
      expect(res.statusCode).toBe(401);
      expect(json(res).error.code).toBe('INVALID_CREDENTIALS');
    }
    // 5th failed attempt trips the lock immediately
    const fifth = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: { email: 'auditor@lunja.local', password: 'wrong-password' } });
    expect(fifth.statusCode).toBe(423);
    expect(json(fifth).error.code).toBe('ACCOUNT_LOCKED');
    expect(json(fifth).error.details.lockedUntil).toBeTruthy();
    // further attempts, even with the correct password, stay locked
    const locked = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('auditor@lunja.local') });
    expect(locked.statusCode).toBe(423);
    expect(json(locked).error.code).toBe('ACCOUNT_LOCKED');
    // another account is unaffected
    expect((await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('owner@lunja.local') })).statusCode).toBe(200);

    // Unknown e-mail returns the same generic error
    const unknown = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: { email: 'nobody@lunja.local', password: 'whatever123' } });
    expect(unknown.statusCode).toBe(401);
    expect(json(unknown).error.code).toBe('INVALID_CREDENTIALS');
  });

  it('sets a secure HttpOnly session cookie and revokes sessions on logout / logout-all', async () => {
    const login = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('frontdesk@lunja.local') });
    expect(login.statusCode).toBe(200);
    const setCookie = String(login.headers['set-cookie']);
    expect(setCookie).toContain('lunja_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    const cookieA = setCookie.split(';')[0];

    // second independent session for the same user
    const session = await loginAs(app, 'frontDesk');
    expect(await call(app, 'GET', '/api/v1/auth/me', { headers: { cookie: cookieA } })).toHaveProperty('statusCode', 200);

    // logout-all revokes both sessions
    const logoutAll = await call(app, 'POST', '/api/v1/auth/logout-all', { headers: { cookie: cookieA, origin: TEST_ORIGIN } });
    expect(logoutAll.statusCode).toBe(200);
    expect((await call(app, 'GET', '/api/v1/auth/me', { headers: { cookie: cookieA } })).statusCode).toBe(401);
    expect((await call(app, 'GET', '/api/v1/auth/me', { as: session })).statusCode).toBe(401);

    // session rows are kept but marked revoked (auditable), and raw tokens are never stored
    const stored = await query(`SELECT token_hash, revoked_at FROM sessions`);
    expect(stored.rows.length).toBeGreaterThanOrEqual(2);
    expect(stored.rows.every((r) => typeof r.token_hash === 'string' && r.token_hash.length === 64)).toBe(true);
    expect(stored.rows.every((r) => r.revoked_at !== null)).toBe(true);
  });

  it('rejects cookie-authenticated writes without an allowed Origin (CSRF) and ignores foreign origins in CORS', async () => {
    const session = await loginAs(app, 'gm');
    // no origin header
    const noOrigin = await call(app, 'POST', '/api/v1/blocks', { headers: { cookie: session.cookie }, body: { unitTypeId: FIXTURE.unitTypeId, startDate: '2030-01-01', endDate: '2030-01-02', reason: 'csrf test' } });
    expect(noOrigin.statusCode).toBe(403);
    expect(json(noOrigin).error.code).toBe('CSRF_ORIGIN');

    // hostile origin
    const badOrigin = await call(app, 'POST', '/api/v1/blocks', { headers: { cookie: session.cookie, origin: 'https://evil.example' }, body: { unitTypeId: FIXTURE.unitTypeId, startDate: '2030-01-01', endDate: '2030-01-02', reason: 'csrf test' } });
    expect(badOrigin.statusCode).toBe(403);
    expect(json(badOrigin).error.code).toBe('CSRF_ORIGIN');

    // allowed origin passes
    const okRes = await call(app, 'POST', '/api/v1/blocks', { as: session, body: { unitTypeId: FIXTURE.unitTypeId, startDate: '2030-01-01', endDate: '2030-01-02', reason: 'csrf test' } });
    expect(okRes.statusCode).toBe(201);

    // CORS preflight from a foreign origin is not granted
    const preflight = await call(app, 'OPTIONS', '/api/v1/reservations', { headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(String(preflight.headers['access-control-allow-origin'] ?? '')).not.toBe('https://evil.example');
    // …while the website origin is
    const allowed = await call(app, 'OPTIONS', '/api/v1/public/availability', { headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'GET' } });
    expect(String(allowed.headers['access-control-allow-origin'])).toBe('http://localhost:5173');
  });

  it('revokes every session when a password changes and requires the current password', async () => {
    const a = await loginAs(app, 'finance');
    const b = await loginAs(app, 'finance');
    const wrong = await call(app, 'POST', '/api/v1/auth/password', { as: a, body: { currentPassword: 'not-my-password', newPassword: 'BrandNewPass!2026' } });
    expect(wrong.statusCode).toBe(401);

    const changed = await call(app, 'POST', '/api/v1/auth/password', { as: a, body: { currentPassword: TEST_PASSWORD, newPassword: 'BrandNewPass!2026' } });
    expect(changed.statusCode).toBe(200);
    // current session stays valid, the other one is revoked
    expect((await call(app, 'GET', '/api/v1/auth/me', { as: a })).statusCode).toBe(200);
    expect((await call(app, 'GET', '/api/v1/auth/me', { as: b })).statusCode).toBe(401);
    // old password no longer works, new one does
    expect((await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('finance@lunja.local') })).statusCode).toBe(401);
    expect((await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: { email: 'finance@lunja.local', password: 'BrandNewPass!2026' } })).statusCode).toBe(200);
  });

  it('supports TOTP MFA enrolment, challenge login and disabling with password confirmation', async () => {
    const session = await loginAs(app, 'gm');
    const setup = await call(app, 'POST', '/api/v1/auth/mfa/setup', { as: session });
    expect(setup.statusCode).toBe(200);
    const { secret, otpauthUri } = json(setup).data;
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauthUri).toContain('otpauth://totp/');

    // wrong code rejected
    const badEnable = await call(app, 'POST', '/api/v1/auth/mfa/enable', { as: session, body: { code: '000000' } });
    expect(badEnable.statusCode).toBe(401);

    const code = totpCode(secret);
    const enabled = await call(app, 'POST', '/api/v1/auth/mfa/enable', { as: session, body: { code } });
    expect(enabled.statusCode).toBe(200);
    expect(json(await call(app, 'GET', '/api/v1/auth/me', { as: session })).data.user.mfaEnabled).toBe(true);

    // The TOTP secret is encrypted at rest (AES-256-GCM, enc:v1:) — never stored as plaintext base32.
    const storedSecret = (await query(`SELECT totp_secret FROM users WHERE id = $1`, [FIXTURE.gmId])).rows[0].totp_secret as string;
    expect(storedSecret).toMatch(/^enc:v1:/);
    expect(storedSecret).not.toContain(secret);

    // password-only login now yields an MFA challenge instead of a session
    const step1 = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('gm@lunja.local') });
    expect(step1.statusCode).toBe(200);
    const challenge = json(step1).data;
    expect(challenge.mfaRequired).toBe(true);
    expect(challenge.challengeToken).toBeTruthy();
    expect(step1.headers['set-cookie']).toBeUndefined();

    // wrong code fails, correct code completes the login
    expect((await call(app, 'POST', '/api/v1/auth/mfa/verify', { origin: TEST_ORIGIN, body: { challengeToken: challenge.challengeToken, code: '000000' } })).statusCode).toBe(401);
    const step2 = await call(app, 'POST', '/api/v1/auth/mfa/verify', { origin: TEST_ORIGIN, body: { challengeToken: challenge.challengeToken, code: totpCode(secret) } });
    expect(step2.statusCode).toBe(200);
    expect(json(step2).data.mfaRequired).toBe(false);
    const cookie = String(step2.headers['set-cookie']).split(';')[0];
    expect((await call(app, 'GET', '/api/v1/auth/me', { headers: { cookie } })).statusCode).toBe(200);

    // the challenge ticket is single-use
    expect((await call(app, 'POST', '/api/v1/auth/mfa/verify', { origin: TEST_ORIGIN, body: { challengeToken: challenge.challengeToken, code: totpCode(secret) } })).statusCode).toBe(401);

    // Legacy plaintext TOTP secrets still verify and are upgraded to encrypted-at-rest on the next MFA login.
    await query(`UPDATE users SET totp_secret = $2 WHERE id = $1`, [FIXTURE.gmId, secret]);
    const legacyStep1 = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('gm@lunja.local') });
    const legacyChallenge = json(legacyStep1).data;
    expect(legacyChallenge.mfaRequired).toBe(true);
    const legacyStep2 = await call(app, 'POST', '/api/v1/auth/mfa/verify', { origin: TEST_ORIGIN, body: { challengeToken: legacyChallenge.challengeToken, code: totpCode(secret) } });
    expect(legacyStep2.statusCode).toBe(200);
    const upgraded = (await query(`SELECT totp_secret FROM users WHERE id = $1`, [FIXTURE.gmId])).rows[0].totp_secret as string;
    expect(upgraded).toMatch(/^enc:v1:/);
    expect(upgraded).not.toContain(secret);

    // disabling requires the password
    expect((await call(app, 'POST', '/api/v1/auth/mfa/disable', { as: session, body: { password: 'wrong' } })).statusCode).toBe(401);
    const disabled = await call(app, 'POST', '/api/v1/auth/mfa/disable', { as: session, body: { password: TEST_PASSWORD } });
    expect(disabled.statusCode).toBe(200);
    const plainLogin = await call(app, 'POST', '/api/v1/auth/login', { origin: TEST_ORIGIN, body: loginBody('gm@lunja.local') });
    expect(json(plainLogin).data.mfaRequired).toBe(false);
  });

  it('never exposes password hashes or secrets through the users API', async () => {
    const gm = await loginAs(app, 'gm');
    const users = await call(app, 'GET', '/api/v1/users', { as: gm });
    expect(users.statusCode).toBe(200);
    expect(users.body).not.toContain('password_hash');
    expect(users.body).not.toContain('scrypt$');
    expect(users.body).not.toContain('totp_secret');
    const created = await call(app, 'POST', '/api/v1/users', {
      as: gm,
      body: { email: 'leak.test@lunja.local', fullName: 'Leak Test', password: 'StrongPass!2026', roleCodes: ['auditor'] },
    });
    expect(created.statusCode).toBe(201);
    expect(created.body).not.toContain('StrongPass!2026');
    const row = (await query(`SELECT password_hash FROM users WHERE email = 'leak.test@lunja.local'`)).rows[0];
    expect(row.password_hash).toMatch(/^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  });
});
