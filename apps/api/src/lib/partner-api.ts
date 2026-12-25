import type { ChannelOtaInfo, OtaChannelCode } from '@lunja/contracts';
import {
  OTA_PROFILES,
  partnerApiEnvState,
  readApiPartnerSettings,
  type ApiPartnerSettings,
} from './ota-channels.js';

export interface PartnerTokenResult {
  ok: boolean;
  status: number;
  tokenObtained: boolean;
  message: string;
  expiresInSeconds: number | null;
  latencyMs: number;
}

/**
 * Optional Partner API connection check.
 *
 * Performs the OAuth-style client-credentials token exchange against the channel's documented partner token endpoint
 * (or the endpoint supplied through `<PREFIX>_API_TOKEN_URL`). Only runs when the operator configured partner
 * credentials in the server environment; the access token is never logged or stored — it proves that the partner
 * account is approved and the credentials are valid. No data is pushed or pulled from the OTA by this check.
 */
export async function exchangePartnerToken(
  code: OtaChannelCode,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<PartnerTokenResult> {
  const started = Date.now();
  const state = partnerApiEnvState(code);
  const profile = OTA_PROFILES[code];
  if (!state.configured || !state.tokenUrl) {
    return {
      ok: false,
      status: 0,
      tokenObtained: false,
      message: `Partner API credentials are not configured. Missing: ${state.missing.join(', ') || 'unknown'}.`,
      expiresInSeconds: null,
      latencyMs: 0,
    };
  }

  const doFetch = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 8_000;
  try {
    let res: Response;
    if (state.tokenStyle === 'booking_json') {
      res = await doFetch(state.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ client_id: state.clientId, client_secret: state.clientSecret }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } else {
      const form = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: state.clientId,
        client_secret: state.clientSecret,
      });
      res = await doFetch(state.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: form.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
    }
    const raw = await res.text().catch(() => '');
    let js: Record<string, unknown> | null = null;
    try {
      js = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      js = null;
    }
    const data = js && typeof js.data === 'object' && js.data ? (js.data as Record<string, unknown>) : null;
    const token = String(js?.access_token ?? js?.token ?? data?.access_token ?? data?.token ?? '');
    if (!res.ok || !token) {
      const reason = String(js?.error_description ?? js?.error ?? js?.message ?? raw.slice(0, 180)).replace(/\s+/g, ' ').trim();
      return {
        ok: false,
        status: res.status,
        tokenObtained: false,
        message: `Token exchange rejected by ${profile.label} (HTTP ${res.status})${reason ? `: ${reason}` : ''}.`,
        expiresInSeconds: null,
        latencyMs: Date.now() - started,
      };
    }
    const expiresIn = Number(js?.expires_in ?? 3600);
    const minutes = Number.isFinite(expiresIn) && expiresIn > 0 ? Math.round(expiresIn / 60) : 60;
    return {
      ok: true,
      status: res.status,
      tokenObtained: true,
      message: `Partner credentials accepted by ${profile.api.network} — access token valid ~${minutes} min.`,
      expiresInSeconds: Number.isFinite(expiresIn) && expiresIn > 0 ? Math.round(expiresIn) : 3600,
      latencyMs: Date.now() - started,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      tokenObtained: false,
      message: `Partner API request failed: ${err instanceof Error ? err.message : String(err)}`,
      expiresInSeconds: null,
      latencyMs: Date.now() - started,
    };
  }
}

/** Builds the dashboard/API view of an OTA channel: manual-mode guidance plus partner API state. */
export function buildOtaInfo(code: OtaChannelCode, accountSettings: unknown): ChannelOtaInfo {
  const profile = OTA_PROFILES[code];
  const envState = partnerApiEnvState(code);
  const partner: ApiPartnerSettings = readApiPartnerSettings(accountSettings);
  return {
    slug: profile.slug,
    label: profile.label,
    exportPath: profile.exportPath,
    emailSupported: true,
    sampleSender: profile.sampleSender,
    sampleSubject: profile.sampleSubject,
    sampleBookingNumber: profile.sampleBookingNumber,
    numberLabel: profile.numberLabel,
    senderDomains: profile.senderDomains,
    api: {
      partnerOnly: true,
      network: profile.api.network,
      protocol: profile.api.protocol,
      auth: profile.api.auth,
      docsUrl: profile.api.docsUrl,
      baseUrl: envState.baseUrl,
      tokenUrl: envState.tokenUrl,
      requirements: profile.api.requirements,
      rateLimits: profile.api.rateLimits,
      notes: profile.api.notes,
      requiredEnv: envState.requiredEnv,
      missingEnv: envState.missing,
      credentialsConfigured: envState.configured,
      enabled: partner.enabled,
      partnerId: partner.partnerId,
      enabledAt: partner.enabledAt,
      lastCheck: partner.lastCheck ?? null,
    },
  };
}
