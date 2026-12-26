import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CalendarCheck2, CalendarX2, ChevronLeft, ChevronRight, Inbox, LogIn, Wallet } from '../components/icons';
import type { AllocationBoard, ReservationSummary } from '@lunja/contracts';
import { api, apiList } from '../lib/api';
import { addDays, formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { BookingLogo, ExpediaLogo } from '../components/ChannelLogos';
import { Globe } from '../components/icons';
import { useSessionUser } from '../auth/AuthContext';
import {
  Card,
  EmptyState,
  ErrorState,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  TableSkeleton,
  Tabs,
} from '../components/ui';

/** One panel per sales channel. Bookings of different channels are never mixed on these pages. */
export const CHANNEL_PANELS = {
  site: {
    code: 'website',
    pool: 'website',
    name: 'Site web Lunja',
    tint: '#C9BBF7',
    source: 'Réservations faites par les clients sur lunjavillage, enregistrées tout de suite.',
  },
  booking: {
    code: 'booking_com',
    pool: 'booking_com',
    name: 'Booking.com',
    tint: '#E2F0CC',
    source: 'Réservations reçues par e-mail de Booking.com, ajoutées automatiquement.',
  },
  expedia: {
    code: 'expedia',
    pool: 'expedia',
    name: 'Expedia',
    tint: '#FCF1D2',
    source: 'Réservations reçues par e-mail d’Expedia, ajoutées automatiquement.',
  },
} as const;
export type ChannelPanelKey = keyof typeof CHANNEL_PANELS;

type View = 'upcoming' | 'past' | 'cancelled';

export default function ChannelPanelPage() {
  const { channel = 'site' } = useParams();
  const key = (channel in CHANNEL_PANELS ? channel : 'site') as ChannelPanelKey;
  const cfg = CHANNEL_PANELS[key];
  const user = useSessionUser();
  const navigate = useNavigate();
  const today = todayInTz(user?.property.timezone);
  const [view, setView] = useState<View>('upcoming');


  const upcoming = useAsync(
    () =>
      apiList<ReservationSummary[]>('/reservations', {
        query: { channel: cfg.code, status: 'pending,confirmed,checked_in', sort: 'checkin_asc', pageSize: 100 },
      }),
    [cfg.code],
  );
  const past = useAsync(
    () =>
      apiList<ReservationSummary[]>('/reservations', {
        query: { channel: cfg.code, status: 'checked_out,no_show', sort: 'created_desc', pageSize: 100 },
      }),
    [cfg.code],
  );
  const cancelled = useAsync(
    () =>
      apiList<ReservationSummary[]>('/reservations', {
        query: { channel: cfg.code, status: 'cancelled', sort: 'created_desc', pageSize: 100 },
      }),
    [cfg.code],
  );
  const board = useAsync(
    () => api<AllocationBoard>('/allocations/board', { query: { from: today, to: addDays(today, 1) } }),
    [today],
  );

  // Tonight's share for this channel, summed over every type of home.
  const share = useMemo(() => {
    const day = board.data?.days[0];
    if (!day) return null;
    let allocated = 0;
    let consumed = 0;
    let shared = false;
    for (const t of day.types) {
      if (t.mode === 'shared') shared = true;
      const p = t.pools.find((x) => x.channelCode === cfg.pool);
      if (p) {
        allocated += p.allocated;
        consumed += p.consumed;
      }
    }
    return { allocated, consumed, shared };
  }, [board.data, cfg.pool]);

  const up = upcoming.data?.data ?? [];
  const arrivalsToday = up.filter((r) => r.checkIn === today).length;
  const inHouse = up.filter((r) => r.status === 'checked_in').length;
  const amount = up.reduce((s, r) => s + r.totalMinor, 0);
  const currency = up[0]?.currency ?? 'MAD';

  const lists = { upcoming, past, cancelled };
  const current = lists[view];
  const rows = current.data?.data ?? [];

  return (
    <div className="space-y-6">
      {/* channel switcher: one page per channel, never mixed */}
      <nav aria-label="Canaux" className="flex flex-wrap gap-2">
        {(Object.keys(CHANNEL_PANELS) as ChannelPanelKey[]).map((k) => (
          <Link
            key={k}
            to={`/canaux/${k}`}
            aria-current={k === key ? 'page' : undefined}
            className={`inline-flex h-12 items-center gap-2.5 rounded-full px-5 text-[16px] font-medium transition-colors ${
              k === key ? 'bg-ink-900 text-white' : 'bg-white text-ink-800 hover:bg-ink-100'
            }`}
          >
            <ChannelMark k={k} size={22} />
            {CHANNEL_PANELS[k].name}
          </Link>
        ))}
      </nav>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.4fr_1fr] [&>*]:min-w-0">
        {/* hero card in the channel's colour */}
        <div className="rounded-[28px] p-7 md:p-9" style={{ background: cfg.tint }}>
          <p className="flex items-center gap-3 text-[17px] text-ink-800">
            <ChannelMark k={key} size={34} />
            {cfg.name}
          </p>
          <h1 className="mt-3 text-[clamp(2rem,3.6vw,3rem)] leading-[1.1] tracking-tight text-ink-900">
            {upcoming.loading && !upcoming.data ? '…' : up.length}{' '}
            {up.length === 1 ? 'réservation à venir' : 'réservations à venir'}
          </h1>
          <p className="mt-3 max-w-[34rem] text-[16px] text-ink-700">{cfg.source}</p>
          {share && !share.shared && share.allocated > 0 ? (
            <div className="mt-7 rounded-[20px] bg-white/70 p-5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[16px] text-ink-800">Sa part ce soir</span>
                <span className="text-[16px] text-ink-900 tabular-nums">
                  {share.consumed} vendus sur {share.allocated}
                </span>
              </div>
              <div className="mt-3 h-3 overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-ink-900"
                  style={{ width: `${Math.min(100, Math.round((share.consumed / share.allocated) * 100))}%` }}
                />
              </div>
            </div>
          ) : share ? (
            <p className="mt-7 rounded-[20px] bg-white/70 p-5 text-[16px] text-ink-800">
              Ce soir, tous les canaux vendent les mêmes logements. Fixez la part de {cfg.name} dans{' '}
              <Link to="/allocation" className="underline underline-offset-4">Disponibilités</Link>.
            </p>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-5">
          <Stat icon={LogIn} label="Arrivées aujourd’hui" value={arrivalsToday} />
          <Stat icon={CalendarCheck2} label="Sur place" value={inHouse} />
          <Stat icon={CalendarX2} label="Annulées" value={cancelled.data?.meta?.total ?? cancelled.data?.data.length ?? 0} />
          <Stat icon={Wallet} label="Montant à venir" value={formatMoney(amount, currency, { decimals: 'never' })} small />
        </div>
      </div>

      <SectionCard
        title={`Réservations ${key === 'site' ? 'du site' : `de ${cfg.name}`}`}
        action={
          <Tabs
            value={view}
            onChange={(v) => setView(v as View)}
            tabs={[
              { id: 'upcoming', label: 'À venir', count: upcoming.data?.data.length },
              { id: 'past', label: 'Passées', count: past.data?.data.length },
              { id: 'cancelled', label: 'Annulées', count: cancelled.data?.data.length },
            ]}
          />
        }
      >
        {current.error ? (
          <ErrorState error={current.error} onRetry={current.reload} />
        ) : current.loading && !current.data ? (
          <TableSkeleton rows={4} cols={4} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={
              view === 'upcoming'
                ? `Aucune réservation à venir sur ${cfg.name}`
                : view === 'past'
                  ? 'Aucune réservation passée'
                  : 'Aucune annulation'
            }
            description={
              key === 'site'
                ? 'Les réservations faites sur le site apparaîtront ici.'
                : `Dès qu’un e-mail de ${cfg.name} arrive, la réservation apparaît ici.`
            }
          />
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/reservations/${r.id}`)}
                  className="grid w-full grid-cols-1 items-center gap-3 rounded-[20px] bg-canvas p-4 text-left transition-colors hover:bg-ink-100 md:grid-cols-[6.5rem_1.4fr_1fr_auto_auto] md:gap-5 md:px-5"
                >
                  <span className="hidden flex-col items-center justify-center rounded-[16px] bg-white py-2 md:flex">
                    <span className="text-[26px] leading-none text-ink-900 tabular-nums">{Number(r.checkIn.slice(8))}</span>
                    <span className="text-[14px] text-ink-500">{new Date(r.checkIn + 'T12:00:00').toLocaleDateString('fr-FR', { month: 'short' })}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[17px] text-ink-900">
                      {r.guest.firstName} {r.guest.lastName}
                    </span>
                    <span className="block truncate text-[15px] text-ink-600">{localized(r.unitType.name)}</span>
                  </span>
                  <span className="text-[15px] text-ink-700 tabular-nums">
                    {formatDate(r.checkIn)} → {formatDate(r.checkOut)}
                    <span className="block text-[14px] text-ink-500">
                      {r.nights} {r.nights === 1 ? 'nuit' : 'nuits'} · {r.externalRef ? `n° ${r.externalRef}` : r.reference}
                    </span>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <ReservationStatusBadge status={r.status} />
                    <PaymentStatusBadge status={r.paymentStatus} />
                  </span>
                  <span className="text-[17px] text-ink-900 tabular-nums md:text-right">
                    {formatMoney(r.totalMinor, r.currency, { decimals: 'never' })}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}

function Stat({ icon: Icon, label, value, small }: { icon: typeof Inbox; label: string; value: React.ReactNode; small?: boolean }) {
  return (
    <Card className="flex flex-col p-6">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-canvas text-ink-800">
        <Icon size={20} aria-hidden />
      </span>
      <span className="mt-4 text-[16px] text-ink-700">{label}</span>
      <span className={`mt-1 leading-none tracking-tight text-ink-900 tabular-nums ${small ? 'text-[clamp(1.4rem,2vw,1.9rem)]' : 'text-[clamp(2rem,2.6vw,2.6rem)]'}`}>
        {value}
      </span>
    </Card>
  );
}

export function ChannelMark({ k, size }: { k: ChannelPanelKey; size: number }) {
  if (k === 'booking') return <BookingLogo size={size} />;
  if (k === 'expedia') return <ExpediaLogo size={size} />;
  return (
    <span className="inline-flex items-center justify-center rounded-full bg-[#C9BBF7] text-ink-900" style={{ width: size, height: size }}>
      <Globe size={Math.round(size * 0.6)} aria-hidden />
    </span>
  );
}

/* ───────── one month, this channel only ───────── */

const WEEK = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function ChannelCalendar({
  name,
  tint,
  pool,
  today,
  bookings,
  onOpen,
  all,
}: {
  all?: boolean;
  name: string;
  tint: string;
  pool: string;
  today: string;
  bookings: ReservationSummary[];
  onOpen: (id: string) => void;
}) {
  const [month, setMonth] = useState(today.slice(0, 7)); // YYYY-MM
  const first = `${month}-01`;
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = addDays(first, daysIn);
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };

  const board = useAsync(() => api<AllocationBoard>('/allocations/board', { query: { from: first, to: last } }), [first, last]);

  // Share of this channel, per night, summed over the types of home that are split.
  const shareByDay = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of board.data?.days ?? []) {
      let a = 0;
      let split = false;
      for (const t of d.types) {
        const p = t.pools.find((x) => x.channelCode === pool);
        if (t.mode === 'allocated' && p) {
          a += p.allocated;
          split = true;
        }
      }
      if (split) map.set(d.date, a);
    }
    return map;
  }, [board.data, pool]);

  const live = bookings.filter((b) => b.status !== 'cancelled');
  const days = Array.from({ length: daysIn }, (_, i) => addDays(first, i));
  const title = new Date(`${first}T12:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  return (
    <SectionCard
      title={all ? 'Tous les canaux' : `Calendrier ${name}`}
      subtitle={all ? 'Chaque jour : logements occupés et arrivées, tous canaux ensemble. Cliquez sur un nom pour ouvrir la réservation.' : `Uniquement les réservations de ${name}. Les autres canaux ont leur propre calendrier.`}
      action={
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shift(-1)} aria-label="Mois précédent" className="grid h-11 w-11 place-items-center rounded-full bg-canvas hover:bg-ink-100">
            <ChevronLeft size={20} />
          </button>
          <span className="min-w-[10rem] text-center text-[18px] capitalize text-ink-900">{title}</span>
          <button type="button" onClick={() => shift(1)} aria-label="Mois suivant" className="grid h-11 w-11 place-items-center rounded-full bg-canvas hover:bg-ink-100">
            <ChevronRight size={20} />
          </button>
        </div>
      }
    >
      <div className="grid grid-cols-7 gap-1.5 text-center text-[14px] text-ink-500 md:gap-2">
        {WEEK.map((w) => (
          <span key={w} className="py-1">{w}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1.5 md:gap-2">
        {Array.from({ length: lead }, (_, i) => (
          <span key={`e${i}`} />
        ))}
        {days.map((d) => {
          const staying = live.filter((b) => b.checkIn <= d && b.checkOut > d);
          const arriving = live.filter((b) => b.checkIn === d);
          const rooms = staying.reduce((s, b) => s + (b.rooms || 1), 0);
          const share = shareByDay.get(d);
          const isToday = d === today;
          const past = d < today;
          return (
            <div
              key={d}
              className={`flex min-h-[4.2rem] flex-col rounded-[14px] p-1.5 text-left md:min-h-[7.5rem] md:rounded-[18px] md:p-3 ${
                past ? 'bg-canvas/60 text-ink-400' : 'bg-canvas'
              } ${isToday ? 'ring-2 ring-ink-900' : ''}`}
            >
              <span className="text-[15px] text-ink-900 tabular-nums md:text-[17px]">{Number(d.slice(8))}</span>
              {rooms > 0 ? (
                <span className="mt-auto rounded-lg px-1.5 py-0.5 text-[14px] text-ink-900 md:px-2 md:py-1" style={{ background: tint }}>
                  {rooms}
                  <span className="hidden md:inline">{share !== undefined ? ` sur ${share}` : ''} {rooms > 1 ? 'occupés' : 'occupé'}</span>
                </span>
              ) : share !== undefined ? (
                <span className="mt-auto hidden text-[14px] text-ink-500 md:block">0 sur {share}</span>
              ) : null}
              <span className="mt-1 hidden flex-col gap-1 md:flex">
                {arriving.slice(0, 2).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onOpen(b.id)}
                    className="truncate rounded-md bg-white px-2 py-0.5 text-left text-[14px] text-ink-800 hover:bg-ink-100"
                    title={`Arrivée : ${b.guest.firstName} ${b.guest.lastName}`}
                  >
                    {all ? (
                      <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: b.channelCode === 'booking_com' ? '#003A9A' : b.channelCode === 'expedia' ? '#E8B800' : '#8B6FE8' }} aria-hidden />
                    ) : (
                      <LogIn size={13} className="mr-1 inline" aria-hidden />
                    )}
                    {b.guest.lastName || b.guest.firstName}
                  </button>
                ))}
                {arriving.length > 2 ? <span className="text-[14px] text-ink-500">+{arriving.length - 2} arrivées</span> : null}
              </span>
            </div>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap gap-5 text-[15px] text-ink-600">
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded" style={{ background: tint }} /> Logements occupés{all ? '' : ` par ${name}`}</span>
        {all ? (
          <>
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#8B6FE8]" /> Site web</span>
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#003A9A]" /> Booking.com</span>
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#E8B800]" /> Expedia</span>
          </>
        ) : null}
        <span className="flex items-center gap-2"><span className="inline-flex items-center gap-1 rounded bg-white px-1.5 text-[14px]"><LogIn size={13} aria-hidden /> Nom</span> Arrivée ce jour‑là</span>
        <span className="flex items-center gap-2"><span className="h-4 w-4 rounded ring-2 ring-ink-900" /> Aujourd’hui</span>
      </div>
    </SectionCard>
  );
}

/** The calendar of one channel, loading its own bookings (used on the Calendrier page). */
export function ChannelCalendarFor({ k }: { k: ChannelPanelKey }) {
  const cfg = CHANNEL_PANELS[k];
  const user = useSessionUser();
  const navigate = useNavigate();
  const today = todayInTz(user?.property.timezone);
  const list = useAsync(
    () => apiList<ReservationSummary[]>('/reservations', { query: { channel: cfg.code, sort: 'checkin_asc', pageSize: 100 } }),
    [cfg.code],
  );
  return (
    <ChannelCalendar
      name={cfg.name}
      tint={cfg.tint}
      pool={cfg.pool}
      today={today}
      bookings={list.data?.data ?? []}
      onOpen={(id) => navigate(`/reservations/${id}`)}
    />
  );
}

/** One month, every channel together (the default view of the Calendrier page). */
export function AllChannelsCalendar() {
  const user = useSessionUser();
  const navigate = useNavigate();
  const today = todayInTz(user?.property.timezone);
  const list = useAsync(() => apiList<ReservationSummary[]>('/reservations', { query: { sort: 'checkin_asc', pageSize: 100 } }), []);
  return (
    <ChannelCalendar all name="tous les canaux" tint="#E2F0CC" pool="__none__" today={today} bookings={list.data?.data ?? []} onOpen={(id) => navigate(`/reservations/${id}`)} />
  );
}
