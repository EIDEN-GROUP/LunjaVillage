import type { OtaChannelCode } from '@lunja/contracts';

/**
 * OTA channel registry — one source of truth for every OTA channel the platform knows about.
 *
 * Each channel works in three modes, in increasing order of access:
 *   1. Manual import (always available): CSV reservations report downloaded by a human from the partner extranet,
 *      or notification emails (pasted in the dashboard, dropped in `data/inbox`, polled over IMAP or POSTed by n8n).
 *   2. Email capture: Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee notification emails are detected
 *      from the sender/body and imported as reservations under the right channel.
 *   3. Optional Partner API: only for approved partners. Every OTA exposes its API to certified partners /
 *      connectivity providers only — never to a single property with a self-serve key. When (and only when) a
 *      partnership exists and credentials are configured in the server environment, the operator can enable
 *      "Partner API" for that channel and verify the connection from the dashboard.
 *
 * The API facts below were checked against each vendor's official documentation (see `docsUrl` and
 * `docs/OTA_LIMITS_AND_BAN_RISK.md`). Nothing here calls an OTA system unless partner credentials are configured
 * and Partner API mode is explicitly enabled for the channel.
 */

export type { OtaChannelCode };

export type OtaSlug = 'bookingcom' | 'expedia' | 'airbnb' | 'agoda' | 'accor' | 'ezee';

export interface OtaApiProfile {
  /** Human name of the partner API programme. */
  network: string;
  /** Wire format(s) used by the API. */
  protocol: string;
  /** How partner authentication works. */
  auth: string;
  /** 'booking_json' = Booking.com JSON client_id/client_secret exchange; 'oauth2_form' = standard OAuth2 client_credentials form POST. */
  tokenStyle: 'booking_json' | 'oauth2_form';
  /** Official token endpoint when it is publicly documented; null when the partner issues one (configured via *_API_TOKEN_URL). */
  tokenUrl: string | null;
  /** Official production base URL when publicly documented; null when partner-issued (configured via *_API_BASE_URL). */
  baseUrl: string | null;
  /** Official documentation entry point. */
  docsUrl: string;
  /** What the property/partner must hold before the API may be enabled. */
  requirements: string;
  /** Published rate limits (summary). */
  rateLimits: string;
  /** Extra operational notes (environment, deprecations…). */
  notes: string;
}

export interface OtaProfile {
  code: OtaChannelCode;
  slug: OtaSlug;
  label: string;
  /** Domains used to recognise notification emails from this OTA. */
  senderDomains: string[];
  /** Where a human downloads the reservations report from the partner extranet. */
  exportPath: string;
  /** Example notification email parts used in the dashboard placeholder. */
  sampleSender: string;
  sampleSubject: string;
  sampleBookingNumber: string;
  /** Label of the unique booking reference in this OTA's reports (CSV column / email field). */
  numberLabel: string;
  numberHint: string;
  /** Uniform channel message shown while no live API connection exists. */
  manualLastError: string;
  api: OtaApiProfile;
}

const MANUAL_SUFFIX = 'Manual mode: import the reservations report (or a notification email) from Distribution → Channel imports. Partner API is optional and opens only with a partner agreement + credentials.';

export const OTA_PROFILES: Record<OtaChannelCode, OtaProfile> = {
  booking_com: {
    code: 'booking_com',
    slug: 'bookingcom',
    label: 'Booking.com',
    senderDomains: ['booking.com'],
    exportPath: 'Booking.com Extranet → Reservations → Download',
    sampleSender: 'Booking.com <noreply@booking.com>',
    sampleSubject: 'New booking confirmed - Lunja Village',
    sampleBookingNumber: '4829173654',
    numberLabel: 'Booking number',
    numberHint: 'Unique Booking.com confirmation number',
    manualLastError: `No live API connection (partner-only). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Booking.com Connectivity APIs',
      protocol: 'XML (OTA 2003B / B.XML) and JSON over HTTPS',
      auth: 'Connectivity Portal machine account Client ID + Secret → JWT bearer token (valid 1 h, max 30 tokens/h)',
      tokenStyle: 'booking_json',
      tokenUrl: 'https://connectivity-authentication.booking.com/token-based-authentication/exchange',
      baseUrl: 'https://secure-supply-xml.booking.com',
      docsUrl: 'https://developers.booking.com/connectivity/docs',
      requirements: 'Certified Booking.com Connectivity Partner (machine account in the Connectivity Portal, property linked to the provider, certification). New connectivity providers are paused.',
      rateLimits: '10,000 requests/min across all endpoints · reservationssummary 700/min · OTA notification endpoints 75/min · RtB 200/min (warn from 170) · Report API 10/min · Historical Reservations 250/provider/property/day.',
      notes: 'Reservation retrieval/confirmation uses secure-supply-xml.booking.com, all other endpoints supply-xml.booking.com. Provider accounts only — a single property cannot obtain these credentials.',
    },
  },
  expedia: {
    code: 'expedia',
    slug: 'expedia',
    label: 'Expedia',
    senderDomains: ['expedia.com', 'expediagroup.com', 'hotels.com'],
    exportPath: 'Expedia Partner Central → Reservations → Download list',
    sampleSender: 'Expedia <noreply@expedia.com>',
    sampleSubject: 'New reservation - Lunja Village',
    sampleBookingNumber: '7310045528816',
    numberLabel: 'Reservation ID',
    numberHint: 'Unique Expedia itinerary number',
    manualLastError: `No live API connection (partner-only). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Expedia Group Lodging Supply APIs (GraphQL)',
      protocol: 'GraphQL over HTTPS',
      auth: 'OAuth2 access token sent as Authorization: Bearer (token issued to approved partners)',
      tokenStyle: 'oauth2_form',
      tokenUrl: null,
      baseUrl: 'https://services.expediapartnercentral.com',
      docsUrl: 'https://connectivityportal.expediagroup.com/documentation/expedia/getting_started',
      requirements: 'Expedia Group API License Agreement, connectivity partner onboarding and certification (Availability/Rates API with ETP, Booking APIs with virtual cards, PCI where applicable).',
      rateLimits: '50 TPS per partner plus per-operation limits (over-limit returns HTTP 200 with RATE_LIMIT_EXCEEDED). Sandbox: https://api.sandbox.expediagroup.com.',
      notes: 'Set EXPEDIA_API_TOKEN_URL if your partner account uses a specific OAuth2 token endpoint. The separate Rapid API is a demand/affiliate API, not a hotel supply connector.',
    },
  },
  airbnb: {
    code: 'airbnb',
    slug: 'airbnb',
    label: 'Airbnb',
    senderDomains: ['airbnb.com'],
    exportPath: 'Airbnb → Reservations → Export (or the Airbnb confirmation email)',
    sampleSender: 'Airbnb <automated@airbnb.com>',
    sampleSubject: 'Reservation confirmed - Lunja Village',
    sampleBookingNumber: 'HMAB12CD34',
    numberLabel: 'Confirmation code',
    numberHint: 'Unique Airbnb confirmation code',
    manualLastError: `No live API connection (software-partner programme only). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Airbnb API (software partner programme)',
      protocol: 'REST / JSON with OAuth2',
      auth: 'OAuth2 client issued per approved Airbnb software partner',
      tokenStyle: 'oauth2_form',
      tokenUrl: null,
      baseUrl: null,
      docsUrl: 'https://developer.airbnb.com/',
      requirements: 'Approved Airbnb software partner (property management / channel management). No self-serve API keys; an OAuth client is issued on approval.',
      rateLimits: 'Per partner agreement (not published).',
      notes: 'Airbnb has no per-property API key. iCal export can keep mapped category calendars in sync in the meantime. Set AIRBNB_API_TOKEN_URL and AIRBNB_API_BASE_URL to your partner-issued endpoints.',
    },
  },
  agoda: {
    code: 'agoda',
    slug: 'agoda',
    label: 'Agoda',
    senderDomains: ['agoda.com'],
    exportPath: 'Agoda YCS → Bookings → Export',
    sampleSender: 'Agoda <noreply@agoda.com>',
    sampleSubject: 'New booking - Lunja Village',
    sampleBookingNumber: '918273645',
    numberLabel: 'Booking ID',
    numberHint: 'Unique Agoda booking ID',
    manualLastError: `No live API connection (partner review required). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Agoda Direct Supply / YCS API',
      protocol: 'XML and JSON over HTTPS',
      auth: 'OAuth 2.0 client credentials (v2 form POST) → Bearer token valid 1 h, IP whitelist in YCS, client secret valid 1 year',
      tokenStyle: 'oauth2_form',
      tokenUrl: 'https://supply.agoda.com/token-based-authentication/v2/exchange',
      baseUrl: 'https://supply.agoda.com',
      docsUrl: 'https://developer.agoda.com/supply/docs/authentication-2025',
      requirements: 'Agoda tech partner onboarding and certification (GetProduct, SetAriV2, GetBookingList, GetBookingDetails) plus a pilot phase on live properties.',
      rateLimits: 'Per Client ID: 100 requests/hour and 2,100/day (90/h and 2,000/day successful). Per IP: 220/hour and 4,400/day. Over-limit blocks access until the rolling window clears.',
      notes: 'Legacy API-key URL parameter authentication is cut off at the end of 2026 — OAuth2 only. Client ID/Secret are generated in YCS → API access.',
    },
  },
  accor: {
    code: 'accor',
    slug: 'accor',
    label: 'Accor (C477)',
    senderDomains: ['accor.com', 'accorhotels.com'],
    exportPath: 'Accor partner portal → reservations report',
    sampleSender: 'Accor <noreply@accor.com>',
    sampleSubject: 'New reservation - Lunja Village',
    sampleBookingNumber: 'AC7741289',
    numberLabel: 'Booking reference',
    numberHint: 'Unique Accor booking reference',
    manualLastError: `No live API connection (Hotel Interface partner only). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Accor Hotel Interface Hub',
      protocol: 'REST / JSON over HTTPS',
      auth: 'Partner credentials issued by Accor for the Hotel Interface Hub',
      tokenStyle: 'oauth2_form',
      tokenUrl: null,
      baseUrl: 'https://dev-api.accor.com',
      docsUrl: 'https://developer.accor.com/api-portfolio/hotel-interface/101',
      requirements: 'Referenced as an Accor "Hotel Interface" Partner; an Accor point of contact opens a ticket per hotel to send/receive data.',
      rateLimits: 'Per partnership agreement (not published).',
      notes: 'Contract-dependent CRS (corporate code C477). Set ACCOR_API_TOKEN_URL and (for production) ACCOR_API_BASE_URL once Accor provides them.',
    },
  },
  yanolja_ezee: {
    code: 'yanolja_ezee',
    slug: 'ezee',
    label: 'Yanolja / eZee (legacy)',
    senderDomains: ['ezee.com', 'ezeetechnosys.com', 'yanolja.com'],
    exportPath: 'eZee / Yanolja Cloud Solution extranet → reservations export',
    sampleSender: 'eZee <noreply@ezee.com>',
    sampleSubject: 'New reservation - Lunja Village',
    sampleBookingNumber: 'EZ5501937',
    numberLabel: 'Reservation No.',
    numberHint: 'Unique eZee/Yanolja reservation number',
    manualLastError: `No live API connection (API is a paid partner add-on). ${MANUAL_SUFFIX}`,
    api: {
      network: 'Yanolja Cloud Solution / eZee partner API',
      protocol: 'REST / JSON over HTTPS',
      auth: 'Partner credentials issued by Yanolja Cloud Solution (eZee)',
      tokenStyle: 'oauth2_form',
      tokenUrl: null,
      baseUrl: null,
      docsUrl: 'https://www.ezeetechnosys.com/',
      requirements: 'Yanolja Cloud Solution / eZee partner agreement — API access is a paid add-on arranged with the account manager.',
      rateLimits: 'Per partnership agreement.',
      notes: 'Legacy booking engine / IPMS247 integration. Set YANOLJA_EZEE_API_TOKEN_URL and YANOLJA_EZEE_API_BASE_URL once issued.',
    },
  },
};

export const OTA_CHANNELS: OtaChannelCode[] = ['booking_com', 'expedia', 'airbnb', 'agoda', 'accor', 'yanolja_ezee'];

export const OTA_LABELS: Record<OtaChannelCode, string> = OTA_CHANNELS.reduce(
  (acc, code) => {
    acc[code] = OTA_PROFILES[code].label;
    return acc;
  },
  {} as Record<OtaChannelCode, string>,
);

export const OTA_SLUG_TO_CHANNEL: Record<OtaSlug, OtaChannelCode> = {
  bookingcom: 'booking_com',
  expedia: 'expedia',
  airbnb: 'airbnb',
  agoda: 'agoda',
  accor: 'accor',
  ezee: 'yanolja_ezee',
};

export function isOtaChannel(value: string | null | undefined): value is OtaChannelCode {
  return typeof value === 'string' && (OTA_CHANNELS as string[]).includes(value);
}

export function otaSlug(code: OtaChannelCode): OtaSlug {
  return OTA_PROFILES[code].slug;
}

/** Environment variable prefix holding partner API credentials for a channel. */
export const OTA_ENV_PREFIX: Record<OtaChannelCode, string> = {
  booking_com: 'BOOKING_COM',
  expedia: 'EXPEDIA',
  airbnb: 'AIRBNB',
  agoda: 'AGODA',
  accor: 'ACCOR',
  yanolja_ezee: 'YANOLJA_EZEE',
};

export interface PartnerApiEnvState {
  clientId: string;
  clientSecret: string;
  tokenUrl: string | null;
  baseUrl: string | null;
  tokenStyle: 'booking_json' | 'oauth2_form';
  clientIdEnv: string;
  clientSecretEnv: string;
  tokenUrlEnv: string;
  baseUrlEnv: string;
  /** True when the token endpoint is built into the registry (no *_API_TOKEN_URL needed). */
  tokenUrlBuiltIn: boolean;
  /** Credentials / endpoints still missing before Partner API can be enabled. */
  missing: string[];
  /** Env variable names that must be set (for the dashboard checklist). */
  requiredEnv: string[];
  configured: boolean;
}

/** Reads partner API credentials from the process environment at call time (never persisted in the database). */
export function partnerApiEnvState(code: OtaChannelCode): PartnerApiEnvState {
  const profile = OTA_PROFILES[code].api;
  const prefix = OTA_ENV_PREFIX[code];
  const clientIdEnv = `${prefix}_API_CLIENT_ID`;
  const clientSecretEnv = `${prefix}_API_CLIENT_SECRET`;
  const tokenUrlEnv = `${prefix}_API_TOKEN_URL`;
  const baseUrlEnv = `${prefix}_API_BASE_URL`;
  const clientId = (process.env[clientIdEnv] ?? '').trim();
  const clientSecret = (process.env[clientSecretEnv] ?? '').trim();
  const tokenOverride = (process.env[tokenUrlEnv] ?? '').trim();
  const baseOverride = (process.env[baseUrlEnv] ?? '').trim();
  const tokenUrl = tokenOverride || profile.tokenUrl;
  const baseUrl = baseOverride || profile.baseUrl;
  const tokenUrlBuiltIn = Boolean(profile.tokenUrl);
  const missing: string[] = [];
  if (!clientId) missing.push(clientIdEnv);
  if (!clientSecret) missing.push(clientSecretEnv);
  if (!tokenUrl) missing.push(tokenUrlEnv);
  const requiredEnv = [clientIdEnv, clientSecretEnv, ...(tokenUrlBuiltIn ? [] : [tokenUrlEnv])];
  return {
    clientId,
    clientSecret,
    tokenUrl,
    baseUrl,
    tokenStyle: profile.tokenStyle,
    clientIdEnv,
    clientSecretEnv,
    tokenUrlEnv,
    baseUrlEnv,
    tokenUrlBuiltIn,
    missing,
    requiredEnv,
    configured: missing.length === 0,
  };
}

export interface ApiPartnerSettings {
  enabled: boolean;
  partnerId: string | null;
  enabledAt: string | null;
  enabledBy?: string | null;
  lastCheck?: { at: string; ok: boolean; message: string } | null;
}

/** Parses the `apiPartner` object stored in `channel_accounts.settings`. */
export function readApiPartnerSettings(settings: unknown): ApiPartnerSettings {
  let raw: unknown = settings;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = null;
    }
  }
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ap = obj.apiPartner && typeof obj.apiPartner === 'object' ? (obj.apiPartner as Record<string, unknown>) : {};
  const check = ap.lastCheck && typeof ap.lastCheck === 'object' ? (ap.lastCheck as Record<string, unknown>) : null;
  return {
    enabled: ap.enabled === true,
    partnerId: typeof ap.partnerId === 'string' ? ap.partnerId : null,
    enabledAt: typeof ap.enabledAt === 'string' ? ap.enabledAt : null,
    enabledBy: typeof ap.enabledBy === 'string' ? ap.enabledBy : null,
    lastCheck: check && typeof check.at === 'string' ? { at: check.at, ok: check.ok === true, message: String(check.message ?? '') } : null,
  };
}
