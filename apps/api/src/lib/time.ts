/** Date & timezone helpers. All dates are calendar strings 'YYYY-MM-DD'; instants are UTC Date/ISO strings. */

export const DAY_MS = 24 * 60 * 60 * 1000;

function toUtcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
}

export function isValidIsoDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const date = toUtcDate(iso);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso;
}

export function addDays(iso: string, days: number): string {
  const date = toUtcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Whole nights between two calendar dates (end − start). */
export function daysBetween(startIso: string, endIso: string): number {
  return Math.round((toUtcDate(endIso).getTime() - toUtcDate(startIso).getTime()) / DAY_MS);
}

/** Every night date in the half-open range [startIso, endIso). */
export function eachDate(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const nights = daysBetween(startIso, endIso);
  for (let i = 0; i < nights; i++) out.push(addDays(startIso, i));
  return out;
}

/** Today's calendar date in a given IANA timezone. */
export function todayInTz(timezone = 'Africa/Casablanca', now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 3_600_000);
}

/** Current time as ISO for SQL timestamptz parameters. */
export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Convert a wall-clock time in an IANA timezone to the corresponding UTC instant.
 * Handles DST / Morocco's Ramadan offset changes via Intl.
 */
export function zonedTimeToUtc(dateIso: string, timeHHMM: string, timezone: string): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [hh, mm] = timeHHMM.split(':').map(Number);
  const target = Date.UTC(y, m - 1, d, hh, mm, 0, 0);
  let utc = target;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (let i = 0; i < 2; i++) {
    const parts = fmt.formatToParts(new Date(utc));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    utc += target - shown;
  }
  return new Date(utc);
}

/** Midnight at the start of `dateIso` in the property timezone, as a UTC instant. */
export function zonedMidnightToUtc(dateIso: string, timezone: string): Date {
  return zonedTimeToUtc(dateIso, '00:00', timezone);
}

/** Add calendar months preserving the day-of-month when possible. */
export function addMonthsClamped(dateIso: string, months: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const targetMonthIndex = m - 1 + months;
  const ty = y + Math.floor(targetMonthIndex / 12);
  const tm = ((targetMonthIndex % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const td = Math.min(d, lastDay);
  return `${ty}-${String(tm + 1).padStart(2, '0')}-${String(td).padStart(2, '0')}`;
}

export function formatDateTime(iso: string | Date, timezone = 'Africa/Casablanca'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

/** Normalise a Date | string coming from pg into an ISO string. */
export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return new Date(value).toISOString();
  return new Date(0).toISOString();
}

export function toIsoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return toIso(value);
}
