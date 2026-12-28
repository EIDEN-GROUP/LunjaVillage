import type { FastifyInstance } from 'fastify';
import {
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  permissionsForRoles,
  userCreateSchema,
  userUpdateSchema,
  type Permission,
  type RoleCode,
  type UserAdmin,
} from '@lunja/contracts';
import type { Db, QueryRow } from '../../db/pool.js';
import { getPool, isUniqueViolation, tx } from '../../db/pool.js';
import { actorFromRequest, diffOf, writeAudit } from '../../lib/audit.js';
import { avatarUrlOf, notSupervisorSql, requireAuth, requirePermission, revokeAllUserSessions, sessionOf } from '../../lib/auth.js';
import { hashPassword } from '../../lib/crypto.js';
import { Errors } from '../../lib/errors.js';
import { ok, parse } from '../../lib/http.js';
import { toIso, toIsoOrNull } from '../../lib/time.js';

const USER_SELECT = `
  SELECT u.id, u.email, u.full_name, u.phone, u.job_title, u.avatar_updated_at, u.status, u.last_login_at, u.totp_enabled, u.created_at,
         COALESCE(
           array_agg(r.code ORDER BY r.sort_order, r.code) FILTER (WHERE r.code IS NOT NULL),
           '{}'::text[]
         ) AS roles
    FROM users u
    JOIN user_property_roles upr ON upr.user_id = u.id AND upr.property_id = $1 AND ${notSupervisorSql('u.email')}
    JOIN roles r ON r.id = upr.role_id`;

function mapUserRow(r: QueryRow): UserAdmin {
  const rawRoles = Array.isArray(r.roles) ? (r.roles as string[]) : [];
  const roles = rawRoles as RoleCode[];
  return {
    id: r.id as string,
    email: r.email as string,
    fullName: r.full_name as string,
    phone: (r.phone as string | null) ?? null,
    jobTitle: (r.job_title as string | null) ?? null,
    avatarUrl: avatarUrlOf(r.id as string, r.avatar_updated_at as Date | null),
    status: r.status as UserAdmin['status'],
    roles,
    roleLabels: roles.map((code) => ROLE_LABELS[code] ?? code),
    lastLoginAt: toIsoOrNull(r.last_login_at),
    mfaEnabled: Boolean(r.totp_enabled),
    createdAt: toIso(r.created_at),
  };
}

async function getUserAdmin(db: Db, propertyId: string, userId: string): Promise<UserAdmin | null> {
  const res = await db.query(`${USER_SELECT} WHERE u.id = $2 GROUP BY u.id`, [propertyId, userId]);
  return res.rows[0] ? mapUserRow(res.rows[0]) : null;
}

async function resolveRoles(db: Db, roleCodes: RoleCode[]): Promise<{ id: string; code: RoleCode }[]> {
  const unique = [...new Set(roleCodes)];
  const res = await db.query(`SELECT id, code FROM roles WHERE code = ANY($1::text[])`, [unique]);
  if (res.rows.length !== unique.length) {
    throw Errors.validation([{ path: 'roleCodes', message: 'One or more roles do not exist' }]);
  }
  return res.rows.map((r) => ({ id: r.id as string, code: r.code as RoleCode }));
}

export async function usersRoutes(app: FastifyInstance): Promise<void> {
  app.get('/users', { preHandler: [requireAuth, requirePermission('users:manage')] }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(`${USER_SELECT} GROUP BY u.id ORDER BY u.full_name ASC, u.id ASC`, [user.property.id]);
    return ok(res.rows.map(mapUserRow));
  });

  app.post('/users', { preHandler: [requireAuth, requirePermission('users:manage')] }, async (request, reply) => {
    const actor = sessionOf(request);
    const propertyId = actor.property.id;
    const input = parse(userCreateSchema, request.body);
    const passwordHash = await hashPassword(input.password);

    const existing = await getPool().query(`SELECT id FROM users WHERE email = $1`, [input.email]);
    if (existing.rows[0]) {
      throw Errors.conflict('DUPLICATE', 'A user with this email address already exists');
    }

    const created = await tx(async (c) => {
      let insertedId: string;
      try {
        const ins = await c.query(
          `INSERT INTO users (email, password_hash, full_name, phone, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, now(), now())
           RETURNING id`,
          [input.email, passwordHash, input.fullName, input.phone ?? null, input.status],
        );
        insertedId = ins.rows[0].id as string;
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw Errors.conflict('DUPLICATE', 'A user with this email address already exists');
        }
        throw err;
      }
      const roles = await resolveRoles(c, input.roleCodes);
      for (const role of roles) {
        await c.query(`INSERT INTO user_property_roles (user_id, property_id, role_id) VALUES ($1, $2, $3)`, [
          insertedId,
          propertyId,
          role.id,
        ]);
      }
      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'user.create',
        entityType: 'user',
        entityId: insertedId,
        summary: `User ${input.fullName} created with roles ${roles.map((r) => r.code).join(', ')}`,
        diff: {
          after: {
            email: input.email,
            fullName: input.fullName,
            phone: input.phone ?? null,
            status: input.status,
            roleCodes: roles.map((r) => r.code),
          },
        },
      });
      const mapped = await getUserAdmin(c, propertyId, insertedId);
      if (!mapped) throw Errors.notFound('User');
      return mapped;
    });
    return reply.status(201).send(ok(created));
  });

  app.patch('/users/:id', { preHandler: [requireAuth, requirePermission('users:manage')] }, async (request) => {
    const actor = sessionOf(request);
    const propertyId = actor.property.id;
    const params = request.params as { id: string };
    const input = parse(userUpdateSchema, request.body);
    const newPasswordHash = input.newPassword !== undefined ? await hashPassword(input.newPassword) : null;

    const updated = await tx(async (c) => {
      const curRes = await c.query(
        `SELECT u.id, u.email, u.full_name, u.phone, u.status
           FROM users u
          WHERE u.id = $1
            AND ${notSupervisorSql('u.email')}
            AND EXISTS (
              SELECT 1 FROM user_property_roles upr WHERE upr.user_id = u.id AND upr.property_id = $2
            )
          FOR UPDATE`,
        [params.id, propertyId],
      );
      const cur = curRes.rows[0];
      if (!cur) throw Errors.notFound('User');

      if (params.id === actor.id && (input.status === 'disabled' || input.roleCodes !== undefined)) {
        throw Errors.conflict('SELF_MODIFICATION', 'You cannot disable your own account or change your own roles');
      }

      const oldRolesRes = await c.query(
        `SELECT r.code FROM user_property_roles upr
           JOIN roles r ON r.id = upr.role_id
          WHERE upr.user_id = $1 AND upr.property_id = $2
          ORDER BY r.sort_order ASC, r.code ASC`,
        [params.id, propertyId],
      );
      const oldRoles = oldRolesRes.rows.map((r) => r.code as string);

      const sets: string[] = ['updated_at = now()'];
      const vals: unknown[] = [params.id];
      const push = (col: string, value: unknown) => {
        vals.push(value);
        sets.push(`${col} = $${vals.length}`);
      };
      if (input.fullName !== undefined) push('full_name', input.fullName);
      if (input.phone !== undefined) push('phone', input.phone);
      if (input.status !== undefined) push('status', input.status);
      if (newPasswordHash !== null) push('password_hash', newPasswordHash);
      await c.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $1`, vals);

      if (input.roleCodes !== undefined) {
        const roles = await resolveRoles(c, input.roleCodes);
        await c.query(`DELETE FROM user_property_roles WHERE user_id = $1 AND property_id = $2`, [params.id, propertyId]);
        for (const role of roles) {
          await c.query(`INSERT INTO user_property_roles (user_id, property_id, role_id) VALUES ($1, $2, $3)`, [
            params.id,
            propertyId,
            role.id,
          ]);
        }
      }

      if (input.status === 'disabled' || input.newPassword !== undefined) {
        await revokeAllUserSessions(c, params.id);
      }

      const before: Record<string, unknown> = {
        fullName: cur.full_name,
        phone: cur.phone ?? null,
        status: cur.status,
        roleCodes: oldRoles,
      };
      const after: Record<string, unknown> = {};
      if (input.fullName !== undefined) after.fullName = input.fullName;
      if (input.phone !== undefined) after.phone = input.phone;
      if (input.status !== undefined) after.status = input.status;
      if (input.roleCodes !== undefined) after.roleCodes = [...new Set(input.roleCodes)];
      if (input.newPassword !== undefined) after.passwordReset = true;

      await writeAudit(c, {
        propertyId,
        ...actorFromRequest(request),
        action: 'user.update',
        entityType: 'user',
        entityId: params.id,
        summary: `User ${(input.fullName ?? (cur.full_name as string)) as string} updated${
          input.newPassword !== undefined ? ' (password reset, sessions revoked)' : ''
        }`,
        diff: diffOf(before, after),
      });
      const mapped = await getUserAdmin(c, propertyId, params.id);
      if (!mapped) throw Errors.notFound('User');
      return mapped;
    });
    return ok(updated);
  });

  /* Profile photos: visible to signed-in staff only. */
  app.get('/users/:id/avatar', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw Errors.notFound('Photo');
    const res = await getPool().query(`SELECT avatar, avatar_type FROM users WHERE id = $1 AND avatar IS NOT NULL`, [id]);
    const row = res.rows[0];
    if (!row) throw Errors.notFound('Photo');
    reply.header('Content-Type', row.avatar_type as string);
    reply.header('Cache-Control', 'private, max-age=31536000, immutable');
    reply.header('X-Content-Type-Options', 'nosniff');
    return reply.send(row.avatar as Buffer);
  });

  app.get('/roles', { preHandler: requireAuth }, async (request) => {
    const user = sessionOf(request);
    const res = await getPool().query(
      `SELECT r.code, r.name, r.description, r.sort_order,
              (SELECT count(*)::int FROM user_property_roles upr
                WHERE upr.role_id = r.id AND upr.property_id = $1) AS users_count
         FROM roles r
        ORDER BY r.sort_order ASC, r.code ASC`,
      [user.property.id],
    );
    const rows = res.rows.map((r) => {
      const code = r.code as string;
      const permissions: Permission[] = Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, code)
        ? permissionsForRoles([code])
        : [];
      return {
        code,
        name: r.name as string,
        description: (r.description as string | null) ?? null,
        permissions,
        usersCount: Number(r.users_count ?? 0),
      };
    });
    return ok(rows);
  });
}
