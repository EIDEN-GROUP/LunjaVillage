import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BedDouble, CalendarCheck, ChevronRight, CircleAlert, TriangleAlert, Wallet } from 'lucide-react';
import type { OverviewData, ReservationCalendar, ReservationSummary } from '@lunja/contracts';
import { useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { cn } from '../lib/cn';
import { Avatar, ErrorState, Skeleton } from '../components/ui';
import { RESERVATION_STATUS_LABELS } from '../lib/labels-fr';

/* Accueil, after the reference: day card, four numbers, revenue, a board of columns, the list of who comes next. */

const TAGS = [
  { tilt: '-rotate-3', pos: 'left-7 bottom-8', bg: 'bg-white' },
  { tilt: 'rotate-3', pos: 'left-[42%] bottom-[5.5rem]', bg: 'bg-[#E2F0CC]' },
  { tilt: '-rotate-3', pos: 'left-[38%] bottom-5', bg: 'bg-white' },
  { tilt: 'rotate-3', pos: 'right-[16%] bottom-12', bg: 'bg-[#EEE9FD]' },
  { tilt: '-rotate-6', pos: 'right-4 bottom-[6.5rem]', bg: 'bg-[#E2F0CC]' },
];

function addDaysStr(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const shortName = (name: string) => {
  const [a, ...rest] = name.replace(',', '').split(' ');
  return [a, ...rest.map((w) => w.toLowerCase())].join(' ');
};

function Chip({ children, tone = 'blue' }: { children: React.ReactNode; tone?: 'blue' | 'sand' | 'red' }) {
  const t = tone === 'sand' ? 'bg-[#FCF1D2] text-[#8A6200]' : tone === 'red' ? 'bg-danger-100 text-danger-700' : 'bg-[#EEE9FD] text-ink-800';
  return <span className={cn('rounded-lg px-2 py-0.5 text-[14px] font-medium tabular-nums', t)}>{children}</span>;
}

function Stat({ icon: Icon, label, value, chip, note }: { icon: typeof Wallet; label: string; value: string; chip: React.ReactNode; note: string }) {
  return (
    <div className="flex flex-col rounded-[26px] bg-white p-5">
      <div className="flex items-center gap-3 text-[16px] text-ink-700">
        <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-900">
          <Icon size={19} strokeWidth={1.6} aria-hidden />
        </span>
        {label}
      </div>
      <div className="mt-5 text-[clamp(1.9rem,2.6vw,2.6rem)] leading-none tracking-tight text-ink-900 tabular-nums">{value}</div>
      <div className="mt-4 flex flex-wrap items-center gap-2 text-[14px] text-ink-500">
        {chip}
        <span>{note}</span>
      </div>
    </div>
  );
}

const STATUS_PILL: Record<string, string> = {
  pending: 'bg-[#FCF1D2] text-[#8A6200]',
  confirmed: 'bg-white text-ink-800 ring-1 ring-ink-200',
  checked_in: 'bg-[#C9BBF7] text-ink-900',
};

export default function OverviewPage() {
  const user = useSessionUser();
  const navigate = useNavigate();
  const today = todayInTz(user.property.timezone);
  const currency = user.property.currency;
  const [when, setWhen] = useState<0 | 1 | 7>(0);
  const night = addDaysStr(today, when);
  const from = addDaysStr(today, -29);

  const { data, error, reload } = useAsync(() => api<OverviewData>('/overview', { query: { from, to: today } }), [from, today]);
  const cal = useAsync(() => api<ReservationCalendar>('/reservations/calendar', { query: { from: night, to: night } }), [night]);
  const next = useAsync(
    () => apiList<ReservationSummary[]>('/reservations', { query: { status: 'pending,confirmed', from: today, to: addDaysStr(today, 120), dateType: 'stay', sort: 'checkin_asc', page: 1, pageSize: 6 } }),
    [today],
  );

  const k = data?.kpis;
  const rooms = (cal.data?.rows ?? []).map((row) => {
    const sold = row.days[0]?.sold ?? 0;
    return { id: row.unitTypeId, name: localized(row.name), total: row.totalUnits, sold, free: Math.max(0, row.totalUnits - sold) };
  });
  const series = (data?.revenueSeries ?? []).slice(-17);
  const maxRev = Math.max(1, ...series.map((d) => d.revenueMinor));
  const money = (m: number) => formatMoney(m, currency, { decimals: 'never' });

  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      {/* Row 1 */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.6fr_1.3fr_1fr] [&>*]:min-w-0">
        <section className="relative min-h-[340px] overflow-hidden rounded-[30px] bg-[#C9BBF7] p-7 md:pb-36" aria-label="Aujourd'hui à Lunja">
          <div className="flex items-center gap-2.5 text-[17px] text-ink-900">
            Aujourd'hui à Lunja
            <span className="rounded-full bg-white px-3 py-0.5 text-[15px] text-[#6A4EE6]">En direct</span>
          </div>
          {k ? (
            <>
              <p className="mt-3 text-[clamp(3rem,5vw,4.6rem)] leading-[1.02] tracking-tight text-ink-950">
                {plural(k.confirmedFuture, 'réservation', 'réservations')}
                <br />
                <span className="rounded-full bg-white px-5 text-[#6A4EE6]">à venir</span>
              </p>
              <p className="mt-3 text-[17px] text-ink-800">
                {plural(k.arrivalsToday, 'arrivée', 'arrivées')} · {k.inHouseToday} sur place · {plural(k.departuresToday, 'départ', 'départs')}
              </p>
            </>
          ) : (
            <Skeleton className="mt-4 h-32 w-2/3" />
          )}
          <div className="pointer-events-none absolute inset-x-6 bottom-6 hidden flex-wrap justify-end gap-x-2 gap-y-3 md:flex" aria-hidden>
            {rooms.slice(0, 3).map((r, i) => {
              const t = TAGS[i % TAGS.length]!;
              return (
                <span key={r.id} className={cn('rounded-full px-5 py-2 text-[17px] text-ink-900 shadow-[0_2px_8px_rgba(40,20,90,0.08)]', t.tilt, t.bg)}>
                  {shortName(r.name).replace(' vue', '')}
                </span>
              );
            })}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3 sm:gap-5 [&>*]:min-w-0">
          <Stat icon={Wallet} label="Encaissé" value={k ? money(k.collectedMinor) : '…'} chip={<Chip>30 j</Chip>} note="paiements reçus" />
          <Stat icon={BedDouble} label="Occupation" value={k ? `${k.occupancyPercent} %` : '…'} chip={<Chip>{k ? `${k.unitsSold}/${k.unitsAvailable}` : '…'}</Chip>} note="ce soir" />
          <Stat
            icon={CircleAlert}
            label="Non payées"
            value={k ? String(k.unpaidCount) : '…'}
            chip={<Chip tone={k && k.unpaidCount > 0 ? 'sand' : 'blue'}>À encaisser</Chip>}
            note={k ? money(k.outstandingMinor) : ''}
          />
          <Stat icon={CalendarCheck} label="Arrivées" value={k ? String(k.arrivalsToday) : '…'} chip={<Chip>Aujourd’hui</Chip>} note={k ? plural(k.departuresToday, 'départ', 'départs') : ''} />
        </div>

        <section className="flex flex-col rounded-[30px] bg-[#E2F0CC] p-6" aria-label="Chiffre d'affaires">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[17px] text-ink-900">Chiffre d'affaires</span>
            <span className="rounded-full bg-white px-4 py-1.5 text-[15px] text-ink-900">30 jours</span>
          </div>
          <div className="mt-4 text-[clamp(2.2rem,3.4vw,3.2rem)] leading-none tracking-tight text-ink-950 tabular-nums">{k ? money(k.roomRevenueMinor) : '…'}</div>
          <div className="mt-3 flex items-center gap-2 text-[15px] text-ink-700">
            <Chip>{k ? plural(k.confirmedFuture, 'séjour', 'séjours') : '…'}</Chip> confirmés à venir
          </div>
          <div className="mt-auto flex h-40 items-end gap-1 pt-6" aria-hidden>
            {series.map((d, i) => {
              const last = i === series.length - 1;
              return (
                <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <div className={cn('w-full max-w-[11px] rounded-full', last ? 'bg-[#7357F0]' : i % 2 ? 'bg-[#B3A0F4]' : 'bg-[#D8CEFA]')} style={{ height: `${Math.max(14, (d.revenueMinor / maxRev) * 100)}px` }} />
                  <span className={cn('text-[13px] tabular-nums', last ? 'font-medium text-ink-900' : 'text-ink-500', !last && i % 2 !== (series.length - 1) % 2 && 'invisible')}>{Number(d.date.slice(8))}</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 2 */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.75fr_1.25fr] [&>*]:min-w-0">
        <section className="rounded-[30px] bg-white p-7" aria-label="Logements libres">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-[clamp(1.6rem,2vw,2rem)] tracking-tight text-ink-900">Logements libres</h2>
              <p className="mt-1 text-[16px] text-ink-500">
                {when === 0 ? 'Ce soir' : `Nuit du ${formatDate(night)}`} · un logement ne peut jamais être réservé deux fois
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex rounded-full bg-canvas p-1" role="group" aria-label="Quelle nuit">
                {([0, 1, 7] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={when === d}
                    onClick={() => setWhen(d)}
                    className={cn('rounded-full px-5 py-2 text-[16px] transition-colors', when === d ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-900')}
                  >
                    {d === 0 ? 'Ce soir' : d === 1 ? 'Demain' : 'Dans 7 j'}
                  </button>
                ))}
              </div>
              <Link to="/reservations/calendar" className="inline-flex h-12 items-center gap-1.5 rounded-full border border-ink-900 px-5 text-[16px] text-ink-900 hover:bg-canvas">
                Calendrier <ChevronRight size={18} aria-hidden />
              </Link>
            </div>
          </div>

          <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {cal.loading && !cal.data
              ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-80 rounded-[22px]" />)
              : rooms.map((r, i) => {
                  const share = r.total ? r.free / r.total : 0;
                  const tone = r.free === 0 ? 'bg-danger-100' : share < 0.15 ? 'bg-[#F4CF6B]' : i % 2 ? 'bg-[#B3A0F4]' : 'bg-[#C9BBF7]';
                  return (
                    <div key={r.id}>
                      <div className="text-[14px] text-ink-400">0{i + 1}</div>
                      <div className="mt-1 min-h-[52px] text-[17px] leading-snug text-ink-900">{shortName(r.name)}</div>
                      <div className="relative mt-3 h-64 rounded-[20px] bg-canvas p-1.5">
                        <div className={cn('absolute inset-x-1.5 bottom-1.5 rounded-[16px] transition-[height] duration-500', tone)} style={{ height: `calc(${Math.max(18, share * 100)}% - 12px)` }}>
                          <div className="px-3 pt-3 text-[clamp(1.8rem,2.4vw,2.4rem)] leading-none text-ink-950 tabular-nums">{r.free}</div>
                          <div className="px-3 pt-1 text-[14px] text-ink-800">{r.free === 0 ? 'Complet' : r.free === 1 ? 'libre' : 'libres'}</div>
                        </div>
                      </div>
                      <div className="mt-3 text-[15px] text-ink-500">{r.sold} pris sur {r.total}</div>
                    </div>
                  );
                })}
          </div>

          {k && k.unpaidCount > 0 ? (
            <div className="mt-6 flex flex-wrap items-center gap-4 rounded-[22px] bg-[#FCF1D2] px-5 py-4">
              <TriangleAlert size={24} strokeWidth={1.7} className="text-[#A27400]" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-[17px] text-ink-900">{plural(k.unpaidCount, 'réservation n’est pas payée', 'réservations ne sont pas payées')}</div>
                <div className="text-[15px] text-ink-700">{money(k.outstandingMinor)} restent à encaisser.</div>
              </div>
              <Link to="/reservations" className="inline-flex h-12 items-center gap-2 rounded-full bg-ink-900 px-6 text-[16px] text-white hover:bg-ink-800">
                Voir les réservations <ArrowRight size={17} aria-hidden />
              </Link>
            </div>
          ) : null}
        </section>

        <section className="flex flex-col rounded-[30px] bg-white p-6" aria-label="À venir">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-[clamp(1.6rem,2vw,2rem)] tracking-tight text-ink-900">À venir</h2>
            <Link to="/reservations" className="inline-flex items-center gap-1 text-[16px] text-[#6A4EE6] hover:underline">
              Réservations <ChevronRight size={17} aria-hidden />
            </Link>
          </div>
          <div className="mt-4 flex-1 space-y-1">
            {next.loading && !next.data ? (
              <Skeleton className="h-48 w-full" />
            ) : (next.data?.data.length ?? 0) === 0 ? (
              <p className="rounded-2xl bg-canvas px-4 py-8 text-center text-[16px] text-ink-600">Aucune arrivée prévue.</p>
            ) : (
              next.data!.data.map((r, i) => {
                const name = `${r.guest.firstName} ${r.guest.lastName}`.trim();
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => navigate(`/reservations/${r.id}`)}
                    className={cn('flex w-full items-center gap-3.5 rounded-[18px] px-3 py-3.5 text-left transition-colors', i === 0 ? 'bg-[#EEE9FD]' : 'hover:bg-canvas')}
                  >
                    <span className="w-[4.6rem] shrink-0">
                      <span className="block whitespace-nowrap text-[17px] text-ink-900">{r.checkIn === today ? 'Auj.' : new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${r.checkIn}T00:00:00Z`))}</span>
                      <span className="block text-[14px] text-ink-500">{plural(r.nights, 'nuit', 'nuits')}</span>
                    </span>
                    <Avatar name={name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] text-ink-900">{name}</span>
                      <span className="block truncate text-[15px] text-ink-700">{shortName(localized(r.unitType.name))}</span>
                      <span className="block truncate text-[14px] text-ink-500">{r.unit ? `Logement ${r.unit.code}` : 'À attribuer'} · {r.adults + r.children} pers.</span>
                    </span>
                    <span className={cn('shrink-0 rounded-lg px-2.5 py-1 text-[14px]', STATUS_PILL[r.status] ?? 'bg-canvas text-ink-700')}>{RESERVATION_STATUS_LABELS[r.status]}</span>
                  </button>
                );
              })
            )}
          </div>
          {k ? (
            <div className="mt-4 flex items-center gap-3 rounded-[20px] bg-canvas px-4 py-4">
              <BedDouble size={22} strokeWidth={1.6} className="text-ink-800" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-[16px] text-ink-900">{k.unitsSold} sur {k.unitsAvailable} logements pris</div>
                <div className="text-[14px] text-ink-500">{plural(k.unitsAvailable - k.unitsSold, 'libre', 'libres')} ce soir</div>
              </div>
              <div className="flex items-end gap-1" aria-hidden>
                {rooms.map((r) => (
                  <span key={r.id} className="relative h-7 w-2.5 overflow-hidden rounded-full bg-[#C9BBF7]">
                    <span className="absolute inset-x-0 bottom-0 rounded-full bg-[#7357F0]" style={{ height: `${r.total ? (r.sold / r.total) * 100 : 0}%` }} />
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
