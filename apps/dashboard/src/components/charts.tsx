import { useMemo, useState } from 'react';
import { cn } from '../lib/cn';
import { formatDateShort } from '../lib/format';

export const CHART_COLORS = ['#0f6b78', '#b45a46', '#148296', '#d99a3d', '#5b6780', '#1c7a55', '#7c6bc4', '#c2705d', '#3a8fa3', '#a9b3c4'];

interface ChartPoint {
  label: string;
  value: number;
  secondary?: number;
}

function niceMax(max: number): number {
  if (max <= 0) return 1;
  const exp = Math.floor(Math.log10(max));
  const base = Math.pow(10, exp);
  const frac = max / base;
  const nice = frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 2.5 ? 2.5 : frac <= 5 ? 5 : 10;
  return nice * base;
}

/** Smooth-ish line path through points using quadratic midpoints. */
function linePath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0]!.x} ${pts[0]!.y}`;
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1]!;
    const cur = pts[i]!;
    const mx = (prev.x + cur.x) / 2;
    d += ` C ${mx} ${prev.y}, ${mx} ${cur.y}, ${cur.x} ${cur.y}`;
  }
  return d;
}

export function AreaChart({
  data,
  height = 200,
  formatValue,
  seriesLabel = 'Value',
  color = '#0f6b78',
  secondary,
  formatSecondary,
  secondaryLabel,
  className,
  emptyLabel = 'Aucune donnée sur cette période',
}: {
  data: ChartPoint[];
  height?: number;
  formatValue: (value: number) => string;
  seriesLabel?: string;
  color?: string;
  /** Optional second line on its own 0–100 scale (e.g. occupancy %). */
  secondary?: boolean;
  formatSecondary?: (value: number) => string;
  secondaryLabel?: string;
  className?: string;
  emptyLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { top: 14, right: 12, bottom: 26, left: 12 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const n = data.length;
  const xAt = (i: number) => pad.left + (n <= 1 ? innerW / 2 : (i * innerW) / (n - 1));
  const yAt = (v: number, m: number) => pad.top + innerH - (Math.max(0, v) / m) * innerH;

  const pts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.value, max) }));
  const line = linePath(pts);
  const area = pts.length ? `${line} L ${pts[n - 1]!.x} ${pad.top + innerH} L ${pts[0]!.x} ${pad.top + innerH} Z` : '';
  const secMax = 100;
  const secPts = data.map((d, i) => ({ x: xAt(i), y: yAt(d.secondary ?? 0, secMax) }));
  const secLine = secondary ? linePath(secPts) : '';
  const gid = `area-${color.replace('#', '')}`;
  const labelEvery = Math.max(1, Math.ceil(n / 7));
  const hovered = hover !== null ? data[hover] : null;

  return (
    <div className={cn('relative w-full', className)}>
      {data.length === 0 ? (
        <div className="flex items-center justify-center text-xs text-ink-400" style={{ height }}>
          {emptyLabel}
        </div>
      ) : (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" style={{ maxHeight: H + 20 }} role="img" aria-label={`${seriesLabel} chart`} preserveAspectRatio="none">
            <defs>
              <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={color} stopOpacity="0.02" />
              </linearGradient>
            </defs>
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = pad.top + innerH * (1 - t);
              return (
                <g key={t}>
                  <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#e6e9f0" strokeWidth="1" />
                  <text x={pad.left} y={y - 4} fontSize="9" fill="#8591a8" className="tabular-nums">
                    {formatValue(Math.round(max * t))}
                  </text>
                </g>
              );
            })}
            <path d={area} fill={`url(#${gid})`} />
            <path d={line} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            {secondary ? <path d={secLine} fill="none" stroke="#b45a46" strokeWidth="1.8" strokeDasharray="4 4" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
            {hover !== null ? (
              <g>
                <line x1={pts[hover]!.x} x2={pts[hover]!.x} y1={pad.top} y2={pad.top + innerH} stroke="#8591a8" strokeDasharray="3 3" />
                <circle cx={pts[hover]!.x} cy={pts[hover]!.y} r="4" fill="#fff" stroke={color} strokeWidth="2.2" />
                {secondary ? <circle cx={secPts[hover]!.x} cy={secPts[hover]!.y} r="3.5" fill="#fff" stroke="#b45a46" strokeWidth="2" /> : null}
              </g>
            ) : null}
            {data.map((d, i) =>
              i % labelEvery === 0 || i === n - 1 ? (
                <text key={d.label} x={xAt(i)} y={H - 6} fontSize="9.5" fill="#8591a8" textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
                  {formatDateShort(d.label)}
                </text>
              ) : null,
            )}
            {data.map((d, i) => (
              <rect
                key={`hit-${d.label}`}
                x={n <= 1 ? 0 : xAt(i) - innerW / (n - 1) / 2}
                y={0}
                width={n <= 1 ? W : innerW / (n - 1)}
                height={H}
                fill="transparent"
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover((h) => (h === i ? null : h))}
              />
            ))}
          </svg>
          {hovered && hover !== null ? (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-[13px] whitespace-nowrap shadow-lg"
              style={{ left: `${Math.min(88, Math.max(12, (pts[hover]!.x / W) * 100))}%` }}
            >
              <div className="font-medium text-ink-800">{formatDateShort(hovered.label)}</div>
              <div className="mt-0.5 flex items-center gap-1.5 text-ink-600">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
                {seriesLabel}: <span className="font-medium text-ink-900 tabular-nums">{formatValue(hovered.value)}</span>
              </div>
              {secondary ? (
                <div className="flex items-center gap-1.5 text-ink-600">
                  <span className="h-1.5 w-1.5 rounded-full bg-clay-500" />
                  {secondaryLabel ?? 'Secondary'}: <span className="font-medium text-ink-900 tabular-nums">{(formatSecondary ?? ((v: number) => `${v}%`))(hovered.secondary ?? 0)}</span>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Daily bars (money) with an optional occupancy line on a 0–100 axis. */
export function TrendChart({
  data,
  height = 220,
  formatValue,
  valueLabel = 'Chiffre d\'affaires',
  secondaryLabel = 'Occupation',
  className,
}: {
  data: ChartPoint[];
  height?: number;
  formatValue: (value: number) => string;
  valueLabel?: string;
  secondaryLabel?: string;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { top: 16, right: 30, bottom: 26, left: 10 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const n = data.length;
  const slot = n > 0 ? innerW / n : innerW;
  const barW = Math.max(2, Math.min(26, slot * 0.58));
  const xCenter = (i: number) => pad.left + slot * i + slot / 2;
  const yVal = (v: number) => pad.top + innerH - (Math.max(0, v) / max) * innerH;
  const yPct = (v: number) => pad.top + innerH - (Math.min(100, Math.max(0, v)) / 100) * innerH;
  const linePts = data.map((d, i) => ({ x: xCenter(i), y: yPct(d.secondary ?? 0) }));
  const labelEvery = Math.max(1, Math.ceil(n / 8));
  const hovered = hover !== null ? data[hover] : null;

  if (n === 0) {
    return <div className="flex items-center justify-center text-xs text-ink-400" style={{ height }}>Aucune donnée sur cette période</div>;
  }

  return (
    <div className={cn('relative w-full', className)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`${valueLabel} and ${secondaryLabel} trend`} preserveAspectRatio="none">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = pad.top + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={pad.left} x2={W - pad.right} y1={y} y2={y} stroke="#e6e9f0" strokeWidth="1" />
              <text x={pad.left} y={y - 4} fontSize="9" fill="#8591a8">
                {formatValue(Math.round(max * t))}
              </text>
              <text x={W - pad.right + 4} y={y + 3} fontSize="9" fill="#b45a46">
                {Math.round(100 * t)}%
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 1.5 : 0, pad.top + innerH - yVal(d.value));
          return (
            <rect
              key={`b-${d.label}`}
              x={xCenter(i) - barW / 2}
              y={pad.top + innerH - h}
              width={barW}
              height={h}
              rx={Math.min(3, barW / 2)}
              fill={hover === i ? '#0c5661' : '#0f6b78'}
              opacity={hover === null || hover === i ? 0.9 : 0.45}
            />
          );
        })}
        <path d={linePath(linePts)} fill="none" stroke="#b45a46" strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        {hover !== null ? (
          <>
            <line x1={xCenter(hover)} x2={xCenter(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#8591a8" strokeDasharray="3 3" />
            <circle cx={linePts[hover]!.x} cy={linePts[hover]!.y} r="3.5" fill="#fff" stroke="#b45a46" strokeWidth="2" />
          </>
        ) : null}
        {data.map((d, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={`l-${d.label}`} x={xCenter(i)} y={H - 6} fontSize="9.5" fill="#8591a8" textAnchor="middle">
              {formatDateShort(d.label)}
            </text>
          ) : null,
        )}
        {data.map((d, i) => (
          <rect
            key={`h-${d.label}`}
            x={pad.left + slot * i}
            y={0}
            width={slot}
            height={H}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover((h) => (h === i ? null : h))}
          />
        ))}
      </svg>
      <div className="mt-1 flex items-center gap-4 text-[13px] text-ink-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-primary-600" />{valueLabel}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-3 rounded bg-clay-500" />{secondaryLabel}</span>
      </div>
      {hovered && hover !== null ? (
        <div
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-[13px] whitespace-nowrap shadow-lg"
          style={{ left: `${Math.min(86, Math.max(14, (xCenter(hover) / W) * 100))}%` }}
        >
          <div className="font-medium text-ink-800">{formatDateShort(hovered.label)}</div>
          <div className="text-ink-600">{valueLabel}: <span className="font-medium text-ink-900 tabular-nums">{formatValue(hovered.value)}</span></div>
          <div className="text-ink-600">{secondaryLabel}: <span className="font-medium text-ink-900 tabular-nums">{Math.round(hovered.secondary ?? 0)}%</span></div>
        </div>
      ) : null}
    </div>
  );
}

export function DonutChart({
  items,
  centerLabel,
  centerValue,
  size = 148,
  thickness = 18,
  className,
}: {
  items: { label: string; value: number; color?: string }[];
  centerLabel?: string;
  centerValue?: string;
  size?: number;
  thickness?: number;
  className?: string;
}) {
  const total = items.reduce((sum, i) => sum + Math.max(0, i.value), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const segments = useMemo(() => {
    let offset = 0;
    return items.map((item, idx) => {
      const frac = total > 0 ? Math.max(0, item.value) / total : 0;
      const len = frac * c;
      const seg = { ...item, color: item.color ?? CHART_COLORS[idx % CHART_COLORS.length]!, dash: `${len} ${c - len}`, offset: -offset, frac };
      offset += len;
      return seg;
    });
  }, [items, total, c]);

  return (
    <div className={cn('flex items-center gap-4', className)}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={centerLabel ?? 'Breakdown'}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eceff5" strokeWidth={thickness} />
          {total > 0
            ? segments.map((s) => (
                <circle
                  key={s.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={thickness}
                  strokeDasharray={s.dash}
                  strokeDashoffset={s.offset}
                  transform={`rotate(-90 ${size / 2} ${size / 2})`}
                  strokeLinecap="butt"
                />
              ))
            : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          {centerValue ? <span className="text-lg leading-tight font-medium text-ink-900 tabular-nums">{centerValue}</span> : null}
          {centerLabel ? <span className="text-[13px] font-medium text-ink-500">{centerLabel}</span> : null}
        </div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2 text-xs">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate text-ink-700">{s.label}</span>
            <span className="shrink-0 font-medium text-ink-900 tabular-nums">{Math.round(s.frac * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Horizontal bar list (channel mix, payment methods, revenue by X). */
export function HBarList({
  items,
  className,
}: {
  items: { label: string; value: number; display: string; sub?: string; color?: string }[];
  className?: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className={cn('space-y-3', className)}>
      {items.map((item, idx) => (
        <li key={item.label}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-ink-800">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: item.color ?? CHART_COLORS[idx % CHART_COLORS.length] }} />
              <span className="truncate">{item.label}</span>
            </span>
            <span className="shrink-0 font-medium text-ink-900 tabular-nums">{item.display}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${Math.max(item.value > 0 ? 2 : 0, (item.value / max) * 100)}%`, background: item.color ?? CHART_COLORS[idx % CHART_COLORS.length] }}
            />
          </div>
          {item.sub ? <div className="mt-0.5 text-[13px] text-ink-500">{item.sub}</div> : null}
        </li>
      ))}
    </ul>
  );
}

/** Semi-circular gauge for occupancy. */
export function Gauge({ percent, label, size = 132 }: { percent: number; label?: string; size?: number }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const r = 52;
  const circ = Math.PI * r;
  const dash = (clamped / 100) * circ;
  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size * 0.62} viewBox="0 0 132 82" role="img" aria-label={`${clamped}% ${label ?? ''}`}>
        <path d="M 14 72 A 52 52 0 0 1 118 72" fill="none" stroke="#eceff5" strokeWidth="12" strokeLinecap="round" />
        <path d="M 14 72 A 52 52 0 0 1 118 72" fill="none" stroke="#0f6b78" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${dash} ${circ}`} />
        <text x="66" y="64" textAnchor="middle" fontSize="22" fontWeight="800" fill="#141a29">
          {clamped}%
        </text>
      </svg>
      {label ? <span className="-mt-1 text-[13px] font-medium text-ink-500">{label}</span> : null}
    </div>
  );
}
