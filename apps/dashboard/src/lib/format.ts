import type { Locale, LocalizedText } from '@lunja/contracts';

export const DEFAULT_TZ = 'Africa/Casablanca';
export const DEFAULT_CURRENCY = 'MAD';

/* ───────────────────────── Money ───────────────────────── */

export function formatMoney(minor: number | null | undefined, currency = DEFAULT_CURRENCY, opts: { decimals?: 'auto' | 'always' | 'never' } = {}): string {
  const value = (minor ?? 0) / 100;
  const mode = opts.decimals ?? 'auto';
  const hasCents = Math.round((minor ?? 0)) % 100 !== 0;
  const maximumFractionDigits = mode === 'always' ? 2 : mode === 'never' ? 0 : hasCents ? 2 : 0;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: mode === 'always' || (mode === 'auto' && hasCents) ? 2 : 0,
    maximumFractionDigits,
  }).format(value);
}

/** Compact money for chart axes: "MAD 12.4k". */
export function formatMoneyCompact(minor: number, currency = DEFAULT_CURRENCY): string {
  const value = minor / 100;
  const abs = Math.abs(value);
  const formatted = abs >= 1000 ? `${(value / 1000).toFixed(abs >= 10_000 ? 0 : 1)}k` : String(Math.round(value));
  return `${currency} ${formatted}`;
}

/** Parses a MAD amount typed by a user into integer centimes. Returns null if not a valid number. */
export function parseMadToMinor(input: string): number | null {
  const cleaned = input.replace(/[\s,]/g, '').replace(/[^\d.-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

export function minorToMadInput(minor: number | null | undefined): string {
  if (minor == null) return '';
  const value = minor / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/* ───────────────────────── Dates ───────────────────────── */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDateOnly(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

export function todayInTz(tz: string = DEFAULT_TZ): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function addDays(date: string, days: number): string {
  const d = parseDateOnly(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round((parseDateOnly(checkOut).getTime() - parseDateOnly(checkIn).getTime()) / 86_400_000);
}

export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || to < from) return out;
  let cur = from;
  let guard = 0;
  while (cur <= to && guard < 400) {
    out.push(cur);
    cur = addDays(cur, 1);
    guard++;
  }
  return out;
}

/** "Tue 22 Dec" (UTC-safe for date-only strings). */
export function formatDate(date: string | null | undefined, opts: { year?: boolean; weekday?: boolean } = {}): string {
  if (!date) return '—';
  const d = parseDateOnly(date.slice(0, 10));
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: opts.weekday === false ? undefined : 'short',
    day: 'numeric',
    month: 'short',
    year: opts.year ? 'numeric' : undefined,
  }).format(d);
}

export function formatDateShort(date: string | null | undefined): string {
  if (!date) return '—';
  const d = parseDateOnly(date.slice(0, 10));
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' }).format(d);
}

export function formatDateLong(date: string | null | undefined): string {
  if (!date) return '—';
  const d = parseDateOnly(date.slice(0, 10));
  if (Number.isNaN(d.getTime())) return date;
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function formatDateRange(from: string, to: string): string {
  if (from === to) return formatDate(from, { year: true });
  const a = parseDateOnly(from);
  const b = parseDateOnly(to);
  const sameYear = a.getUTCFullYear() === b.getUTCFullYear();
  const left = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' }).format(a);
  const right = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(b);
  return `${left} – ${right}`;
}

export function formatDateTime(iso: string | null | undefined, tz: string = DEFAULT_TZ, opts: { withYear?: boolean } = {}): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      day: 'numeric',
      month: 'short',
      year: opts.withYear === false ? undefined : 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString().replace('T', ' ').slice(0, 16);
  }
}

export function formatTime(iso: string | null | undefined, tz: string = DEFAULT_TZ): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  } catch {
    return d.toISOString().slice(11, 16);
  }
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso).getTime();
  if (Number.isNaN(d)) return '—';
  const diff = Date.now() - d;
  const future = diff < 0;
  const sec = Math.round(Math.abs(diff) / 1000);
  if (sec < 45) return future ? 'in a moment' : 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return future ? `in ${min} min` : `${min} min ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return future ? `in ${hrs} h` : `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return future ? `in ${days} d` : `${days} d ago`;
  return formatDate(new Date(iso).toISOString().slice(0, 10), { year: true });
}

/* ───────────────────────── Text ───────────────────────── */

export function localized(text: LocalizedText | null | undefined): string {
  if (!text) return '';
  return text.en || text.fr || text.ar || '';
}

export function localizedFr(text: LocalizedText | null | undefined): string {
  if (!text) return '';
  return text.fr || text.en || text.ar || '';
}

export function initials(name: string | null | undefined): string {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function titleCase(value: string | null | undefined): string {
  if (!value) return '—';
  return value
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function roleLabel(code: string): string {
  return titleCase(code);
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

/** Masked contact with permission-aware fallback: raw value when present, otherwise the masked form. */
export function displayContact(raw: string | null | undefined, masked: string | null | undefined): string {
  return raw || masked || '—';
}

/* ───────────────────────── Label maps for domain enums ───────────────────────── */

export const TASK_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  done: 'Done',
  inspected: 'Inspected',
  cancelled: 'Cancelled',
};

export const PRIORITY_LABELS: Record<string, string> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

export const TICKET_STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const TICKET_CATEGORY_LABELS: Record<string, string> = {
  plumbing: 'Plumbing',
  electrical: 'Electrical',
  hvac: 'HVAC',
  furniture: 'Furniture',
  pool: 'Pool',
  it: 'IT',
  safety: 'Safety',
  other: 'Other',
};

export const BLOCK_KIND_LABELS: Record<string, string> = {
  maintenance: 'Maintenance',
  owner_use: 'Owner use',
  out_of_order: 'Out of order',
  renovation: 'Renovation',
  other: 'Other',
};

export const DECLARATION_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  exported: 'Exported',
  reconciled: 'Reconciled',
  not_required: 'Not required',
};

export const FOLIO_LINE_KIND_LABELS: Record<string, string> = {
  room: 'Room',
  vat: 'VAT',
  tourist_tax: 'Tourist tax',
  extra: 'Extra',
  adjustment: 'Adjustment',
  pos: 'POS',
};

export const CHANNEL_HEALTH_LABELS: Record<string, string> = {
  healthy: 'Healthy',
  mock: 'Mock',
  pending: 'Pending approval',
  disabled: 'Disabled',
  error: 'Error',
  stale: 'Stale',
};

export const CHANNEL_KIND_LABELS: Record<string, string> = {
  direct: 'Direct',
  manual: 'Manual',
  ota: 'OTA',
  connector: 'Connector',
};

export const CONTACT_TOPIC_LABELS: Record<string, string> = {
  general: 'General',
  wedding: 'Wedding',
  yoga: 'Yoga',
  events: 'Events',
  nomads: 'Digital nomads',
  group: 'Group',
  press: 'Press',
};

export const CONTACT_STATUS_LABELS: Record<string, string> = {
  new: 'New',
  in_progress: 'In progress',
  resolved: 'Resolved',
  spam: 'Spam',
};

export const SYNC_STATUS_LABELS: Record<string, string> = {
  queued: 'Queued',
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  skipped: 'Skipped',
};

export const SYNC_OPERATION_LABELS: Record<string, string> = {
  mock_sync: 'Manual sync (mock)',
  scheduled_sync: 'Scheduled sync',
  retry: 'Retry',
  availability_push: 'Availability push',
  rate_push: 'Rate push',
  booking_pull: 'Booking pull',
  inbound: 'Inbound',
  outbound: 'Outbound',
};

export const USER_STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  disabled: 'Disabled',
};

export const LOCALE_LABELS: Record<string, string> = {
  fr: 'French',
  en: 'English',
  ar: 'Arabic',
};

export function localeName(code: string | null | undefined): string {
  if (!code) return '—';
  return LOCALE_LABELS[code] ?? code.toUpperCase();
}

export function isLocale(value: string): value is Locale {
  return value === 'fr' || value === 'en' || value === 'ar';
}

/** Parses a YYYY-MM-DD string safely for <input type="date">. */
export function safeDateInput(value: string | null | undefined): string {
  if (!value) return '';
  const s = value.slice(0, 10);
  return DATE_RE.test(s) ? s : '';
}

/** "YYYY-MM" for compact month labels. */
export function formatMonthDay(date: string): { day: string; weekday: string; month: string } {
  const d = parseDateOnly(date);
  return {
    day: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric' }).format(d),
    weekday: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short' }).format(d),
    month: new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', month: 'short' }).format(d),
  };
}

export { UNIT_STATUS_LABELS } from '@lunja/contracts';
