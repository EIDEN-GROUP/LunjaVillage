import type { Locale } from '@lunja/contracts';
import { localeTag } from '../i18n';
import type { Plural } from '../i18n/plural';

/** Replace {placeholders} in a dictionary template. Unknown placeholders are left untouched. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

/** Locale-aware plural selection (supports Arabic zero/one/two/few/many/other). */
export function plural(locale: Locale, n: number, forms: Plural): string {
  let rule: Intl.LDMLPluralRule = 'other';
  try {
    rule = new Intl.PluralRules(locale).select(n);
  } catch {
    rule = n === 1 ? 'one' : 'other';
  }
  const table = forms as unknown as Record<string, string | undefined>;
  const template = table[rule] ?? (n === 1 ? forms.one : forms.other);
  return fill(template, { n });
}

/* ───────────────────────── Numbers & money ───────────────────────── */

const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(minor: number, currency: string, locale: Locale): string {
  const tag = localeTag(locale);
  const key = `${tag}:${currency}`;
  let formatter = moneyFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(tag, {
      style: 'currency',
      currency: currency || 'MAD',
      maximumFractionDigits: 0,
      minimumFractionDigits: 0,
    });
    moneyFormatters.set(key, formatter);
  }
  return formatter.format(Math.round(minor) / 100);
}

const numberFormatters = new Map<string, Intl.NumberFormat>();

export function formatNumber(value: number, locale: Locale, options?: Intl.NumberFormatOptions): string {
  const tag = localeTag(locale);
  const key = `${tag}:${JSON.stringify(options ?? {})}`;
  let formatter = numberFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(tag, options);
    numberFormatters.set(key, formatter);
  }
  return formatter.format(value);
}

/* ───────────────────────── Dates ───────────────────────── */

/** Parse a calendar date ('YYYY-MM-DD') as UTC noon so formatting never shifts the day. */
export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0));
}

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function addDays(iso: string, days: number): string {
  const date = parseISODate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = parseISODate(checkOut).getTime() - parseISODate(checkIn).getTime();
  return Math.round(ms / 86_400_000);
}

export function isValidISODate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(parseISODate(value).getTime());
}

type DateStyle = 'long' | 'medium' | 'short' | 'weekday' | 'monthYear';

const dateStyleOptions: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  short: { day: 'numeric', month: 'short' },
  weekday: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  monthYear: { month: 'long', year: 'numeric' },
};

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatter(locale: Locale, style: DateStyle): Intl.DateTimeFormat {
  const key = `${locale}:${style}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(localeTag(locale), { ...dateStyleOptions[style], timeZone: 'UTC' });
    dateFormatters.set(key, formatter);
  }
  return formatter;
}

export function formatDate(iso: string, locale: Locale, style: DateStyle = 'long'): string {
  try {
    return dateFormatter(locale, style).format(parseISODate(iso));
  } catch {
    return iso;
  }
}

/** Format a timestamp (ISO instant) in the visitor's local time. */
export function formatTimestamp(timestamp: string, locale: Locale, withTime = true): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return timestamp;
  try {
    return new Intl.DateTimeFormat(localeTag(locale), {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  } catch {
    return timestamp;
  }
}

export function formatTime(timestamp: string, locale: Locale): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(localeTag(locale), { hour: '2-digit', minute: '2-digit' }).format(date);
  } catch {
    return '';
  }
}

/* ───────────────────────── Countries ───────────────────────── */

export const COUNTRY_CODES = [
  'MA', 'FR', 'DZ', 'TN', 'LY', 'EG', 'ES', 'PT', 'IT', 'DE', 'BE', 'NL', 'LU', 'CH', 'AT', 'GB', 'IE',
  'SE', 'NO', 'DK', 'FI', 'PL', 'CZ', 'HU', 'RO', 'GR', 'TR', 'US', 'CA', 'MX', 'BR', 'AR', 'CL', 'CO',
  'AU', 'NZ', 'ZA', 'SN', 'CI', 'ML', 'MR', 'NG', 'KE', 'AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'JO', 'LB',
  'SY', 'IQ', 'PS', 'YE', 'SD', 'RU', 'UA', 'IN', 'PK', 'BD', 'CN', 'JP', 'KR', 'SG', 'MY', 'ID', 'TH',
  'VN', 'PH', 'IL', 'IR', 'IS', 'HR', 'RS', 'SK', 'SI', 'BG', 'LT', 'LV', 'EE',
] as const;

const regionNamesCache = new Map<string, Intl.DisplayNames | null>();

export function countryName(code: string, locale: Locale): string {
  const upper = code.toUpperCase();
  const key = localeTag(locale);
  let names = regionNamesCache.get(key);
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames([key], { type: 'region' });
    } catch {
      names = null;
    }
    regionNamesCache.set(key, names);
  }
  try {
    return names?.of(upper) ?? upper;
  } catch {
    return upper;
  }
}

export function sortedCountries(locale: Locale): { code: string; name: string }[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code, locale) })).sort((a, b) => a.name.localeCompare(b.name, localeTag(locale)));
}

/* ───────────────────────── Misc ───────────────────────── */

export function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
