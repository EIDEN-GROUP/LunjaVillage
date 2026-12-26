import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, Check, CircleAlert, CircleCheck, Clock, Pencil, Play, Plus, RotateCcw, Search, UserCheck, Wrench, X } from '../components/icons';
import {
  PRIORITIES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  type MaintenanceTicket,
  type Priority,
  type TicketCategory,
  type TicketStatus,
  type UnitAdmin,
} from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import {
  formatDate,
  formatDateTime,
  formatMoney,
  localized,
  minorToMadInput,
  parseMadToMinor,
  PRIORITY_LABELS,
  TICKET_CATEGORY_LABELS,
  TICKET_STATUS_LABELS,
  todayInTz,
} from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import { ConfirmDialog, Modal, useToast } from '../components/overlays';
import {
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  InfoNote,
  Input,
  KpiCard,
  PageHeader,
  PriorityBadge,
  SectionCard,
  Select,
  TableSkeleton,
  Textarea,
  TicketStatusBadge,
} from '../components/ui';

export default function MaintenancePage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [params] = useSearchParams();

  const [search, setSearch] = useState(params.get('search') ?? '');
  const debouncedSearch = useDebounced(search, 300);
  const [status, setStatus] = useState<TicketStatus | ''>('');
  const [priority, setPriority] = useState<Priority | ''>('');
  const [category, setCategory] = useState<TicketCategory | ''>('');

  const [newOpen, setNewOpen] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<MaintenanceTicket | null>(null);
  const [editTarget, setEditTarget] = useState<MaintenanceTicket | null>(null);
  const [closeTarget, setCloseTarget] = useState<MaintenanceTicket | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const canWrite = can('maintenance:write');

  const list = useAsync(
    () =>
      api<MaintenanceTicket[]>('/maintenance/tickets', {
        query: {
          status: status || undefined,
          priority: priority || undefined,
          category: category || undefined,
          search: debouncedSearch.trim() || undefined,
        },
      }),
    [status, priority, category, debouncedSearch],
  );

  const tickets = list.data ?? [];
  const hasFilters = !!(status || priority || category || search.trim());

  const kpis = useMemo(() => {
    const open = tickets.filter((t) => t.status === 'open').length;
    const inProgress = tickets.filter((t) => t.status === 'in_progress').length;
    const urgent = tickets.filter((t) => t.priority === 'urgent' && (t.status === 'open' || t.status === 'in_progress')).length;
    const resolved = tickets.filter((t) => t.status === 'resolved').length;
    return { open, inProgress, urgent, resolved };
  }, [tickets]);

  const patchTicket = async (ticket: MaintenanceTicket, body: Record<string, unknown>, successMsg: string) => {
    setBusyId(ticket.id);
    try {
      await api<MaintenanceTicket>(`/maintenance/tickets/${ticket.id}`, { method: 'PATCH', body });
      toast.success(successMsg, ticket.title);
      list.reload();
      return true;
    } catch (err) {
      toast.error('Could not update ticket', errorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setPriority('');
    setCategory('');
  };

  return (
    <div>
      <PageHeader
        title="Maintenance"
        subtitle="Tickets for repairs, safety and upkeep across the property."
        actions={canWrite ? <Button variant="primary" icon={Plus} onClick={() => setNewOpen(true)}>New ticket</Button> : undefined}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Open" value={list.initialLoading ? '—' : kpis.open} icon={CircleAlert} tone={kpis.open > 0 ? 'danger' : 'default'} loading={list.initialLoading} />
        <KpiCard label="In progress" value={list.initialLoading ? '—' : kpis.inProgress} icon={Wrench} tone="warn" loading={list.initialLoading} />
        <KpiCard label="Urgent & active" value={list.initialLoading ? '—' : kpis.urgent} icon={CircleAlert} tone={kpis.urgent > 0 ? 'danger' : 'default'} loading={list.initialLoading} />
        <KpiCard label="Resolved — awaiting close" value={list.initialLoading ? '—' : kpis.resolved} icon={CircleCheck} tone="success" loading={list.initialLoading} />
      </div>

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or description…" className="pl-9" aria-label="Search tickets" />
          </div>
          <Select value={status} onChange={(e) => setStatus(e.target.value as TicketStatus | '')} className="w-auto" aria-label="Filter by status">
            <option value="">All statuses</option>
            {TICKET_STATUSES.map((s) => <option key={s} value={s}>{TICKET_STATUS_LABELS[s]}</option>)}
          </Select>
          <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority | '')} className="w-auto" aria-label="Filter by priority">
            <option value="">All priorities</option>
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
          </Select>
          <Select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory | '')} className="w-auto" aria-label="Filter by category">
            <option value="">All categories</option>
            {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABELS[c]}</option>)}
          </Select>
          {hasFilters ? <Button size="sm" variant="ghost" icon={X} onClick={clearFilters}>Clear</Button> : null}
        </div>
      </Card>

      <SectionCard noPadding title={`Tickets${list.data ? ` (${tickets.length})` : ''}`} subtitle={hasFilters ? 'Filtered results' : 'Open and in-progress tickets first, then by priority'}>
        {list.initialLoading ? (
          <TableSkeleton rows={7} cols={7} />
        ) : list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : tickets.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title={hasFilters ? 'No tickets match these filters' : 'No maintenance tickets'}
            description={hasFilters ? 'Try clearing a filter or searching for something else.' : 'Report a repair or upkeep issue to get started.'}
            action={hasFilters ? <Button size="sm" onClick={clearFilters}>Clear filters</Button> : canWrite ? <Button size="sm" variant="primary" icon={Plus} onClick={() => setNewOpen(true)}>New ticket</Button> : undefined}
          />
        ) : (
          <div className={cn('scroll-thin overflow-x-auto transition-opacity', list.loading && 'opacity-60')}>
            <table className="w-full min-w-[1080px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Ticket</th>
                  <th className="th">Unit / location</th>
                  <th className="th">Category</th>
                  <th className="th">Priority</th>
                  <th className="th">Status</th>
                  <th className="th">Assignee</th>
                  <th className="th">Due</th>
                  <th className="th text-right">Cost</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tickets.map((t) => {
                  const busy = busyId === t.id;
                  const mine = t.assignedTo === user.id;
                  const active = t.status === 'open' || t.status === 'in_progress';
                  const overdue = t.dueDate && active && t.dueDate < today;
                  return (
                    <tr key={t.id} className="align-top hover:bg-primary-50/30">
                      <td className="td max-w-[320px]">
                        <div className="font-medium text-ink-900">{t.title}</div>
                        {t.description ? <div className="mt-0.5 line-clamp-2 text-[14px] text-ink-500">{t.description}</div> : null}
                        <div className="mt-1 text-[13px] text-ink-400">
                          #{t.id.slice(0, 8)} · reported {formatDateTime(t.createdAt, tz)}{t.reportedByName ? ` by ${t.reportedByName}` : ''}
                        </div>
                        {t.resolutionNotes ? (
                          <div className="mt-1.5 rounded-md bg-success-100/50 px-2 py-1 text-[13px] text-success-700"><strong>Resolution:</strong> {t.resolutionNotes}</div>
                        ) : null}
                        {t.blockId ? <div className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-danger-700"><Ban size={11} aria-hidden /> Unit blocked in inventory</div> : null}
                      </td>
                      <td className="td">
                        {t.unitCode ? (
                          <>
                            <div className="font-medium text-ink-900">Unit {t.unitCode}</div>
                            <div className="text-[13px] text-ink-500">{localized(t.unitTypeName) || ''}</div>
                          </>
                        ) : (
                          <span className="text-ink-500">—</span>
                        )}
                        {t.location ? <div className="mt-0.5 text-[13px] text-ink-600">{t.location}</div> : null}
                      </td>
                      <td className="td"><span className="text-ink-700">{TICKET_CATEGORY_LABELS[t.category] ?? t.category}</span></td>
                      <td className="td"><PriorityBadge status={t.priority} /></td>
                      <td className="td"><TicketStatusBadge status={t.status} /></td>
                      <td className="td">
                        {t.assignedToName ? (
                          <span className="text-ink-800">{t.assignedToName}{mine ? <span className="ml-1 text-[13px] font-medium text-primary-700">(you)</span> : null}</span>
                        ) : (
                          <span className="text-ink-400">Unassigned</span>
                        )}
                      </td>
                      <td className="td whitespace-nowrap">
                        {t.dueDate ? (
                          <span className={cn('tabular-nums', overdue ? 'font-medium text-danger-700' : 'text-ink-700')}>{formatDate(t.dueDate)}{overdue ? ' · overdue' : ''}</span>
                        ) : (
                          <span className="text-ink-400">—</span>
                        )}
                      </td>
                      <td className="td text-right tabular-nums">{t.costMinor > 0 ? formatMoney(t.costMinor, user.property.currency) : <span className="text-ink-400">—</span>}</td>
                      <td className="td text-right">
                        {canWrite ? (
                          <div className="inline-flex max-w-[280px] flex-wrap items-center justify-end gap-1.5">
                            {t.status === 'open' ? (
                              <Button size="xs" variant="primary" icon={Play} disabled={busy} onClick={() => void patchTicket(t, { status: 'in_progress' }, 'Ticket started')}>Start</Button>
                            ) : null}
                            {active ? (
                              <Button size="xs" icon={Check} disabled={busy} onClick={() => setResolveTarget(t)}>Resolve</Button>
                            ) : null}
                            {active && !mine ? (
                              <Button size="xs" icon={UserCheck} disabled={busy} onClick={() => void patchTicket(t, { assignedTo: user.id }, 'Assigned to you')}>Assign to me</Button>
                            ) : null}
                            {t.status === 'resolved' ? (
                              <>
                                <Button size="xs" icon={RotateCcw} disabled={busy} onClick={() => void patchTicket(t, { status: 'in_progress' }, 'Ticket reopened')}>Reopen</Button>
                                <Button size="xs" variant="primary" icon={Check} disabled={busy} onClick={() => setCloseTarget(t)}>Close</Button>
                              </>
                            ) : null}
                            {t.status === 'closed' ? (
                              <Button size="xs" icon={RotateCcw} disabled={busy} onClick={() => void patchTicket(t, { status: 'open' }, 'Ticket reopened')}>Reopen</Button>
                            ) : null}
                            <Button size="xs" variant="ghost" icon={Pencil} disabled={busy} onClick={() => setEditTarget(t)} aria-label={`Edit ticket ${t.title}`} />
                          </div>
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

      {!canWrite ? <p className="mt-3 text-[13px] text-ink-500">Your role can view maintenance tickets but cannot change them.</p> : null}

      {newOpen ? <NewTicketModal open onClose={() => setNewOpen(false)} onCreated={() => list.reload()} /> : null}
      {resolveTarget ? <ResolveModal ticket={resolveTarget} today={today} currency={user.property.currency} onClose={() => setResolveTarget(null)} onDone={() => list.reload()} /> : null}
      {editTarget ? <EditTicketModal ticket={editTarget} userId={user.id} currency={user.property.currency} onClose={() => setEditTarget(null)} onDone={() => list.reload()} /> : null}
      <ConfirmDialog
        open={!!closeTarget}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => {
          if (closeTarget) {
            void patchTicket(closeTarget, { status: 'closed' }, 'Ticket closed').then((ok) => {
              if (ok) setCloseTarget(null);
            });
          }
        }}
        loading={!!closeTarget && busyId === closeTarget.id}
        title="Close ticket"
        confirmLabel="Close ticket"
        description={closeTarget?.title}
      >
        <p className="text-[15px] text-ink-700">Closing marks the work as finished and final. You can reopen it later if the issue returns.</p>
      </ConfirmDialog>
    </div>
  );
}

function NewTicketModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const { can } = useAuth();
  const today = todayInTz(useSessionUser().property.timezone);
  const [unitId, setUnitId] = useState('');
  const [location, setLocation] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TicketCategory>('other');
  const [priority, setPriority] = useState<Priority>('normal');
  const [dueDate, setDueDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const units = useAsync(() => api<UnitAdmin[]>('/units', { query: { pageSize: 300 } }), [], { enabled: open && can('inventory:read') });
  const sortedUnits = useMemo(() => [...(units.data ?? [])].sort((a, b) => a.code.localeCompare(b.code)), [units.data]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (title.trim().length < 3) errs.title = 'Title must be at least 3 characters.';
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await api('/maintenance/tickets', {
        method: 'POST',
        body: {
          unitId: unitId || null,
          location: location.trim() || null,
          title: title.trim(),
          description: description.trim() || null,
          category,
          priority,
          dueDate: dueDate || null,
        },
      });
      toast.success('Ticket created', `${title.trim()} · ${PRIORITY_LABELS[priority]} · ${TICKET_CATEGORY_LABELS[category]}`);
      onCreated();
      onClose();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="New maintenance ticket"
      description="High and urgent tickets notify the maintenance manager and general manager."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="new-ticket-form" loading={saving}>Create ticket</Button>
        </>
      }
    >
      <form id="new-ticket-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-medium text-danger-700">{error}</div> : null}
        <Field label="Title" error={fieldErrors.title} required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="e.g. Air conditioning not cooling in bungalow 4" invalid={!!fieldErrors.title} data-autofocus />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Unit (optional)" error={fieldErrors.unitId} hint={units.error ? 'Units could not be loaded — use the location field.' : 'Link the ticket to a room to allow inventory blocking on resolve.'}>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} disabled={units.loading}>
              <option value="">{units.loading ? 'Loading units…' : 'No specific unit'}</option>
              {sortedUnits.map((u) => (
                <option key={u.id} value={u.id}>Unit {u.code} · {localized(u.unitTypeName)}</option>
              ))}
            </Select>
          </Field>
          <Field label="Location (optional)" error={fieldErrors.location} hint="Use for common areas, e.g. Pool deck, Reception.">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={120} placeholder="e.g. Pool area" />
          </Field>
          <Field label="Category" error={fieldErrors.category}>
            <Select value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)}>
              {TICKET_CATEGORIES.map((c) => <option key={c} value={c}>{TICKET_CATEGORY_LABELS[c]}</option>)}
            </Select>
          </Field>
          <Field label="Priority" error={fieldErrors.priority}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
            </Select>
          </Field>
          <Field label="Due date (optional)" error={fieldErrors.dueDate}>
            <Input type="date" value={dueDate} min={today} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Description (optional)" error={fieldErrors.description}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} placeholder="What happened, what has been checked, access instructions…" />
        </Field>
      </form>
    </Modal>
  );
}

function ResolveModal({ ticket, today, currency, onClose, onDone }: { ticket: MaintenanceTicket; today: string; currency: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [cost, setCost] = useState(ticket.costMinor > 0 ? minorToMadInput(ticket.costMinor) : '');
  const [blockInventory, setBlockInventory] = useState(false);
  const [blockEndDate, setBlockEndDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (notes.trim().length < 2) errs.resolutionNotes = 'Describe what was done to resolve the issue.';
    let costMinor: number | undefined;
    if (cost.trim() !== '') {
      const parsed = parseMadToMinor(cost);
      if (parsed === null || parsed < 0) errs.costMinor = 'Enter a valid cost in MAD (0 or more).';
      else costMinor = parsed;
    }
    if (blockInventory) {
      if (!blockEndDate) errs.blockEndDate = 'Choose the date the unit becomes sellable again.';
      else if (blockEndDate <= today) errs.blockEndDate = 'Block end date must be after today.';
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await api(`/maintenance/tickets/${ticket.id}`, {
        method: 'PATCH',
        body: {
          status: 'resolved',
          resolutionNotes: notes.trim(),
          ...(costMinor !== undefined ? { costMinor } : {}),
          ...(blockInventory ? { blockInventory: true, blockEndDate } : {}),
        },
      });
      toast.success('Ticket resolved', blockInventory ? `Unit ${ticket.unitCode ?? ''} blocked in inventory until ${formatDate(blockEndDate, { year: true })}.` : ticket.title);
      onDone();
      onClose();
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
      title="Resolve ticket"
      description={ticket.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="resolve-ticket-form" loading={saving} icon={Check}>Mark resolved</Button>
        </>
      }
    >
      <form id="resolve-ticket-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-medium text-danger-700">{error}</div> : null}
        <Field label="Resolution notes" error={fieldErrors.resolutionNotes} required>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="What was repaired, parts replaced, follow-up needed…" invalid={!!fieldErrors.resolutionNotes} data-autofocus />
        </Field>
        <Field label={`Cost (${currency}, optional)`} error={fieldErrors.costMinor} hint="Total parts and labour cost in MAD.">
          <Input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0.00" invalid={!!fieldErrors.costMinor} />
        </Field>
        {ticket.unitId ? (
          <div className="rounded-lg border border-ink-200 bg-canvas/50 p-3">
            <Checkbox
              label="Block this unit in inventory"
              hint={`Takes unit ${ticket.unitCode ?? ''} out of sale and creates an availability block starting today (${formatDate(today)}).`}
              checked={blockInventory}
              onChange={setBlockInventory}
            />
            {blockInventory ? (
              <div className="mt-3">
                <Field label="Block until (end date, exclusive)" error={fieldErrors.blockEndDate} required>
                  <Input type="date" value={blockEndDate} min={today} onChange={(e) => setBlockEndDate(e.target.value)} invalid={!!fieldErrors.blockEndDate} />
                </Field>
                <p className="mt-1 text-[13px] text-ink-500">The unit is sellable again from this date. The block can be released early in Inventory → Blocks.</p>
              </div>
            ) : null}
          </div>
        ) : (
          <InfoNote tone="neutral">This ticket is not linked to a unit, so no inventory block can be created.</InfoNote>
        )}
      </form>
    </Modal>
  );
}

function EditTicketModal({ ticket, userId, currency, onClose, onDone }: { ticket: MaintenanceTicket; userId: string; currency: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [priority, setPriority] = useState<Priority>(ticket.priority);
  const [dueDate, setDueDate] = useState(ticket.dueDate ?? '');
  const [assignee, setAssignee] = useState(ticket.assignedTo === userId ? 'me' : ticket.assignedTo ? 'keep' : 'none');
  const [cost, setCost] = useState(ticket.costMinor > 0 ? minorToMadInput(ticket.costMinor) : '');
  const [notes, setNotes] = useState(ticket.resolutionNotes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    let costMinor: number | undefined;
    if (cost.trim() !== '') {
      const parsed = parseMadToMinor(cost);
      if (parsed === null || parsed < 0) errs.costMinor = 'Enter a valid cost in MAD.';
      else costMinor = parsed;
    }
    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }
    const body: Record<string, unknown> = {
      priority,
      dueDate: dueDate || null,
      resolutionNotes: notes.trim() || null,
    };
    if (costMinor !== undefined) body.costMinor = costMinor;
    if (assignee === 'me') body.assignedTo = userId;
    else if (assignee === 'none') body.assignedTo = null;
    setSaving(true);
    try {
      await api(`/maintenance/tickets/${ticket.id}`, { method: 'PATCH', body });
      toast.success('Ticket updated', ticket.title);
      onDone();
      onClose();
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
      title="Edit ticket"
      description={ticket.title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="edit-ticket-form" loading={saving}>Save changes</Button>
        </>
      }
    >
      <form id="edit-ticket-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-medium text-danger-700">{error}</div> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Priority" error={fieldErrors.priority}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}
            </Select>
          </Field>
          <Field label="Due date" error={fieldErrors.dueDate}>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Assignee" error={fieldErrors.assignedTo}>
            <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="none">Unassigned</option>
              <option value="me">Me ({ticket.assignedTo === userId ? 'current' : 'assign to myself'})</option>
              {ticket.assignedTo && ticket.assignedTo !== userId ? <option value="keep">Keep {ticket.assignedToName ?? 'current assignee'}</option> : null}
            </Select>
          </Field>
          <Field label={`Cost (${currency})`} error={fieldErrors.costMinor}>
            <Input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="0.00" invalid={!!fieldErrors.costMinor} />
          </Field>
        </div>
        <Field label="Resolution notes" error={fieldErrors.resolutionNotes}>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} />
        </Field>
        <div className="flex items-start gap-2 text-[13px] text-ink-500">
          <Clock size={12} className="mt-0.5 shrink-0" aria-hidden />
          <span>Title, description, category and unit cannot be changed after creation. Resolve the ticket to add an inventory block.</span>
        </div>
      </form>
    </Modal>
  );
}
