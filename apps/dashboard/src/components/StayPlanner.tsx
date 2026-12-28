import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { ReservationSummary } from '@lunja/contracts';
import { apiList } from '../lib/api';
import { addDays, localized, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { useSessionUser } from '../auth/AuthContext';
import { ChevronLeft, ChevronRight, LogIn, LogOut } from './icons';
import { BookingLogo, ExpediaLogo } from './ChannelLogos';
import { Globe } from './icons';
import { ErrorState, Skeleton } from './ui';

/* A wall planner: every stay is one bar, from the arrival day to the last night,
   in the colour of the channel it came from. Week view first, month view on demand. */

type Canal = 'tous' | 'site' | 'booking' | 'expedia';
const CHANNEL_CODE: Record<Exclude<Canal, 'tous'>, string> = { site: 'website', booking: 'booking_com', expedia: 'expedia' };

const LOOK = {
  website: { bar: 'bg-[#C9BBF7] text-[#2A1C6B]', label: 'Site web' },
  booking_com: { bar: 'bg-[#003A9A] text-white', label: 'Booking.com' },
  expedia: { bar: 'bg-[#FCE7A0] text-[#4A3A00]', label: 'Expedia' },
  other: { bar: 'bg-[#E2F0CC] text-[#1F3D0C]', label: 'Autre' },
} as const;
const look = (code: string) => LOOK[(code in LOOK ? code : 'other') as keyof typeof LOOK];

function Mark({ code, size = 18 }: { code: string; size?: number }) {
  if (code === 'booking_com') return <BookingLogo size={size} />;
  if (code === 'expedia') return <ExpediaLogo size={size} />;
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full bg-white/80 text-[#2A1C6B]" style={{ width: size, height: size }}>
      <Globe size={Math.round(size * 0.65)} aria-hidden />
    </span>
  );
}

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const mondayOf = (iso: string) => addDays(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
const dayNum = (iso: string) => Number(iso.slice(8));
const name = (b: ReservationSummary) => `${b.guest.firstName} ${b.guest.lastName}`.trim();
const nightsLabel = (n: number) => `${n} nuit${n > 1 ? 's' : ''}`;
const longDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** Stays overlapping [start, start+len), placed in lanes so two bars never sit on each other. */
function layout(stays: ReservationSummary[], start: string, len: number) {
  const end = addDays(start, len); // exclusive
  const rows = stays
    .filter((b) => b.checkIn < end && b.checkOut > start)
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn) || b.nights - a.nights)
    .map((b) => {
      const from = b.checkIn < start ? start : b.checkIn;
      const lastNight = addDays(b.checkOut, -1);
      const to = lastNight >= end ? addDays(end, -1) : lastNight;
      const col = Math.round((Date.parse(from) - Date.parse(start)) / 864e5);
      const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
      return { b, col, span, startsHere: b.checkIn >= start, endsHere: lastNight < end };
    });
  const laneEnds: number[] = [];
  return rows.map((r) => {
    let lane = laneEnds.findIndex((e) => e <= r.col);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = r.col + r.span;
    return { ...r, lane };
  });
}

export function StayPlanner({ canal }: { canal: Canal }) {
  const user = useSessionUser();
  const navigate = useNavigate();
  const today = todayInTz(user?.property.timezone);
  const [params, setParams] = useSearchParams();
  const view = params.get('vue') === 'mois' ? 'mois' : 'semaine';
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? (params.get('date') as string) : today;
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v));
    setParams(next, { replace: true });
  };

  // The visible window: one week from Monday, or the whole weeks that cover the month.
  const monthFirst = `${anchor.slice(0, 7)}-01`;
  const start = view === 'semaine' ? mondayOf(anchor) : mondayOf(monthFirst);
  const monthLast = addDays(`${new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)), 1)).toISOString().slice(0, 10)}`, -1);
  const weeks = view === 'semaine' ? 1 : Math.round((Date.parse(mondayOf(monthLast)) - Date.parse(start)) / (7 * 864e5)) + 1;
  const len = weeks * 7;
  const end = addDays(start, len - 1);
  const channel = canal === 'tous' ? undefined : CHANNEL_CODE[canal];
  const statuses = 'pending,confirmed,checked_in,checked_out,no_show';

  const list = useAsync(
    () => apiList<ReservationSummary[]>('/reservations', { query: { from: addDays(start, -60), to: end, channel, status: statuses, sort: 'checkin_asc', pageSize: 100 } }),
    [start, end, channel],
  );
  const next = useAsync(
    () => apiList<ReservationSummary[]>('/reservations', { query: { from: addDays(end, 1), channel, status: 'pending,confirmed', sort: 'checkin_asc', pageSize: 1 } }),
    [end, channel],
  );
  const stays = useMemo(() => (list.data?.data ?? []).filter((b) => b.checkOut > start && b.checkIn <= end), [list.data, start, end]);

  const move = (dir: number) => {
    if (view === 'semaine') set({ date: addDays(start, dir * 7) });
    else {
      const d = new Date(Date.UTC(Number(anchor.slice(0, 4)), Number(anchor.slice(5, 7)) - 1 + dir, 1));
      set({ date: d.toISOString().slice(0, 10) });
    }
  };
  const title =
    view === 'semaine'
      ? `${shortDay(start)} au ${shortDay(end)} ${end.slice(0, 4)}`
      : new Date(`${monthFirst}T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const showsToday = today >= start && today <= end;
  const upcoming = next.data?.data?.[0];

  return (
    <section className="rounded-[28px] bg-white p-4 sm:p-6">
      {/* Controls: view switch, period, arrows */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-full bg-canvas p-1" role="tablist" aria-label="Affichage">
          {(['semaine', 'mois'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => set({ vue: v === 'semaine' ? null : 'mois' })}
              className={`h-11 rounded-full px-5 text-[16px] font-medium ${view === v ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-white'}`}
            >
              {v === 'semaine' ? 'Semaine' : 'Mois'}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {!showsToday ? (
            <button type="button" onClick={() => set({ date: null })} className="h-11 rounded-full bg-canvas px-4 text-[15px] font-medium text-ink-900 hover:bg-ink-100">
              Aujourd’hui
            </button>
          ) : null}
          <button type="button" onClick={() => move(-1)} aria-label={view === 'semaine' ? 'Semaine précédente' : 'Mois précédent'} className="grid h-11 w-11 place-items-center rounded-full bg-canvas hover:bg-ink-100">
            <ChevronLeft size={20} />
          </button>
          <button type="button" onClick={() => move(1)} aria-label={view === 'semaine' ? 'Semaine suivante' : 'Mois suivant'} className="grid h-11 w-11 place-items-center rounded-full bg-canvas hover:bg-ink-100">
            <ChevronRight size={20} />
          </button>
        </div>
        <h2 className="w-full font-display text-[2rem] leading-none tracking-wide text-ink-900 uppercase sm:text-[2.4rem]">{title}</h2>
      </div>

      <div className="mt-5">
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.initialLoading ? (
          <Skeleton className="h-72 w-full rounded-[20px]" />
        ) : view === 'semaine' ? (
          <Week start={start} today={today} stays={stays} onOpen={(id) => navigate(`/reservations/${id}`)} />
        ) : (
          <div className="space-y-1.5">
            <div className="grid grid-cols-7 gap-1.5 text-center text-[14px] text-ink-500">
              {WEEKDAYS.map((w) => <span key={w}>{w}</span>)}
            </div>
            {Array.from({ length: weeks }, (_, i) => (
              <MonthWeek key={i} start={addDays(start, i * 7)} month={anchor.slice(0, 7)} today={today} stays={stays} onOpen={(id) => navigate(`/reservations/${id}`)} />
            ))}
          </div>
        )}
      </div>

      {!list.initialLoading && !list.error && stays.length === 0 ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[20px] bg-canvas px-5 py-4 text-[16px] text-ink-700">
          <span>Personne n’est attendu sur cette période.</span>
          {upcoming ? (
            <button type="button" onClick={() => set({ date: upcoming.checkIn })} className="h-11 rounded-full bg-ink-900 px-5 text-[15px] font-medium text-white hover:bg-ink-800">
              Prochaine arrivée : {name(upcoming)}, {shortDay(upcoming.checkIn)}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Legend */}
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[15px] text-ink-700">
        {(canal === 'tous' ? ['website', 'booking_com', 'expedia'] : [CHANNEL_CODE[canal]]).map((c) => (
          <span key={c} className="inline-flex items-center gap-2">
            <span className={`h-4 w-7 rounded-md ${look(c).bar}`} aria-hidden /> {look(c).label}
          </span>
        ))}
        <span className="inline-flex items-center gap-2"><span className="h-4 w-7 rounded-md border-2 border-dashed border-ink-400" aria-hidden /> En attente</span>
        <span className="inline-flex items-center gap-2"><span className="h-4 w-7 rounded-md bg-ink-200" aria-hidden /> Séjour terminé</span>
      </div>
    </section>
  );
}

function barClass(b: ReservationSummary) {
  if (b.status === 'checked_out' || b.status === 'no_show') return 'bg-ink-200 text-ink-700';
  return `${look(b.channelCode).bar} ${b.status === 'pending' ? 'outline-2 outline-dashed outline-ink-500 -outline-offset-2' : ''}`;
}

/* ───────── Week: big bars with the whole story; on phone, a day-by-day list ───────── */

function Week({ start, today, stays, onOpen }: { start: string; today: string; stays: ReservationSummary[]; onOpen: (id: string) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  return (
    <>
      {/* Computer and tablet: a planning board, one row per type of home, days as columns */}
      <WeekBoard days={days} today={today} stays={stays} onOpen={onOpen} />

      {/* Phone: one block per day, who arrives, who is there, who leaves */}
      <ol className="space-y-3 md:hidden">
        {days.map((d) => {
          const arriving = stays.filter((b) => b.checkIn === d);
          const leaving = stays.filter((b) => b.checkOut === d);
          const staying = stays.filter((b) => b.checkIn < d && b.checkOut > d);
          const isToday = d === today;
          const empty = !arriving.length && !leaving.length && !staying.length;
          return (
            <li key={d} className={`rounded-[20px] p-3 ${isToday ? 'bg-[#E2F0CC] text-[#1F3D0C] ring-2 ring-[#9CC46A]' : 'bg-canvas'}`}>
              <p className="flex items-baseline gap-2 px-1">
                <span className="font-display text-[1.9rem] leading-none">{dayNum(d)}</span>
                <span className="text-[16px] capitalize">{longDay(d).replace(/ \d+ .*/, '')}</span>
                {isToday ? <span className="ml-auto text-[14px] font-semibold">Aujourd’hui</span> : null}
              </p>
              {empty ? (
                <p className={`mt-1 px-1 text-[15px] ${isToday ? 'text-[#1F3D0C]/75' : 'text-ink-500'}`}>Personne</p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {arriving.map((b) => <PhoneRow key={`a${b.id}`} b={b} kind="arrive" onOpen={onOpen} />)}
                  {staying.map((b) => <PhoneRow key={`s${b.id}`} b={b} kind="reste" onOpen={onOpen} />)}
                  {leaving.map((b) => <PhoneRow key={`d${b.id}`} b={b} kind="part" onOpen={onOpen} />)}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

const GRID = 'clamp(112px, 12vw, 168px) repeat(7, minmax(0, 1fr))';

function WeekBoard({ days, today, stays, onOpen }: { days: string[]; today: string; stays: ReservationSummary[]; onOpen: (id: string) => void }) {
  const start = days[0]!;
  const groups = new Map<string, { label: string; stays: ReservationSummary[] }>();
  for (const b of stays) {
    const g = groups.get(b.unitTypeId) ?? { label: localized(b.unitType.name), stays: [] };
    g.stays.push(b);
    groups.set(b.unitTypeId, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
  const col = (d: string) => (d === today ? 'bg-[#E2F0CC]/60' : d < today ? 'bg-canvas/50' : '');

  return (
    <div className="hidden overflow-hidden rounded-[20px] border border-ink-200 md:block">
      {/* Day header */}
      <div className="grid border-b border-ink-200" style={{ gridTemplateColumns: GRID }}>
        <span className="px-4 py-3 text-[14px] text-ink-500">Logement</span>
        {days.map((d) => (
          <div key={d} className={`border-l border-ink-200 px-3 py-2.5 ${col(d)}`}>
            <p className={`text-[14px] capitalize ${d === today ? 'font-semibold text-[#1F3D0C]' : 'text-ink-500'}`}>
              <span className="xl:hidden">{d === today ? 'Auj.' : WEEKDAYS[days.indexOf(d)]}</span>
              <span className="hidden xl:inline">{d === today ? 'Aujourd’hui' : new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'UTC' })}</span>
            </p>
            <p className={`font-display text-[1.9rem] leading-none ${d < today ? 'text-ink-400' : 'text-ink-900'}`}>{dayNum(d)}</p>
          </div>
        ))}
      </div>

      {/* One row per type of home */}
      {rows.length === 0 ? (
        <div className="grid" style={{ gridTemplateColumns: GRID }}>
          <span className="px-4 py-6 text-[15px] text-ink-500">Aucun séjour</span>
          {days.map((d) => <span key={d} className={`min-h-[5rem] border-l border-ink-200 ${col(d)}`} />)}
        </div>
      ) : (
        rows.map((g) => {
          const bars = layout(g.stays, start, 7);
          const lanes = Math.max(1, ...bars.map((r) => r.lane + 1));
          return (
            <div key={g.label} className="grid border-b border-ink-200 last:border-b-0" style={{ gridTemplateColumns: GRID, gridTemplateRows: `repeat(${lanes}, 3.5rem)` }}>
              <div className="flex flex-col justify-center px-4" style={{ gridColumn: 1, gridRow: `1 / span ${lanes}` }}>
                <p className="text-[16px] font-semibold text-ink-900">{g.label}</p>
                <p className="text-[14px] text-ink-500">{bars.length} séjour{bars.length > 1 ? 's' : ''}</p>
              </div>
              {days.map((d, i) => (
                <span key={d} className={`border-l border-ink-200 ${col(d)}`} style={{ gridColumn: i + 2, gridRow: `1 / span ${lanes}` }} aria-hidden />
              ))}
              {bars.map(({ b, col: c, span, lane, startsHere, endsHere }) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onOpen(b.id)}
                  style={{ gridColumn: `${c + 2} / span ${span}`, gridRow: lane + 1 }}
                  className={`z-[1] my-1.5 flex min-w-0 items-center gap-2 px-2.5 text-left hover:brightness-95 ${barClass(b)} ${startsHere ? 'ml-1 rounded-l-[12px]' : 'rounded-l-none'} ${endsHere ? 'mr-1 rounded-r-[12px]' : 'rounded-r-none'}`}
                  title={`${name(b)} · du ${shortDay(b.checkIn)} au ${shortDay(b.checkOut)}`}
                >
                  {startsHere ? <Mark code={b.channelCode} size={20} /> : null}
                  <span className="min-w-0 truncate text-[15px] font-semibold">{name(b)}</span>
                  <span className="ml-auto shrink-0 text-[14px] opacity-80">{nightsLabel(b.nights)}</span>
                </button>
              ))}
            </div>
          );
        })
      )}

      {/* Arrivals and departures per day */}
      <div className="grid border-t border-ink-200 bg-canvas/60" style={{ gridTemplateColumns: GRID }}>
        <span className="flex flex-wrap items-center gap-x-2 px-4 py-2.5 text-[14px] text-ink-600"><span className="inline-flex items-center gap-1"><LogIn size={15} aria-hidden /> arrivées</span><span className="inline-flex items-center gap-1"><LogOut size={15} aria-hidden /> départs</span></span>
        {days.map((d) => {
          const arr = stays.filter((b) => b.checkIn === d).length;
          const dep = stays.filter((b) => b.checkOut === d).length;
          return (
            <span key={d} className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-l border-ink-200 px-3 py-2.5 text-[14px] text-ink-700 ${col(d)}`}>
              {arr ? <span className="inline-flex items-center gap-1" title="Arrivées"><LogIn size={15} aria-hidden /> {arr}</span> : null}
              {dep ? <span className="inline-flex items-center gap-1" title="Départs"><LogOut size={15} aria-hidden /> {dep}</span> : null}
              {!arr && !dep ? <span className="text-ink-400">–</span> : null}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function PhoneRow({ b, kind, onOpen }: { b: ReservationSummary; kind: 'arrive' | 'reste' | 'part'; onOpen: (id: string) => void }) {
  const what = kind === 'arrive' ? `Arrive · ${nightsLabel(b.nights)}` : kind === 'part' ? 'Part ce jour' : `Sur place jusqu’au ${shortDay(b.checkOut)}`;
  return (
    <button
      type="button"
      onClick={() => onOpen(b.id)}
      className={`flex w-full items-center gap-3 rounded-[14px] px-3 py-2.5 text-left ${kind === 'part' ? 'bg-white text-ink-900' : barClass(b)}`}
    >
      {kind === 'arrive' ? <LogIn size={18} aria-hidden className="shrink-0" /> : kind === 'part' ? <LogOut size={18} aria-hidden className="shrink-0" /> : <Mark code={b.channelCode} size={18} />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold">{name(b)}</span>
        <span className="block truncate text-[14px] opacity-85">{localized(b.unitType.name)} · {what}</span>
      </span>
    </button>
  );
}

/* ───────── Month: one row per week, thin bars with the guest's name ───────── */

function MonthWeek({ start, month, today, stays, onOpen }: { start: string; month: string; today: string; stays: ReservationSummary[]; onOpen: (id: string) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const bars = layout(stays, start, 7);
  const MAX = 3;
  const shown = bars.filter((r) => r.lane < MAX);
  const hidden = bars.filter((r) => r.lane >= MAX);
  const lanes = Math.max(2, Math.min(MAX, Math.max(0, ...bars.map((r) => r.lane + 1))));
  return (
    <div className="grid grid-cols-7 gap-x-1.5 rounded-[16px]" style={{ gridTemplateRows: `2.2rem repeat(${lanes}, 2rem) ${hidden.length ? '1.6rem' : ''} 0.5rem` }}>
      {days.map((d, i) => {
        const inMonth = d.slice(0, 7) === month;
        return (
          <span
            key={d}
            className={`rounded-[14px] px-2 pt-1.5 text-[15px] tabular-nums ${d === today ? 'bg-[#E2F0CC] text-[#1F3D0C] font-semibold ring-2 ring-[#9CC46A]' : inMonth ? 'bg-canvas text-ink-900' : 'bg-canvas/40 text-ink-400'}`}
            style={{ gridColumn: i + 1, gridRow: '1 / -1' }}
          >
            {dayNum(d)}
          </span>
        );
      })}
      {shown.map(({ b, col, span, lane, startsHere, endsHere }) => (
        <button
          key={b.id}
          type="button"
          onClick={() => onOpen(b.id)}
          style={{ gridColumn: `${col + 1} / span ${span}`, gridRow: lane + 2 }}
          className={`z-[1] mx-0.5 my-0.5 flex min-w-0 items-center gap-1.5 px-2 text-left text-[14px] font-medium hover:brightness-95 ${barClass(b)} ${startsHere ? 'rounded-l-full' : 'rounded-l-sm'} ${endsHere ? 'rounded-r-full' : 'rounded-r-sm'}`}
          title={`${name(b)} · ${localized(b.unitType.name)} · du ${shortDay(b.checkIn)} au ${shortDay(b.checkOut)}`}
        >
          {startsHere ? <span className="hidden sm:inline-flex"><Mark code={b.channelCode} size={16} /></span> : null}
          <span className="truncate">{name(b)}</span>
        </button>
      ))}
      {hidden.length ? (
        <span className="z-[1] col-span-7 px-2 text-[14px] text-ink-600" style={{ gridRow: lanes + 2 }}>
          + {hidden.length} autre{hidden.length > 1 ? 's' : ''} séjour{hidden.length > 1 ? 's' : ''} cette semaine (vue Semaine pour tout voir)
        </span>
      ) : null}
    </div>
  );
}
