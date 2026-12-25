import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, CalendarX2, Eye, FilterX, Search, Wallet } from 'lucide-react';
import { PAYMENT_STATUSES, RESERVATION_STATUSES, type ChannelRow, type PaymentStatus, type ReservationStatus, type ReservationSummary } from '@lunja/contracts';
import { PAYMENT_STATUS_LABELS, RESERVATION_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { cn } from '../lib/cn';
import { displayContact, formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import { NewReservationDrawer } from '../components/NewReservationDrawer';
import { PaymentDialog } from '../components/reservation-dialogs';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  Input,
  PageHeader,
  Pagination,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  Select,
  TableSkeleton,
} from '../components/ui';

const PAGE_SIZE = 25;

export default function ReservationsPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const today = todayInTz(user.property.timezone);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search, 300);
  const [statuses, setStatuses] = useState<ReservationStatus[]>([]);
  const [channelCode, setChannelCode] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('');
  const [dateType, setDateType] = useState<'stay' | 'created'>('stay');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'created_desc' | 'checkin_asc'>('created_desc');
  const [page, setPage] = useState(1);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [payTarget, setPayTarget] = useState<ReservationSummary | null>(null);

  // Deep link: /reservations?new=1 opens the create drawer (used by Overview quick action).
  useEffect(() => {
    if (params.get('new') === '1') {
      if (can('reservations:write')) setDrawerOpen(true);
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
  }, [params, setParams, can]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, statuses, channelCode, paymentStatus, dateType, from, to, sort]);

  const channels = useAsync(() => api<ChannelRow[]>('/channels'), [], { enabled: can('channels:read') });
  const list = useAsync(
    () =>
      apiList<ReservationSummary[]>('/reservations', {
        query: {
          search: debouncedSearch.trim() || undefined,
          status: statuses.length ? statuses.join(',') : undefined,
          channel: channelCode || undefined,
          paymentStatus: paymentStatus || undefined,
          from: from || undefined,
          to: to || undefined,
          dateType: from || to ? dateType : undefined,
          sort,
          page,
          pageSize: PAGE_SIZE,
        },
      }),
    [debouncedSearch, statuses, channelCode, paymentStatus, dateType, from, to, sort, page],
  );

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const hasFilters = !!(debouncedSearch.trim() || statuses.length || channelCode || paymentStatus || from || to);

  const clearFilters = () => {
    setSearch('');
    setStatuses([]);
    setChannelCode('');
    setPaymentStatus('');
    setFrom('');
    setTo('');
    setDateType('stay');
  };

  const toggleStatus = (s: ReservationStatus) => {
    setStatuses((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const channelOptions = useMemo(() => channels.data ?? [], [channels.data]);

  return (
    <div>
      <PageHeader
        title="Réservations"
        subtitle="Toutes les réservations : site, réception et plateformes."
      />

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Référence, nom, e-mail ou téléphone…"
              className="pl-9"
              aria-label="Rechercher une réservation"
            />
          </div>
          <Select value={channelCode} onChange={(e) => setChannelCode(e.target.value)} className="w-auto min-w-[150px]" aria-label="Canal">
            <option value="">Tous les canaux</option>
            {channelOptions.map((c) => (
              <option key={c.id} value={c.code}>{c.name}</option>
            ))}
          </Select>
          <Select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus | '')} className="w-auto min-w-[150px]" aria-label="Paiement">
            <option value="">Tous les paiements</option>
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>{PAYMENT_STATUS_LABELS[s]}</option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value as 'created_desc' | 'checkin_asc')} className="w-auto" aria-label="Tri">
            <option value="created_desc">Plus récentes d'abord</option>
            <option value="checkin_asc">Arrivée la plus proche</option>
          </Select>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-medium text-ink-500 ">Statut</span>
          {RESERVATION_STATUSES.map((s) => {
            const active = statuses.includes(s);
            return (
              <button
                key={s}
                type="button"
                onClick={() => toggleStatus(s)}
                aria-pressed={active}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-[13px] font-medium transition-colors',
                  active ? 'border-primary-600 bg-primary-600 text-white' : 'border-ink-200 bg-white text-ink-600 hover:border-ink-300 hover:text-ink-900',
                )}
              >
                {RESERVATION_STATUS_LABELS[s]}
              </button>
            );
          })}
          <span className="mx-1 hidden h-4 w-px bg-ink-200 sm:block" />
          <Select value={dateType} onChange={(e) => setDateType(e.target.value as 'stay' | 'created')} className="h-8 w-auto text-xs" aria-label="Type de date">
            <option value="stay">Dates du séjour</option>
            <option value="created">Date de création</option>
          </Select>
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[136px] text-xs" aria-label="Du" />
          <span className="text-xs text-ink-400">→</span>
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-[136px] text-xs" aria-label="Au" />
          {hasFilters ? (
            <Button size="sm" variant="ghost" icon={FilterX} onClick={clearFilters} className="ml-auto">Effacer les filtres</Button>
          ) : null}
        </div>
      </Card>

      <SectionCard
        noPadding
        title={meta ? `${meta.total} ${meta.total === 1 ? 'réservation' : 'réservations'}` : 'Réservations'}
        subtitle={from || to ? `${dateType === 'stay' ? 'Séjours entre' : 'Créées entre'} ${from || '…'} → ${to || '…'}` : undefined}
      >
        {list.initialLoading ? (
          <TableSkeleton rows={8} cols={8} />
        ) : list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : rows.length === 0 ? (
          <EmptyState
            icon={CalendarX2}
            title={hasFilters ? 'Aucune réservation ne correspond' : 'Aucune réservation pour l\'instant'}
            description={hasFilters ? 'Élargissez les dates ou effacez un filtre.' : 'Créez une première réservation.'}
            action={hasFilters ? <Button size="sm" onClick={clearFilters}>Effacer les filtres</Button> : can('reservations:write') ? <Button size="sm" variant="primary" icon={CalendarPlus} onClick={() => setDrawerOpen(true)}>Nouvelle réservation</Button> : undefined}
          />
        ) : (
          <>
          {/* Phone: one card per booking */}
          <ul className={cn('space-y-2 px-3 pb-2 md:hidden', list.loading && 'opacity-60')}>
            {rows.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => navigate(`/reservations/${r.id}`)}
                  className="w-full rounded-[20px] bg-canvas p-4 text-left transition-colors active:bg-ink-100"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-[17px] text-ink-900">{r.guest.firstName} {r.guest.lastName}</span>
                      <span className="block truncate text-[15px] text-ink-600">{localized(r.unitType.name)}</span>
                    </span>
                    <span className="shrink-0 text-right text-[17px] text-ink-900 tabular-nums">{formatMoney(r.totalMinor, r.currency, { decimals: 'never' })}</span>
                  </div>
                  <div className="mt-2 text-[15px] text-ink-700 tabular-nums">
                    {formatDate(r.checkIn)} → {formatDate(r.checkOut)} · {r.nights} {r.nights === 1 ? 'nuit' : 'nuits'}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <ReservationStatusBadge status={r.status} />
                    <PaymentStatusBadge status={r.paymentStatus} />
                    <span className="ml-auto text-[14px] text-ink-500">{r.reference}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <div className={cn('scroll-thin hidden overflow-x-auto transition-opacity md:block', list.loading && 'opacity-60')}>
            <table className="w-full min-w-[1040px] border-collapse">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="th">Référence</th>
                  <th className="th">Client</th>
                  <th className="th">Logement</th>
                  <th className="th">Canal</th>
                  <th className="th">Séjour</th>
                  <th className="th">Statut</th>
                  <th className="th">Paiement</th>
                  <th className="th text-right">Total</th>
                  <th className="th text-right">Reste à payer</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="cursor-pointer transition-colors hover:bg-primary-50/40"
                    onClick={() => navigate(`/reservations/${r.id}`)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') navigate(`/reservations/${r.id}`);
                    }}
                  >
                    <td className="td">
                      <span className="font-mono text-xs font-medium text-primary-700">{r.reference}</span>
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-1.5 font-medium text-ink-900">
                        {r.guest.firstName} {r.guest.lastName}
                      </div>
                      <div className="text-[13px] text-ink-500">{displayContact(r.guest.email, r.guest.emailMasked)}</div>
                    </td>
                    <td className="td">
                      <div className="text-ink-800">{localized(r.unitType.name)}</div>
                      <div className="text-[13px] text-ink-500">{r.unit ? `Logement ${r.unit.code}` : 'Non attribué'}{r.rooms > 1 ? ` · ${r.rooms} logements` : ''}</div>
                    </td>
                    <td className="td">
                      <div className="text-ink-800">{r.channelName}</div>
                      {r.externalRef ? <div className="font-mono text-[13px] text-ink-500">{r.externalRef}</div> : null}
                    </td>
                    <td className="td whitespace-nowrap">
                      <div className="font-medium text-ink-800 tabular-nums">{formatDate(r.checkIn)} → {formatDate(r.checkOut)}</div>
                      <div className="text-[13px] text-ink-500">{r.nights} {r.nights === 1 ? 'nuit' : 'nuits'} · {r.adults} ad. {r.children > 0 ? `· ${r.children} enf.` : ''}</div>
                    </td>
                    <td className="td"><ReservationStatusBadge status={r.status} /></td>
                    <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
                    <td className="td text-right font-medium text-ink-900 tabular-nums">{formatMoney(r.totalMinor, r.currency)}</td>
                    <td className={cn('td text-right font-medium tabular-nums', r.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-500')}>{formatMoney(r.balanceMinor, r.currency)}</td>
                    <td className="td text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        {can('finance:write') && r.balanceMinor > 0 && r.status !== 'cancelled' && r.status !== 'no_show' ? (
                          <IconButton label="Encaisser" icon={Wallet} variant="secondary" size="sm" onClick={() => setPayTarget(r)} />
                        ) : null}
                        <IconButton label="Voir la réservation" icon={Eye} variant="secondary" size="sm" onClick={() => navigate(`/reservations/${r.id}`)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        {meta && rows.length > 0 ? (
          <Pagination page={meta.page ?? page} pageSize={meta.pageSize ?? PAGE_SIZE} total={meta.total} onPage={setPage} />
        ) : null}
      </SectionCard>

      <NewReservationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <PaymentDialog
        reservation={payTarget}
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        onDone={() => list.reload()}
      />
      <p className="mt-3 text-[13px] text-ink-400">Nous sommes le {formatDate(today, { year: true })}.</p>
    </div>
  );
}
