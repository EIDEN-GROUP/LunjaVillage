import { useState } from 'react';
import { BarChart3, BookOpen, CalendarDays, Download, FileSpreadsheet, TrendingUp } from 'lucide-react';
import type { ReportSummary } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDate, formatDateTime, formatMoney, formatMoneyCompact, localized, todayInTz } from '../lib/format';
import { saveExport } from '../lib/files';
import { useAsync, usePeriod } from '../lib/hooks';
import { TrendChart, HBarList } from '../components/charts';
import { useToast } from '../components/overlays';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  KpiCard,
  LoadingBlock,
  PageHeader,
  SectionCard,
  SegmentedControl,
} from '../components/ui';

const EXPORTS = [
  { id: 'reservations', label: 'Reservations', hint: 'One row per reservation arriving in the period — status, channel, guest, unit type, totals and balance.' },
  { id: 'revenue', label: 'Revenue by day', hint: 'Daily arrivals, departures, room nights sold, occupancy, room revenue, ADR and RevPAR.' },
  { id: 'occupancy', label: 'Occupancy by type', hint: 'Per date × unit type: units, sold, occupancy %, arrivals and departures.' },
  { id: 'channels', label: 'Channel performance', hint: 'Bookings, room nights, room revenue, commission, net revenue and share per channel.' },
] as const;

export default function ReportsPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [period, setPeriod, setDays] = usePeriod(today, 30);
  const canExport = can('reports:export');
  const [exporting, setExporting] = useState<string | null>(null);

  const { data, error, loading, initialLoading, reload } = useAsync(
    () => api<ReportSummary>('/reports/summary', { query: { from: period.from, to: period.to } }),
    [period.from, period.to],
  );

  const preset = period.to === today && period.from === addDays(today, -6) ? '7' : period.to === today && period.from === addDays(today, -29) ? '30' : period.to === today && period.from === addDays(today, -89) ? '90' : '';

  const doExport = async (report: (typeof EXPORTS)[number]['id']) => {
    setExporting(report);
    try {
      const name = await saveExport('/reports/export', { report, from: period.from, to: period.to }, `lunja-${report}-${period.from}-${period.to}.csv`);
      toast.success('Export downloaded', name);
    } catch (err) {
      toast.error('Export failed', errorMessage(err));
    } finally {
      setExporting(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Reports"
        subtitle={`Management reporting with explicit metric definitions · timezone ${tz} · generated ${data ? formatDateTime(data.generatedAt, tz) : '—'}`}
        actions={
          canExport ? (
            <Button variant="primary" icon={FileSpreadsheet} disabled={!data} onClick={() => void doExport('reservations')} loading={exporting === 'reservations'}>
              Export reservations CSV
            </Button>
          ) : null
        }
      />

      <Card className="mb-4 flex flex-wrap items-center gap-2 p-3">
        <SegmentedControl
          options={[{ id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: '90', label: '90 days' }]}
          value={preset}
          onChange={(v) => v && setDays(Number(v))}
          size="sm"
        />
        <span className="mx-1 inline-flex items-center gap-1.5 text-xs text-ink-500"><CalendarDays size={13} aria-hidden /> Period</span>
        <Input type="date" className="h-8 w-[142px] text-xs" value={period.from} max={period.to} onChange={(e) => e.target.value && setPeriod({ ...period, from: e.target.value })} aria-label="From date" />
        <span className="text-xs text-ink-400">→</span>
        <Input type="date" className="h-8 w-[142px] text-xs" value={period.to} min={period.from} onChange={(e) => e.target.value && setPeriod({ ...period, to: e.target.value })} aria-label="To date" />
        <span className="ml-auto text-xs text-ink-400">{loading ? 'Refreshing…' : `${data?.daily.length ?? 0} days in period`}</span>
      </Card>

      {initialLoading ? (
        <Card><LoadingBlock label="Building report…" /></Card>
      ) : error && !data ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : !data ? (
        <Card><EmptyState icon={BarChart3} title="No report data" description="Choose a period to generate the management report." /></Card>
      ) : (
        <div className={cn('space-y-4', loading && 'opacity-80')}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-6">
            <KpiCard label="Occupancy" value={`${data.kpis.occupancyPercent}%`} icon={TrendingUp} tone="primary" hint={`${data.kpis.roomNightsSold} of ${data.kpis.roomNightsAvailable} room-nights`} />
            <KpiCard label="ADR" value={formatMoney(data.kpis.adrMinor)} hint="room revenue ÷ room-nights sold" />
            <KpiCard label="RevPAR" value={formatMoney(data.kpis.revparMinor)} hint="room revenue ÷ room-nights available" />
            <KpiCard label="Room revenue" value={formatMoneyCompact(data.kpis.roomRevenueMinor)} icon={BarChart3} tone="primary" hint={`Total incl. taxes & extras ${formatMoney(data.kpis.totalRevenueMinor)}`} />
            <KpiCard label="Collected" value={formatMoneyCompact(data.kpis.collectedMinor)} tone="success" hint="net payments received" />
            <KpiCard label="Outstanding" value={formatMoneyCompact(data.kpis.outstandingMinor)} tone={data.kpis.outstandingMinor > 0 ? 'warn' : 'default'} hint="open balances (active stays)" />
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Bookings created</div><div className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{data.kpis.bookings}</div></Card>
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Cancelled</div><div className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{data.kpis.cancelled}</div><div className="text-[11px] text-ink-500">{data.kpis.cancellationPercent}% of bookings</div></Card>
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">No-shows</div><div className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{data.kpis.noShows}</div></Card>
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Avg lead time</div><div className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{data.kpis.avgLeadTimeDays} d</div><div className="text-[11px] text-ink-500">booking → arrival</div></Card>
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Avg length of stay</div><div className="mt-1 text-xl font-extrabold tabular-nums text-ink-900">{data.kpis.avgLengthOfStay} n</div><div className="text-[11px] text-ink-500">arrivals in period</div></Card>
            <Card className="p-3"><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Period</div><div className="mt-1 text-[13px] font-extrabold text-ink-900">{formatDate(period.from, { weekday: false })} → {formatDate(period.to, { weekday: false })}</div><div className="text-[11px] text-ink-500">{formatDate(period.from, { year: true, weekday: false })}</div></Card>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <SectionCard title="Daily occupancy & room revenue" subtitle="Bars: room revenue · line: occupancy %" className="xl:col-span-2">
              <TrendChart
                data={data.daily.map((d) => ({ label: d.date, value: d.roomRevenueMinor, secondary: d.occupancyPercent }))}
                formatValue={(v) => formatMoneyCompact(v, data.currency)}
                height={260}
              />
            </SectionCard>
            <SectionCard title="Revenue share by channel" subtitle="Arrival-date room revenue in period">
              {data.revenueByChannel.length === 0 ? (
                <p className="text-[13px] text-ink-500">No revenue in this period.</p>
              ) : (
                <>
                  <HBarList
                    items={data.revenueByChannel.map((c) => ({
                      label: c.channelName,
                      value: c.roomRevenueMinor,
                      display: formatMoney(c.roomRevenueMinor, data.currency),
                      sub: `${c.bookings} booking${c.bookings === 1 ? '' : 's'} · ${c.sharePercent}% share · net ${formatMoney(c.netRevenueMinor, data.currency)}`,
                    }))}
                  />
                  <div className="mt-4 rounded-lg bg-canvas p-3 text-[11.5px] text-ink-500">
                    Commission in period: <strong className="text-ink-800">{formatMoney(data.revenueByChannel.reduce((s, c) => s + c.commissionMinor, 0), data.currency)}</strong>. OTA commissions are recorded per channel; direct channels carry 0%.
                  </div>
                </>
              )}
            </SectionCard>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
            <SectionCard title="Revenue by channel" subtitle="Arrival-date room revenue" className="xl:col-span-2" noPadding>
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Channel</th>
                      <th className="th text-right">Bookings</th>
                      <th className="th text-right">Room nights</th>
                      <th className="th text-right">Room revenue</th>
                      <th className="th text-right">Commission</th>
                      <th className="th text-right">Net revenue</th>
                      <th className="th text-right">Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.revenueByChannel.map((c) => (
                      <tr key={c.channelCode}>
                        <td className="td font-semibold text-ink-900">{c.channelName}<div className="font-mono text-[11px] font-normal text-ink-500">{c.channelCode}</div></td>
                        <td className="td text-right tabular-nums">{c.bookings}</td>
                        <td className="td text-right tabular-nums">{c.roomNights}</td>
                        <td className="td text-right font-semibold tabular-nums">{formatMoney(c.roomRevenueMinor, data.currency)}</td>
                        <td className="td text-right tabular-nums text-ink-600">{formatMoney(c.commissionMinor, data.currency)}</td>
                        <td className="td text-right font-semibold tabular-nums text-success-700">{formatMoney(c.netRevenueMinor, data.currency)}</td>
                        <td className="td text-right tabular-nums">{c.sharePercent}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard title="CSV exports" subtitle={canExport ? 'Opens in Excel — UTF-8, formula-injection safe' : 'Your role cannot export reports'}>
              <div className="space-y-2">
                {EXPORTS.map((x) => (
                  <div key={x.id} className="rounded-xl border border-ink-200 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[13px] font-bold text-ink-900">{x.label}</div>
                      <Button size="sm" icon={Download} disabled={!canExport} loading={exporting === x.id} onClick={() => void doExport(x.id)}>CSV</Button>
                    </div>
                    <p className="mt-1 text-[11.5px] leading-snug text-ink-500">{x.hint}</p>
                  </div>
                ))}
              </div>
            </SectionCard>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionCard title="Revenue by unit type" subtitle="Arrival-date room revenue" noPadding>
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse">
                  <thead>
                    <tr><th className="th">Unit type</th><th className="th text-right">Bookings</th><th className="th text-right">Room nights</th><th className="th text-right">Room revenue</th><th className="th text-right">ADR</th></tr>
                  </thead>
                  <tbody>
                    {data.revenueByUnitType.map((t) => (
                      <tr key={t.unitTypeId}>
                        <td className="td font-semibold text-ink-900">{localized(t.name)}<div className="font-mono text-[11px] font-normal text-ink-500">{t.code}</div></td>
                        <td className="td text-right tabular-nums">{t.bookings}</td>
                        <td className="td text-right tabular-nums">{t.roomNights}</td>
                        <td className="td text-right font-semibold tabular-nums">{formatMoney(t.roomRevenueMinor, data.currency)}</td>
                        <td className="td text-right tabular-nums">{formatMoney(t.adrMinor, data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>

            <SectionCard title="Revenue by rate plan" subtitle="Which commercial offers guests choose" noPadding>
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[420px] border-collapse">
                  <thead>
                    <tr><th className="th">Rate plan</th><th className="th text-right">Bookings</th><th className="th text-right">Room revenue</th></tr>
                  </thead>
                  <tbody>
                    {data.revenueByRatePlan.map((r) => (
                      <tr key={r.ratePlanCode}>
                        <td className="td font-semibold text-ink-900">{localized(r.name)}<div className="font-mono text-[11px] font-normal text-ink-500">{r.ratePlanCode}</div></td>
                        <td className="td text-right tabular-nums">{r.bookings}</td>
                        <td className="td text-right font-semibold tabular-nums">{formatMoney(r.revenueMinor, data.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          </div>

          <SectionCard title="Metric definitions" subtitle="How each number on this page is computed" action={<BookOpen size={14} className="text-ink-400" aria-hidden />}>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 text-[12.5px] md:grid-cols-2">
              {Object.entries(data.definitions).map(([key, text]) => (
                <div key={key} className="border-b border-ink-100 pb-2">
                  <dt className="font-bold text-ink-800">{key.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</dt>
                  <dd className="mt-0.5 leading-snug text-ink-500">{text}</dd>
                </div>
              ))}
            </dl>
          </SectionCard>
        </div>
      )}
    </div>
  );
}
