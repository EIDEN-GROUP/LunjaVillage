import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BedDouble, CircleAlert, Plus, Sparkles, Wallet } from 'lucide-react';
import type { OverviewData, ReservationCalendar, ReservationSummary } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api } from '../lib/api';
import { formatDateLong, formatMoney, localized, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Avatar, ErrorState, ReservationStatusBadge, Skeleton } from '../components/ui';
import leaves from '../assets/leaves-blue.jpg';

/* Accueil "Aujourd'hui": one big card for the day, a few numbers, rooms tonight, who arrives. */

const TILTS = ['-rotate-3', 'rotate-2', '-rotate-1', 'rotate-3', '-rotate-2'];

function addDaysStr(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function StatCard({ icon: Icon, label, value, foot, tone = 'neutral' }: { icon: typeof Wallet; label: string; value: string; foot: string; tone?: 'neutral' | 'alert' }) {
  return (
    <div className="flex flex-col rounded-[24px] bg-white p-5">
      <div className="flex items-center gap-2.5 text-[15px] text-ink-600">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink-100 text-ink-900">
          <Icon size={17} strokeWidth={1.8} aria-hidden />
        </span>
        {label}
      </div>
      <div className="mt-4 text-[clamp(1.6rem,2.2vw,2.1rem)] leading-none font-semibold tracking-tight text-ink-900 tabular-nums">{value}</div>
      <div className={tone === 'alert' ? 'mt-3 text-[14px] font-medium text-danger-700' : 'mt-3 text-[14px] text-ink-500'}>{foot}</div>
    </div>
  );
}

function GuestRow({ r, kind }: { r: ReservationSummary; kind: 'arrivée' | 'départ' }) {
  const navigate = useNavigate();
  const name = `${r.guest.firstName} ${r.guest.lastName}`.trim();
  return (
    <button
      type="button"
      onClick={() => navigate(`/reservations/${r.id}`)}
      className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-canvas"
    >
      <Avatar name={name} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold text-ink-900">{name}</span>
        <span className="block truncate text-[14px] text-ink-600">{localized(r.unitType.name)} · {plural(r.nights, 'nuit', 'nuits')}</span>
        <span className="block truncate text-[13px] text-ink-400">{kind === 'arrivée' ? 'Arrivée' : 'Départ'} · {r.unit ? `Logement ${r.unit.code}` : 'Logement non attribué'}</span>
      </span>
      <ReservationStatusBadge status={r.status} />
    </button>
  );
}

export default function OverviewPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const today = todayInTz(user.property.timezone);
  const from = addDaysStr(today, -29);

  const { data, error, loading, reload } = useAsync(() => api<OverviewData>('/overview', { query: { from, to: today } }), [from, today]);
  const cal = useAsync(() => api<ReservationCalendar>('/reservations/calendar', { query: { from: today, to: today } }), [today]);

  const firstName = user.fullName.split(/\s+/)[0] ?? '';
  const k = data?.kpis;
  const rooms = (cal.data?.rows ?? []).map((row) => {
    const sold = row.days[0]?.sold ?? 0;
    return { id: row.unitTypeId, name: localized(row.name), total: row.totalUnits, sold, free: Math.max(0, row.totalUnits - sold) };
  });
  const series = (data?.revenueSeries ?? []).slice(-17);
  const maxRev = Math.max(1, ...series.map((d) => d.revenueMinor));
  const currency = user.property.currency;

  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[clamp(2.6rem,5vw,3.6rem)] text-ink-900">Bonjour{firstName ? `, ${firstName}` : ''}</h1>
          <p className="mt-1 text-[16px] text-ink-600">
            {formatDateLong(today)}
            {k ? ` · ${plural(k.arrivalsToday, 'arrivée', 'arrivées')}, ${plural(k.departuresToday, 'départ', 'départs')}` : ''}
          </p>
        </div>
        {can('reservations:write') ? (
          <Link
            to="/reservations?new=1"
            className="inline-flex h-12 items-center gap-2 rounded-full bg-ink-900 px-6 text-[16px] font-medium text-white transition-colors hover:bg-ink-800"
          >
            <Plus size={18} aria-hidden /> Nouvelle réservation
          </Link>
        ) : null}
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        <section
          className="relative min-h-[300px] overflow-hidden rounded-[28px] bg-[#C4D9E7] bg-cover bg-center p-7 xl:col-span-5"
          style={{ backgroundImage: `url(${leaves})` }}
          aria-label="Aujourd'hui au village"
        >
          <div className="relative">
            <div className="flex items-center gap-2 text-[16px] font-medium text-ink-900">
              Aujourd'hui à Lunja
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[14px] text-ink-700">En direct</span>
            </div>
            {k ? (
              <>
                <p className="mt-3 text-[clamp(2.8rem,4.6vw,4.2rem)] leading-[1.04] font-semibold tracking-tight text-ink-900">
                  {plural(k.inHouseToday, 'client', 'clients')}
                  <br />
                  au <span className="rounded-full bg-white px-4 text-ink-700">village</span>
                </p>
                <p className="mt-3 text-[16px] text-ink-800">
                  {plural(k.arrivalsToday, 'arrivée', 'arrivées')} · {plural(k.departuresToday, 'départ', 'départs')} · {k.housekeepingPending} à nettoyer
                </p>
              </>
            ) : (
              <Skeleton className="mt-4 h-28 w-2/3" />
            )}
          </div>
          <div className="relative mt-6 flex flex-wrap gap-2.5" aria-hidden>
            {rooms.map((r, i) => (
              <span key={r.id} className={`rounded-full bg-white/90 px-4 py-1.5 text-[15px] text-ink-800 shadow-sm ${TILTS[i % 5]}`}>
                {r.name.replace(', Vue', ' vue')}
              </span>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-2 gap-5 xl:col-span-4">
          <StatCard icon={BedDouble} label="Occupation" value={k ? `${k.occupancyPercent} %` : '…'} foot={k ? `${k.unitsSold} sur ${k.unitsAvailable} ce soir` : ''} />
          <StatCard icon={Wallet} label="Encaissé" value={k ? formatMoney(k.collectedMinor, currency, { decimals: 'never' }) : '…'} foot="30 derniers jours" />
          <StatCard
            icon={CircleAlert}
            label="Non payées"
            value={k ? String(k.unpaidCount) : '…'}
            foot={k ? `${formatMoney(k.outstandingMinor, currency, { decimals: 'never' })} à encaisser` : ''}
            tone={k && k.unpaidCount > 0 ? 'alert' : 'neutral'}
          />
          <StatCard icon={Sparkles} label="Ménage" value={k ? String(k.housekeepingPending) : '…'} foot={k ? `${plural(k.maintenanceOpen, 'réparation ouverte', 'réparations ouvertes')}` : ''} />
        </div>

        <section className="flex flex-col rounded-[28px] bg-ink-100 p-6 xl:col-span-3" aria-label="Chiffre d'affaires">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[16px] font-medium text-ink-900">Chiffre d'affaires</span>
            <span className="rounded-full bg-white px-3 py-1 text-[14px] text-ink-700">30 jours</span>
          </div>
          <div className="mt-4 text-[clamp(2rem,3vw,2.6rem)] leading-none font-semibold tracking-tight text-ink-900 tabular-nums">
            {k ? formatMoney(k.roomRevenueMinor, currency, { decimals: 'never' }) : '…'}
          </div>
          <p className="mt-2 text-[14px] text-ink-600">Séjours arrivés ces 30 jours</p>
          <div className="mt-auto flex h-36 items-end gap-1 pt-6" aria-hidden>
            {series.map((d, i) => {
              const last = i === series.length - 1;
              return (
                <div key={d.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className={last ? 'w-full max-w-[10px] rounded-full bg-ink-900' : 'w-full max-w-[10px] rounded-full bg-[#8CAEC4]'} style={{ height: `${Math.max(10, (d.revenueMinor / maxRev) * 96)}px` }} />
                  {i % 2 === series.length % 2 || last ? (
                    <span className={last ? 'text-[13px] font-semibold text-ink-900' : 'text-[13px] text-ink-500'}>{Number(d.date.slice(8))}</span>
                  ) : (
                    <span className="text-[13px]">&nbsp;</span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-12">
        <section className="rounded-[28px] bg-white p-6 xl:col-span-8" aria-label="Logements ce soir">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-[24px] font-semibold tracking-tight text-ink-900">Logements ce soir</h2>
              <p className="text-[15px] text-ink-500">Ce qui reste libre, par catégorie. Un logement ne peut jamais être réservé deux fois.</p>
            </div>
            <Link to="/reservations/calendar" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-ink-900 px-5 text-[15px] font-medium text-ink-900 hover:bg-canvas">
              Calendrier <ArrowRight size={16} aria-hidden />
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
            {cal.loading && !cal.data
              ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-72 rounded-[22px]" />)
              : rooms.map((r, i) => {
                  const pct = r.total ? r.sold / r.total : 0;
                  const full = r.free === 0;
                  return (
                    <div key={r.id}>
                      <div className="text-[13px] text-ink-400">0{i + 1}</div>
                      <div className="mt-1 min-h-[48px] text-[15px] leading-snug font-medium text-ink-900">{r.name}</div>
                      <div className="relative mt-3 h-60 overflow-hidden rounded-[20px] bg-canvas">
                        <div
                          className={full ? 'absolute inset-x-1 bottom-1 rounded-[16px] bg-danger-100' : 'absolute inset-x-1 bottom-1 rounded-[16px] bg-[#8CAEC4]'}
                          style={{ height: `calc(${Math.max(14, pct * 100)}% - 8px)` }}
                        />
                        <div className="absolute inset-x-0 top-3 px-3">
                          <div className="text-[30px] leading-none font-semibold text-ink-900 tabular-nums">{r.free}</div>
                          <div className="text-[14px] text-ink-600">{full ? 'Complet' : r.free === 1 ? 'libre' : 'libres'}</div>
                        </div>
                        <div className="absolute inset-x-0 bottom-3 px-3 text-[13px] font-medium text-ink-900">{r.sold} / {r.total} pris</div>
                      </div>
                    </div>
                  );
                })}
          </div>

          {k && k.unpaidCount > 0 ? (
            <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[20px] bg-warn-100 px-5 py-4">
              <CircleAlert size={22} className="text-warn-700" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-semibold text-ink-900">{plural(k.unpaidCount, 'réservation non payée', 'réservations non payées')}</div>
                <div className="text-[14px] text-ink-700">{formatMoney(k.outstandingMinor, currency, { decimals: 'never' })} restent à encaisser.</div>
              </div>
              <Link to="/reservations" className="inline-flex h-11 items-center rounded-full bg-ink-900 px-5 text-[15px] font-medium text-white hover:bg-ink-800">
                Voir les réservations
              </Link>
            </div>
          ) : null}
        </section>

        <section className="flex flex-col rounded-[28px] bg-white p-6 xl:col-span-4" aria-label="Arrivées et départs du jour">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[24px] font-semibold tracking-tight text-ink-900">À venir</h2>
            <Link to="/frontdesk" className="inline-flex items-center gap-1 text-[15px] font-medium text-ink-700 hover:text-ink-900">
              Arrivées et départs <ArrowRight size={15} aria-hidden />
            </Link>
          </div>
          <div className="mt-3 flex-1 space-y-1">
            {loading && !data ? (
              <Skeleton className="h-40 w-full" />
            ) : (data?.arrivalsList.length ?? 0) + (data?.departuresList.length ?? 0) === 0 ? (
              <p className="rounded-2xl bg-canvas px-4 py-6 text-center text-[15px] text-ink-600">Aucune arrivée ni départ aujourd'hui.</p>
            ) : (
              <>
                {data!.arrivalsList.map((r) => <GuestRow key={r.id} r={r} kind="arrivée" />)}
                {data!.departuresList.map((r) => <GuestRow key={r.id} r={r} kind="départ" />)}
              </>
            )}
          </div>
          {k ? (
            <div className="mt-4 flex items-center gap-3 rounded-[20px] bg-canvas px-4 py-3.5">
              <BedDouble size={20} className="text-ink-700" aria-hidden />
              <div className="flex-1">
                <div className="text-[15px] font-semibold text-ink-900">{k.unitsSold} sur {k.unitsAvailable} logements occupés</div>
                <div className="text-[14px] text-ink-500">{plural(k.unitsAvailable - k.unitsSold, 'libre', 'libres')} ce soir</div>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
