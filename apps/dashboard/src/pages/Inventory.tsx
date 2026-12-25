import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Ban, Boxes, Building2, CalendarOff, DoorOpen, Layers, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { BLOCK_KINDS, HOUSEKEEPING_STATUSES, UNIT_STATUSES, type BlockKind, type BlockRow, type HousekeepingStatus, type TypeAvailability, type UnitAdmin, type UnitStatus, type UnitTypeAdmin } from '@lunja/contracts';
import { HOUSEKEEPING_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import {
  addDays,
  BLOCK_KIND_LABELS,
  formatDate,
  formatDateTime,
  formatMoney,
  localized,
  minorToMadInput,
  parseMadToMinor,
  todayInTz,
  UNIT_STATUS_LABELS,
} from '../lib/format';
import { useAsync, useDebounced, useTabParam } from '../lib/hooks';
import { ConfirmDialog, Drawer, Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Field,
  HousekeepingStatusBadge,
  IconButton,
  InfoNote,
  Input,
  PageHeader,
  Pagination,
  SectionCard,
  Select,
  TableSkeleton,
  Tabs,
  Textarea,
  UnitStatusBadge,
} from '../components/ui';

type TabId = 'types' | 'units' | 'blocks';
const TABS: TabId[] = ['types', 'units', 'blocks'];
const UNITS_PAGE_SIZE = 50;

export default function InventoryPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const [tab, setTab] = useTabParam<TabId>(TABS, 'types');
  const [params, setParams] = useSearchParams();
  const today = todayInTz(user.property.timezone);

  const unitTypes = useAsync(() => api<UnitTypeAdmin[]>('/unit-types'), []);
  const types = useMemo(() => unitTypes.data ?? [], [unitTypes.data]);

  const [editType, setEditType] = useState<UnitTypeAdmin | null>(null);
  const [blockOpen, setBlockOpen] = useState(false);
  const [deleteBlock, setDeleteBlock] = useState<BlockRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();

  const viewUnitsOfType = (typeId: string) => {
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      p.set('tab', 'units');
      p.set('unitTypeId', typeId);
      return p;
    });
  };

  const confirmDeleteBlock = async () => {
    if (!deleteBlock) return;
    setDeleting(true);
    try {
      await api(`/blocks/${deleteBlock.id}`, { method: 'DELETE' });
      toast.success('Block released', `${localized(deleteBlock.unitTypeName)}${deleteBlock.unitCode ? ` · Unit ${deleteBlock.unitCode}` : ''} is sellable again.`);
      setDeleteBlock(null);
      blocksReloadRef.current?.();
    } catch (err) {
      toast.error('Could not delete block', errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  // Bridge so the confirm dialog can trigger the blocks tab reload without prop drilling.
  const blocksReloadRef = { current: null as null | (() => void) };

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle="Unit types, physical units and availability blocks."
        actions={
          <>
            {tab === 'blocks' && can('inventory:write') ? <Button variant="primary" icon={Plus} onClick={() => setBlockOpen(true)}>New block</Button> : null}
          </>
        }
      />

      <Tabs<TabId>
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'types', label: 'Unit types', count: unitTypes.data ? types.length : undefined, icon: Layers },
          { id: 'units', label: 'Units', icon: DoorOpen },
          { id: 'blocks', label: 'Blocks', icon: CalendarOff },
        ]}
      />

      {tab === 'types' ? (
        <UnitTypesTab
          types={types}
          loading={unitTypes.initialLoading}
          error={unitTypes.error}
          reload={unitTypes.reload}
          canWrite={can('inventory:write')}
          currency={user.property.currency}
          onEdit={setEditType}
          onViewUnits={viewUnitsOfType}
        />
      ) : tab === 'units' ? (
        <UnitsTab
          types={types}
          today={today}
          typeFilter={params.get('unitTypeId') ?? ''}
          onTypeFilter={(id) => {
            setParams((prev) => {
              const p = new URLSearchParams(prev);
              if (id) p.set('unitTypeId', id);
              else p.delete('unitTypeId');
              return p;
            }, { replace: true });
          }}
          initialSearch={params.get('search') ?? ''}
        />
      ) : (
        <BlocksTab
          types={types}
          today={today}
          currency={user.property.currency}
          canWrite={can('inventory:write')}
          reloadRef={blocksReloadRef}
          onDelete={setDeleteBlock}
        />
      )}

      {editType ? (
        <EditUnitTypeDrawer
          type={editType}
          currency={user.property.currency}
          onClose={() => setEditType(null)}
          onSaved={() => {
            unitTypes.reload();
            setEditType(null);
          }}
        />
      ) : null}
      {blockOpen ? (
        <NewBlockModal
          types={types.filter((t) => t.active)}
          today={today}
          onClose={() => setBlockOpen(false)}
          onCreated={() => {
            setBlockOpen(false);
            blocksReloadRef.current?.();
          }}
        />
      ) : null}
      <ConfirmDialog
        open={!!deleteBlock}
        onClose={() => setDeleteBlock(null)}
        onConfirm={() => void confirmDeleteBlock()}
        loading={deleting}
        tone="danger"
        title="Delete availability block"
        confirmLabel="Delete block"
        description={deleteBlock ? `${localized(deleteBlock.unitTypeName)}${deleteBlock.unitCode ? ` · Unit ${deleteBlock.unitCode}` : ' · whole unit type'} · ${formatDate(deleteBlock.startDate)} → ${formatDate(deleteBlock.endDate)}` : undefined}
      >
        <p className="text-[15px] text-ink-700">Deleting releases the blocked nights immediately. Units taken out of order by a maintenance ticket keep their unit status until edited manually.</p>
      </ConfirmDialog>
    </div>
  );
}

/* ───────────────────────── Unit types ───────────────────────── */

function UnitTypesTab({
  types,
  loading,
  error,
  reload,
  canWrite,
  currency,
  onEdit,
  onViewUnits,
}: {
  types: UnitTypeAdmin[];
  loading: boolean;
  error: unknown;
  reload: () => void;
  canWrite: boolean;
  currency: string;
  onEdit: (t: UnitTypeAdmin) => void;
  onViewUnits: (id: string) => void;
}) {
  if (loading) return <SectionCard noPadding><TableSkeleton rows={6} cols={6} /></SectionCard>;
  if (error) return <SectionCard><ErrorState error={error} onRetry={reload} /></SectionCard>;
  if (types.length === 0) return <SectionCard><EmptyState icon={Layers} title="No unit types" description="Unit types are created during property setup." /></SectionCard>;

  return (
    <SectionCard noPadding title={`${types.length} unit ${types.length === 1 ? 'type' : 'types'}`} subtitle="Base rates drive nightly pricing unless overridden in the rate calendar.">
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse">
          <thead>
            <tr>
              <th className="th">Unit type</th>
              <th className="th">Capacity</th>
              <th className="th text-right">Base rate / night</th>
              <th className="th text-right">Extra adult</th>
              <th className="th">Units</th>
              <th className="th">Status</th>
              <th className="th text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.id} className="hover:bg-primary-50/30">
                <td className="td">
                  <div className="font-bold text-ink-900">{localized(t.name)}</div>
                  <div className="text-[13px] text-ink-500"><span className="font-mono">{t.code}</span> · {t.slug} · {t.sizeSqm ? `${t.sizeSqm} m² · ` : ''}{t.bedrooms} bd</div>
                  <div className="mt-0.5 line-clamp-1 max-w-[320px] text-[13px] text-ink-400">{localized(t.shortDesc)}</div>
                </td>
                <td className="td whitespace-nowrap">
                  <div className="text-ink-800">{t.capacityAdults} adults · {t.capacityChildren} children</div>
                  <div className="text-[13px] text-ink-500">max {t.maxOccupancy} guests · {t.allocationMode}</div>
                </td>
                <td className="td text-right font-bold text-ink-900 tabular-nums">{formatMoney(t.baseRateMinor, currency)}</td>
                <td className="td text-right tabular-nums">{formatMoney(t.extraAdultMinor, currency)}</td>
                <td className="td">
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge tone="success" dot>{t.unitsActive} active</Badge>
                    {t.unitsOutOfOrder > 0 ? <Badge tone="danger" dot>{t.unitsOutOfOrder} out of order</Badge> : null}
                    {t.unitsBlockedNow > 0 ? <Badge tone="warn" dot>{t.unitsBlockedNow} blocked now</Badge> : null}
                  </div>
                  <div className="mt-0.5 text-[13px] text-ink-500">{t.unitsTotal} total units</div>
                </td>
                <td className="td">{t.active ? <Badge tone="success" dot>Active</Badge> : <Badge tone="neutral" dot>Inactive</Badge>}</td>
                <td className="td text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <Button size="xs" icon={DoorOpen} onClick={() => onViewUnits(t.id)}>View units</Button>
                    {canWrite ? <Button size="xs" icon={Pencil} onClick={() => onEdit(t)}>Edit</Button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}

function EditUnitTypeDrawer({ type, currency, onClose, onSaved }: { type: UnitTypeAdmin; currency: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [nameFr, setNameFr] = useState(type.name.fr);
  const [nameEn, setNameEn] = useState(type.name.en);
  const [nameAr, setNameAr] = useState(type.name.ar);
  const [shortFr, setShortFr] = useState(type.shortDesc.fr);
  const [shortEn, setShortEn] = useState(type.shortDesc.en);
  const [shortAr, setShortAr] = useState(type.shortDesc.ar);
  const [baseRate, setBaseRate] = useState(minorToMadInput(type.baseRateMinor));
  const [extraAdult, setExtraAdult] = useState(minorToMadInput(type.extraAdultMinor));
  const [capAdults, setCapAdults] = useState(String(type.capacityAdults));
  const [capChildren, setCapChildren] = useState(String(type.capacityChildren));
  const [maxOcc, setMaxOcc] = useState(String(type.maxOccupancy));
  const [active, setActive] = useState(type.active);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (nameFr.trim().length < 2) errs.nameFr = 'French name is required (min 2 characters).';
    if (nameEn.trim().length < 2) errs.nameEn = 'English name is required (min 2 characters).';
    if (nameAr.trim().length < 2) errs.nameAr = 'Arabic name is required (min 2 characters).';
    const baseMinor = parseMadToMinor(baseRate);
    if (baseMinor === null || baseMinor < 0) errs.baseRateMinor = 'Enter a valid base rate in MAD.';
    const extraMinor = extraAdult.trim() === '' ? 0 : parseMadToMinor(extraAdult);
    if (extraMinor === null || extraMinor < 0) errs.extraAdultMinor = 'Enter a valid amount in MAD.';
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await api<UnitTypeAdmin>(`/unit-types/${type.id}`, {
        method: 'PATCH',
        body: {
          nameFr: nameFr.trim(),
          nameEn: nameEn.trim(),
          nameAr: nameAr.trim(),
          shortDescFr: shortFr.trim() || null,
          shortDescEn: shortEn.trim() || null,
          shortDescAr: shortAr.trim() || null,
          baseRateMinor: baseMinor,
          extraAdultMinor: extraMinor,
          capacityAdults: Number(capAdults),
          capacityChildren: Number(capChildren),
          maxOccupancy: Number(maxOcc),
          active,
        },
      });
      toast.success('Unit type updated', localized({ fr: nameFr, en: nameEn, ar: nameAr }));
      onSaved();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      busy={saving}
      size="lg"
      title={`Edit ${localized(type.name)}`}
      description={`Code ${type.code} · slug ${type.slug} (fixed identifiers)`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="edit-unit-type-form" loading={saving}>Save changes</Button>
        </>
      }
    >
      <form id="edit-unit-type-form" onSubmit={submit} className="space-y-5" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name (FR)" error={fieldErrors.nameFr} required><Input value={nameFr} onChange={(e) => setNameFr(e.target.value)} invalid={!!fieldErrors.nameFr} data-autofocus /></Field>
          <Field label="Name (EN)" error={fieldErrors.nameEn} required><Input value={nameEn} onChange={(e) => setNameEn(e.target.value)} invalid={!!fieldErrors.nameEn} /></Field>
          <Field label="Name (AR)" error={fieldErrors.nameAr} required><Input value={nameAr} onChange={(e) => setNameAr(e.target.value)} dir="rtl" invalid={!!fieldErrors.nameAr} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Short description (FR)" error={fieldErrors.shortDescFr}><Textarea value={shortFr} onChange={(e) => setShortFr(e.target.value)} rows={2} maxLength={400} /></Field>
          <Field label="Short description (EN)" error={fieldErrors.shortDescEn}><Textarea value={shortEn} onChange={(e) => setShortEn(e.target.value)} rows={2} maxLength={400} /></Field>
          <Field label="Short description (AR)" error={fieldErrors.shortDescAr}><Textarea value={shortAr} onChange={(e) => setShortAr(e.target.value)} rows={2} maxLength={400} dir="rtl" /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={`Base rate per night (${currency})`} error={fieldErrors.baseRateMinor} hint="Converted to centimes on save. Used for computed nightly rates." required>
            <Input value={baseRate} onChange={(e) => setBaseRate(e.target.value)} inputMode="decimal" invalid={!!fieldErrors.baseRateMinor} />
          </Field>
          <Field label={`Extra adult supplement (${currency})`} error={fieldErrors.extraAdultMinor}>
            <Input value={extraAdult} onChange={(e) => setExtraAdult(e.target.value)} inputMode="decimal" invalid={!!fieldErrors.extraAdultMinor} />
          </Field>
          <Field label="Capacity adults" error={fieldErrors.capacityAdults}><Input type="number" min={1} max={12} value={capAdults} onChange={(e) => setCapAdults(e.target.value)} /></Field>
          <Field label="Capacity children" error={fieldErrors.capacityChildren}><Input type="number" min={0} max={8} value={capChildren} onChange={(e) => setCapChildren(e.target.value)} /></Field>
          <Field label="Max occupancy" error={fieldErrors.maxOccupancy}><Input type="number" min={1} max={12} value={maxOcc} onChange={(e) => setMaxOcc(e.target.value)} /></Field>
          <Field label="Status" hint="Inactive types are hidden from the public booking engine.">
            <Select value={active ? 'active' : 'inactive'} onChange={(e) => setActive(e.target.value === 'active')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </Field>
        </div>
        <InfoNote tone="neutral">Photos, amenities, slug and allocation mode are managed in property setup and are not editable here.</InfoNote>
      </form>
    </Drawer>
  );
}

/* ───────────────────────── Units ───────────────────────── */

function UnitsTab({
  types,
  today,
  typeFilter,
  onTypeFilter,
  initialSearch,
}: {
  types: UnitTypeAdmin[];
  today: string;
  typeFilter: string;
  onTypeFilter: (id: string) => void;
  initialSearch: string;
}) {
  const { can } = useAuth();
  const [search, setSearch] = useState(initialSearch);
  const debounced = useDebounced(search, 300);
  const [status, setStatus] = useState<UnitStatus | ''>('');
  const [hk, setHk] = useState<HousekeepingStatus | ''>('');
  const [page, setPage] = useState(1);
  const [editUnit, setEditUnit] = useState<UnitAdmin | null>(null);

  useEffect(() => {
    setPage(1);
  }, [typeFilter, status, hk, debounced]);

  useEffect(() => {
    if (initialSearch) setSearch(initialSearch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSearch]);

  const list = useAsync(
    () =>
      apiList<UnitAdmin[]>('/units', {
        query: {
          unitTypeId: typeFilter || undefined,
          status: status || undefined,
          housekeepingStatus: hk || undefined,
          search: debounced.trim() || undefined,
          page,
          pageSize: UNITS_PAGE_SIZE,
        },
      }),
    [typeFilter, status, hk, debounced, page],
  );

  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const canWrite = can('inventory:write');
  const hasFilters = !!(typeFilter || status || hk || search.trim());

  return (
    <>
      <div className="mb-4 rounded-xl border border-ink-200/70 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search unit code…" className="pl-9" aria-label="Search units" />
          </div>
          <Select value={typeFilter} onChange={(e) => onTypeFilter(e.target.value)} className="w-auto min-w-[160px]" aria-label="Filter by unit type">
            <option value="">All unit types</option>
            {types.map((t) => <option key={t.id} value={t.id}>{localized(t.name)}</option>)}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as UnitStatus | '')} className="w-auto" aria-label="Filter by unit status">
            <option value="">All unit statuses</option>
            {UNIT_STATUSES.map((s) => <option key={s} value={s}>{UNIT_STATUS_LABELS[s]}</option>)}
          </Select>
          <Select value={hk} onChange={(e) => setHk(e.target.value as HousekeepingStatus | '')} className="w-auto" aria-label="Filter by housekeeping status">
            <option value="">Any housekeeping status</option>
            {HOUSEKEEPING_STATUSES.map((s) => <option key={s} value={s}>{HOUSEKEEPING_STATUS_LABELS[s]}</option>)}
          </Select>
          {hasFilters ? (
            <Button size="sm" variant="ghost" icon={X} onClick={() => { setSearch(''); setStatus(''); setHk(''); onTypeFilter(''); }}>Clear</Button>
          ) : null}
        </div>
      </div>

      <SectionCard noPadding title={meta ? `${meta.total} ${meta.total === 1 ? 'unit' : 'units'}` : 'Units'} subtitle="Physical rooms and villas. Housekeeping status changes here are recorded in the audit log.">
        {list.initialLoading ? (
          <TableSkeleton rows={8} cols={7} />
        ) : list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : rows.length === 0 ? (
          <EmptyState icon={DoorOpen} title={hasFilters ? 'No units match these filters' : 'No units found'} description={hasFilters ? 'Try clearing a filter or searching for a different code.' : 'Units are created during property setup.'} />
        ) : (
          <div className={cn('scroll-thin overflow-x-auto transition-opacity', list.loading && 'opacity-60')}>
            <table className="w-full min-w-[1000px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Unit</th>
                  <th className="th">Type</th>
                  <th className="th">Zone / building</th>
                  <th className="th">Floor</th>
                  <th className="th">Status</th>
                  <th className="th">Housekeeping</th>
                  <th className="th">Current stay / block</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u.id} className="hover:bg-primary-50/30">
                    <td className="td">
                      <div className="text-[16px] font-extrabold text-ink-900">{u.code}</div>
                      {u.viewName ? <div className="text-[13px] text-ink-500">{u.viewName}</div> : null}
                    </td>
                    <td className="td">
                      <div className="text-ink-800">{localized(u.unitTypeName)}</div>
                      <div className="font-mono text-[13px] text-ink-500">{u.unitTypeCode}</div>
                    </td>
                    <td className="td">
                      <div className="text-ink-700">{u.zoneName ?? <span className="text-ink-400">—</span>}</div>
                      {u.buildingName ? <div className="text-[13px] text-ink-500">{u.buildingName}</div> : null}
                    </td>
                    <td className="td">{u.floor ?? <span className="text-ink-400">—</span>}</td>
                    <td className="td"><UnitStatusBadge status={u.status} /></td>
                    <td className="td"><HousekeepingStatusBadge status={u.housekeepingStatus} /></td>
                    <td className="td">
                      {u.currentStay ? (
                        <>
                          <Link to={`/reservations/${u.currentStay.reservationId}`} className="font-mono text-xs font-bold text-primary-700 hover:underline">{u.currentStay.reference}</Link>
                          <div className="text-[13px] text-ink-600">{u.currentStay.guestName}</div>
                          <div className="text-[13px] text-ink-500 tabular-nums">{formatDate(u.currentStay.checkIn)} → {formatDate(u.currentStay.checkOut)}</div>
                        </>
                      ) : u.upcomingBlock ? (
                        <>
                          <Badge tone="warn" dot>{BLOCK_KIND_LABELS[u.upcomingBlock.kind] ?? u.upcomingBlock.kind}</Badge>
                          <div className="mt-0.5 text-[13px] text-ink-500 tabular-nums">{formatDate(u.upcomingBlock.startDate)} → {formatDate(u.upcomingBlock.endDate)}</div>
                        </>
                      ) : (
                        <span className="text-[13px] text-ink-400">Vacant</span>
                      )}
                    </td>
                    <td className="td text-right">
                      {canWrite ? (
                        <Button size="xs" icon={Pencil} onClick={() => setEditUnit(u)}>Edit</Button>
                      ) : (
                        <span className="text-[13px] text-ink-400">Read only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && rows.length > 0 ? <Pagination page={meta.page ?? page} pageSize={meta.pageSize ?? UNITS_PAGE_SIZE} total={meta.total} onPage={setPage} /> : null}
      </SectionCard>

      {editUnit ? <EditUnitDrawer unit={editUnit} onClose={() => setEditUnit(null)} onSaved={() => { setEditUnit(null); list.reload(); }} /> : null}
      <p className="mt-3 text-[13px] text-ink-400">Reference date: {formatDate(today, { year: true })}.</p>
    </>
  );
}

function EditUnitDrawer({ unit, onClose, onSaved }: { unit: UnitAdmin; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<UnitStatus>(unit.status);
  const [hk, setHk] = useState<HousekeepingStatus>(unit.housekeepingStatus);
  const [viewName, setViewName] = useState(unit.viewName ?? '');
  const [floor, setFloor] = useState(unit.floor ?? '');
  const [notes, setNotes] = useState(unit.notesInternal ?? '');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);
    try {
      await api<UnitAdmin>(`/units/${unit.id}`, {
        method: 'PATCH',
        body: {
          status,
          housekeepingStatus: hk,
          viewName: viewName.trim() || null,
          floor: floor.trim() || null,
          notesInternal: notes.trim() || null,
        },
      });
      toast.success(`Unit ${unit.code} updated`, `${UNIT_STATUS_LABELS[status]} · ${HOUSEKEEPING_STATUS_LABELS[hk]}`);
      onSaved();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open
      onClose={onClose}
      busy={saving}
      title={`Edit unit ${unit.code}`}
      description={`${localized(unit.unitTypeName)}${unit.zoneName ? ` · ${unit.zoneName}` : ''}${unit.buildingName ? ` · ${unit.buildingName}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="edit-unit-form" loading={saving}>Save changes</Button>
        </>
      }
    >
      <form id="edit-unit-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Unit status" error={fieldErrors.status} hint="Only Active units are sellable.">
            <Select value={status} onChange={(e) => setStatus(e.target.value as UnitStatus)} data-autofocus>
              {UNIT_STATUSES.map((s) => <option key={s} value={s}>{UNIT_STATUS_LABELS[s]}</option>)}
            </Select>
          </Field>
          <Field label="Housekeeping status" error={fieldErrors.housekeepingStatus}>
            <Select value={hk} onChange={(e) => setHk(e.target.value as HousekeepingStatus)}>
              {HOUSEKEEPING_STATUSES.map((s) => <option key={s} value={s}>{HOUSEKEEPING_STATUS_LABELS[s]}</option>)}
            </Select>
          </Field>
          <Field label="View name" error={fieldErrors.viewName} hint="e.g. Sea view, Garden view">
            <Input value={viewName} onChange={(e) => setViewName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Floor" error={fieldErrors.floor}>
            <Input value={floor} onChange={(e) => setFloor(e.target.value)} maxLength={40} placeholder="e.g. Ground, 1" />
          </Field>
        </div>
        <Field label="Internal notes" error={fieldErrors.notesInternal} hint="Staff only — never shown to guests or on the website.">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={1000} />
        </Field>
        {unit.currentStay ? (
          <InfoNote tone="warn">This unit is currently linked to <Link to={`/reservations/${unit.currentStay.reservationId}`} className="font-bold underline">{unit.currentStay.reference}</Link> ({unit.currentStay.guestName}). Changing its status to out of order does not move the reservation.</InfoNote>
        ) : null}
      </form>
    </Drawer>
  );
}

/* ───────────────────────── Blocks ───────────────────────── */

function BlocksTab({
  types,
  today,
  currency,
  canWrite,
  reloadRef,
  onDelete,
}: {
  types: UnitTypeAdmin[];
  today: string;
  currency: string;
  canWrite: boolean;
  reloadRef: { current: null | (() => void) };
  onDelete: (b: BlockRow) => void;
}) {
  const [includePast, setIncludePast] = useState(false);
  const [previewTypeId, setPreviewTypeId] = useState('');

  const list = useAsync(() => api<BlockRow[]>('/blocks', { query: { includePast: includePast ? 'true' : undefined } }), [includePast]);
  reloadRef.current = list.reload;

  const activePreviewType = previewTypeId || types[0]?.id || '';
  const preview = useAsync(
    () =>
      api<TypeAvailability[]>('/availability', {
        query: { unitTypeId: activePreviewType, from: today, to: addDays(today, 13) },
      }),
    [activePreviewType, today],
    { enabled: !!activePreviewType },
  );
  const previewRow = preview.data?.[0];

  const rows = list.data ?? [];

  return (
    <div className="space-y-4">
      {/* Availability preview */}
      {activePreviewType ? (
        <SectionCard
          title="Availability preview — next 14 days"
          subtitle="Sellable units after reservations, holds and blocks"
          action={
            <Select value={activePreviewType} onChange={(e) => setPreviewTypeId(e.target.value)} className="h-8 w-auto text-xs" aria-label="Unit type for availability preview">
              {types.map((t) => <option key={t.id} value={t.id}>{localized(t.name)}</option>)}
            </Select>
          }
        >
          {preview.initialLoading ? (
            <div className="flex gap-1.5 overflow-hidden">{Array.from({ length: 14 }).map((_, i) => <div key={i} className="h-16 flex-1 animate-pulse rounded-lg bg-ink-100" />)}</div>
          ) : preview.error ? (
            <ErrorState error={preview.error} onRetry={preview.reload} compact />
          ) : previewRow ? (
            <>
              <div className="scroll-thin flex gap-1.5 overflow-x-auto pb-1">
                {previewRow.nights.map((n) => {
                  const ratio = previewRow.totalUnits > 0 ? n.available / previewRow.totalUnits : 0;
                  const tone = n.available <= 0 ? 'border-danger-600/30 bg-danger-100/70 text-danger-700' : ratio <= 0.34 ? 'border-warn-600/30 bg-warn-100/70 text-warn-700' : 'border-success-500/25 bg-success-100/50 text-success-700';
                  return (
                    <div key={n.date} className={cn('min-w-[74px] flex-1 rounded-lg border px-2 py-1.5 text-center', tone)} title={`${n.date}: ${n.available} available of ${previewRow.totalUnits} · booked ${n.booked} · held ${n.held} · blocked ${n.blocked}`}>
                      <div className="text-[13px] font-bold uppercase opacity-80">{formatDate(n.date).replace(/^\w+ /, '')}</div>
                      <div className="text-lg leading-tight font-extrabold tabular-nums">{n.available}</div>
                      <div className="text-[13px] font-semibold opacity-80">of {previewRow.totalUnits}</div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-500">
                <span><strong className="text-ink-800">{localized(previewRow.name)}</strong> · {previewRow.totalUnits} active units</span>
                <span>Min available across window: <strong className="text-ink-800 tabular-nums">{previewRow.minAvailable}</strong></span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-success-500" /> ample</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-warn-600" /> tight</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-danger-600" /> sold out</span>
              </div>
            </>
          ) : null}
        </SectionCard>
      ) : null}

      <SectionCard
        noPadding
        title={`Availability blocks${list.data ? ` (${rows.length})` : ''}`}
        subtitle={`Unit-level or whole-type holds. Currency ${currency}.`}
        action={
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-ink-600">
            <input type="checkbox" checked={includePast} onChange={(e) => setIncludePast(e.target.checked)} className="h-3.5 w-3.5 accent-[#0f6b78]" />
            Include past blocks
          </label>
        }
      >
        {list.initialLoading ? (
          <TableSkeleton rows={5} cols={6} />
        ) : list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : rows.length === 0 ? (
          <EmptyState icon={CalendarOff} title={includePast ? 'No blocks found' : 'No upcoming blocks'} description="Blocks stop inventory from being sold — for maintenance, owner use or renovation." />
        ) : (
          <div className={cn('scroll-thin overflow-x-auto transition-opacity', list.loading && 'opacity-60')}>
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Unit / type</th>
                  <th className="th">Dates</th>
                  <th className="th">Kind</th>
                  <th className="th">Reason</th>
                  <th className="th">Created</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => {
                  const past = b.endDate <= today;
                  return (
                    <tr key={b.id} className={cn('hover:bg-primary-50/30', past && 'opacity-60')}>
                      <td className="td">
                        <div className="font-bold text-ink-900">{localized(b.unitTypeName)}</div>
                        <div className="text-[13px] text-ink-500">{b.unitCode ? `Unit ${b.unitCode}` : 'Whole unit type'}</div>
                      </td>
                      <td className="td whitespace-nowrap tabular-nums">
                        <div className="font-semibold text-ink-800">{formatDate(b.startDate)} → {formatDate(b.endDate, { year: true })}</div>
                        <div className="text-[13px] text-ink-500">{b.endDate <= today ? 'Ended' : b.startDate <= today ? 'Active now' : 'Upcoming'}</div>
                      </td>
                      <td className="td"><Badge tone={b.kind === 'out_of_order' ? 'danger' : b.kind === 'maintenance' ? 'warn' : 'violet'} dot>{BLOCK_KIND_LABELS[b.kind] ?? b.kind}</Badge></td>
                      <td className="td max-w-[260px]">
                        <div className="text-ink-700">{b.reason ?? '—'}</div>
                        <div className="text-[13px] text-ink-400">source: {b.source}</div>
                      </td>
                      <td className="td whitespace-nowrap">
                        <div className="text-ink-700">{b.createdBy ?? 'System'}</div>
                        <div className="text-[13px] text-ink-500">{formatDateTime(b.createdAt)}</div>
                      </td>
                      <td className="td text-right">
                        {canWrite ? (
                          <IconButton label={`Delete block on ${localized(b.unitTypeName)}`} icon={Trash2} variant="dangerSoft" size="sm" onClick={() => onDelete(b)} />
                        ) : (
                          <span className="text-[13px] text-ink-400">Read only</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}

function NewBlockModal({ types, today, onClose, onCreated }: { types: UnitTypeAdmin[]; today: string; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [unitTypeId, setUnitTypeId] = useState(types[0]?.id ?? '');
  const [unitId, setUnitId] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDays(today, 2));
  const [kind, setKind] = useState<BlockKind>('maintenance');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const units = useAsync(
    () => apiList<UnitAdmin[]>('/units', { query: { unitTypeId, pageSize: 300 } }),
    [unitTypeId],
    { enabled: !!unitTypeId },
  );
  const unitOptions = useMemo(() => [...(units.data?.data ?? [])].sort((a, b) => a.code.localeCompare(b.code)), [units.data]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (!unitTypeId) errs.unitTypeId = 'Choose a unit type.';
    if (!startDate) errs.startDate = 'Pick a start date.';
    if (!endDate || endDate <= startDate) errs.endDate = 'End date must be after the start date.';
    if (reason.trim().length < 2) errs.reason = 'Give a short reason (min 2 characters).';
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await api<BlockRow>('/blocks', {
        method: 'POST',
        body: { unitTypeId, unitId: unitId || null, startDate, endDate, kind, reason: reason.trim() },
      });
      const t = types.find((x) => x.id === unitTypeId);
      toast.success('Block created', `${t ? localized(t.name) : 'Unit type'} · ${formatDate(startDate)} → ${formatDate(endDate, { year: true })}`);
      onCreated();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      busy={saving}
      title="New availability block"
      description="Blocks remove sellable inventory. Overlapping blocks that would conflict with reservations are rejected."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="new-block-form" loading={saving}>Create block</Button>
        </>
      }
    >
      <form id="new-block-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Unit type" error={fieldErrors.unitTypeId} required>
            <Select value={unitTypeId} onChange={(e) => { setUnitTypeId(e.target.value); setUnitId(''); }} data-autofocus>
              {types.length === 0 ? <option value="">No active unit types</option> : null}
              {types.map((t) => <option key={t.id} value={t.id}>{localized(t.name)}</option>)}
            </Select>
          </Field>
          <Field label="Specific unit (optional)" error={fieldErrors.unitId} hint={units.error ? errorMessage(units.error) : 'Leave empty to block every unit of the type.'}>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={units.loading}>
              <option value="">{units.loading ? 'Loading units…' : 'Whole unit type'}</option>
              {unitOptions.map((u) => <option key={u.id} value={u.id}>Unit {u.code}{u.status !== 'active' ? ` (${UNIT_STATUS_LABELS[u.status]})` : ''}</option>)}
            </Select>
          </Field>
          <Field label="Start date (first blocked night)" error={fieldErrors.startDate} required>
            <Input type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); if (e.target.value && endDate <= e.target.value) { const d = new Date(`${e.target.value}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); setEndDate(d.toISOString().slice(0, 10)); } }} invalid={!!fieldErrors.startDate} />
          </Field>
          <Field label="End date (sellable again)" error={fieldErrors.endDate} required>
            <Input type="date" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} invalid={!!fieldErrors.endDate} />
          </Field>
          <Field label="Kind" error={fieldErrors.kind}>
            <Select value={kind} onChange={(e) => setKind(e.target.value as BlockKind)}>
              {BLOCK_KINDS.map((k) => <option key={k} value={k}>{BLOCK_KIND_LABELS[k]}</option>)}
            </Select>
          </Field>
          <Field label="Reason" error={fieldErrors.reason} required className="sm:col-span-2">
            <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Pool pump replacement, owner stay, roof renovation" invalid={!!fieldErrors.reason} />
          </Field>
        </div>
        <InfoNote tone="warn">A block on an active unit reduces availability for every night from start (inclusive) to end (exclusive). The server rejects blocks that would oversell the type.</InfoNote>
      </form>
    </Modal>
  );
}

void Building2;
void Ban;
