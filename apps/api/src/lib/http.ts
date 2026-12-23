import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { Errors } from './errors.js';

export interface ZodIssueLike {
  path: string;
  message: string;
}

/** Validate `data` against a Zod schema, throwing a 422 VALIDATION_ERROR with field-level issues. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues: ZodIssueLike[] = result.error.issues.map((i) => ({
      path: i.path.map(String).join('.'),
      message: i.message,
    }));
    throw Errors.validation(issues);
  }
  return result.data;
}

/** Standard success envelope. */
export function ok<T>(data: T): { data: T };
export function ok<T, M extends Record<string, unknown>>(data: T, meta: M): { data: T; meta: M };
export function ok(data: unknown, meta?: Record<string, unknown>) {
  return meta ? { data, meta } : { data };
}

/** Parse pagination query params (page ≥ 1, pageSize 1..200). */
export function pagination(query: Record<string, unknown>, defaults: { pageSize?: number } = {}): { page: number; pageSize: number; offset: number } {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const rawSize = Number.parseInt(String(query.pageSize ?? query.limit ?? defaults.pageSize ?? 50), 10) || defaults.pageSize || 50;
  const pageSize = Math.min(200, Math.max(1, rawSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Escape a CSV cell and neutralise spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  // BOM helps Excel open UTF-8 (Arabic / accents) correctly.
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

export function sendCsv(reply: FastifyReply, filename: string, headers: string[], rows: unknown[][]): FastifyReply {
  const body = toCsv(headers, rows);
  return reply
    .header('Content-Type', 'text/csv; charset=utf-8')
    .header('Content-Disposition', `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`)
    .header('Cache-Control', 'no-store')
    .send(body);
}

/** Format a Date/ISO into a compact SQL-friendly ISO string. */
export function isoNow(): string {
  return new Date().toISOString();
}

export function sum<T>(items: T[], fn: (item: T) => number): number {
  let total = 0;
  for (const item of items) total += fn(item);
  return total;
}

/** Convert pg numeric strings to numbers safely. */
export function num(value: unknown, fallback = 0): number {
  if (value === null || value === undefined) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
