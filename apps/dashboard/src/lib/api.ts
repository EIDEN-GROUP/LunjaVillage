import type { ApiErrorBody, ListMeta } from '@lunja/contracts';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  requestId?: string;

  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export type QueryValue = string | number | boolean | undefined | null;

export function buildQuery(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

const BASE = '/api/v1';

let unauthorizedHandler: (() => void) | null = null;

/** AuthContext registers a handler so an expired session drops the user back to /login. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export interface ApiOptions {
  method?: string;
  body?: unknown;
  query?: Record<string, QueryValue>;
  /** Suppress the global 401 handler (used by /auth/me and /auth/login). */
  skipAuthRedirect?: boolean;
  signal?: AbortSignal;
}

async function parseError(res: Response): Promise<ApiError> {
  let code = 'HTTP_ERROR';
  let message = `Request failed (${res.status})`;
  let details: unknown;
  let requestId: string | undefined;
  try {
    const text = await res.text();
    if (text) {
      const parsed = JSON.parse(text) as Partial<ApiErrorBody>;
      if (parsed.error) {
        code = parsed.error.code ?? code;
        message = parsed.error.message ?? message;
        details = parsed.error.details;
        requestId = parsed.error.requestId;
      }
    }
  } catch {
    /* non-JSON body */
  }
  return new ApiError(res.status, code, message, details, requestId);
}

async function request<T>(path: string, opts: ApiOptions = {}): Promise<{ data: T; meta: ListMeta | undefined }> {
  const { method = 'GET', body, query, skipAuthRedirect, signal } = opts;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${BASE}${path}${buildQuery(query)}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 401 && !skipAuthRedirect) unauthorizedHandler?.();
    throw error;
  }

  if (res.status === 204) return { data: undefined as T, meta: undefined };

  const json = (await res.json()) as { data: T; meta?: ListMeta };
  return { data: json.data, meta: json.meta };
}

/** Returns the parsed `data` payload of a single-resource response. */
export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { data } = await request<T>(path, opts);
  return data;
}

/** Returns `{ data, meta }` for list responses (meta carries pagination + extra counters). */
export async function apiList<T>(path: string, opts: ApiOptions = {}): Promise<{ data: T; meta: ListMeta }> {
  const { data, meta } = await request<T>(path, opts);
  return { data, meta: meta ?? { total: Array.isArray(data) ? data.length : 0 } };
}

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1]);
    } catch {
      /* ignore */
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain?.[1] ?? fallback;
}

/** Fetches a credentialed binary/text download (CSV exports) and throws ApiError on failure. */
export async function apiDownload(path: string, query?: Record<string, QueryValue>, fallbackName = 'download.csv'): Promise<{ blob: Blob; filename: string }> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}${buildQuery(query)}`, { credentials: 'include' });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }
  if (!res.ok) {
    const error = await parseError(res);
    if (res.status === 401) unauthorizedHandler?.();
    throw error;
  }
  const blob = await res.blob();
  return { blob, filename: filenameFromDisposition(res.headers.get('Content-Disposition'), fallbackName) };
}

/** Turns any thrown value into a human-readable message. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong';
}

/** Extracts a flat list of field errors from a VALIDATION_ERROR response's details. */
export function validationErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError) || err.code !== 'VALIDATION_ERROR' || !err.details) return {};
  const out: Record<string, string> = {};
  const details = err.details as { issues?: { path?: (string | number)[]; message?: string }[]; fieldErrors?: Record<string, string[]> } | unknown[];
  const issues = Array.isArray(details)
    ? details
    : Array.isArray((details as { issues?: unknown[] })?.issues)
      ? (details as { issues: { path?: (string | number)[]; message?: string }[] }).issues
      : null;
  if (issues) {
    for (const issue of issues as { path?: (string | number)[]; message?: string }[]) {
      const key = (issue.path ?? []).join('.') || '_';
      if (!out[key]) out[key] = issue.message ?? 'Invalid value';
    }
    return out;
  }
  const fieldErrors = (details as { fieldErrors?: Record<string, string[]> })?.fieldErrors;
  if (fieldErrors) {
    for (const [key, msgs] of Object.entries(fieldErrors)) out[key] = msgs[0] ?? 'Invalid value';
  }
  return out;
}
