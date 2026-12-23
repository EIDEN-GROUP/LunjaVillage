import type { ApiErrorBody, ListMeta } from '@lunja/contracts';

const API_PREFIX = '/api/v1';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;
  readonly requestId?: string;

  constructor(code: string, message: string, status: number, details?: unknown, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
    this.requestId = requestId;
  }

  get isNetwork(): boolean {
    return this.code === 'NETWORK_ERROR';
  }
}

export type QueryValue = string | number | boolean | undefined | null;

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

export interface ApiEnvelope<T> {
  data: T;
  meta?: ListMeta;
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof Error) return new ApiError('UNKNOWN', error.message, 0);
  return new ApiError('UNKNOWN', 'Unexpected error', 0);
}

function buildUrl(path: string, query?: Record<string, QueryValue>): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  let url = `${API_PREFIX}${normalized}`;
  if (query) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.set(key, String(value));
    }
    const qs = params.toString();
    if (qs) url += `?${qs}`;
  }
  return url;
}

/**
 * Call the public API and return the whole `{ data, meta }` envelope.
 * Throws `ApiError` (parsed from `{ error }`) on any failure, including network errors.
 */
export async function apiEnvelope<T>(path: string, opts: ApiOptions = {}): Promise<ApiEnvelope<T>> {
  const { method = 'GET', body, query, signal } = opts;
  const url = buildUrl(path, query);

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      credentials: 'omit',
    });
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') {
      throw new ApiError('ABORTED', 'Request aborted', 0);
    }
    throw new ApiError('NETWORK_ERROR', 'Network request failed', 0);
  }

  const text = await response.text().catch(() => '');
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errBody = (payload as ApiErrorBody | null)?.error;
    throw new ApiError(
      errBody?.code ?? `HTTP_${response.status}`,
      errBody?.message ?? (response.statusText || 'Request failed'),
      response.status,
      errBody?.details,
      errBody?.requestId,
    );
  }

  if (payload && typeof payload === 'object' && 'data' in payload) {
    const envelope = payload as ApiEnvelope<T>;
    return { data: envelope.data, meta: envelope.meta };
  }

  return { data: payload as T };
}

/** Call the public API and return the unwrapped `data` payload. */
export async function api<T>(path: string, opts: ApiOptions = {}): Promise<T> {
  const envelope = await apiEnvelope<T>(path, opts);
  return envelope.data;
}
