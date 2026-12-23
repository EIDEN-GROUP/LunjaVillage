import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ConciergeBell, Download, Eye, FileSpreadsheet, LogIn, LogOut, Wallet } from 'lucide-react';
import type { FrontDeskLists, GuestDeclarationRow, ReservationDetail, ReservationSummary } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage } from '../lib/api';
import { cn } from '../lib/cn';
import { displayContact, formatDate, formatMoney, localized, todayInTz } from '../lib/format';
import { saveExport } from '../lib/files';
import { useAsync, useTabParam } from '../lib/hooks';
import { useToast } from '../components/overlays';
import { CheckInDialog, CheckOutDialog, PaymentDialog } from '../components/reservation-dialogs';
import {
  Badge,
  Button,
  DeclarationStatusBadge,
  EmptyState,
  ErrorState,
  PageHeader,
  PaymentStatusBadge,
  ReservationStatusBadge,
  SectionCard,
  SummaryTile,
  TableSkeleton,
  Tabs,
} from '../components/ui';

type TabId = 'arrivals' | 'in-house' | 'departures' | 'declarations';
const TABS: TabId[] = ['arrivals', 'in-house', 'departures', 'declarations'];

export default function FrontDeskPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [date, setDate] = useState(today);
  const [tab, setTab] = useTabParam<TabId>(TABS, 'arrivals');

  const [checkInTarget, setCheckInTarget] = useState<ReservationDetail | null>(null);
  const [checkOutTarget, setCheckOutTarget] = useState<ReservationSummary | null>(null);
  const [payTarget, setPayTarget] = useState<ReservationSummary | null>(null);
  const [busyCheckInId, setBusyCheckInId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const lists = useAsync(() => api<FrontDeskLists>('/frontdesk/lists', { query: { date } }), [date]);
  const declarations = useAsync(
    () => api<GuestDeclarationRow[]>('/frontdesk/declarations', { query: { date } }),
    [date, tab],
    { enabled: tab === 'declarations' },
  );

  const arrivals = lists.data?.arrivals ?? [];
  const inHouse = lists.data?.inHouse ?? [];
  const departures = lists.data?.departures ?? [];

  const balanceDue = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of [...arrivals, ...inHouse, ...departures]) {
      if (r.status === 'checked_out' || r.status === 'cancelled' || r.status === 'no_show') continue;
      if (r.balanceMinor > 0) map.set(r.id, r.balanceMinor);
    }
    let sum = 0;
    for (const v of map.values()) sum += v;
    return sum;
  }, [arrivals, inHouse, departures]);

  const shiftDate = (days: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setDate(d.toISOString().slice(0, 10));
  };

  const openCheckIn = async (r: ReservationSummary) => {
    setBusyCheckInId(r.id);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${r.id}`);
      setCheckInTarget(detail);
    } catch (err) {
      toast.error('Could not open check-in', errorMessage(err));
    } finally {
      setBusyCheckInId(null);
    }
  };

  const exportDeclarations = async () => {
    setExporting(true);
    try {
      const filename = await saveExport('/frontdesk/declarations/export', { date }, `guest-declarations-${date}.csv`);
      toast.success('Declarations exported', `${filename} · pending rows marked as exported.`);
      declarations.reload();
    } catch (err) {
      toast.error('Export failed', errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const loading = lists.initialLoading;

  return (
    <div>
      <PageHeader
        title="Front desk"
        subtitle="Arrivals, in-house guests, departures and the guest declaration register for the selected day."
        actions={
          <div className="flex items-center gap-1.5">
            <Button size="sm" icon={ChevronLeft} onClick={() => shiftDate(-1)} aria-label="Previous day">Prev</Button>
            <input type="date" className="input h-8 w-[142px] text-xs" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Front desk date" />
            <Button size="sm" onClick={() => shiftDate(1)} aria-label="Next day">Next <ChevronRight size={14} aria-hidden /></Button>
            <Button size="sm" variant={date === today ? 'primary' : 'secondary'} onClick={() => setDate(today)}>Today</Button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryTile label={`Arrivals · ${formatDate(date)}`} value={loading ? '—' : arrivals.length} icon={LogIn} tone="primary" />
        <SummaryTile label="In-house guests" value={loading ? '—' : inHouse.length} icon={ConciergeBell} tone="success" />
        <SummaryTile label="Departures" value={loading ? '—' : departures.length} icon={LogOut} />
        <SummaryTile label="Balance due (active stays)" value={loading ? '—' : formatMoney(balanceDue, user.property.currency)} icon={Wallet} tone={balanceDue > 0 ? 'danger' : 'default'} />
      </div>

      <Tabs<TabId>
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'arrivals', label: 'Arrivals', count: lists.data ? arrivals.length : undefined, icon: LogIn },
          { id: 'in-house', label: 'In-house', count: lists.data ? inHouse.length : undefined, icon: ConciergeBell },
          { id: 'departures', label: 'Departures', count: lists.data ? departures.length : undefined, icon: LogOut },
          { id: 'declarations', label: 'Guest declarations', count: declarations.data ? declarations.data.length : undefined, icon: FileSpreadsheet },
        ]}
      />

      {tab !== 'declarations' ? (
        <SectionCard
          noPadding
          title={tab === 'arrivals' ? 'Arrivals' : tab === 'in-house' ? 'In-house guests' : 'Departures'}
          subtitle={
            tab === 'arrivals'
              ? `Arriving on ${formatDate(date, { year: true })} — pending, confirmed or already checked in`
              : tab === 'in-house'
                ? `Staying on ${formatDate(date, { year: true })}`
                : `Checking out on ${formatDate(date, { year: true })}`
          }
        >
          {loading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : lists.error && !lists.data ? (
            <ErrorState error={lists.error} onRetry={lists.reload} />
          ) : tab === 'arrivals' ? (
            <ArrivalsTable rows={arrivals} canWrite={can('frontdesk:write')} busyId={busyCheckInId} onCheckIn={(r) => void openCheckIn(r)} />
          ) : tab === 'in-house' ? (
            <InHouseTable rows={inHouse} canFrontdesk={can('frontdesk:write')} canFinance={can('finance:write')} onCheckOut={setCheckOutTarget} onPayment={setPayTarget} />
          ) : (
            <DeparturesTable rows={departures} canFrontdesk={can('frontdesk:write')} canFinance={can('finance:write')} onCheckOut={setCheckOutTarget} onPayment={setPayTarget} />
          )}
        </SectionCard>
      ) : (
        <SectionCard
          noPadding
          title="Guest declarations"
          subtitle={`Guests registered in-house on ${formatDate(date, { year: true })} — export for the police register`}
          action={
            <Button size="sm" variant="primary" icon={Download} loading={exporting} onClick={() => void exportDeclarations()} disabled={!declarations.data || declarations.data.length === 0}>
              Export CSV
            </Button>
          }
        >
          {declarations.initialLoading ? (
            <TableSkeleton rows={6} cols={7} />
          ) : declarations.error && !declarations.data ? (
            <ErrorState error={declarations.error} onRetry={declarations.reload} />
          ) : (declarations.data ?? []).length === 0 ? (
            <EmptyState icon={FileSpreadsheet} title="No declarations for this date" description="Confirmed, in-house and checked-out guests staying on this date appear here." />
          ) : (
            <>
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[880px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Reference</th>
                      <th className="th">Guest</th>
                      <th className="th">Nationality</th>
                      <th className="th">Document</th>
                      <th className="th">Stay</th>
                      <th className="th">Guests</th>
                      <th className="th">Unit type</th>
                      <th className="th">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(declarations.data ?? []).map((d) => (
                      <tr key={d.reservationId} className="hover:bg-primary-50/30">
                        <td className="td"><Link to={`/reservations/${d.reservationId}`} className="font-mono text-xs font-bold text-primary-700 hover:underline">{d.reference}</Link></td>
                        <td className="td font-semibold text-ink-900">{d.guestName}</td>
                        <td className="td">{d.nationality ?? <span className="text-ink-400">—</span>}</td>
                        <td className="td">
                          <div className="text-ink-800">{d.documentType ?? <span className="text-ink-400">Not recorded</span>}</div>
                          <div className="font-mono text-[11px] text-ink-500">{d.documentNumberMasked ?? '—'}</div>
                        </td>
                        <td className="td whitespace-nowrap tabular-nums">{formatDate(d.checkIn)} → {formatDate(d.checkOut)}</td>
                        <td className="td tabular-nums">{d.adults}A {d.children}C</td>
                        <td className="td">{d.unitTypeCode}</td>
                        <td className="td"><DeclarationStatusBadge status={d.declarationStatus} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-ink-200/60 px-4 py-2.5 text-[11px] text-ink-500">
                Exporting produces a CSV file for this date and marks pending declarations as exported. Document numbers are stored masked only.
              </p>
            </>
          )}
        </SectionCard>
      )}

      <CheckInDialog
        reservation={checkInTarget}
        open={!!checkInTarget}
        onClose={() => setCheckInTarget(null)}
        onDone={() => {
          lists.reload();
          declarations.reload();
        }}
      />
      <CheckOutDialog
        reservation={checkOutTarget}
        open={!!checkOutTarget}
        onClose={() => setCheckOutTarget(null)}
        onDone={() => {
          lists.reload();
          declarations.reload();
        }}
      />
      <PaymentDialog reservation={payTarget} open={!!payTarget} onClose={() => setPayTarget(null)} onDone={() => lists.reload()} />
    </div>
  );
}

function GuestCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td">
      <Link to={`/reservations/${r.id}`} className="font-bold text-ink-900 hover:text-primary-700 hover:underline">
        {r.guest.firstName} {r.guest.lastName}
      </Link>
      <div className="font-mono text-[11px] text-ink-500">{r.reference}</div>
      <div className="text-[11px] text-ink-500">{displayContact(r.guest.email, r.guest.emailMasked)}</div>
    </td>
  );
}

function StayCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td whitespace-nowrap">
      <div className="font-semibold text-ink-800 tabular-nums">{formatDate(r.checkIn)} → {formatDate(r.checkOut)}</div>
      <div className="text-[11px] text-ink-500">{r.nights} {r.nights === 1 ? 'night' : 'nights'} · {r.adults}A {r.children}C{r.rooms > 1 ? ` · ${r.rooms} rooms` : ''}</div>
    </td>
  );
}

function BalanceCell({ r }: { r: ReservationSummary }) {
  return (
    <td className="td text-right">
      <div className={cn('font-bold tabular-nums', r.balanceMinor > 0 ? 'text-danger-700' : 'text-ink-500')}>{formatMoney(r.balanceMinor, r.currency)}</div>
      <div className="text-[11px] text-ink-500 tabular-nums">of {formatMoney(r.totalMinor, r.currency)}</div>
    </td>
  );
}

function ViewButton({ id }: { id: string }) {
  return (
    <Link to={`/reservations/${id}`} className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-white text-ink-600 hover:bg-ink-100 hover:text-ink-900" aria-label="View reservation" title="View reservation">
      <Eye size={14} aria-hidden />
    </Link>
  );
}

function ArrivalsTable({ rows, canWrite, busyId, onCheckIn }: { rows: ReservationSummary[]; canWrite: boolean; busyId: string | null; onCheckIn: (r: ReservationSummary) => void }) {
  if (rows.length === 0) return <EmptyState icon={LogIn} title="No arrivals for this date" description="Bookings with arrival on this day will appear here." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[940px] border-collapse">
        <thead>
          <tr>
            <th className="th">Guest</th>
            <th className="th">Unit type / room</th>
            <th className="th">Stay</th>
            <th className="th">Balance</th>
            <th className="th">Status</th>
            <th className="th">Payment</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[11px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Unassigned'}</div>
              </td>
              <StayCell r={r} />
              <BalanceCell r={r} />
              <td className="td"><ReservationStatusBadge status={r.status} /></td>
              <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center gap-1.5">
                  {canWrite && r.status === 'confirmed' ? (
                    <Button size="xs" variant="primary" icon={LogIn} loading={busyId === r.id} onClick={() => onCheckIn(r)}>Check in</Button>
                  ) : r.status === 'pending' ? (
                    <span className="text-[11px] font-semibold text-warn-700" title="Confirm the booking before check-in">Awaiting confirmation</span>
                  ) : r.status === 'checked_in' ? (
                    <Badge tone="success">Checked in</Badge>
                  ) : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InHouseTable({
  rows,
  canFrontdesk,
  canFinance,
  onCheckOut,
  onPayment,
}: {
  rows: ReservationSummary[];
  canFrontdesk: boolean;
  canFinance: boolean;
  onCheckOut: (r: ReservationSummary) => void;
  onPayment: (r: ReservationSummary) => void;
}) {
  if (rows.length === 0) return <EmptyState icon={ConciergeBell} title="No guests in-house on this date" description="Checked-in stays covering this day will appear here." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse">
        <thead>
          <tr>
            <th className="th">Guest</th>
            <th className="th">Unit type / room</th>
            <th className="th">Check-out</th>
            <th className="th">Balance</th>
            <th className="th">Payment</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[11px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Unassigned'}</div>
              </td>
              <td className="td whitespace-nowrap">
                <div className="font-semibold text-ink-800 tabular-nums">{formatDate(r.checkOut)}</div>
                <div className="text-[11px] text-ink-500">arrived {formatDate(r.checkIn)} · {r.nights} {r.nights === 1 ? 'night' : 'nights'}</div>
              </td>
              <BalanceCell r={r} />
              <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center justify-end gap-1.5">
                  {canFinance ? <Button size="xs" icon={Wallet} onClick={() => onPayment(r)}>Payment</Button> : null}
                  {canFrontdesk ? <Button size="xs" variant="primary" icon={LogOut} onClick={() => onCheckOut(r)}>Check out</Button> : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeparturesTable({
  rows,
  canFrontdesk,
  canFinance,
  onCheckOut,
  onPayment,
}: {
  rows: ReservationSummary[];
  canFrontdesk: boolean;
  canFinance: boolean;
  onCheckOut: (r: ReservationSummary) => void;
  onPayment: (r: ReservationSummary) => void;
}) {
  if (rows.length === 0) return <EmptyState icon={LogOut} title="No departures for this date" description="Guests due to check out on this day will appear here." />;
  return (
    <div className="scroll-thin overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse">
        <thead>
          <tr>
            <th className="th">Guest</th>
            <th className="th">Unit type / room</th>
            <th className="th">Stay</th>
            <th className="th">Balance</th>
            <th className="th">Status</th>
            <th className="th text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-primary-50/30">
              <GuestCell r={r} />
              <td className="td">
                <div className="text-ink-800">{localized(r.unitType.name)}</div>
                <div className="mt-0.5 text-[11px] text-ink-500">{r.unit ? <Badge tone="primary">Unit {r.unit.code}</Badge> : 'Unassigned'}</div>
              </td>
              <StayCell r={r} />
              <BalanceCell r={r} />
              <td className="td"><ReservationStatusBadge status={r.status} /></td>
              <td className="td text-right">
                <div className="inline-flex items-center justify-end gap-1.5">
                  {canFinance && r.status !== 'checked_out' ? <Button size="xs" icon={Wallet} onClick={() => onPayment(r)}>Payment</Button> : null}
                  {canFrontdesk && r.status === 'checked_in' ? (
                    <Button size="xs" variant="primary" icon={LogOut} onClick={() => onCheckOut(r)}>Check out</Button>
                  ) : r.status === 'confirmed' ? (
                    <span className="text-[11px] font-semibold text-warn-700" title="Guest has not checked in yet">Not checked in</span>
                  ) : null}
                  <ViewButton id={r.id} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
