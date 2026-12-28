import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Repository root: apps/api/src -> ../../.. */
export const ROOT_DIR = path.resolve(here, '../../..');

dotenv.config({ path: path.join(ROOT_DIR, '.env'), quiet: true });

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}
function int(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}
function list(value: string | undefined, fallback: string[]): string[] {
  if (!value) return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (!value || value === 'false' || value === '0') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value; // comma-separated proxy addresses/CIDRs are passed through to Fastify
}

const nodeEnv = process.env.NODE_ENV ?? 'development';
const isTest = nodeEnv === 'test' || process.env.VITEST === 'true';
const isProduction = nodeEnv === 'production';

export const env = {
  nodeEnv,
  isTest,
  isProduction,
  apiPort: int(process.env.API_PORT, 4000),
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  dashboardUrl: process.env.DASHBOARD_URL ?? 'http://localhost:5174',
  apiUrl: process.env.API_URL ?? 'http://localhost:4000',
  databaseUrl: isTest
    ? process.env.TEST_DATABASE_URL ?? 'postgresql://lunja:lunja_dev_password@localhost:5432/lunja_village_test'
    : process.env.DATABASE_URL ?? 'postgresql://lunja:lunja_dev_password@localhost:5432/lunja_village',
  sessionSecret: process.env.SESSION_SECRET ?? 'lunja_local_dev_session_secret_change_me_0123456789abcdef0123456789abcdef',
  sessionTtlHours: int(process.env.SESSION_TTL_HOURS, 12),
  sessionAbsoluteTtlDays: int(process.env.SESSION_ABSOLUTE_TTL_DAYS, 7),
  holdTtlMinutes: int(process.env.HOLD_TTL_MINUTES, 20),
  pendingBookingTtlHours: int(process.env.PENDING_BOOKING_TTL_HOURS, 24),
  defaultLocale: process.env.DEFAULT_LOCALE ?? 'fr',
  defaultCurrency: process.env.DEFAULT_CURRENCY ?? 'MAD',
  propertyTimezone: process.env.PROPERTY_TIMEZONE ?? 'Africa/Casablanca',
  storagePath: path.resolve(ROOT_DIR, process.env.STORAGE_PATH ?? './data'),
  emailDriver: process.env.EMAIL_DRIVER ?? 'outbox',
  smtpUrl: process.env.SMTP_URL ?? '',
  emailFrom: process.env.EMAIL_FROM ?? 'reservations@lunjavillage.com',
  paymentsCardEnabled: bool(process.env.PAYMENTS_CARD_ENABLED, false),
  mfaEnforcedRoles: list(process.env.MFA_ENFORCED_ROLES, []),
  /** Who may open the Eiden Group supervision space: full emails or '@domain' entries. */
  supervisors: list(process.env.SUPERVISORS, ['@eiden-group.com']).map((x) => x.toLowerCase()),
  workerPollMs: int(process.env.WORKER_POLL_MS, 2000),
  workerTickSeconds: int(process.env.WORKER_TICK_SECONDS, 30),
  connectors: {
    booking_com: bool(process.env.CONNECTOR_BOOKING_COM_ENABLED, false),
    airbnb: bool(process.env.CONNECTOR_AIRBNB_ENABLED, false),
    agoda: bool(process.env.CONNECTOR_AGODA_ENABLED, false),
    expedia: bool(process.env.CONNECTOR_EXPEDIA_ENABLED, false),
    accor: bool(process.env.CONNECTOR_ACCOR_ENABLED, false),
    mock_ota: bool(process.env.CONNECTOR_MOCK_ENABLED, true),
    ical: bool(process.env.CONNECTOR_ICAL_ENABLED, true),
  },
  logLevel: process.env.LOG_LEVEL ?? 'info',
  /** Outbound webhooks (n8n automation) */
  webhookTimeoutMs: int(process.env.WEBHOOK_DELIVERY_TIMEOUT_MS, 8000),
  n8nWebhookUrl: process.env.N8N_WEBHOOK_URL ?? 'http://localhost:5678/webhook/lunja-booking',
  n8nWebhookSecret: process.env.N8N_WEBHOOK_SECRET ?? 'lunja-local-n8n-webhook-secret',
  /** Public origin of the sign-in portal (e.g. https://login.lunjavillage.com); empty = same origin as the dashboard */
  loginUrl: process.env.LOGIN_URL ?? '',
  /** Optional cookie Domain attribute (e.g. .lunjavillage.com) so the session cookie is shared by the app + login subdomains */
  cookieDomain: process.env.COOKIE_DOMAIN ?? '',
  /** Optional bearer token protecting /metrics (empty = open; restrict /metrics at the reverse proxy in production) */
  metricsToken: process.env.METRICS_TOKEN ?? '',
  /** Global API rate limit (requests per window per user/IP). */
  rateLimitMax: int(process.env.RATE_LIMIT_MAX, 1200),
  rateLimitWindow: process.env.RATE_LIMIT_WINDOW ?? '1 minute',
  /** Rate-limit store: memory (single instance) or postgres (shared across API instances). */
  rateLimitStore: (process.env.RATE_LIMIT_STORE ?? 'memory').toLowerCase() === 'postgres' ? 'postgres' : 'memory',
  /** Inbound IMAP mailbox for automated OTA email capture (empty = disabled). Formats: imaps://user:pass@host:993 or imap://user:pass@host:143 */
  imapUrl: process.env.IMAP_URL ?? '',
  imapMailbox: process.env.IMAP_MAILBOX ?? 'INBOX',
  imapPollSeconds: int(process.env.IMAP_POLL_SECONDS, 120),
  imapMaxPerPoll: int(process.env.IMAP_MAX_PER_POLL, 20),
  /** Plain-text SMTP is only allowed for loopback relays unless this is true. */
  smtpAllowPlaintext: bool(process.env.SMTP_ALLOW_PLAINTEXT, false),
  /** Optional address that receives operational alert emails from the ops monitor (requires EMAIL_DRIVER=smtp). */
  alertEmail: process.env.ALERT_EMAIL ?? '',
  /** Bearer token for machine-to-machine automation endpoints (n8n schedule/HTTP nodes) */
  automationToken: process.env.AUTOMATION_TOKEN ?? 'lunja-local-automation-token',
  /** Days to keep succeeded/failed webhook deliveries before the worker prunes them (0 = never prune) */
  webhookRetentionDays: int(process.env.WEBHOOK_RETENTION_DAYS, 90),
  /** Allow webhook receivers on loopback/RFC1918/ULA (needed for a local n8n on http://localhost:5678). Link-local/metadata is always blocked. Defaults to true in dev/test and FALSE in production unless explicitly enabled. */
  webhookAllowPrivateNetworks: bool(process.env.WEBHOOK_ALLOW_PRIVATE_NETWORKS, !isProduction),
  /** Fastify trustProxy: false (default), true, a hop count, or a comma-separated list of proxy addresses/subnets */
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  allowedOrigins: [
    process.env.APP_URL ?? 'http://localhost:5173',
    process.env.DASHBOARD_URL ?? 'http://localhost:5174',
    ...(process.env.LOGIN_URL ? [process.env.LOGIN_URL] : []),
    // Extra origins allowed for CORS / CSRF (e.g. the Tailscale HTTPS dashboard domain https://<machine>.<tailnet>.ts.net).
    ...list(process.env.EXTRA_ALLOWED_ORIGINS, []),
  ],
} as const;

export type AppEnv = typeof env;

const DEV_SESSION_SECRET = 'lunja_local_dev_session_secret_change_me_0123456789abcdef0123456789abcdef';
const DEV_AUTOMATION_TOKEN = 'lunja-local-automation-token';
const DEV_WEBHOOK_SECRET = 'lunja-local-n8n-webhook-secret';

/** Returns human-readable problems with a production configuration (empty array = safe to start). */
export function productionConfigIssues(cfg: {
  sessionSecret: string;
  automationToken: string;
  n8nWebhookSecret: string;
  databaseUrl: string;
}): string[] {
  const issues: string[] = [];
  if (cfg.sessionSecret === DEV_SESSION_SECRET || cfg.sessionSecret.length < 32) {
    issues.push('SESSION_SECRET must be a unique value of at least 32 characters (e.g. `openssl rand -hex 32`).');
  }
  if (cfg.automationToken === DEV_AUTOMATION_TOKEN || cfg.automationToken.length < 24) {
    issues.push('AUTOMATION_TOKEN must be a unique value of at least 24 characters (and updated in the n8n HTTP Request header).');
  }
  if (cfg.n8nWebhookSecret === DEV_WEBHOOK_SECRET || cfg.n8nWebhookSecret.length < 24) {
    issues.push('N8N_WEBHOOK_SECRET must be a unique value of at least 24 characters (and updated in the n8n workflow and seeded endpoint).');
  }
  if (cfg.databaseUrl.includes('lunja_dev_password')) {
    issues.push('DATABASE_URL still uses the local development password.');
  }
  return issues;
}

/** Refuse to start with development defaults when NODE_ENV=production. */
export function assertProductionConfig(): void {
  if (!env.isProduction) return;
  const issues = productionConfigIssues(env);
  if (issues.length > 0) {
    throw new Error(`Refusing to start in production with insecure configuration:\n - ${issues.join('\n - ')}`);
  }
}
