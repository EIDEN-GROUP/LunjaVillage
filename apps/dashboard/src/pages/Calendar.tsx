import { useSearchParams } from 'react-router-dom';
import { AllChannelsCalendar, ChannelCalendarFor, ChannelMark } from './ChannelPanel';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, ChevronLeft, ChevronRight, CalendarRange } from '../components/icons';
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
      <AllChannelsCalendar />
      )}
      <NewReservationDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} initialCheckIn={from >= today ? from : today} />
    </div>
  );
}
