import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit, { type FastifyRateLimitStoreCtor } from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import { env } from './env.js';
import { closePool, getPool, query } from './db/pool.js';
import { AppError, isAppError } from './lib/errors.js';
import { loadSessionUser, SESSION_COOKIE } from './lib/auth.js';
import { timingSafeEqualString } from './lib/crypto.js';
import { gauge, recordHttpRequest, renderHttpMetrics } from './lib/metrics.js';
import { PgRateLimitStore } from './lib/rate-limit-store.js';
import { authRoutes } from './modules/auth/routes.js';
import { publicRoutes } from './modules/public/routes.js';
import { overviewRoutes } from './modules/overview/routes.js';
import { reservationsRoutes } from './modules/reservations/routes.js';
import { inventoryRoutes } from './modules/inventory/routes.js';
import { ratesRoutes } from './modules/rates/routes.js';
import { guestsRoutes } from './modules/guests/routes.js';
import { frontdeskRoutes } from './modules/frontdesk/routes.js';
import { housekeepingRoutes } from './modules/housekeeping/routes.js';
import { maintenanceRoutes } from './modules/maintenance/routes.js';
import { financeRoutes } from './modules/finance/routes.js';
import { reportsRoutes } from './modules/reports/routes.js';
import { channelsRoutes } from './modules/channels/routes.js';
import { integrationsRoutes } from './modules/integrations/routes.js';
import { notificationsRoutes } from './modules/notifications/routes.js';
import { usersRoutes } from './modules/users/routes.js';
import { supervisionRoutes } from './modules/supervision/routes.js';
import { auditRoutes } from './modules/audit/routes.js';
import { settingsRoutes } from './modules/settings/routes.js';
import { searchRoutes } from './modules/search/routes.js';
import { webhooksRoutes } from './modules/webhooks/routes.js';
import { importsRoutes } from './modules/imports/routes.js';
import { automationRoutes } from './modules/automation/routes.js';
import { allocationsRoutes } from './modules/allocations/routes.js';

function allowedOrigins(): Set<string> {
  const set = new Set<string>();
  for (const origin of env.allowedOrigins) {
    set.add(origin.replace(/\/$/, ''));
    try {
      const u = new URL(origin);
      if (u.hostname === 'localhost') set.add(`${u.protocol}//127.0.0.1${u.port ? `:${u.port}` : ''}`);
      if (u.hostname === '127.0.0.1') set.add(`${u.protocol}//localhost${u.port ? `:${u.port}` : ''}`);
    } catch {
      /* ignore malformed origin */
    }
  }
  return set;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return undefined;
}

export interface BuildAppOptions {
  logger?: boolean;
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const useLogger = opts.logger ?? !env.isTest;
  const app = Fastify({
    logger: useLogger
      ? {
          level: env.logLevel,
          redact: {
            paths: [
              'req.headers.cookie',
              'req.headers.authorization',
              'res.headers["set-cookie"]',
              'password',
              '*.password',
              '*.passwordHash',
              '*.totpSecret',
              '*.token',
            ],
            censor: '[redacted]',
          },
          transport: env.isProduction
            ? undefined
            : { target: 'pino-pretty', options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,reqId' } },
        }
      : false,
    bodyLimit: 1_048_576,
    // proxy-addr (used by Fastify) also accepts a numeric hop count, which the Fastify types omit.
    trustProxy: env.trustProxy as boolean | string | string[],
    genReqId: () => `req_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`,
  });

  const origins = allowedOrigins();
  const uploadsDir = path.join(env.storagePath, 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(path.join(env.storagePath, 'outbox'), { recursive: true });
  fs.mkdirSync(path.join(env.storagePath, 'inbox'), { recursive: true });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
  });

  await app.register(cookie);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || origins.has(origin.replace(/\/$/, ''))) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Requested-With', 'Accept', 'Accept-Language'],
    maxAge: 600,
  });

  await app.register(rateLimit, {
    global: true,
    max: env.rateLimitMax,
    timeWindow: env.rateLimitWindow,
    // RATE_LIMIT_STORE=postgres shares counters across API instances without Redis; default is in-memory.
    ...(env.rateLimitStore === 'postgres' ? { store: PgRateLimitStore as unknown as FastifyRateLimitStoreCtor } : {}),
    // request.ip is derived from the socket; an aborted connection can leave it undefined. The default key
    // generator would throw (and turn a cancelled request into a 500 log), so fall back safely.
    keyGenerator: (request) => request.ip ?? request.socket?.remoteAddress ?? 'unknown',
    // Never bypass rate limits in dev/production (public tunnel traffic is proxied from loopback). Tests only.
    allowList: env.isTest ? ['127.0.0.1', '::1', '::ffff:127.0.0.1'] : undefined,
    errorResponseBuilder: () => ({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.' },
    }),
  });

  await app.register(fastifyStatic, {
    root: uploadsDir,
    prefix: '/media/',
    decorateReply: false,
    cacheControl: true,
    maxAge: '7d',
    index: false,
  });

  app.decorateRequest('sessionUser', null);

  // Request id header + session resolution + CSRF origin check for cookie-authenticated writes.
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('x-request-id', String(request.id));
    return payload;
  });

  app.addHook('onRequest', async (request) => {
    const token = readCookie(request.headers.cookie, SESSION_COOKIE);
    request.sessionUser = token ? await loadSessionUser(getPool(), token) : null;

    const method = request.method.toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && request.sessionUser) {
      const originHeader = request.headers.origin;
      const referer = request.headers.referer;
      let origin: string | null = typeof originHeader === 'string' ? originHeader : null;
      if (!origin && typeof referer === 'string') {
        try {
          origin = new URL(referer).origin;
        } catch {
          origin = null;
        }
      }
      if (!origin || !origins.has(origin.replace(/\/$/, ''))) {
        throw new AppError('CSRF_ORIGIN', 'This request did not come from an allowed application origin', 403);
      }
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (isAppError(error)) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details, requestId: String(request.id) },
      });
    }
    if (error instanceof ZodError) {
      return reply.status(422).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'The request contains invalid or missing fields',
          details: error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message })),
          requestId: String(request.id),
        },
      });
    }
    const e = error as { code?: string; statusCode?: number; message?: string; validation?: unknown };
    if (e.code === '23505') {
      return reply.status(409).send({
        error: { code: 'DUPLICATE', message: 'A record with these unique values already exists', requestId: String(request.id) },
      });
    }
    if (e.code === '23P01') {
      return reply.status(409).send({
        error: {
          code: 'UNIT_CONFLICT',
          message: 'That unit is already allocated for an overlapping period',
          requestId: String(request.id),
        },
      });
    }
    if (e.validation || e.statusCode === 400) {
      return reply.status(400).send({
        error: { code: 'BAD_REQUEST', message: 'The request could not be parsed', requestId: String(request.id) },
      });
    }
    if (e.statusCode === 429) {
      return reply.status(429).send({
        error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again shortly.', requestId: String(request.id) },
      });
    }
    request.log?.error({ err: error }, 'unhandled error');
    if (!env.isTest) console.error('[api] unhandled error', error);
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred', requestId: String(request.id) },
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: `Route ${request.method} ${request.url} was not found`, requestId: String(request.id) },
    });
  });

  // ── Ops endpoints (root level) ──
  const startedAt = Date.now();
  let requestCount = 0;
  let errorCount = 0;
  app.addHook('onResponse', async (request, reply) => {
    requestCount += 1;
    if (reply.statusCode >= 500) errorCount += 1;
    recordHttpRequest(request.method, request.routeOptions?.url ?? 'unmatched', reply.statusCode, reply.elapsedTime ?? 0);
  });

  app.get('/healthz', async () => {
    let worker: { lastSeenAt: string | null; ageSeconds: number | null; stale: boolean } = { lastSeenAt: null, ageSeconds: null, stale: true };
    let db = 'unknown';
    try {
      await query('SELECT 1');
      db = 'up';
      const hb = (await query(`SELECT last_seen_at, EXTRACT(EPOCH FROM (now() - last_seen_at))::int AS age FROM worker_heartbeats WHERE name = 'worker'`)).rows[0];
      if (hb) {
        const age = Math.max(0, Number(hb.age));
        worker = { lastSeenAt: new Date(hb.last_seen_at as string).toISOString(), ageSeconds: age, stale: age > 180 };
      }
    } catch {
      db = 'down';
    }
    return {
      status: db === 'up' && !worker.stale ? 'ok' : 'degraded',
      service: 'lunja-api',
      version: '1.0.0',
      env: env.nodeEnv,
      uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
      time: new Date().toISOString(),
      checks: { database: db, worker },
    };
  });

  app.get('/readyz', async (_request, reply) => {
    try {
      await query('SELECT 1 AS ok');
      return { status: 'ready', db: 'up' };
    } catch {
      return reply.status(503).send({ status: 'not_ready', db: 'down' });
    }
  });

  /** Prometheus text exposition (scrape-only). Optional bearer protection via METRICS_TOKEN. */
  app.get('/metrics', async (request, reply) => {
    if (env.metricsToken) {
      const header = request.headers.authorization ?? '';
      const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (!token || !timingSafeEqualString(token, env.metricsToken)) {
        return reply.status(401).send('Unauthorized');
      }
    }
    const mem = process.memoryUsage();
    const parts: string[] = [];
    parts.push(gauge('lunja_api_uptime_seconds', 'API process uptime in seconds', Math.round((Date.now() - startedAt) / 1000)));
    parts.push(gauge('lunja_api_requests_total', 'HTTP requests since start', requestCount));
    parts.push(gauge('lunja_api_errors_5xx_total', 'HTTP 5xx responses since start', errorCount));
    parts.push(gauge('process_resident_memory_bytes', 'Resident memory size in bytes', mem.rss));
    parts.push(gauge('process_heap_used_bytes', 'V8 heap used in bytes', mem.heapUsed));
    const pool = getPool();
    parts.push(gauge('lunja_db_pool_total', 'PostgreSQL pool connections', pool.totalCount));
    parts.push(gauge('lunja_db_pool_idle', 'PostgreSQL pool idle connections', pool.idleCount));
    parts.push(gauge('lunja_db_pool_waiting', 'PostgreSQL pool waiting requests', pool.waitingCount));
    try {
      const jobs = (await query(`SELECT count(*) FILTER (WHERE status = 'pending')::int AS pending, count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status = 'running')::int AS running FROM jobs`)).rows[0];
      parts.push(gauge('lunja_jobs', 'Background jobs by status', Number(jobs.pending), { status: 'pending' }));
      parts.push(gauge('lunja_jobs', 'Background jobs by status', Number(jobs.running), { status: 'running' }));
      parts.push(gauge('lunja_jobs', 'Background jobs by status', Number(jobs.failed), { status: 'failed' }));
      const wh = (await query(`SELECT count(*)::int AS n FROM webhook_deliveries WHERE status = 'failed'`)).rows[0];
      parts.push(gauge('lunja_webhook_deliveries_failed', 'Webhook deliveries in failed state', Number(wh.n)));
      const mail = (await query(`SELECT count(*) FILTER (WHERE status = 'queued')::int AS queued, count(*) FILTER (WHERE status = 'failed')::int AS failed FROM email_outbox`)).rows[0];
      parts.push(gauge('lunja_email_outbox', 'Outbound emails by status', Number(mail.queued), { status: 'queued' }));
      parts.push(gauge('lunja_email_outbox', 'Outbound emails by status', Number(mail.failed), { status: 'failed' }));
      const hb = (await query(`SELECT EXTRACT(EPOCH FROM (now() - last_seen_at))::int AS age FROM worker_heartbeats WHERE name = 'worker'`)).rows[0];
      parts.push(gauge('lunja_worker_heartbeat_age_seconds', 'Seconds since the worker last reported (NaN-safe 1e9 when missing)', hb ? Math.max(0, Number(hb.age)) : 1_000_000_000));
    } catch {
      /* database unavailable: still expose process + HTTP metrics */
    }
    parts.push(renderHttpMetrics());
    return reply.header('content-type', 'text/plain; version=0.0.4; charset=utf-8').send(`${parts.join('\n')}\n`);
  });

  // ── Versioned API ──
  await app.register(
    async (api) => {
      await api.register(publicRoutes, { prefix: '/public' });
      await api.register(authRoutes, { prefix: '/auth' });
      await api.register(overviewRoutes);
      await api.register(reservationsRoutes);
      await api.register(inventoryRoutes);
      await api.register(ratesRoutes);
      await api.register(guestsRoutes);
      await api.register(frontdeskRoutes);
      await api.register(housekeepingRoutes);
      await api.register(maintenanceRoutes);
      await api.register(financeRoutes);
      await api.register(reportsRoutes);
      await api.register(channelsRoutes);
      await api.register(integrationsRoutes);
      await api.register(notificationsRoutes);
      await api.register(usersRoutes);
      await api.register(auditRoutes);
      await api.register(supervisionRoutes);
      await api.register(settingsRoutes);
      await api.register(searchRoutes);
      await api.register(webhooksRoutes);
      await api.register(importsRoutes);
      await api.register(automationRoutes);
      await api.register(allocationsRoutes);
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onClose', async () => {
    await closePool();
  });

  return app;
}
