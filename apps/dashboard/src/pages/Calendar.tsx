import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, ChevronLeft, ChevronRight, CalendarRange } from 'lucide-react';
import type { ReservationCalendar, ReservationStatus } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDate, formatMonthDay, localized, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { NewReservationDrawer } from '../components/NewReservationDrawer';
import { Button, Card, EmptyState, ErrorState, PageHeader, ReservationStatusBadge, Skeleton } from '../components/ui';

const RANGE_DAYS = 14;
const COL = 'minmax(120px, 1fr)';
const LEFT = '176px';

const CHIP_STYLES: Record<string, string> = {
  pending: 'bg-warn-100 text-warn-700 border-warn-600/30 hover:bg-warn-100/70',
  confirmed: 'bg-primary-50 text-primary-700 border-primary-500/30 hover:bg-primary-100/60',
  checked_in: 'bg-success-100 text-success-700 border-success-500/30 hover:bg-success-100/70',
  checked_out: 'bg-ink-100 text-ink-600 border-ink-300/60 hover:bg-ink-100/70',
  cancelled: 'bg-ink-100 text-ink-400 border-ink-200',
  no_show: 'bg-clay-100 text-clay-600 border-clay-500/30',
};

const LEGEND: { status: ReservationStatus; label: string; swatch: string }[] = [
  { status: 'pending', label: 'Pending', swatch: 'bg-warn-100 border-warn-600/40' },
  { status: 'confirmed', label: 'Confirmed', swatch: 'bg-primary-50 border-primary-500/40' },
  { status: 'checked_in', label: 'Checked in', swatch: 'bg-success-100 border-success-500/40' },
  { status: 'checked_out', label: 'Checked out', swatch: 'bg-ink-100 border-ink-300' },
];

export default function CalendarPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const today = todayInTz(user.property.timezone);
  const [from, setFrom] = useState(today);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const to = addDays(from, RANGE_DAYS - 1);

  const { data, error, loading, initialLoading, reload } = useAsync(
    () => api<ReservationCalendar>('/reservations/calendar', { query: { from, to } }),
    [from, to],
  );

  const dates = data?.dates ?? Array.from({ length: RANGE_DAYS }, (_, i) => addDays(from, i));
  const totalsByDate = useMemo(() => new Map((data?.totals ?? []).map((t) => [t.date, t])), [data]);
  const template = `${LEFT} repeat(${dates.length}, ${COL})`;

  return (
    <div>
      <PageHeader
        title="Reservation calendar"
        subtitle="Two weeks at a glance — occupancy, arrivals and departures by unit type."
        actions={
          <>
            {can('reservations:write') ? (
              <Button variant="primary" icon={CalendarPlus} onClick={() => setDrawerOpen(true)}>New reservation</Button>
            ) : null}
          </>
        }
      />

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-1.5">
          <Button size="sm" icon={ChevronLeft} onClick={() => setFrom(addDays(from, -RANGE_DAYS))}>Previous</Button>
          <Button size="sm" onClick={() => setFrom(today)} icon={CalendarRange}>Today</Button>
          <Button size="sm" onClick={() => setFrom(addDays(from, RANGE_DAYS))}>Next <ChevronRight size={14} aria-hidden /></Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
          <span className="font-semibold">Showing</span>
          <span className="font-bold text-ink-800">{formatDate(from)} → {formatDate(to, { year: true })}</span>
          <label className="ml-1 inline-flex items-center gap-1.5">
            <span className="sr-only">Start date</span>
            <input type="date" className="input h-8 w-[140px] text-xs" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="Calendar start date" />
          </label>
        </div>
      </Card>

      {initialLoading ? (
        <Card className="p-4"><Skeleton className="h-[420px] w-full" /></Card>
      ) : error && !data ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : !data || data.rows.length === 0 ? (
        <Card><EmptyState icon={CalendarRange} title="No unit types to show" description="Add unit types and units in Inventory to see the calendar." /></Card>
      ) : (
        <>
          <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
            <div className="scroll-thin overflow-x-auto">
              <div className="min-w-max">
                {/* Header row */}
                <div className="grid border-b border-ink-200 bg-canvas/70" style={{ gridTemplateColumns: template }}>
                  <div className="sticky left-0 z-20 border-r border-ink-200 bg-canvas px-3 py-2.5">
                    <div className="text-[11px] font-bold tracking-wide text-ink-500 uppercase">Unit type</div>
                    <div className="text-[11px] text-ink-400">{formatDate(from, { weekday: false })} → {formatDate(to, { weekday: false })}</div>
                  </div>
                  {dates.map((d) => {
                    const md = formatMonthDay(d);
                    const isToday = d === today;
                    const isPast = d < today;
                    const t = totalsByDate.get(d);
                    return (
                      <div key={d} className={cn('border-r border-ink-200/60 px-2 py-2 text-center', isToday && 'bg-primary-50', isPast && 'bg-ink-100/40')}>
                        <div className={cn('text-[10px] font-bold tracking-wide uppercase', isToday ? 'text-primary-700' : 'text-ink-400')}>{md.weekday}</div>
                        <div className={cn('text-[15px] leading-tight font-extrabold', isToday ? 'text-primary-700' : 'text-ink-900')}>{md.day} <span className="text-[11px] font-semibold text-ink-500">{md.month}</span></div>
                        {t ? (
                          <>
                            <div className="mt-1 flex items-center justify-center gap-1">
                              <span className={cn('text-[11px] font-bold tabular-nums', t.occupancyPercent >= 90 ? 'text-clay-600' : t.occupancyPercent >= 60 ? 'text-primary-700' : 'text-ink-600')}>{t.occupancyPercent}%</span>
                              <span className="text-[10px] text-ink-400 tabular-nums">{t.sold}/{t.totalUnits}</span>
                            </div>
                            <div className="mx-auto mt-1 h-1 w-full max-w-[80px] overflow-hidden rounded-full bg-ink-200/70">
                              <div className={cn('h-full rounded-full', t.occupancyPercent >= 90 ? 'bg-clay-500' : 'bg-primary-600')} style={{ width: `${Math.min(100, t.occupancyPercent)}%` }} />
                            </div>
                            <div className="mt-1 flex items-center justify-center gap-2 text-[10px] text-ink-500 tabular-nums">
                              <span title="Arrivals">↓ {t.arrivals}</span>
                              <span title="Departures">↑ {t.departures}</span>
                            </div>
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {/* Unit type rows */}
                {data.rows.map((row) => {
                  const dayMap = new Map(row.days.map((d) => [d.date, d]));
                  return (
                    <div key={row.unitTypeId} className="grid border-b border-ink-200/60 last:border-b-0" style={{ gridTemplateColumns: template }}>
                      <div className="sticky left-0 z-10 flex flex-col justify-center border-r border-ink-200 bg-white px-3 py-2.5">
                        <div className="text-[13px] leading-tight font-bold text-ink-900">{localized(row.name)}</div>
                        <div className="mt-0.5 text-[11px] text-ink-500">{row.code} · {row.totalUnits} {row.totalUnits === 1 ? 'unit' : 'units'}</div>
                      </div>
                      {dates.map((d) => {
                        const day = dayMap.get(d);
                        const isToday = d === today;
                        const isPast = d < today;
                        const occ = day?.occupancyPercent ?? 0;
                        return (
                          <div key={d} className={cn('min-h-[104px] border-r border-ink-200/60 p-1.5 last:border-r-0', isToday && 'bg-primary-50/40', isPast && !isToday && 'bg-ink-100/25')}>
                            <div className="mb-1 flex items-center gap-1">
                              <div className="h-1 flex-1 overflow-hidden rounded-full bg-ink-100">
                                <div className={cn('h-full rounded-full', occ >= 90 ? 'bg-clay-500' : occ >= 50 ? 'bg-primary-500' : 'bg-primary-500/60')} style={{ width: `${Math.min(100, occ)}%` }} />
                              </div>
                              <span className="w-6 text-right text-[9px] font-bold text-ink-400 tabular-nums">{day ? `${day.sold}/${row.totalUnits}` : ''}</span>
                            </div>
                            <div className="space-y-1">
                              {(day?.reservations ?? []).map((r) => {
                                const lastName = r.guestName.trim().split(/\s+/).slice(-1)[0] || r.guestName;
                                return (
                                  <button
                                    key={r.id}
                                    type="button"
                                    onClick={() => navigate(`/reservations/${r.id}`)}
                                    title={`${r.guestName} · ${r.reference} · ${r.status} · ${r.channelCode} · ${r.checkIn} → ${r.checkOut}`}
                                    className={cn('block w-full rounded-md border px-1.5 py-1 text-left transition-colors', CHIP_STYLES[r.status] ?? CHIP_STYLES.confirmed)}
                                  >
                                    <span className="flex items-center gap-1">
                                      {r.checkIn === d ? <span className="text-[9px] font-bold" aria-label="Arrival">●</span> : null}
                                      <span className="truncate text-[11px] leading-tight font-bold">{lastName}</span>
                                      {r.checkOut === d ? <span className="ml-auto text-[9px] text-ink-400" aria-label="Departure">○</span> : null}
                                    </span>
                                    <span className="block truncate font-mono text-[9px] leading-tight opacity-70">{r.reference}</span>
                                  </button>
                                );
                              })}
                              {day && day.reservations.length === 0 ? (
                                <div className="pt-1 text-center text-[10px] text-ink-300">—</div>
                              ) : null}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-500">
              <span className="font-bold text-ink-600">Legend</span>
              {LEGEND.map((l) => (
                <span key={l.status} className="inline-flex items-center gap-1.5">
                  <span className={cn('h-3 w-5 rounded border', l.swatch)} aria-hidden /> {l.label}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5"><span className="text-[10px] font-bold text-ink-600">●</span> Arrival day</span>
              <span className="inline-flex items-center gap-1.5"><span className="text-[10px] text-ink-400">○</span> Departure day</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-ink-400">Cancelled & no-show bookings are excluded from the grid.</span>
              {data.rows.length > 0 ? (
                <div className="hidden items-center gap-1.5 sm:flex">
                  <span className="text-[11px] text-ink-400">Statuses:</span>
                  {(['pending', 'confirmed', 'checked_in', 'checked_out'] as ReservationStatus[]).map((s) => (
                    <ReservationStatusBadge key={s} status={s} />
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </>
      )}

      <NewReservationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} initialCheckIn={from >= today ? from : today} />
    </div>
  );
}
