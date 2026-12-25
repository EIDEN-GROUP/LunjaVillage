import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  BrushCleaning,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { HOUSEKEEPING_STATUSES, PRIORITIES, TASK_TYPES, type HousekeepingBoard, type HousekeepingStatus, type HousekeepingTask, type HousekeepingUnitCard, type Priority, type TaskStatus, type TaskType } from '@lunja/contracts';
import { TASK_TYPE_LABELS } from '../lib/labels-fr';
import { HOUSEKEEPING_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import { formatDate, localized, PRIORITY_LABELS, TASK_STATUS_LABELS, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  HousekeepingStatusBadge,
  PageHeader,
  PriorityBadge,
  SectionCard,
  Select,
  Skeleton,
  TaskStatusBadge,
  Textarea,
  Input,
} from '../components/ui';

const TASK_STATUS_FILTERS: (TaskStatus | 'all')[] = ['all', 'pending', 'in_progress', 'done', 'inspected', 'cancelled'];

const HK_TILE: Record<string, { ring: string; bg: string; text: string }> = {
  dirty: { ring: 'border-warn-600/30', bg: 'bg-warn-100/50', text: 'text-warn-700' },
  in_progress: { ring: 'border-primary-500/30', bg: 'bg-primary-50', text: 'text-primary-700' },
  clean: { ring: 'border-info-700/20', bg: 'bg-info-100/50', text: 'text-info-700' },
  inspected: { ring: 'border-success-500/30', bg: 'bg-success-100/60', text: 'text-success-700' },
};

export default function HousekeepingPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [date, setDate] = useState(today);
  const [hkFilter, setHkFilter] = useState<'all' | HousekeepingStatus>('all');
  const [taskFilter, setTaskFilter] = useState<TaskStatus | 'all'>('all');
  const [addOpen, setAddOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const canWrite = can('housekeeping:write');
  const board = useAsync(() => api<HousekeepingBoard>('/housekeeping/board', { query: { date } }), [date]);
  const data = board.data;

  const counts = useMemo(() => {
    const base = { dirty: 0, in_progress: 0, clean: 0, inspected: 0, do_not_disturb: 0, out_of_service: 0 };
    for (const u of data?.units ?? []) base[u.housekeepingStatus] = (base[u.housekeepingStatus] ?? 0) + 1;
    return base;
  }, [data]);

  const units = useMemo(() => {
    const list = data?.units ?? [];
    if (hkFilter === 'all') return list;
    return list.filter((u) => u.housekeepingStatus === hkFilter);
  }, [data, hkFilter]);

  const tasks = useMemo(() => {
    const list = data?.tasks ?? [];
    if (taskFilter === 'all') return list;
    return list.filter((t) => t.status === taskFilter);
  }, [data, taskFilter]);

  const shiftDate = (days: number) => {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    setDate(d.toISOString().slice(0, 10));
  };

  const changeUnitStatus = async (unit: HousekeepingUnitCard, status: HousekeepingStatus) => {
    if (status === unit.housekeepingStatus) return;
    setBusyKey(`unit-${unit.unitId}`);
    try {
      await api(`/housekeeping/units/${unit.unitId}`, { method: 'PATCH', body: { housekeepingStatus: status } });
      toast.success(`Unit ${unit.code} → ${HOUSEKEEPING_STATUS_LABELS[status]}`, 'Housekeeping status updated.');
      board.reload();
    } catch (err) {
      toast.error('Could not update unit status', errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  const updateTask = async (task: HousekeepingTask, patch: { status?: TaskStatus; assignedTo?: string | null }, successMsg: string) => {
    setBusyKey(`task-${task.id}`);
    try {
      await api(`/housekeeping/tasks/${task.id}`, { method: 'PATCH', body: patch });
      toast.success(successMsg, `Unit ${task.unitCode} · ${TASK_TYPE_LABELS[task.taskType]}`);
      board.reload();
    } catch (err) {
      toast.error('Could not update task', errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Housekeeping"
        subtitle="Room status board and cleaning tasks for the selected day."
        actions={
          <>
            <div className="flex items-center gap-1.5">
              <Button size="sm" icon={ChevronLeft} onClick={() => shiftDate(-1)} aria-label="Previous day">Prev</Button>
              <input type="date" className="input h-8 w-[142px] text-xs" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Housekeeping date" />
              <Button size="sm" onClick={() => shiftDate(1)} aria-label="Next day">Next <ChevronRight size={14} aria-hidden /></Button>
              <Button size="sm" variant={date === today ? 'primary' : 'secondary'} onClick={() => setDate(today)}>Today</Button>
            </div>
            {canWrite ? <Button variant="primary" icon={Plus} onClick={() => setAddOpen(true)}>Add task</Button> : null}
          </>
        }
      />

      {/* Summary chips */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {(['dirty', 'in_progress', 'clean', 'inspected'] as HousekeepingStatus[]).map((s) => {
          const style = HK_TILE[s]!;
          const active = hkFilter === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setHkFilter((f) => (f === s ? 'all' : s))}
              aria-pressed={active}
              className={cn(
                'flex items-center justify-between gap-2 rounded-xl border bg-white px-4 py-3 text-left transition-shadow hover:shadow-sm',
                active ? cn(style.ring, style.bg, 'ring-1') : 'border-ink-200/70',
              )}
            >
              <span>
                <span className="block text-[13px] font-bold tracking-wide text-ink-500 uppercase">{HOUSEKEEPING_STATUS_LABELS[s]}</span>
                <span className={cn('block text-2xl leading-tight font-extrabold tabular-nums', style.text)}>{board.initialLoading ? '—' : counts[s]}</span>
              </span>
              <HousekeepingStatusBadge status={s} />
            </button>
          );
        })}
      </div>

      {board.error && !data ? (
        <Card><ErrorState error={board.error} onRetry={board.reload} /></Card>
      ) : board.initialLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-44 w-full" />)}
        </div>
      ) : data ? (
        <div className="space-y-5">
          {/* Unit board */}
          <section>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="text-[15px] font-bold tracking-tight text-ink-900">Unit board</h2>
                <span className="text-xs text-ink-500">{units.length} of {data.units.length} units{date !== today ? ` · ${formatDate(date)}` : ''}</span>
              </div>
              <div className="flex items-center gap-2">
                {hkFilter !== 'all' ? (
                  <Button size="xs" variant="ghost" icon={X} onClick={() => setHkFilter('all')}>Clear filter: {HOUSEKEEPING_STATUS_LABELS[hkFilter]}</Button>
                ) : null}
                {counts.do_not_disturb + counts.out_of_service > 0 ? (
                  <span className="text-[13px] text-ink-500">Do not disturb {counts.do_not_disturb} · Out of service {counts.out_of_service}</span>
                ) : null}
              </div>
            </div>
            {units.length === 0 ? (
              <Card><EmptyState icon={Sparkles} title="No units match this filter" description="Choose another housekeeping status or clear the filter." action={<Button size="sm" onClick={() => setHkFilter('all')}>Show all units</Button>} /></Card>
            ) : (
              <div className={cn('grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4', board.loading && 'opacity-70')}>
                {units.map((u) => (
                  <UnitCard key={u.unitId} unit={u} canWrite={canWrite} busy={busyKey === `unit-${u.unitId}`} onStatus={(s) => void changeUnitStatus(u, s)} />
                ))}
              </div>
            )}
          </section>

          {/* Tasks */}
          <SectionCard
            noPadding
            title={`Tasks due ${formatDate(date, { year: true })}`}
            subtitle={`${tasks.length} of ${data.tasks.length} tasks`}
            action={
              <Select value={taskFilter} onChange={(e) => setTaskFilter(e.target.value as TaskStatus | 'all')} className="h-8 w-auto text-xs" aria-label="Filter tasks by status">
                {TASK_STATUS_FILTERS.map((s) => (
                  <option key={s} value={s}>{s === 'all' ? 'All statuses' : TASK_STATUS_LABELS[s]}{s !== 'all' ? ` (${data.tasks.filter((t) => t.status === s).length})` : ''}</option>
                ))}
              </Select>
            }
          >
            {tasks.length === 0 ? (
              <EmptyState
                icon={ClipboardList}
                title={data.tasks.length === 0 ? 'No tasks scheduled for this date' : 'No tasks with this status'}
                description={data.tasks.length === 0 ? (canWrite ? 'Add a task or check another date. Departure cleans are also planned automatically.' : 'Departure cleans are planned automatically from departures.') : 'Try another status filter.'}
                action={data.tasks.length === 0 && canWrite ? <Button size="sm" variant="primary" icon={Plus} onClick={() => setAddOpen(true)}>Add task</Button> : undefined}
              />
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[980px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Unit</th>
                      <th className="th">Task</th>
                      <th className="th">Priority</th>
                      <th className="th">Status</th>
                      <th className="th">Assignee</th>
                      <th className="th">Due</th>
                      <th className="th text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        staff={data.staff}
                        canWrite={canWrite}
                        busy={busyKey === `task-${t.id}`}
                        onUpdate={(patch, msg) => void updateTask(t, patch, msg)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {!canWrite ? (
            <p className="text-[13px] text-ink-500">Your role has read-only access to housekeeping. Status changes and task actions are hidden.</p>
          ) : null}
        </div>
      ) : null}

      {addOpen && data ? (
        <AddTaskModal
          open
          onClose={() => setAddOpen(false)}
          units={data.units}
          staff={data.staff}
          defaultDate={date}
          onCreated={() => board.reload()}
        />
      ) : null}
    </div>
  );
}

function UnitCard({ unit, canWrite, busy, onStatus }: { unit: HousekeepingUnitCard; canWrite: boolean; busy: boolean; onStatus: (s: HousekeepingStatus) => void }) {
  const t = unit.activeTask;
  return (
    <div className="card flex flex-col gap-2.5 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[17px] leading-tight font-extrabold tracking-tight text-ink-900">{unit.code}</span>
            {unit.unitStatus !== 'active' ? <Badge tone="danger">{unit.unitStatus.replace(/_/g, ' ')}</Badge> : null}
          </div>
          <div className="mt-0.5 truncate text-xs text-ink-500">
            {localized(unit.unitTypeName)}{unit.zoneName ? ` · ${unit.zoneName}` : ''}
          </div>
        </div>
        <HousekeepingStatusBadge status={unit.housekeepingStatus} />
      </div>

      <div className="flex min-h-[22px] flex-wrap gap-1.5">
        {unit.arrivalToday ? <Badge tone="success" dot title={`Arriving today: ${unit.arrivalToday}`}>Arrival · {unit.arrivalToday}</Badge> : null}
        {unit.departureToday ? <Badge tone="clay" dot title={`Departing today: ${unit.departureToday}`}>Departure · {unit.departureToday}</Badge> : null}
        {unit.stayoverToday ? <Badge tone="info" dot>Stayover</Badge> : null}
        {!unit.arrivalToday && !unit.departureToday && !unit.stayoverToday ? <span className="text-[13px] text-ink-400">No movement today</span> : null}
      </div>

      <div className="rounded-lg bg-canvas/80 px-2.5 py-2 text-xs">
        {t ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink-800">{TASK_TYPE_LABELS[t.taskType]}</span>
              <PriorityBadge status={t.priority} />
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[13px] text-ink-500">
              <span>{TASK_STATUS_LABELS[t.status]}</span>
              <span className="truncate">{t.assignedToName ? `Assigned to ${t.assignedToName}` : 'Unassigned'}</span>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-1.5 text-[13px] text-ink-500"><BrushCleaning size={12} aria-hidden /> No open task for this date</div>
        )}
      </div>

      {canWrite ? (
        <label className="flex items-center gap-2 text-[13px] font-semibold text-ink-500">
          <span className="shrink-0">Set status</span>
          <Select
            value={unit.housekeepingStatus}
            disabled={busy}
            onChange={(e) => onStatus(e.target.value as HousekeepingStatus)}
            className="h-8 text-xs"
            aria-label={`Housekeeping status for unit ${unit.code}`}
          >
            {HOUSEKEEPING_STATUSES.map((s) => (
              <option key={s} value={s}>{HOUSEKEEPING_STATUS_LABELS[s]}</option>
            ))}
          </Select>
        </label>
      ) : null}
    </div>
  );
}

function TaskRow({
  task,
  staff,
  canWrite,
  busy,
  onUpdate,
}: {
  task: HousekeepingTask;
  staff: { id: string; fullName: string }[];
  canWrite: boolean;
  busy: boolean;
  onUpdate: (patch: { status?: TaskStatus; assignedTo?: string | null }, msg: string) => void;
}) {
  const canStart = task.status === 'pending';
  const canComplete = task.status === 'in_progress';
  const canInspect = task.status === 'done';
  const canReopen = task.status === 'done';
  const canCancel = task.status === 'pending' || task.status === 'in_progress';
  const hasActions = canWrite && (canStart || canComplete || canInspect || canCancel);

  return (
    <tr className="align-top hover:bg-primary-50/30">
      <td className="td">
        <div className="font-extrabold text-ink-900">{task.unitCode}</div>
        <div className="text-[13px] text-ink-500">{localized(task.unitTypeName)}</div>
      </td>
      <td className="td">
        <div className="font-semibold text-ink-800">{TASK_TYPE_LABELS[task.taskType]}</div>
        {task.reservationReference ? (
          <Link to={`/reservations/${task.reservationId}`} className="font-mono text-[13px] text-primary-700 hover:underline">{task.reservationReference}</Link>
        ) : null}
        {task.notes ? <div className="mt-0.5 max-w-[240px] text-[13px] text-ink-500">{task.notes}</div> : null}
      </td>
      <td className="td"><PriorityBadge status={task.priority} /></td>
      <td className="td"><TaskStatusBadge status={task.status} /></td>
      <td className="td">
        {canWrite ? (
          <Select
            value={task.assignedTo ?? ''}
            disabled={busy || task.status === 'inspected' || task.status === 'cancelled'}
            onChange={(e) => onUpdate({ assignedTo: e.target.value || null }, e.target.value ? 'Task reassigned' : 'Task unassigned')}
            className="h-8 w-[150px] text-xs"
            aria-label={`Assignee for task on unit ${task.unitCode}`}
          >
            <option value="">Unassigned</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>{s.fullName}</option>
            ))}
            {task.assignedTo && !staff.some((s) => s.id === task.assignedTo) ? <option value={task.assignedTo}>{task.assignedToName ?? 'Assigned'}</option> : null}
          </Select>
        ) : (
          <span className="text-ink-700">{task.assignedToName ?? <span className="text-ink-400">Unassigned</span>}</span>
        )}
      </td>
      <td className="td whitespace-nowrap tabular-nums">{formatDate(task.dueDate)}</td>
      <td className="td text-right">
        {!canWrite ? (
          <span className="text-[13px] text-ink-400">Read only</span>
        ) : !hasActions ? (
          <span className="text-[13px] text-ink-400">{task.status === 'inspected' ? 'Inspected' : task.status === 'cancelled' ? 'Cancelled' : '—'}</span>
        ) : (
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {canStart ? <Button size="xs" variant="primary" icon={Play} disabled={busy} onClick={() => onUpdate({ status: 'in_progress' }, 'Task started')}>Start</Button> : null}
            {canComplete ? <Button size="xs" variant="primary" icon={Check} disabled={busy} onClick={() => onUpdate({ status: 'done' }, 'Task completed — unit is clean')}>Complete</Button> : null}
            {canInspect ? <Button size="xs" variant="primary" icon={ShieldCheck} disabled={busy} onClick={() => onUpdate({ status: 'inspected' }, 'Task inspected')}>Mark inspected</Button> : null}
            {canReopen ? <Button size="xs" icon={BrushCleaning} disabled={busy} onClick={() => onUpdate({ status: 'in_progress' }, 'Task reopened')}>Reopen</Button> : null}
            {canCancel ? <Button size="xs" variant="ghost" icon={X} disabled={busy} onClick={() => onUpdate({ status: 'cancelled' }, 'Task cancelled')}>Cancel</Button> : null}
          </div>
        )}
      </td>
    </tr>
  );
}

function AddTaskModal({
  open,
  onClose,
  units,
  staff,
  defaultDate,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  units: HousekeepingUnitCard[];
  staff: { id: string; fullName: string }[];
  defaultDate: string;
  onCreated: () => void;
}) {
  const toast = useToast();
  const [unitId, setUnitId] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('stayover');
  const [priority, setPriority] = useState<Priority>('normal');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueDate, setDueDate] = useState(defaultDate);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDueDate(defaultDate);
  }, [defaultDate]);

  const sortedUnits = useMemo(() => [...units].sort((a, b) => a.code.localeCompare(b.code)), [units]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!unitId) {
      setFieldErrors({ unitId: 'Choose a unit.' });
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      await api('/housekeeping/tasks', {
        method: 'POST',
        body: {
          unitId,
          taskType,
          priority,
          dueDate,
          assignedTo: assignedTo || null,
          notes: notes.trim() || null,
        },
      });
      const unit = units.find((u) => u.unitId === unitId);
      toast.success('Task created', `Unit ${unit?.code ?? ''} · ${TASK_TYPE_LABELS[taskType]} · ${formatDate(dueDate)}`);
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
      title="Add housekeeping task"
      description="Tasks scheduled for the selected date appear on the board and in the task list."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="add-task-form" loading={saving} icon={CalendarPlus}>Create task</Button>
        </>
      }
    >
      <form id="add-task-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && Object.keys(fieldErrors).length === 0 ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">{error}</div> : null}
        <Field label="Unit" error={fieldErrors.unitId} required>
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} data-autofocus>
            <option value="">Select unit…</option>
            {sortedUnits.map((u) => (
              <option key={u.unitId} value={u.unitId}>Unit {u.code} · {localized(u.unitTypeName)}{u.zoneName ? ` · ${u.zoneName}` : ''}</option>
            ))}
          </Select>
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Task type" error={fieldErrors.taskType}>
            <Select value={taskType} onChange={(e) => setTaskType(e.target.value as TaskType)}>
              {TASK_TYPES.map((t) => (
                <option key={t} value={t}>{TASK_TYPE_LABELS[t]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" error={fieldErrors.priority}>
            <Select value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
              ))}
            </Select>
          </Field>
          <Field label="Assign to" error={fieldErrors.assignedTo}>
            <Select value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)}>
              <option value="">Unassigned</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.fullName}</option>
              ))}
            </Select>
          </Field>
          <Field label="Due date" error={fieldErrors.dueDate}>
            <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes (optional)" error={fieldErrors.notes}>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} placeholder="e.g. Guest requested extra pillows, check minibar" />
        </Field>
        {staff.length === 0 ? <p className="text-[13px] text-ink-500">No housekeeping staff are assigned to this property yet — the task can stay unassigned.</p> : null}
      </form>
    </Modal>
  );
}
