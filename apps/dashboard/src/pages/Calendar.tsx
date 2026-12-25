import { useSearchParams } from 'react-router-dom';
import { ChannelCalendarFor, ChannelMark } from './ChannelPanel';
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
  { status: 'pending', label: 'En attente', swatch: 'bg-warn-100 border-warn-600/40' },
  { status: 'confirmed', label: 'Confirmée', swatch: 'bg-primary-50 border-primary-500/40' },
  { status: 'checked_in', label: 'Arrivé', swatch: 'bg-success-100 border-success-500/40' },
  { status: 'checked_out', label: 'Parti', swatch: 'bg-ink-100 border-ink-300' },
];

export default function CalendarPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const today = todayInTz(user.property.timezone);
  const [from, setFrom] = useState(today);
  const [params, setParams] = useSearchParams();
  const raw = params.get('canal');
  const canal = (raw === 'site' || raw === 'booking' || raw === 'expedia' ? raw : 'tous') as 'tous' | 'site' | 'booking' | 'expedia';
  const setCanal = (k: string) => {
    const next = new URLSearchParams(params);
    if (k === 'tous') next.delete('canal');
    else next.set('canal', k);
    setParams(next, { replace: true });
  };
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
        title="Calendrier"
        subtitle="Un calendrier par canal, ou tous ensemble."
      />

      <div className="scroll-thin mb-5 flex gap-2 overflow-x-auto" role="tablist" aria-label="Canal">
        {(
          [
            ['tous', 'Tous les canaux'],
            ['site', 'Site web'],
            ['booking', 'Booking.com'],
            ['expedia', 'Expedia'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={canal === k}
            onClick={() => setCanal(k)}
            className={`inline-flex h-12 shrink-0 items-center gap-2.5 rounded-full px-5 text-[16px] font-medium transition-colors ${
              canal === k ? 'bg-ink-900 text-white' : 'bg-white text-ink-800 hover:bg-ink-100'
            }`}
          >
            {k === 'tous' ? <CalendarRange size={20} aria-hidden /> : <ChannelMark k={k} size={22} />}
            {label}
          </button>
        ))}
      </div>

      {canal !== 'tous' ? (
        <ChannelCalendarFor k={canal} />
      ) : (
      <>
      <Card className="mb-4 flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-1.5">
          <Button size="sm" icon={ChevronLeft} onClick={() => setFrom(addDays(from, -RANGE_DAYS))}>Précédent</Button>
          <Button size="sm" onClick={() => setFrom(today)} icon={CalendarRange}>Aujourd'hui</Button>
          <Button size="sm" onClick={() => setFrom(addDays(from, RANGE_DAYS))}>Suivant <ChevronRight size={14} aria-hidden /></Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-500">
          <span className="font-medium">Affiche</span>
          <span className="font-medium text-ink-800">{formatDate(from)} → {formatDate(to, { year: true })}</span>
          <label className="ml-1 inline-flex items-center gap-1.5">
            <span className="sr-only">Date de début</span>
            <input type="date" className="input h-8 w-[140px] text-xs" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} aria-label="Début du calendrier" />
          </label>
        </div>
      </Card>

      {initialLoading ? (
        <Card className="p-4"><Skeleton className="h-[420px] w-full" /></Card>
      ) : error && !data ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : !data || data.rows.length === 0 ? (
        <Card><EmptyState icon={CalendarRange} title="Aucun logement à afficher" description="Ajoutez des logements dans Logements pour voir le calendrier." /></Card>
      ) : (
        <>
          <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
            <div className="scroll-thin overflow-x-auto">
              <div className="min-w-max">
                {/* Header row */}
                <div className="grid border-b border-ink-200 bg-canvas/70" style={{ gridTemplateColumns: template }}>
                  <div className="sticky left-0 z-20 border-r border-ink-200 bg-canvas px-3 py-2.5">
                    <div className="text-[13px] font-medium text-ink-500 ">Type de logement</div>
                    <div className="text-[13px] text-ink-400">{formatDate(from, { weekday: false })} → {formatDate(to, { weekday: false })}</div>
                  </div>
                  {dates.map((d) => {
                    const md = formatMonthDay(d);
                    const isToday = d === today;
                    const isPast = d < today;
                    const t = totalsByDate.get(d);
                    return (
                      <div key={d} className={cn('border-r border-ink-200/60 px-2 py-2 text-center', isToday && 'bg-primary-50', isPast && 'bg-ink-100/40')}>
                        <div className={cn('text-[13px] font-medium ', isToday ? 'text-primary-700' : 'text-ink-400')}>{md.weekday}</div>
                        <div className={cn('text-[15px] leading-tight font-medium', isToday ? 'text-primary-700' : 'text-ink-900')}>{md.day} <span className="text-[13px] font-medium text-ink-500">{md.month}</span></div>
                        {t ? (
                          <>
                            <div className="mt-1 flex items-center justify-center gap-1">
                              <span className={cn('text-[13px] font-medium tabular-nums', t.occupancyPercent >= 90 ? 'text-clay-600' : t.occupancyPercent >= 60 ? 'text-primary-700' : 'text-ink-600')}>{t.occupancyPercent}%</span>
                              <span className="text-[13px] text-ink-400 tabular-nums">{t.sold}/{t.totalUnits}</span>
                            </div>
                            <div className="mx-auto mt-1 h-1 w-full max-w-[80px] overflow-hidden rounded-full bg-ink-200/70">
                              <div className={cn('h-full rounded-full', t.occupancyPercent >= 90 ? 'bg-clay-500' : 'bg-primary-600')} style={{ width: `${Math.min(100, t.occupancyPercent)}%` }} />
                            </div>
                            <div className="mt-1 flex items-center justify-center gap-2 text-[13px] text-ink-500 tabular-nums">
                              <span title="Arrivées">↓ {t.arrivals}</span>
                              <span title="Départs">↑ {t.departures}</span>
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
                        <div className="text-[15px] leading-tight font-medium text-ink-900">{localized(row.name)}</div>
                        <div className="mt-0.5 text-[13px] text-ink-500">{row.code} · {row.totalUnits} {row.totalUnits === 1 ? 'unit' : 'units'}</div>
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
                              <span className="w-6 text-right text-[13px] font-medium text-ink-400 tabular-nums">{day ? `${day.sold}/${row.totalUnits}` : ''}</span>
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
                                      {r.checkIn === d ? <span className="text-[13px] font-medium" aria-label="Arrivée">●</span> : null}
                                      <span className="truncate text-[13px] leading-tight font-medium">{lastName}</span>
                                      {r.checkOut === d ? <span className="ml-auto text-[13px] text-ink-400" aria-label="Départ">○</span> : null}
                                    </span>
                                    <span className="block truncate font-mono text-[13px] leading-tight opacity-70">{r.reference}</span>
                                  </button>
                                );
                              })}
                              {day && day.reservations.length === 0 ? (
                                <div className="pt-1 text-center text-[13px] text-ink-300">—</div>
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
            <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-500">
              <span className="font-medium text-ink-600">Légende</span>
              {LEGEND.map((l) => (
                <span key={l.status} className="inline-flex items-center gap-1.5">
                  <span className={cn('h-3 w-5 rounded border', l.swatch)} aria-hidden /> {l.label}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5"><span className="text-[13px] font-medium text-ink-600">●</span> Jour d'arrivée</span>
              <span className="inline-flex items-center gap-1.5"><span className="text-[13px] text-ink-400">○</span> Jour de départ</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] text-ink-400">Les réservations annulées et non présentées ne sont pas affichées.</span>
              {data.rows.length > 0 ? (
                <div className="hidden items-center gap-1.5 sm:flex">
                  <span className="text-[13px] text-ink-400">Statuts :</span>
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
      </>
      )}
    </div>
  );
}
