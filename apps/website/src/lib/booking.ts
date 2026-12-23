import { addDays, isValidISODate, todayISO } from './format';

export interface SearchParams {
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  promoCode?: string;
}

/** Default search: arrival in two weeks, three nights, two adults. */
export function defaultSearch(): SearchParams {
  const checkIn = addDays(todayISO(), 14);
  return { checkIn, checkOut: addDays(checkIn, 3), adults: 2, children: 0 };
}

/** Read and validate search params (accepts both camelCase and snake_case). Falls back to defaults. */
export function readSearch(params: URLSearchParams): SearchParams {
  const base = defaultSearch();
  const rawIn = params.get('checkIn') ?? params.get('check_in');
  const rawOut = params.get('checkOut') ?? params.get('check_out');
  const checkIn = isValidISODate(rawIn) && rawIn >= todayISO() ? rawIn : base.checkIn;
  let checkOut = isValidISODate(rawOut) ? rawOut : base.checkOut;
  const adults = clamp(Number(params.get('adults')), 1, 8, base.adults);
  const children = clamp(Number(params.get('children')), 0, 6, 0);
  if (checkOut <= checkIn) checkOut = addDays(checkIn, 3);
  const promoCode = params.get('promoCode') ?? params.get('promo_code') ?? undefined;
  return { checkIn, checkOut, adults, children, ...(promoCode ? { promoCode } : {}) };
}

export function isValidSearch(s: { checkIn: string; checkOut: string; adults: number; children: number }): boolean {
  return isValidISODate(s.checkIn) && isValidISODate(s.checkOut) && s.checkOut > s.checkIn && s.adults >= 1 && s.children >= 0;
}

export function searchToQuery(s: SearchParams): Record<string, string> {
  return {
    checkIn: s.checkIn,
    checkOut: s.checkOut,
    adults: String(s.adults),
    children: String(s.children),
    ...(s.promoCode ? { promoCode: s.promoCode } : {}),
  };
}

function clamp(n: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Persist the last successful booking token so /manage can offer it on the same device. */
const LAST_BOOKING_KEY = 'lunja_last_booking_token';
export function rememberBookingToken(token: string): void {
  try {
    window.localStorage.setItem(LAST_BOOKING_KEY, token);
  } catch {
    /* ignore */
  }
}
export function lastBookingToken(): string | null {
  try {
    return window.localStorage.getItem(LAST_BOOKING_KEY);
  } catch {
    return null;
  }
}

/** Generate a client-side idempotency key (falls back when crypto.randomUUID is unavailable). */
export function newIdempotencyKey(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${random}`;
}
