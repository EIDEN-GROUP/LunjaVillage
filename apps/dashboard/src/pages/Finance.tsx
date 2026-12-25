import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Banknote,
  CalendarDays,
  CircleDollarSign,
  Eye,
  FileText,
  Lock,
  Plus,
  ReceiptText,
  Search,
  Unlock,
  Wallet,
} from 'lucide-react';
import type { CashShift, FinanceSummary, InvoiceSummary, Payment, PaymentMethod } from '@lunja/contracts';
import { PAYMENT_METHODS } from '@lunja/contracts';
import { PAYMENT_METHOD_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import {
  addDays,
  formatDate,
  formatDateTime,
  formatMoney,
  formatMoneyCompact,
  minorToMadInput,
  parseMadToMinor,
  todayInTz,
} from '../lib/format';
import { useAsync, useDebounced, usePeriod, useTabParam } from '../lib/hooks';
import { HBarList } from '../components/charts';
import { InvoiceModal, InvoiceStatusBadge } from '../components/InvoiceModal';
import { ConfirmDialog, Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
  SegmentedControl,
  Select,
  TableSkeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const TABS = ['payments', 'invoices', 'shifts'] as const;
const PAGE_SIZE = 15;

export default function FinancePage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [period, setPeriod, setDays] = usePeriod(today, 30);
  const [tab, setTab] = useTabParam(TABS, 'payments');
  const canWrite = can('finance:write');
  const canExport = can('reports:export');

  const summary = useAsync(
    () => api<FinanceSummary>('/finance/summary', { query: { from: period.from, to: period.to } }),
    [period.from, period.to],
  );
  const shifts = useAsync(() => api<CashShift[]>('/finance/cash-shifts'), []);

  const s = summary.data;

  return (
    <div>
      <PageHeader
        title="Finance"
        subtitle="Folios, payments, invoices and cashier shifts. Amounts are in MAD; cash collected is tracked against the open shift."
        actions={
          canExport ? (
            <Button icon={FileText} onClick={() => navigate('/reports')}>Reports & exports</Button>
          ) : null
        }
      />

      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3">
        <SegmentedControl
          options={[{ id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }]}
          value={period.to === today && period.from === addDays(today, -6) ? '7' : period.to === today && period.from === addDays(today, -29) ? '30' : period.to === today && period.from === addDays(today, -89) ? '90' : ''}
          onChange={(v) => v && setDays(Number(v))}
          size="sm"
        />
        <span className="mx-1 inline-flex items-center gap-1.5 text-xs text-ink-500"><CalendarDays size={13} aria-hidden /> Period</span>
        <Input type="date" className="h-8 w-[142px] text-xs" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} aria-label="From date" />
        <span className="text-xs text-ink-400">→</span>
        <Input type="date" className="h-8 w-[142px] text-xs" value={period.to} min={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} aria-label="To date" />
        {summary.loading ? <span className="text-xs text-ink-400">Refreshing…</span> : null}
      </Card>

      {summary.error && !s ? (
        <Card><ErrorState error={summary.error} onRetry={summary.reload} /></Card>
      ) : !s ? (
        <Card><LoadingBlock label="Loading finance summary…" /></Card>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Room revenue" value={formatMoneyCompact(s.roomRevenueMinor)} icon={CircleDollarSign} tone="primary" hint={`Stays with arrival in period · ${formatMoney(s.roomRevenueMinor)}`} sub="arrivals in period, net of discount" />
            <KpiCard label="Collected" value={formatMoneyCompact(s.collectedMinor)} icon={ArrowDownLeft} tone="success" hint={`Net payments received · ${formatMoney(s.collectedMinor)}`} sub="payments minus refunds" />
            <KpiCard label="Outstanding" value={formatMoneyCompact(s.outstandingMinor)} icon={ArrowUpRight} tone={s.outstandingMinor > 0 ? 'warn' : 'default'} hint={`${s.outstandingCount} reservation${s.outstandingCount === 1 ? '' : 's'} with a balance · ${formatMoney(s.outstandingMinor)}`} sub={`${s.outstandingCount} reservation${s.outstandingCount === 1 ? '' : 's'} with a balance`} />
            <KpiCard label="Refunds" value={formatMoney(s.refundsMinor)} icon={Banknote} tone="default" hint="paid back in period" />
            <KpiCard label="Open folios" value={String(s.openFolios)} icon={Wallet} tone="default" hint="guest accounts not yet closed" />
            <KpiCard label="Invoices issued" value={String(s.invoicesIssued)} icon={ReceiptText} tone="default" hint={formatMoney(s.invoicesTotalMinor)} />
          </div>

          <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard title="Payments by method" subtitle="Net collected in period (payments minus refunds)" className="lg:col-span-1">
              {s.paymentsByMethod.length === 0 ? (
                <p className="text-[15px] text-ink-500">No payments recorded in this period.</p>
              ) : (
                <HBarList
                  items={s.paymentsByMethod.map((m) => ({
                    label: PAYMENT_METHOD_LABELS[m.method as PaymentMethod] ?? m.method,
                    value: Math.max(0, m.totalMinor),
                    display: formatMoney(m.totalMinor),
                    sub: `${m.count} transaction${m.count === 1 ? '' : 's'}`,
                  }))}
                />
              )}
            </SectionCard>
            <SectionCard title="Recent payments" subtitle="Latest transactions across all reservations" className="lg:col-span-2" noPadding>
              {s.recentPayments.length === 0 ? (
                <p className="px-4 py-6 text-center text-[15px] text-ink-500">Nothing recorded in this period.</p>
              ) : (
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[620px] border-collapse">
                    <thead>
                      <tr>
                        <th className="th">When</th>
                        <th className="th">Reservation</th>
                        <th className="th">Method</th>
                        <th className="th">Reference</th>
                        <th className="th text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.recentPayments.map((p) => (
                        <tr key={p.id} className="cursor-pointer hover:bg-primary-50/40" onClick={() => navigate(`/reservations/${p.reservationId}`)}>
                          <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(p.receivedAt, tz)}</td>
                          <td className="td">
                            <span className="font-mono text-[14px] font-semibold text-primary-700">{p.reservationReference ?? p.reservationId.slice(0, 8)}</span>
                            <div className="text-[13px] text-ink-500">{p.guestName ?? '—'}</div>
                          </td>
                          <td className="td text-xs">{PAYMENT_METHOD_LABELS[p.method]}</td>
                          <td className="td font-mono text-[13px] text-ink-500">{p.reference ?? '—'}</td>
                          <td className={cn('td text-right font-bold tabular-nums', p.direction === 'refund' ? 'text-danger-700' : 'text-success-700')}>
                            {p.direction === 'refund' ? '−' : '+'}{formatMoney(p.amountMinor, p.currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </div>
        </>
      )}

      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'payments', label: 'Payments ledger', icon: Banknote },
          { id: 'invoices', label: 'Invoices', icon: ReceiptText },
          { id: 'shifts', label: 'Cash shifts', icon: Wallet, count: shifts.data?.filter((x) => x.status === 'open').length || undefined },
        ]}
      />

      {tab === 'payments' ? <PaymentsTab period={period} tz={tz} /> : null}
      {tab === 'invoices' ? <InvoicesTab canWrite={canWrite} canViewReservation={can('reservations:read')} /> : null}
      {tab === 'shifts' ? (
        <ShiftsTab
          shifts={shifts}
          canWrite={canWrite}
          onChanged={() => { shifts.reload(); summary.reload(); }}
          onToast={(kind, title, desc) => (kind === 'success' ? toast.success(title, desc) : toast.error(title, desc))}
        />
      ) : null}
    </div>
  );
}

/* ───────────────────────── Payments ledger ───────────────────────── */

function PaymentsTab({ period, tz }: { period: { from: string; to: string }; tz: string }) {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [method, setMethod] = useState('');
  const [direction, setDirection] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search, 250);

  const { data: payload, error, loading, initialLoading } = useAsync(
    () =>
      apiList<Payment[]>('/finance/payments', {
        query: {
          from: period.from,
          to: period.to,
          search: q || undefined,
          method: method || undefined,
          direction: direction || undefined,
          page,
          pageSize: PAGE_SIZE,
        },
      }),
    [period.from, period.to, q, method, direction, page],
  );
  const rows = payload?.data ?? [];
  const total = payload?.meta?.total ?? 0;

  return (
    <>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input className="pl-9" placeholder="Search reference, reservation, guest…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search payments" />
        </div>
        <Select className="w-[170px]" value={method} onChange={(e) => { setMethod(e.target.value); setPage(1); }} aria-label="Filter by method">
          <option value="">All methods</option>
          {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>)}
        </Select>
        <Select className="w-[150px]" value={direction} onChange={(e) => { setDirection(e.target.value); setPage(1); }} aria-label="Filter by direction">
          <option value="">Payments & refunds</option>
          <option value="payment">Payments only</option>
          <option value="refund">Refunds only</option>
        </Select>
      </Card>

      {initialLoading ? (
        <Card><TableSkeleton rows={8} cols={7} /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} /></Card>
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={Banknote} title="No payments found" description="Adjust the period or filters, or record a payment from a reservation." /></Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Received</th>
                  <th className="th">Reservation</th>
                  <th className="th">Guest</th>
                  <th className="th">Type</th>
                  <th className="th">Method</th>
                  <th className="th">Reference</th>
                  <th className="th">Recorded by</th>
                  <th className="th text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className="cursor-pointer transition-colors hover:bg-primary-50/40" onClick={() => navigate(`/reservations/${p.reservationId}`)}>
                    <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(p.receivedAt, tz)}</td>
                    <td className="td"><span className="font-mono text-[14px] font-semibold text-primary-700">{p.reservationReference ?? '—'}</span></td>
                    <td className="td">{p.guestName ?? '—'}</td>
                    <td className="td">
                      <Badge tone={p.direction === 'refund' ? 'danger' : 'success'} icon={p.direction === 'refund' ? ArrowUpRight : ArrowDownLeft}>
                        {p.direction === 'refund' ? 'Refund' : 'Payment'}
                      </Badge>
                    </td>
                    <td className="td">{PAYMENT_METHOD_LABELS[p.method]}</td>
                    <td className="td font-mono text-[13px] text-ink-600">{p.reference ?? '—'}</td>
                    <td className="td text-xs text-ink-600">{p.recordedByName ?? 'System'}</td>
                    <td className={cn('td text-right font-bold tabular-nums', p.direction === 'refund' ? 'text-danger-700' : 'text-ink-900')}>
                      {p.direction === 'refund' ? '−' : ''}{formatMoney(p.amountMinor, p.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </Card>
      )}
    </>
  );
}

/* ───────────────────────── Invoices ───────────────────────── */

function InvoicesTab({ canWrite, canViewReservation }: { canWrite: boolean; canViewReservation: boolean }) {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(search, 250);
  const { data: payload, error, loading, initialLoading, reload } = useAsync(
    () => apiList<InvoiceSummary[]>('/finance/invoices', { query: { search: q || undefined, status: status || undefined, page, pageSize: PAGE_SIZE } }),
    [q, status, page],
  );
  const [view, setView] = useState<InvoiceSummary | null>(null);
  const [cancelling, setCancelling] = useState<InvoiceSummary | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [reasonError, setReasonError] = useState('');

  const rows = payload?.data ?? [];
  const total = payload?.meta?.total ?? 0;

  const confirmCancel = async () => {
    if (!cancelling) return;
    if (reason.trim().length < 2) { setReasonError('Please give a short reason'); return; }
    setBusy(true);
    setReasonError('');
    try {
      await api(`/finance/invoices/${cancelling.id}/cancel`, { method: 'POST', body: { reason: reason.trim() } });
      toast.success(`Invoice ${cancelling.invoiceNumber} cancelled`, reason.trim());
      setCancelling(null);
      setReason('');
      setView(null);
      reload();
    } catch (err) {
      toast.error('Could not cancel the invoice', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input className="pl-9" placeholder="Search invoice number, customer, reservation…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search invoices" />
        </div>
        <Select className="w-[160px]" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="issued">Issued</option>
          <option value="cancelled">Cancelled</option>
        </Select>
      </Card>

      {initialLoading ? (
        <Card><TableSkeleton rows={6} cols={7} /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} /></Card>
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={ReceiptText} title="No invoices yet" description="Issue an invoice from a reservation’s page; numbering follows the configured series (e.g. FAC-2026-000001)." /></Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Invoice</th>
                  <th className="th">Customer</th>
                  <th className="th">Reservation</th>
                  <th className="th">Issued</th>
                  <th className="th text-right">Total</th>
                  <th className="th text-right">Paid</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((inv) => (
                  <tr key={inv.id} className="hover:bg-primary-50/30">
                    <td className="td font-mono text-[14px] font-bold text-ink-900">{inv.invoiceNumber}</td>
                    <td className="td">
                      <div className="font-semibold text-ink-800">{inv.customerName}</div>
                      <div className="text-[13px] text-ink-500">{inv.customerCountry ?? '—'}</div>
                    </td>
                    <td className="td">
                      {canViewReservation ? (
                        <Link to={`/reservations/${inv.reservationId}`} className="font-mono text-[14px] font-semibold text-primary-700 hover:underline">{inv.reservationReference ?? 'Open'}</Link>
                      ) : (
                        <span className="font-mono text-[14px] text-ink-600">{inv.reservationReference ?? '—'}</span>
                      )}
                    </td>
                    <td className="td text-xs text-ink-600">{formatDate(inv.issuedAt.slice(0, 10), { weekday: false })}</td>
                    <td className="td text-right font-bold tabular-nums">{formatMoney(inv.totalMinor, inv.currency)}</td>
                    <td className="td text-right tabular-nums">{formatMoney(inv.paidMinor, inv.currency)}</td>
                    <td className="td"><InvoiceStatusBadge status={inv.status} /></td>
                    <td className="td">
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" icon={Eye} onClick={() => setView(inv)}>View</Button>
                        {canWrite && inv.status === 'issued' ? (
                          <Button size="sm" variant="dangerSoft" icon={Ban} onClick={() => { setCancelling(inv); setReason(''); setReasonError(''); }}>Cancel</Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </Card>
      )}

      <InvoiceModal
        invoice={view}
        open={Boolean(view)}
        onClose={() => setView(null)}
        propertyName={user.property.name}
        timezone={user.property.timezone}
        onCancel={canWrite ? (inv) => { setCancelling(inv); setReason(''); setReasonError(''); } : undefined}
      />

      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => !busy && setCancelling(null)}
        onConfirm={() => void confirmCancel()}
        title={`Cancel invoice ${cancelling?.invoiceNumber ?? ''}?`}
        description="The invoice is kept for audit with status “cancelled”. Numbering is not reused."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        tone="danger"
        loading={busy}
      >
        <Field label="Reason" required error={reasonError}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Issued in error, duplicate" />
        </Field>
        {!can('audit:read') ? null : <p className="mt-2 text-[13px] text-ink-500">The cancellation is written to the audit log.</p>}
      </ConfirmDialog>
    </>
  );
}

/* ───────────────────────── Cash shifts ───────────────────────── */

function ShiftsTab({
  shifts,
  canWrite,
  onChanged,
  onToast,
}: {
  shifts: ReturnType<typeof useAsync<CashShift[]>>;
  canWrite: boolean;
  onChanged: () => void;
  onToast: (kind: 'success' | 'error', title: string, desc?: string) => void;
}) {
  const { can } = useAuth();
  const tz = useSessionUser().property.timezone;
  const [openModal, setOpenModal] = useState(false);
  const [closing, setClosing] = useState<CashShift | null>(null);
  const [floatInput, setFloatInput] = useState('2000');
  const [countedInput, setCountedInput] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const list = shifts.data ?? [];
  const openShift = useMemo(() => list.find((s) => s.status === 'open') ?? null, [list]);
  const countedMinor = parseMadToMinor(countedInput || '0');

  const openShiftSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const minor = parseMadToMinor(floatInput || '0');
    if (minor === null) { setErrors({ float: 'Enter a valid MAD amount' }); return; }
    setBusy(true);
    setErrors({});
    try {
      await api('/finance/cash-shifts', { method: 'POST', body: { openingFloatMinor: minor } });
      onToast('success', 'Cash shift opened', `Opening float ${formatMoney(minor)}`);
      setOpenModal(false);
      onChanged();
    } catch (err) {
      setErrors(validationErrors(err));
      onToast('error', 'Could not open the shift', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const closeShiftSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!closing) return;
    if (countedMinor === null) { setErrors({ counted: 'Enter a valid MAD amount' }); return; }
    setBusy(true);
    setErrors({});
    try {
      const res = await api<CashShift>(`/finance/cash-shifts/${closing.id}/close`, { method: 'POST', body: { countedCashMinor: countedMinor, notes: notes.trim() || null } });
      const diff = res.differenceMinor ?? 0;
      onToast('success', diff === 0 ? 'Cash shift balanced' : diff > 0 ? 'Cash shift over by ' + formatMoney(diff) : 'Cash shift short by ' + formatMoney(-diff), `Expected ${formatMoney(res.expectedCashMinor ?? 0)} · counted ${formatMoney(res.countedCashMinor ?? 0)}`);
      setClosing(null);
      setNotes('');
      setCountedInput('');
      onChanged();
    } catch (err) {
      setErrors(validationErrors(err));
      onToast('error', 'Could not close the shift', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (shifts.initialLoading) return <Card><LoadingBlock label="Loading cash shifts…" /></Card>;
  if (shifts.error && !shifts.data) return <Card><ErrorState error={shifts.error} onRetry={shifts.reload} /></Card>;

  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-1">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold text-ink-900">Current shift</h2>
            {openShift ? <Badge tone="success" icon={Unlock}>Open</Badge> : <Badge tone="neutral" icon={Lock}>Closed</Badge>}
          </div>
          {openShift ? (
            <>
              <div className="mt-3 grid grid-cols-2 gap-3 text-[15px]">
                <div><div className="text-[13px] font-bold text-ink-400 uppercase">Opened</div><div className="mt-0.5 font-semibold text-ink-800">{formatDateTime(openShift.openedAt, tz)}</div><div className="text-[13px] text-ink-500">by {openShift.openedByName ?? '—'}</div></div>
                <div><div className="text-[13px] font-bold text-ink-400 uppercase">Opening float</div><div className="mt-0.5 font-semibold tabular-nums text-ink-800">{formatMoney(openShift.openingFloatMinor)}</div></div>
                <div><div className="text-[13px] font-bold text-ink-400 uppercase">Cash payments</div><div className="mt-0.5 font-semibold tabular-nums text-ink-800">{formatMoney(openShift.paymentsTotalMinor)}</div><div className="text-[13px] text-ink-500">{openShift.paymentsCount} transaction{openShift.paymentsCount === 1 ? '' : 's'}</div></div>
                <div><div className="text-[13px] font-bold text-ink-400 uppercase">Expected in drawer</div><div className="mt-0.5 font-extrabold tabular-nums text-ink-900">{formatMoney(openShift.openingFloatMinor + openShift.paymentsTotalMinor)}</div></div>
              </div>
              {canWrite ? (
                <Button className="mt-4 w-full" variant="primary" icon={Lock} onClick={() => { setClosing(openShift); setCountedInput(minorToMadInput(openShift.openingFloatMinor + openShift.paymentsTotalMinor)); setNotes(''); setErrors({}); }}>
                  Close shift & count cash
                </Button>
              ) : (
                <p className="mt-4 text-xs text-ink-500">Your role can view but not close shifts.</p>
              )}
            </>
          ) : (
            <>
              <p className="mt-2 text-[15px] text-ink-500">No cashier shift is open. Open a shift at the start of the cash day so cash payments are attached to it.</p>
              {canWrite ? (
                <Button className="mt-4 w-full" variant="primary" icon={Plus} onClick={() => { setFloatInput('2000'); setErrors({}); setOpenModal(true); }}>
                  Open cash shift
                </Button>
              ) : null}
            </>
          )}
        </Card>

        <SectionCard title="Shift history" subtitle="Expected cash = opening float + completed cash payments − cash refunds on the shift" className="lg:col-span-2" noPadding>
          {list.length === 0 ? (
            <EmptyState icon={Wallet} title="No shifts recorded" description="Open a shift to begin tracking the cash drawer." />
          ) : (
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse">
                <thead>
                  <tr>
                    <th className="th">Shift</th>
                    <th className="th">Opened</th>
                    <th className="th">Closed</th>
                    <th className="th text-right">Float</th>
                    <th className="th text-right">Cash in</th>
                    <th className="th text-right">Expected</th>
                    <th className="th text-right">Counted</th>
                    <th className="th text-right">Variance</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((sh) => (
                    <tr key={sh.id}>
                      <td className="td text-xs text-ink-500">{sh.notes ? <span title={sh.notes}>{sh.notes}</span> : formatDate(sh.openedAt.slice(0, 10), { weekday: false })}</td>
                      <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(sh.openedAt, tz)}<div className="text-[13px] text-ink-400">{sh.openedByName ?? '—'}</div></td>
                      <td className="td text-xs whitespace-nowrap text-ink-600">{sh.closedAt ? formatDateTime(sh.closedAt, tz) : '—'}<div className="text-[13px] text-ink-400">{sh.closedByName ?? ''}</div></td>
                      <td className="td text-right tabular-nums">{formatMoney(sh.openingFloatMinor)}</td>
                      <td className="td text-right tabular-nums">{formatMoney(sh.paymentsTotalMinor)}</td>
                      <td className="td text-right font-semibold tabular-nums">{sh.expectedCashMinor === null ? '—' : formatMoney(sh.expectedCashMinor)}</td>
                      <td className="td text-right tabular-nums">{sh.countedCashMinor === null ? '—' : formatMoney(sh.countedCashMinor)}</td>
                      <td className={cn('td text-right font-bold tabular-nums', (sh.differenceMinor ?? 0) === 0 ? 'text-ink-500' : (sh.differenceMinor ?? 0) > 0 ? 'text-success-700' : 'text-danger-700')}>
                        {sh.differenceMinor === null ? '—' : `${sh.differenceMinor > 0 ? '+' : ''}${formatMoney(sh.differenceMinor)}`}
                      </td>
                      <td className="td"><Badge tone={sh.status === 'open' ? 'success' : 'neutral'}>{sh.status === 'open' ? 'Open' : 'Closed'}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>

      <Modal
        open={openModal}
        onClose={() => !busy && setOpenModal(false)}
        title="Open cash shift"
        description="The opening float is the cash already in the drawer."
        size="md"
        busy={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenModal(false)} disabled={busy}>Cancel</Button>
            <Button variant="primary" icon={Unlock} onClick={() => void openShiftSubmit()} loading={busy}>Open shift</Button>
          </>
        }
      >
        <form onSubmit={openShiftSubmit}>
          <Field label="Opening float (MAD)" required error={errors.openingFloatMinor ?? errors.float}>
            <Input type="number" step="0.01" min="0" value={floatInput} onChange={(e) => setFloatInput(e.target.value)} />
          </Field>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Modal>

      <Modal
        open={Boolean(closing)}
        onClose={() => !busy && setClosing(null)}
        title="Close cash shift"
        description={closing ? `Opened ${formatDateTime(closing.openedAt, tz)} by ${closing.openedByName ?? '—'}` : undefined}
        size="md"
        busy={busy}
        footer={
          <>
            <Button variant="secondary" onClick={() => setClosing(null)} disabled={busy}>Cancel</Button>
            <Button variant="primary" icon={Lock} onClick={() => void closeShiftSubmit()} loading={busy}>Close & record variance</Button>
          </>
        }
      >
        {closing ? (
          <form onSubmit={closeShiftSubmit} className="space-y-3">
            <div className="rounded-lg bg-canvas p-3 text-[15px]">
              <div className="flex justify-between"><span className="text-ink-500">Opening float</span><span className="font-semibold tabular-nums">{formatMoney(closing.openingFloatMinor)}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-ink-500">Cash payments on shift</span><span className="font-semibold tabular-nums">{formatMoney(closing.paymentsTotalMinor)}</span></div>
              <div className="mt-2 flex justify-between border-t border-ink-200 pt-2 text-[16px] font-extrabold"><span>Expected in drawer</span><span className="tabular-nums">{formatMoney(closing.openingFloatMinor + closing.paymentsTotalMinor)}</span></div>
            </div>
            <Field label="Counted cash (MAD)" required error={errors.countedCashMinor ?? errors.counted}>
              <Input type="number" step="0.01" min="0" value={countedInput} onChange={(e) => setCountedInput(e.target.value)} />
            </Field>
            {countedMinor !== null ? (
              <p className={cn('text-xs font-semibold', countedMinor === closing.openingFloatMinor + closing.paymentsTotalMinor ? 'text-success-700' : 'text-clay-600')}>
                Variance: {countedMinor - (closing.openingFloatMinor + closing.paymentsTotalMinor) >= 0 ? '+' : ''}{formatMoney(countedMinor - (closing.openingFloatMinor + closing.paymentsTotalMinor))}
              </p>
            ) : null}
            <Field label="Notes" hint="Explain any variance — stored on the shift">
              <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
          </form>
        ) : null}
      </Modal>
    </>
  );
}

// icons kept for future quick actions
void Plus;
void Lock;
