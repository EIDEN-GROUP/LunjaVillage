import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, CalendarX2, Eye, FilterX, Search, Wallet } from '../components/icons';
import { PAYMENT_STATUSES, RESERVATION_STATUSES, type ChannelRow, type PaymentStatus, type ReservationStatus, type ReservationSummary } from '@lunja/contracts';
import { PAYMENT_STATUS_LABELS, RESERVATION_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { cn } from '../lib/cn';
import { displayContact, formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import { ChannelMark } from './ChannelPanel';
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
  const [statuses, setStatuses] = useState<ReservationStatus[]>(['pending', 'confirmed']);
  const [channelCode, setChannelCode] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('');
  const [dateType, setDateType] = useState<'stay' | 'created'>('stay');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'created_desc' | 'checkin_asc'>('checkin_asc');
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

  const TABS: { id: string; label: string; st: ReservationStatus[]; sort: 'created_desc' | 'checkin_asc' }[] = [
    { id: 'avenir', label: 'À venir', st: ['pending', 'confirmed'], sort: 'checkin_asc' },
    { id: 'place', label: 'Sur place', st: ['checked_in'], sort: 'checkin_asc' },
    { id: 'fini', label: 'Terminées', st: ['checked_out', 'no_show'], sort: 'created_desc' },
    { id: 'annul', label: 'Annulées', st: ['cancelled'], sort: 'created_desc' },
    { id: 'tout', label: 'Toutes', st: [], sort: 'created_desc' },
  ];
  const activeTab = TABS.find((t) => t.st.join() === statuses.join() && t.sort === sort)?.id ?? 'tout';
  const CHANS: { code: string; k: 'site' | 'booking' | 'expedia' | null; label: string }[] = [
    { code: '', k: null, label: 'Tous les canaux' },
    { code: 'website', k: 'site', label: 'Site web' },
    { code: 'booking_com', k: 'booking', label: 'Booking.com' },
    { code: 'expedia', k: 'expedia', label: 'Expedia' },
  ];
  const chKey = (c: string): 'site' | 'booking' | 'expedia' => (c === 'booking_com' ? 'booking' : c === 'expedia' ? 'expedia' : 'site');
  void channelOptions; void hasFilters; void clearFilters; void toggleStatus;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(2.8rem,4.6vw,3.8rem)] text-ink-900">Réservations</h1>
          <p className="mt-1 text-[17px] text-ink-600">Cliquez sur une réservation pour tout voir et agir.</p>
        </div>
        <label className="relative w-full sm:w-[340px]">
          <Search size={19} className="pointer-events-none absolute top-1/2 left-5 -translate-y-1/2 text-ink-400" aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nom, téléphone ou numéro"
            aria-label="Rechercher une réservation"
            className="h-14 w-full rounded-full bg-white pr-5 pl-12 text-[16px] text-ink-900 outline-none placeholder:text-ink-400 focus:ring-2 focus:ring-[#C9BBF7]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="scroll-thin flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1.5 [&>*]:shrink-0" role="tablist" aria-label="Période">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => { setStatuses(t.st); setSort(t.sort); }}
              className={cn('h-11 rounded-full px-5 text-[16px] transition-colors', activeTab === t.id ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-canvas')}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {CHANS.map((c) => (
            <button
              key={c.code || 'all'}
              type="button"
              onClick={() => setChannelCode(c.code)}
              aria-pressed={channelCode === c.code}
              className={cn('inline-flex h-11 items-center gap-2 rounded-full px-4 text-[15px] transition-colors', channelCode === c.code ? 'bg-[#C9BBF7] text-ink-900' : 'bg-white text-ink-700 hover:bg-ink-100')}
            >
              {c.k ? <ChannelMark k={c.k} size={20} /> : null}
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <section className="rounded-[28px] bg-white p-3 sm:p-4">
        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.initialLoading ? (
          <TableSkeleton rows={6} cols={4} />
        ) : rows.length === 0 ? (
          <EmptyState icon={CalendarX2} title="Aucune réservation ici" description={search ? 'Essayez un autre nom ou numéro.' : 'Changez d’onglet ou de canal.'} />
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => {
              const name = `${r.guest.firstName} ${r.guest.lastName}`.trim();
              const initials = `${r.guest.firstName[0] ?? ''}${r.guest.lastName[0] ?? ''}`.toUpperCase();
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/reservations/${r.id}`)}
                    className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-4 rounded-[20px] bg-canvas px-4 py-4 text-left transition-colors hover:bg-[#F3EFFE] md:grid-cols-[auto_1.3fr_1.2fr_1fr_auto] md:px-5"
                  >
                    <span className="grid h-12 w-12 place-items-center rounded-full bg-white text-[16px] text-ink-900">{initials}</span>
                    <span className="min-w-0">
                      <span className="block truncate text-[17px] text-ink-900">{name}</span>
                      <span className="flex items-center gap-1.5 text-[15px] text-ink-500">
                        <ChannelMark k={chKey(r.channelCode)} size={18} />
                        <span className="truncate">{r.channelCode === 'website' ? 'Site web' : r.channelName}</span>
                      </span>
                    </span>
                    <span className="hidden min-w-0 md:block">
                      <span className="block text-[17px] text-ink-900">{formatDate(r.checkIn, { weekday: true })} → {formatDate(r.checkOut)}</span>
                      <span className="block truncate text-[15px] text-ink-500">{r.nights} {r.nights === 1 ? 'nuit' : 'nuits'} · {localized(r.unitType.name)}</span>
                    </span>
                    <span className="hidden md:block">
                      <ReservationStatusBadge status={r.status} />
                    </span>
                    <span className="text-right">
                      <span className="block text-[17px] text-ink-900 tabular-nums">{formatMoney(r.totalMinor, r.currency, { decimals: 'never' })}</span>
                      <span className={cn('block text-[14px]', r.balanceMinor > 0 && r.status !== 'cancelled' ? 'text-danger-700' : 'text-success-700')}>
                        {r.status === 'cancelled' ? 'Annulée' : r.balanceMinor > 0 ? 'À payer sur place' : 'Payé'}
                      </span>
                    </span>
                    <span className="col-span-3 -mt-1 pl-16 text-[15px] text-ink-600 md:hidden">
                      {formatDate(r.checkIn, { weekday: true })} → {formatDate(r.checkOut)} · {localized(r.unitType.name)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {meta && rows.length > 0 && meta.total > PAGE_SIZE ? (
          <Pagination page={meta.page ?? page} pageSize={meta.pageSize ?? PAGE_SIZE} total={meta.total} onPage={setPage} />
        ) : null}
      </section>

      <NewReservationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <PaymentDialog
        reservation={payTarget}
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        onDone={() => list.reload()}
      />
    </div>
  );
}
