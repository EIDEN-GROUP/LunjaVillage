import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BedDouble,
  CalendarPlus,
  CircleAlert,
  CircleDollarSign,
  ConciergeBell,
  Info,
  LogIn,
  LogOut,
  Percent,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { OverviewData, ReservationSummary } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api } from '../lib/api';
import { formatDate, formatDateLong, formatMoney, formatMoneyCompact, localized, todayInTz } from '../lib/format';
import { useAsync, usePeriod } from '../lib/hooks';
import { AreaChart, HBarList } from '../components/charts';
import {
  Badge,
  Card,
  ErrorState,
  HousekeepingStatusBadge,
  KpiCard,
  PageHeader,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  SegmentedControl,
  Skeleton,
  SummaryTile,
  TableSkeleton,
  Button,
} from '../components/ui';

const SEVERITY_STYLES: Record<string, { box: string; icon: typeof Info; iconColor: string }> = {
  critical: { box: 'border-danger-600/25 bg-danger-100/50', icon: CircleAlert, iconColor: 'text-danger-700' },
  warning: { box: 'border-warn-600/25 bg-warn-100/60', icon: AlertTriangle, iconColor: 'text-warn-700' },
  info: { box: 'border-info-700/15 bg-info-100/50', icon: Info, iconColor: 'text-info-700' },
};

function CompactReservationTable({
  rows,
  empty,
  tz,
  showCheckOut = false,
}: {
  rows: ReservationSummary[];
  empty: string;
  tz: string;
  showCheckOut?: boolean;
}) {
  const navigate = useNavigate();
  if (rows.length === 0) return <p className="px-4 py-8 text-center text-[15px] text-ink-500">{empty}</p>;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[520px] border-collapse">
        <thead>
          <tr>
            <th className="th">Client</th>
            <th className="th">Type de logement</th>
            <th className="th">{showCheckOut ? 'Départ' : 'Nuits'}</th>
            <th className="th">Statut</th>
            <th className="th text-right">Reste à payer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="cursor-pointer transition-colors hover:bg-primary-50/40" onClick={() => navigate(`/reservations/${r.id}`)}>
              <td className="td">
                <div className="font-bold text-ink-900">{r.guest.firstName} {r.guest.lastName}</div>
                <div className="font-mono text-[13px] text-ink-500">{r.reference}</div>
              </td>
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="text-[13px] text-ink-500">{r.unit ? `Unit ${r.unit.code}` : 'Non attribué'}{r.rooms > 1 ? ` · ${r.rooms} rooms` : ''}</div>
              </td>
              <td className="td tabular-nums">
                {showCheckOut ? formatDate(r.checkOut) : `${r.nights} ${r.nights === 1 ? 'nuit' : 'nuits'}`}
                <div className="text-[13px] text-ink-500">{showCheckOut ? `${r.adults}A ${r.children}C` : `${r.adults} adults`}</div>
              </td>
              <td className="td"><ReservationStatusBadge status={r.status} /></td>
              <td className="td text-right">
                <span className={`font-bold tabular-nums ${r.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-500'}`}>{formatMoney(r.balanceMinor, r.currency)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** First-run guide shown on a property with no activity yet: each step links to the screen that does the job. */
function GettingStarted() {
  const { can } = useAuth();
  const steps = [
    {
      title: 'Les logements sont configurés',
      body: 'Les logements sont prêts à la vente. Modifiez-les dans Logements.',
      to: '/inventory',
      cta: 'Voir les logements',
      done: true,
      show: can('inventory:read'),
    },
    {
      title: 'Vérifier les tarifs et conditions',
      body: 'Vérifiez les tarifs, les saisons, les horaires d\'arrivée, la TVA, la taxe de séjour et les conditions d\'annulation.',
      to: '/rates',
      cta: 'Voir les tarifs',
      show: can('rates:read'),
    },
    {
      title: 'Ajouter l\'équipe',
      body: 'Créez les comptes de l\'équipe et donnez à chacun son rôle : réception, ménage, maintenance, finances ou réservations.',
      to: '/settings?tab=users',
      cta: 'Gérer l\'équipe',
      show: can('users:manage'),
    },
    {
      title: 'Connecter les plateformes',
      body: 'Reliez les logements à Booking.com, configurez les exports iCal ou importez un rapport Booking.com.',
      to: '/distribution',
      cta: 'Voir les plateformes',
      show: can('channels:read'),
    },
    {
      title: 'Prendre une première réservation',
      body: 'Créez une réservation à la réception, ou partagez le site pour que les clients réservent eux-mêmes.',
      to: '/reservations?new=1',
      cta: 'Nouvelle réservation',
      show: can('reservations:write'),
    },
  ].filter((s) => s.show);
  if (steps.length === 0) return null;
  return (
    <SectionCard
      title="Pour commencer"
      subtitle="Tout est prêt. Ces étapes préparent la réception avant la première réservation."
    >
      <ol className="grid gap-2.5 lg:grid-cols-2">
        {steps.map((step, i) => (
          <li key={step.title} className="flex items-start gap-3 rounded-xl border border-ink-200/70 bg-canvas/40 px-3.5 py-3">
            <span
              className={
                step.done
                  ? 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success-100 text-[13px] font-bold text-success-700'
                  : 'flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink-900 text-[13px] font-bold text-white'
              }
              aria-hidden
            >
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[15px] font-bold text-ink-900">{step.title}</span>
                {step.done ? <Badge tone="success">Prêt</Badge> : null}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{step.body}</p>
              <Link to={step.to} className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-primary-700 hover:underline">
                {step.cta}
                <ArrowRight size={12} aria-hidden />
              </Link>
            </div>
          </li>
        ))}
      </ol>
    </SectionCard>
  );
}

export default function OverviewPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [period, setPeriod, setDays] = usePeriod(today, 30);
  const activePreset = period.to === today && (period.from === addDaysStr(today, -6) ? 7 : period.from === addDaysStr(today, -29) ? 30 : period.from === addDaysStr(today, -89) ? 90 : 0);

  const { data, error, loading, reload } = useAsync(
    () => api<OverviewData>('/overview', { query: { from: period.from, to: period.to } }),
    [period.from, period.to],
  );
  const fresh =
    !!data &&
    data.kpis.unitsSold === 0 &&
    data.kpis.confirmedFuture === 0 &&
    data.kpis.roomRevenueMinor === 0 &&
    data.kpis.collectedMinor === 0 &&
    data.kpis.cancelledPeriod === 0 &&
    data.kpis.noShowPeriod === 0 &&
    data.arrivalsList.length === 0 &&
    data.departuresList.length === 0 &&
    data.outstandingList.length === 0 &&
    data.channelMix.length === 0;

  return (
    <div>
      <PageHeader
        title="Aujourd'hui"
        subtitle={data ? `${formatDateLong(data.date)} · ${data.propertyName}` : 'La journée d\'un coup d\'œil, et les résultats de la période.'}
        actions={
          <>
            {can('reservations:write') ? (
              <Link to="/reservations?new=1"><Button variant="primary" icon={CalendarPlus}>Nouvelle réservation</Button></Link>
            ) : null}
            {can('frontdesk:read') ? (
              <Link to="/frontdesk"><Button icon={ConciergeBell}>Arrivées et départs</Button></Link>
            ) : null}
            {can('reports:read') ? (
              <Link to="/reports"><Button icon={TrendingUp}>Rapports</Button></Link>
            ) : null}
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-200/70 bg-white px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-500">Période</span>
          <SegmentedControl
            options={[
              { id: '7', label: '7 jours' },
              { id: '30', label: '30 jours' },
              { id: '90', label: '90 jours' },
            ]}
            value={activePreset ? String(activePreset) : ''}
            onChange={(id) => setDays(Number(id))}
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs text-ink-500">
          <input
            type="date"
            className="input h-8 w-[140px] text-xs"
            value={period.from}
            max={period.to}
            onChange={(e) => e.target.value && setPeriod({ from: e.target.value, to: period.to < e.target.value ? e.target.value : period.to })}
            aria-label="Début"
          />
          <span>au</span>
          <input
            type="date"
            className="input h-8 w-[140px] text-xs"
            value={period.to}
            min={period.from}
            max={today}
            onChange={(e) => e.target.value && setPeriod({ from: period.from, to: e.target.value })}
            aria-label="Fin"
          />
        </div>
      </div>

      {error && !data ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : (
        <div className="space-y-5">
          {fresh ? <GettingStarted /> : null}
          {/* Row 1 — KPIs */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard
              label="Occupation aujourd'hui"
              value={data ? `${data.kpis.occupancyPercent}%` : ''}
              sub={data ? `${data.kpis.unitsSold} sur ${data.kpis.unitsAvailable} logements occupés` : undefined}
              icon={Percent}
              tone="primary"
              loading={!data && loading}
              hint="Logements occupés ce soir ÷ logements disponibles"
            />
            <KpiCard label="Prix moyen par nuit" value={data ? formatMoney(data.kpis.adrMinor, user.property.currency) : ''} sub="Sur la période" icon={BedDouble} loading={!data && loading} hint="Chiffre d'affaires ÷ nuits vendues sur la période" />
            <KpiCard label="Revenu par logement" value={data ? formatMoney(data.kpis.revparMinor, user.property.currency) : ''} sub="Par logement disponible" icon={TrendingUp} loading={!data && loading} hint="Chiffre d'affaires ÷ (logements × jours)" />
            <KpiCard label="Chiffre d'affaires" value={data ? formatMoneyCompact(data.kpis.roomRevenueMinor, user.property.currency) : ''} sub="Arrivées de la période, remises déduites" icon={CircleDollarSign} loading={!data && loading} hint={data ? formatMoney(data.kpis.roomRevenueMinor, user.property.currency) : undefined} />
            <KpiCard label="Encaissé" value={data ? formatMoneyCompact(data.kpis.collectedMinor, user.property.currency) : ''} sub="Paiements reçus sur la période" icon={Wallet} tone="success" loading={!data && loading} hint={data ? formatMoney(data.kpis.collectedMinor, user.property.currency) : undefined} />
            <KpiCard
              label="À encaisser"
              value={data ? formatMoneyCompact(data.kpis.outstandingMinor, user.property.currency) : ''}
              sub={data ? `${data.kpis.unpaidCount} réservations avec un reste à payer` : undefined}
              hint={data ? formatMoney(data.kpis.outstandingMinor, user.property.currency) : undefined}
              icon={CircleAlert}
              tone={data && data.kpis.outstandingMinor > 0 ? 'danger' : 'default'}
              loading={!data && loading}
            />
          </div>

          {/* Row 2 — today counters */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <SummaryTile label="Arrivées aujourd'hui" value={data ? data.kpis.arrivalsToday : '—'} icon={LogIn} tone="primary" />
            <SummaryTile label="Départs aujourd'hui" value={data ? data.kpis.departuresToday : '—'} icon={LogOut} />
            <SummaryTile label="Clients sur place" value={data ? data.kpis.inHouseToday : '—'} icon={Users} tone="success" />
            <SummaryTile label="Ménage à faire" value={data ? data.kpis.housekeepingPending : '—'} icon={Sparkles} tone={data && data.kpis.housekeepingPending > 0 ? 'warn' : 'default'} />
            <SummaryTile label="Interventions ouvertes" value={data ? data.kpis.maintenanceOpen : '—'} icon={Wrench} tone={data && data.kpis.maintenanceOpen > 0 ? 'warn' : 'default'} />
            <SummaryTile label="Réservations non payées" value={data ? data.kpis.unpaidCount : '—'} icon={CircleAlert} tone={data && data.kpis.unpaidCount > 0 ? 'danger' : 'default'} />
          </div>

          {/* Charts */}
          <div className="grid gap-4 xl:grid-cols-3">
            <SectionCard
              className="xl:col-span-2"
              title="Chiffre d'affaires et occupation"
              subtitle={data ? `${formatDate(period.from)} – ${formatDate(period.to, { year: true })} · chiffre d'affaires par date d'arrivée` : undefined}
            >
              {data ? (
                <AreaChart
                  data={data.revenueSeries.map((p) => ({ label: p.date, value: p.revenueMinor, secondary: p.occupancyPercent }))}
                  formatValue={(v) => formatMoneyCompact(v, user.property.currency)}
                  seriesLabel="Chiffre d'affaires"
                  secondary
                  secondaryLabel="Occupation"
                  height={220}
                />
              ) : (
                <Skeleton className="h-[220px] w-full" />
              )}
            </SectionCard>
            <SectionCard title="Répartition par canal" subtitle="Réservations et chiffre d'affaires par canal">
              {data ? (
                data.channelMix.length === 0 ? (
                  <p className="py-10 text-center text-[15px] text-ink-500">Aucune arrivée sur cette période.</p>
                ) : (
                  <HBarList
                    items={data.channelMix.map((c) => ({
                      label: c.channelName,
                      value: c.revenueMinor,
                      display: formatMoney(c.revenueMinor, user.property.currency),
                      sub: `${c.bookings} ${c.bookings === 1 ? 'réservation' : 'réservations'}`,
                    }))}
                  />
                )
              ) : (
                <div className="space-y-4">
                  {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}
                </div>
              )}
            </SectionCard>
          </div>

          {/* Alerts + housekeeping */}
          <div className="grid gap-4 xl:grid-cols-3">
            <SectionCard className="xl:col-span-2" title="Alertes" subtitle="Calculé en direct">
              {!data ? (
                <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
              ) : data.alerts.length === 0 ? (
                <div className="flex items-center gap-2.5 rounded-lg bg-success-100/60 px-3 py-3 text-[15px] font-semibold text-success-700">
                  <Sparkles size={15} aria-hidden /> Rien à signaler pour le moment.
                </div>
              ) : (
                <ul className="space-y-2">
                  {data.alerts.map((a, i) => {
                    const s = SEVERITY_STYLES[a.severity] ?? SEVERITY_STYLES.info!;
                    const Icon = s.icon;
                    const inner = (
                      <>
                        <Icon size={16} className={`mt-0.5 shrink-0 ${s.iconColor}`} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-bold text-ink-900">{a.title}</span>
                          <span className="block text-xs text-ink-500">{a.body}</span>
                        </span>
                        {a.link ? <ArrowRight size={14} className="mt-0.5 shrink-0 text-ink-400" aria-hidden /> : null}
                      </>
                    );
                    return (
                      <li key={`${a.kind}-${i}`}>
                        {a.link ? (
                          <Link to={a.link} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors hover:brightness-[0.98] ${s.box}`}>{inner}</Link>
                        ) : (
                          <div className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${s.box}`}>{inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
            <SectionCard title="Ménage maintenant" subtitle="Logements par état de ménage" action={<Link to="/housekeeping" className="text-xs font-bold text-primary-700 hover:underline">Tableau</Link>}>
              {data ? (
                <div className="space-y-3">
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-ink-100">
                    {[
                      { key: 'inspected', color: '#1c7a55' },
                      { key: 'clean', color: '#148296' },
                      { key: 'inProgress', color: '#0f6b78' },
                      { key: 'dirty', color: '#d99a3d' },
                      { key: 'outOfService', color: '#b3bccd' },
                    ].map((s) => {
                      const total = Object.values(data.housekeeping).reduce((a, b) => a + b, 0) || 1;
                      const v = data.housekeeping[s.key as keyof typeof data.housekeeping];
                      return <div key={s.key} style={{ width: `${(v / total) * 100}%`, background: s.color }} title={`${s.key}: ${v}`} />;
                    })}
                  </div>
                  <ul className="space-y-2">
                    {[
                      { label: 'À nettoyer', value: data.housekeeping.dirty, status: 'dirty' as const },
                      { label: 'En cours', value: data.housekeeping.inProgress, status: 'in_progress' as const },
                      { label: 'Propre', value: data.housekeeping.clean, status: 'clean' as const },
                      { label: 'Contrôlé', value: data.housekeeping.inspected, status: 'inspected' as const },
                      { label: 'Hors service', value: data.housekeeping.outOfService, status: 'out_of_service' as const },
                    ].map((row) => (
                      <li key={row.label} className="flex items-center justify-between gap-2 text-[15px]">
                        <HousekeepingStatusBadge status={row.status} />
                        <span className="font-extrabold text-ink-900 tabular-nums">{row.value}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <Skeleton className="h-40 w-full" />
              )}
            </SectionCard>
          </div>

          {/* Arrivals & departures */}
          <div className="grid gap-4 xl:grid-cols-2">
            <SectionCard
              title={`Arrivées du jour${data ? ` (${data.arrivalsList.length})` : ''}`}
              subtitle={formatDate(today, { year: true })}
              noPadding
              action={<Link to="/frontdesk" className="text-xs font-bold text-primary-700 hover:underline">Arrivées et départs</Link>}
            >
              {data ? <CompactReservationTable rows={data.arrivalsList} empty="Aucune arrivée prévue aujourd'hui." tz={tz} /> : <TableSkeleton rows={4} cols={4} />}
            </SectionCard>
            <SectionCard
              title={`Départs du jour${data ? ` (${data.departuresList.length})` : ''}`}
              subtitle={formatDate(today, { year: true })}
              noPadding
              action={<Link to="/frontdesk" className="text-xs font-bold text-primary-700 hover:underline">Arrivées et départs</Link>}
            >
              {data ? <CompactReservationTable rows={data.departuresList} empty="Aucun départ prévu aujourd'hui." tz={tz} showCheckOut /> : <TableSkeleton rows={4} cols={4} />}
            </SectionCard>
          </div>

          {/* Outstanding balances */}
          <SectionCard
            title="Soldes à encaisser"
            subtitle="Réservations avec un reste à payer, arrivée la plus proche d'abord"
            noPadding
            action={can('finance:read') ? <Link to="/finance" className="text-xs font-bold text-primary-700 hover:underline">Voir les finances</Link> : undefined}
          >
            {!data ? (
              <TableSkeleton rows={4} cols={5} />
            ) : data.outstandingList.length === 0 ? (
              <p className="px-4 py-8 text-center text-[15px] text-ink-500">Aucun solde à encaisser.</p>
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[640px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Référence</th>
                      <th className="th">Client</th>
                      <th className="th">Séjour</th>
                      <th className="th">Statut</th>
                      <th className="th">Paiement</th>
                      <th className="th text-right">Total</th>
                      <th className="th text-right">Reste à payer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.outstandingList.map((r) => (
                      <tr key={r.id} className="cursor-pointer transition-colors hover:bg-primary-50/40" onClick={() => navigate(`/reservations/${r.id}`)}>
                        <td className="td font-mono text-xs font-semibold text-primary-700">{r.reference}</td>
                        <td className="td font-semibold text-ink-900">{r.guest.firstName} {r.guest.lastName}</td>
                        <td className="td whitespace-nowrap tabular-nums">{formatDate(r.checkIn)} → {formatDate(r.checkOut)}</td>
                        <td className="td"><ReservationStatusBadge status={r.status} /></td>
                        <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
                        <td className="td text-right tabular-nums">{formatMoney(r.totalMinor, r.currency)}</td>
                        <td className="td text-right font-bold text-danger-700 tabular-nums">{formatMoney(r.balanceMinor, r.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>
      )}
    </div>
  );
}

function addDaysStr(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
