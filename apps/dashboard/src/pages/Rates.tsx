import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarCog, ChevronLeft, ChevronRight, Pencil, Plus, RotateCcw, Tag, TicketPercent, Wand2 } from 'lucide-react';
import type { LocalizedText, PromotionRow, RateCalendarCell, RateCalendarRow, RatePlanAdmin, UnitTypeAdmin } from '@lunja/contracts';
import { MEAL_PLANS } from '@lunja/contracts';
import { MEAL_PLAN_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDate, formatMoney, localized, minorToMadInput, parseMadToMinor, todayInTz } from '../lib/format';
import { useAsync, useTabParam } from '../lib/hooks';
import { Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  SectionCard,
  Select,
  Skeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const TABS = ['plans', 'calendar', 'promotions'] as const;

export default function RatesPage() {
  const [tab, setTab] = useTabParam(TABS, 'plans');
  const { can } = useAuth();
  const canWrite = can('rates:write');
  const plans = useAsync(() => api<RatePlanAdmin[]>('/rates/plans'), []);
  const promotions = useAsync(() => api<PromotionRow[]>('/promotions'), []);
  const unitTypes = useAsync(() => api<UnitTypeAdmin[]>('/unit-types'), []);

  return (
    <div>
      <PageHeader
        title="Rates & offers"
        subtitle="Rate plans, the day-by-day rate calendar and promotions. Every change is audited; confirmed bookings keep their price snapshot."
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'plans', label: 'Rate plans', icon: Tag, count: plans.data?.length },
          { id: 'calendar', label: 'Rate calendar', icon: CalendarCog },
          { id: 'promotions', label: 'Promotions', icon: TicketPercent, count: promotions.data?.length },
        ]}
      />
      {tab === 'plans' ? <PlansTab data={plans} canWrite={canWrite} /> : null}
      {tab === 'calendar' ? <CalendarTab unitTypes={unitTypes.data ?? []} plans={(plans.data ?? []).filter((p) => p.active)} canWrite={canWrite} /> : null}
      {tab === 'promotions' ? <PromotionsTab data={promotions} canWrite={canWrite} /> : null}
    </div>
  );
}

/* ───────────────────────── Rate plans ───────────────────────── */

const EMPTY_PLAN = {
  code: '',
  nameFr: '',
  nameEn: '',
  nameAr: '',
  descriptionFr: '',
  descriptionEn: '',
  descriptionAr: '',
  mealPlan: 'room_only',
  modifierPercent: '0',
  adjustmentMinor: '0',
  refundable: true,
  cancellationHours: '48',
  penaltyPercent: '0',
  minStay: '1',
  active: true,
};

function PlansTab({ data, canWrite }: { data: ReturnType<typeof useAsync<RatePlanAdmin[]>>; canWrite: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<RatePlanAdmin | null>(null);
  const [form, setForm] = useState(EMPTY_PLAN);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_PLAN);
    setErrors({});
    setOpen(true);
  };
  const openEdit = (p: RatePlanAdmin) => {
    setEditing(p);
    setForm({
      code: p.code,
      nameFr: p.name.fr,
      nameEn: p.name.en,
      nameAr: p.name.ar,
      descriptionFr: p.description.fr,
      descriptionEn: p.description.en,
      descriptionAr: p.description.ar,
      mealPlan: p.mealPlan,
      modifierPercent: String(p.modifierPercent),
      adjustmentMinor: minorToMadInput(p.adjustmentMinor),
      refundable: p.refundable,
      cancellationHours: String(p.cancellationHours),
      penaltyPercent: String(p.penaltyPercent),
      minStay: String(p.minStay),
      active: p.active,
    });
    setErrors({});
    setOpen(true);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const adjustment = parseMadToMinor(form.adjustmentMinor || '0');
    if (adjustment === null) {
      setErrors({ adjustmentMinor: 'Enter a valid MAD amount' });
      return;
    }
    const body = {
      code: form.code.trim().toLowerCase(),
      nameFr: form.nameFr.trim(),
      nameEn: form.nameEn.trim(),
      nameAr: form.nameAr.trim(),
      descriptionFr: form.descriptionFr.trim() || null,
      descriptionEn: form.descriptionEn.trim() || null,
      descriptionAr: form.descriptionAr.trim() || null,
      mealPlan: form.mealPlan,
      modifierPercent: Number(form.modifierPercent || 0),
      adjustmentMinor: adjustment,
      refundable: form.refundable,
      cancellationHours: Number(form.cancellationHours || 0),
      penaltyPercent: Number(form.penaltyPercent || 0),
      minStay: Number(form.minStay || 1),
      active: form.active,
    };
    setSaving(true);
    setErrors({});
    try {
      if (editing) await api(`/rates/plans/${editing.id}`, { method: 'PATCH', body });
      else await api('/rates/plans', { method: 'POST', body });
      toast.success(editing ? 'Rate plan updated' : 'Rate plan created', body.nameEn);
      setOpen(false);
      data.reload();
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not save the rate plan', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (data.initialLoading) return <Card><LoadingBlock label="Loading rate plans…" /></Card>;
  if (data.error && !data.data) return <Card><ErrorState error={data.error} onRetry={data.reload} /></Card>;

  return (
    <>
      <SectionCard
        title="Rate plans"
        subtitle="Base pricing = unit-type base rate × (1 + modifier %) + adjustment. Calendar dates override the result."
        noPadding
        action={canWrite ? <Button variant="primary" icon={Plus} onClick={openCreate}>New rate plan</Button> : null}
      >
        {(data.data ?? []).length === 0 ? (
          <EmptyState icon={Tag} title="No rate plans yet" description="Create a flexible and a non-refundable rate plan to start selling." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Plan</th>
                  <th className="th">Meal plan</th>
                  <th className="th text-right">Modifier</th>
                  <th className="th text-right">Adjustment</th>
                  <th className="th">Cancellation</th>
                  <th className="th text-right">Min stay</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(data.data ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-primary-50/30">
                    <td className="td">
                      <div className="font-bold text-ink-900">{p.name.en || p.name.fr}</div>
                      <div className="font-mono text-[13px] text-ink-500">{p.code}</div>
                    </td>
                    <td className="td">{MEAL_PLAN_LABELS[p.mealPlan]}</td>
                    <td className="td text-right tabular-nums">{p.modifierPercent > 0 ? '+' : ''}{p.modifierPercent}%</td>
                    <td className="td text-right tabular-nums">{p.adjustmentMinor === 0 ? '—' : `${p.adjustmentMinor > 0 ? '+' : ''}${formatMoney(p.adjustmentMinor)}`}</td>
                    <td className="td">
                      {p.refundable ? (
                        <span className="text-success-700">Refundable · free until {p.cancellationHours} h before</span>
                      ) : (
                        <span className="text-clay-600">Non-refundable{p.penaltyPercent ? ` · ${p.penaltyPercent}% penalty` : ''}</span>
                      )}
                    </td>
                    <td className="td text-right tabular-nums">{p.minStay} {p.minStay === 1 ? 'night' : 'nights'}</td>
                    <td className="td"><Badge tone={p.active ? 'success' : 'neutral'}>{p.active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="td text-right">
                      {canWrite ? (
                        <Button size="sm" icon={Pencil} onClick={() => openEdit(p)}>Edit</Button>
                      ) : (
                        <span className="text-xs text-ink-400">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal
        open={open}
        onClose={() => !saving && setOpen(false)}
        title={editing ? `Edit rate plan — ${editing.name.en}` : 'New rate plan'}
        size="lg"
        busy={saving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={saving}>{editing ? 'Save changes' : 'Create rate plan'}</Button>
          </>
        }
      >
        <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Code" required error={errors.code} hint="lowercase, a-z 0-9 _">
            <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} disabled={Boolean(editing)} placeholder="flex_plus" aria-invalid={Boolean(errors.code)} />
          </Field>
          <Field label="Meal plan">
            <Select value={form.mealPlan} onChange={(e) => setForm({ ...form, mealPlan: e.target.value })}>
              {MEAL_PLANS.map((m) => (
                <option key={m} value={m}>{MEAL_PLAN_LABELS[m]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Name (FR)" required error={errors.nameFr}>
            <Input value={form.nameFr} onChange={(e) => setForm({ ...form, nameFr: e.target.value })} />
          </Field>
          <Field label="Name (EN)" required error={errors.nameEn}>
            <Input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} />
          </Field>
          <Field label="Name (AR)" required error={errors.nameAr} className="sm:col-span-2">
            <Input dir="rtl" value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} />
          </Field>
          <Field label="Modifier %" hint="Negative = discount, e.g. -10">
            <Input type="number" step="0.01" value={form.modifierPercent} onChange={(e) => setForm({ ...form, modifierPercent: e.target.value })} />
          </Field>
          <Field label="Adjustment (MAD / night)" error={errors.adjustmentMinor} hint="Added after the modifier, e.g. breakfast supplement">
            <Input type="number" step="0.01" value={form.adjustmentMinor} onChange={(e) => setForm({ ...form, adjustmentMinor: e.target.value })} />
          </Field>
          <Field label="Cancellation hours" hint="Free cancellation window before check-in">
            <Input type="number" min="0" value={form.cancellationHours} onChange={(e) => setForm({ ...form, cancellationHours: e.target.value })} />
          </Field>
          <Field label="Penalty %" hint="Applied on late cancellation when refundable">
            <Input type="number" min="0" max="100" value={form.penaltyPercent} onChange={(e) => setForm({ ...form, penaltyPercent: e.target.value })} />
          </Field>
          <Field label="Minimum stay (nights)">
            <Input type="number" min="1" value={form.minStay} onChange={(e) => setForm({ ...form, minStay: e.target.value })} />
          </Field>
          <div className="flex items-end gap-5 pb-1">
            <Checkbox checked={form.refundable} onChange={(v) => setForm({ ...form, refundable: v })} label="Refundable" />
            <Checkbox checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Active" />
          </div>
          <Field label="Description (FR)" className="sm:col-span-2">
            <Textarea rows={2} value={form.descriptionFr} onChange={(e) => setForm({ ...form, descriptionFr: e.target.value })} />
          </Field>
          <Field label="Description (EN)" className="sm:col-span-2">
            <Textarea rows={2} value={form.descriptionEn} onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })} />
          </Field>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Modal>
    </>
  );
}

/* ───────────────────────── Rate calendar ───────────────────────── */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function CalendarTab({ unitTypes, plans, canWrite }: { unitTypes: UnitTypeAdmin[]; plans: RatePlanAdmin[]; canWrite: boolean }) {
  const user = useSessionUser();
  const toast = useToast();
  const today = todayInTz(user.property.timezone);
  const [unitTypeId, setUnitTypeId] = useState('');
  const [ratePlanId, setRatePlanId] = useState('');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 29));

  useEffect(() => {
    if (!unitTypeId && unitTypes.length) setUnitTypeId(unitTypes[0].id);
  }, [unitTypes, unitTypeId]);
  useEffect(() => {
    if (!ratePlanId && plans.length) setRatePlanId(plans[0].id);
  }, [plans, ratePlanId]);

  const query = useMemo(() => ({ unitTypeId, ratePlanId, from, to }), [unitTypeId, ratePlanId, from, to]);
  const { data, error, loading, initialLoading, reload } = useAsync(
    () => api<RateCalendarRow[]>('/rates/calendar', { query }),
    [query.unitTypeId, query.ratePlanId, query.from, query.to],
    { enabled: Boolean(unitTypeId && ratePlanId) },
  );
  const row = data?.[0];
  const plan = plans.find((p) => p.id === ratePlanId);
  const unitType = unitTypes.find((u) => u.id === unitTypeId);

  const shift = (days: number) => {
    const span = Math.max(1, Math.min(62, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1));
    setFrom(addDays(from, days));
    setTo(addDays(from, days + span - 1));
  };

  const [edit, setEdit] = useState<{ open: boolean; cell: RateCalendarCell | null }>({ open: false, cell: null });
  const [bulk, setBulk] = useState(false);

  return (
    <>
      <Card className="mb-4 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Unit type">
          <Select value={unitTypeId} onChange={(e) => setUnitTypeId(e.target.value)}>
            {unitTypes.map((u) => (
              <option key={u.id} value={u.id}>{localized(u.name)}</option>
            ))}
          </Select>
        </Field>
        <Field label="Rate plan">
          <Select value={ratePlanId} onChange={(e) => setRatePlanId(e.target.value)}>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>{localized(p.name)}</option>
            ))}
          </Select>
        </Field>
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </Field>
        <Field label="To" hint="Maximum range: 62 days">
          <Input type="date" value={to} min={from} max={addDays(from, 61)} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </Field>
        <div className="flex items-end gap-1.5">
          <Button size="sm" icon={ChevronLeft} onClick={() => shift(-14)} aria-label="Previous period" />
          <Button size="sm" onClick={() => { setFrom(today); setTo(addDays(today, 29)); }}>Today</Button>
          <Button size="sm" onClick={() => shift(14)} aria-label="Next period"><ChevronRight size={14} aria-hidden /></Button>
        </div>
      </Card>

      {canWrite && row ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-clay-500" /> Calendar override</span>
            <span>Base formula: {formatMoney(row.baseRateMinor)} → computed {formatMoney(cellComputed(row))} / night</span>
          </div>
          <Button variant="primary" icon={Wand2} onClick={() => setBulk(true)}>Bulk edit range</Button>
        </div>
      ) : null}

      {initialLoading ? (
        <Card className="p-4"><Skeleton className="h-[360px] w-full" /></Card>
      ) : error && !row ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : !row ? (
        <Card><EmptyState icon={CalendarCog} title="Choose a unit type and rate plan" description="Select a combination above to load its day-by-day pricing." /></Card>
      ) : (
        <Card className={cn('p-3', loading && 'opacity-70')}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {row.cells.map((cell, idx) => {
              const dow = new Date(`${cell.date}T00:00:00Z`).getUTCDay();
              const label = WEEKDAYS[(dow + 6) % 7];
              const isToday = cell.date === today;
              return (
                <button
                  key={cell.date}
                  type="button"
                  disabled={!canWrite}
                  onClick={() => setEdit({ open: true, cell })}
                  className={cn(
                    'rounded-xl border px-2.5 py-2 text-left transition-colors',
                    idx === 0 && 'col-start-auto',
                    cell.closed ? 'border-ink-200 bg-ink-100/70' : cell.isOverride ? 'border-clay-500/40 bg-clay-100/40' : 'border-ink-200 bg-white',
                    isToday && 'ring-2 ring-primary-500 ring-offset-1',
                    canWrite && 'hover:border-primary-500 hover:bg-primary-50/40',
                  )}
                  title={canWrite ? 'Click to edit this day' : undefined}
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">{label}</span>
                    <span className={cn('text-[13px] font-semibold tabular-nums', isToday ? 'text-primary-700' : 'text-ink-500')}>{formatDate(cell.date, { weekday: false })}</span>
                  </div>
                  <div className={cn('mt-1 text-[15px] font-extrabold tabular-nums', cell.closed ? 'text-ink-400 line-through' : 'text-ink-900')}>
                    {formatMoney(cell.priceMinor)}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {cell.isOverride ? <span className="rounded bg-clay-500/15 px-1.5 py-0.5 text-[13px] font-bold text-clay-600">override</span> : null}
                    {cell.closed ? <span className="rounded bg-ink-200 px-1.5 py-0.5 text-[13px] font-bold text-ink-600">closed</span> : null}
                    {cell.minStay && cell.minStay > 1 ? <span className="rounded bg-warn-100 px-1.5 py-0.5 text-[13px] font-bold text-warn-700">min {cell.minStay}n</span> : null}
                    {cell.maxStay ? <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[13px] font-bold text-ink-600">max {cell.maxStay}n</span> : null}
                    {cell.closedToArrival ? <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[13px] font-bold text-ink-600">CTA</span> : null}
                    {cell.closedToDeparture ? <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[13px] font-bold text-ink-600">CTD</span> : null}
                  </div>
                </button>
              );
            })}
          </div>
          {!canWrite ? <p className="mt-3 text-xs text-ink-500">Your role can view rates but not change them.</p> : null}
        </Card>
      )}

      {edit.open && edit.cell ? (
        <CalendarEditModal
          mode="single"
          unitTypeId={unitTypeId}
          unitTypeName={unitType ? localized(unitType.name) : ''}
          ratePlanId={ratePlanId}
          ratePlanName={plan ? localized(plan.name) : ''}
          cell={edit.cell}
          from={from}
          to={to}
          onClose={() => setEdit({ open: false, cell: null })}
          onSaved={() => { setEdit({ open: false, cell: null }); toast.success('Rate updated', formatDate(edit.cell!.date)); reload(); }}
        />
      ) : null}
      {bulk ? (
        <CalendarEditModal
          mode="bulk"
          unitTypeId={unitTypeId}
          unitTypeName={unitType ? localized(unitType.name) : ''}
          ratePlanId={ratePlanId}
          ratePlanName={plan ? localized(plan.name) : ''}
          cell={null}
          from={from}
          to={to}
          onClose={() => setBulk(false)}
          onSaved={(n) => { setBulk(false); toast.success('Rate calendar updated', `${n} day(s) affected`); reload(); }}
        />
      ) : null}
    </>
  );
}

function cellComputed(row: RateCalendarRow): number {
  return row.cells[0]?.computedPriceMinor ?? row.baseRateMinor;
}

function CalendarEditModal({
  mode,
  unitTypeId,
  unitTypeName,
  ratePlanId,
  ratePlanName,
  cell,
  from,
  to,
  onClose,
  onSaved,
}: {
  mode: 'single' | 'bulk';
  unitTypeId: string;
  unitTypeName: string;
  ratePlanId: string;
  ratePlanName: string;
  cell: RateCalendarCell | null;
  from: string;
  to: string;
  onClose: () => void;
  onSaved: (updated: number) => void;
}) {
  const toast = useToast();
  const [dateFrom, setDateFrom] = useState(cell?.date ?? from);
  const [dateTo, setDateTo] = useState(cell?.date ?? to);
  const [price, setPrice] = useState(cell ? minorToMadInput(cell.isOverride ? cell.priceMinor : cell.priceMinor) : '');
  const [closed, setClosed] = useState<'keep' | 'open' | 'closed'>(cell ? (cell.closed ? 'closed' : 'open') : 'keep');
  const [minStay, setMinStay] = useState(cell?.minStay ? String(cell.minStay) : '');
  const [maxStay, setMaxStay] = useState(cell?.maxStay ? String(cell.maxStay) : '');
  const [cta, setCta] = useState<'keep' | 'yes' | 'no'>(cell ? (cell.closedToArrival ? 'yes' : 'no') : 'keep');
  const [ctd, setCtd] = useState<'keep' | 'yes' | 'no'>(cell ? (cell.closedToDeparture ? 'yes' : 'no') : 'keep');
  const [reset, setReset] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const body: Record<string, unknown> = { unitTypeId, ratePlanId, dateFrom, dateTo, reset };
    if (reset) {
      // only send reset
    } else {
      if (price.trim() !== '') {
        const minor = parseMadToMinor(price);
        if (minor === null) {
          setErrors({ price: 'Enter a valid MAD amount' });
          return;
        }
        body.priceMinor = minor;
      }
      if (closed !== 'keep') body.closed = closed === 'closed';
      if (minStay.trim() !== '') body.minStay = Number(minStay);
      else if (mode === 'single' && cell?.minStay) body.minStay = null;
      if (maxStay.trim() !== '') body.maxStay = Number(maxStay);
      else if (mode === 'single' && cell?.maxStay) body.maxStay = null;
      if (cta !== 'keep') body.closedToArrival = cta === 'yes';
      if (ctd !== 'keep') body.closedToDeparture = ctd === 'yes';
      if (body.priceMinor === undefined && body.closed === undefined && body.minStay === undefined && body.maxStay === undefined && body.closedToArrival === undefined && body.closedToDeparture === undefined) {
        setErrors({ price: 'Set at least a price or a restriction, or choose Reset.' });
        return;
      }
    }
    setSaving(true);
    setErrors({});
    try {
      const res = await api<{ updated: number }>('/rates/calendar', { method: 'PUT', body });
      onSaved(res.updated);
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not update the rate calendar', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={mode === 'single' ? `Edit night of ${formatDate(dateFrom)}` : 'Bulk edit rate calendar'}
      description={`${unitTypeName} · ${ratePlanName}`}
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={saving}>{reset ? 'Reset overrides' : 'Apply changes'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="From" required>
          <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); if (e.target.value > dateTo) setDateTo(e.target.value); }} />
        </Field>
        <Field label="To" required>
          <Input type="date" value={dateTo} min={dateFrom} onChange={(e) => setDateTo(e.target.value)} />
        </Field>
        <Field label="Price per night (MAD)" error={errors.price} hint="Leave empty to keep the formula price (or the existing override)">
          <Input type="number" step="0.01" min="0" value={price} onChange={(e) => setPrice(e.target.value)} disabled={reset} placeholder="e.g. 1650" />
        </Field>
        <Field label="Sale status">
          <Select value={closed} onChange={(e) => setClosed(e.target.value as typeof closed)} disabled={reset}>
            <option value="keep">Keep existing</option>
            <option value="open">Open for sale</option>
            <option value="closed">Closed</option>
          </Select>
        </Field>
        <Field label="Min stay (nights)">
          <Input type="number" min="1" max="60" value={minStay} onChange={(e) => setMinStay(e.target.value)} disabled={reset} placeholder="No restriction" />
        </Field>
        <Field label="Max stay (nights)">
          <Input type="number" min="1" max="120" value={maxStay} onChange={(e) => setMaxStay(e.target.value)} disabled={reset} placeholder="No restriction" />
        </Field>
        <Field label="Closed to arrival (CTA)">
          <Select value={cta} onChange={(e) => setCta(e.target.value as typeof cta)} disabled={reset}>
            <option value="keep">Keep existing</option>
            <option value="no">Arrival allowed</option>
            <option value="yes">No arrival on these dates</option>
          </Select>
        </Field>
        <Field label="Closed to departure (CTD)">
          <Select value={ctd} onChange={(e) => setCtd(e.target.value as typeof ctd)} disabled={reset}>
            <option value="keep">Keep existing</option>
            <option value="no">Departure allowed</option>
            <option value="yes">No departure on these dates</option>
          </Select>
        </Field>
        <div className="rounded-lg border border-clay-500/30 bg-clay-100/40 p-3 sm:col-span-2">
          <Checkbox checked={reset} onChange={(v) => setReset(v)} label="Reset overrides for this range (falls back to the base formula and removes restrictions)" />
        </div>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

/* ───────────────────────── Promotions ───────────────────────── */

const EMPTY_PROMO = {
  code: '',
  name: '',
  description: '',
  discountType: 'percent' as 'percent' | 'fixed',
  discountValue: '10',
  validFrom: '',
  validTo: '',
  minNights: '1',
  maxUses: '',
  active: true,
};

function PromotionsTab({ data, canWrite }: { data: ReturnType<typeof useAsync<PromotionRow[]>>; canWrite: boolean }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<PromotionRow | null>(null);
  const [form, setForm] = useState(EMPTY_PROMO);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const openCreate = () => { setEditing(null); setForm(EMPTY_PROMO); setErrors({}); setOpen(true); };
  const openEdit = (p: PromotionRow) => {
    setEditing(p);
    setForm({
      code: p.code,
      name: p.name,
      description: p.description ?? '',
      discountType: p.discountType,
      discountValue: p.discountType === 'fixed' ? minorToMadInput(p.discountValue) : String(p.discountValue),
      validFrom: p.validFrom ?? '',
      validTo: p.validTo ?? '',
      minNights: String(p.minNights),
      maxUses: p.maxUses ? String(p.maxUses) : '',
      active: p.active,
    });
    setErrors({});
    setOpen(true);
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    let value: number;
    if (form.discountType === 'fixed') {
      const minor = parseMadToMinor(form.discountValue);
      if (minor === null || minor <= 0) { setErrors({ discountValue: 'Enter a valid MAD amount' }); return; }
      value = minor;
    } else {
      value = Math.round(Number(form.discountValue));
      if (!Number.isFinite(value) || value < 1 || value > 100) { setErrors({ discountValue: 'Enter a percentage between 1 and 100' }); return; }
    }
    const body = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      description: form.description.trim() || null,
      discountType: form.discountType,
      discountValue: value,
      validFrom: form.validFrom || null,
      validTo: form.validTo || null,
      minNights: Number(form.minNights || 1),
      maxUses: form.maxUses.trim() ? Number(form.maxUses) : null,
      active: form.active,
    };
    setSaving(true);
    setErrors({});
    try {
      if (editing) await api(`/promotions/${editing.id}`, { method: 'PATCH', body });
      else await api('/promotions', { method: 'POST', body });
      toast.success(editing ? 'Promotion updated' : 'Promotion created', body.code);
      setOpen(false);
      data.reload();
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not save the promotion', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (data.initialLoading) return <Card><LoadingBlock label="Loading promotions…" /></Card>;
  if (data.error && !data.data) return <Card><ErrorState error={data.error} onRetry={data.reload} /></Card>;

  return (
    <>
      <SectionCard
        title="Promotions"
        subtitle="Codes guests can enter at checkout. Discount is applied to the room subtotal before VAT; usage is counted on confirmed bookings."
        noPadding
        action={canWrite ? <Button variant="primary" icon={Plus} onClick={openCreate}>New promotion</Button> : null}
      >
        {(data.data ?? []).length === 0 ? (
          <EmptyState icon={TicketPercent} title="No promotions" description="Create a code such as LUNJA10 for long-stay discounts." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Code</th>
                  <th className="th">Discount</th>
                  <th className="th">Validity</th>
                  <th className="th text-right">Min nights</th>
                  <th className="th text-right">Used / max</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(data.data ?? []).map((p) => (
                  <tr key={p.id} className="hover:bg-primary-50/30">
                    <td className="td">
                      <div className="font-mono text-[15px] font-bold text-ink-900">{p.code}</div>
                      <div className="text-[13px] text-ink-500">{p.name}</div>
                    </td>
                    <td className="td font-semibold">{p.discountType === 'percent' ? `${p.discountValue}%` : formatMoney(p.discountValue)}</td>
                    <td className="td text-xs text-ink-600">
                      {p.validFrom || p.validTo ? `${p.validFrom ? formatDate(p.validFrom) : 'Any'} → ${p.validTo ? formatDate(p.validTo) : 'Any'}` : 'Always valid'}
                    </td>
                    <td className="td text-right tabular-nums">{p.minNights}</td>
                    <td className="td text-right tabular-nums">{p.usedCount} / {p.maxUses ?? '∞'}</td>
                    <td className="td"><Badge tone={p.active ? 'success' : 'neutral'}>{p.active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="td text-right">
                      {canWrite ? <Button size="sm" icon={Pencil} onClick={() => openEdit(p)}>Edit</Button> : <span className="text-xs text-ink-400">Read only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <Modal
        open={open}
        onClose={() => !saving && setOpen(false)}
        title={editing ? `Edit promotion — ${editing.code}` : 'New promotion'}
        size="lg"
        busy={saving}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
            <Button variant="primary" onClick={() => void submit()} loading={saving}>{editing ? 'Save changes' : 'Create promotion'}</Button>
          </>
        }
      >
        <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Code" required error={errors.code} hint="Guests type this at checkout (case-insensitive)">
            <Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="LUNJA10" />
          </Field>
          <Field label="Name" required error={errors.name}>
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Long stay — 10% off" />
          </Field>
          <Field label="Discount type">
            <Select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value as 'percent' | 'fixed', discountValue: e.target.value === 'percent' ? '10' : '300' })}>
              <option value="percent">Percentage of room subtotal</option>
              <option value="fixed">Fixed amount (MAD)</option>
            </Select>
          </Field>
          <Field label={form.discountType === 'percent' ? 'Discount (%)' : 'Discount (MAD)'} required error={errors.discountValue}>
            <Input type="number" step={form.discountType === 'percent' ? '1' : '0.01'} min="0" value={form.discountValue} onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
          </Field>
          <Field label="Valid from" hint="Optional — arrival date">
            <Input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} />
          </Field>
          <Field label="Valid to" hint="Optional — last stay night">
            <Input type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          </Field>
          <Field label="Minimum nights">
            <Input type="number" min="1" max="60" value={form.minNights} onChange={(e) => setForm({ ...form, minNights: e.target.value })} />
          </Field>
          <Field label="Maximum uses" hint="Leave empty for unlimited">
            <Input type="number" min="1" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </Field>
          <div><Checkbox checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Active" /></div>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>
      </Modal>
    </>
  );
}

// keep unused icon imports referenced for tree-shaking clarity
void RotateCcw;
void (null as unknown as LocalizedText);
