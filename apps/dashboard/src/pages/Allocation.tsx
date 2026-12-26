import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lightbulb,
  Pencil,
  RefreshCw,
  Settings2,
  ShieldAlert,
  Split,
  X,
} from '../components/icons';
import { type AllocationBoard, type AllocationPoolLevel, type AllocationPoolRow, type AllocationSuggestion, type AllocationTransfer, type AllocationTypeDay } from '@lunja/contracts';
import { ALLOCATION_TRANSFER_STATUS_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDate, localized, relativeTime, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  InfoNote,
  Input,
  PageHeader,
  SectionCard,
  Select,
  Skeleton,
  Toggle,
} from '../components/ui';

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warn' | 'danger' | 'info' | 'clay' | 'violet';

const LEVEL_BADGE: Record<AllocationPoolLevel, { label: string; tone: BadgeTone }> = {
  normal: { label: 'Normal', tone: 'success' },
  warning: { label: 'Se remplit vite', tone: 'warn' },
  suggest: { label: 'Transfert conseillé', tone: 'clay' },
  critical: { label: 'Critical', tone: 'danger' },
  stop_sell: { label: 'Arrêt des ventes', tone: 'neutral' },
};

const LEVEL_BAR: Record<AllocationPoolLevel, string> = {
  normal: 'bg-primary-600',
  warning: 'bg-warn-600',
  suggest: 'bg-clay-600',
  critical: 'bg-danger-600',
  stop_sell: 'bg-ink-400',
};

const TRANSFER_STATUS_TONE: Record<AllocationTransfer['status'], BadgeTone> = {
  proposed: 'warn',
  applied: 'success',
  rejected: 'neutral',
  cancelled: 'neutral',
};

function isValidDate(s: string | null): s is string {
  return Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
}

/* ───────────────────────── Pool row ───────────────────────── */

function LevelBadge({ level }: { level: AllocationPoolLevel }) {
  const cfg = LEVEL_BADGE[level];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

function PoolTable({ typeDay }: { typeDay: AllocationTypeDay }) {
  return (
    <div className="scroll-thin mt-3 overflow-x-auto">
      <table className="w-full min-w-[860px] border-collapse">
        <thead>
          <tr>
            <th className="th">Réserve</th>
            <th className="th text-right">Attribués</th>
            <th className="th text-right">Réservés</th>
            <th className="th text-right">Bloqués</th>
            <th className="th text-right">Libres</th>
            <th className="th text-right">Transférables</th>
            <th className="th w-[220px]">Remplissage</th>
            <th className="th">Rythme</th>
          </tr>
        </thead>
        <tbody>
          {typeDay.pools.map((p) => (
            <PoolRow key={p.channelCode} p={p} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PoolRow({ p }: { p: AllocationPoolRow }) {
  const pct = p.usagePercent === null ? null : Math.min(100, Math.max(0, p.usagePercent));
  return (
    <tr>
      <td className="td">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[14px] font-medium text-ink-800">{p.channelName}</span>
          {p.isDirect ? <Badge tone="info">Vente directe</Badge> : null}
          {p.disconnected ? <Badge tone="danger">Déconnecté, transferts arrêtés</Badge> : null}
        </div>
        <div className="text-[13px] text-ink-400">{p.channelCode}</div>
      </td>
      <td className="td text-right font-medium tabular-nums text-ink-900">{p.allocated}</td>
      <td className="td text-right tabular-nums text-ink-700">{p.booked}</td>
      <td className="td text-right tabular-nums text-ink-700">{p.held}</td>
      <td className="td text-right font-medium tabular-nums text-ink-900">{p.free}</td>
      <td className="td text-right tabular-nums text-ink-700" title={p.isDirect ? 'Logements libres moins la réserve directe' : 'Logements libres qu\'on peut transférer'}>
        {p.transferable}
      </td>
      <td className="td">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-ink-100" role="presentation">
            <div className={cn('h-full rounded-full', LEVEL_BAR[p.level])} style={{ width: `${pct ?? 0}%` }} />
          </div>
          <span className="text-[14px] font-medium tabular-nums text-ink-700">{p.usagePercent === null ? (p.consumed > 0 ? '—' : '0%') : `${p.usagePercent}%`}</span>
        </div>
        <div className="mt-0.5 text-[13px] text-ink-400">
          {p.consumed}/{p.allocated} used
        </div>
      </td>
      <td className="td max-w-[320px]">
        <LevelBadge level={p.level} />
        {p.alert ? <div className="mt-1 text-[13px] leading-snug text-ink-500">{p.alert}</div> : null}
      </td>
    </tr>
  );
}

/* ───────────────────────── Plan modal ───────────────────────── */

function PlanModal({
  open,
  onClose,
  board,
  initialTypeId,
  initialFrom,
  canWrite,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  board: AllocationBoard | undefined;
  initialTypeId: string;
  initialFrom: string;
  canWrite: boolean;
  onSaved: (jumpTo: string | null) => void;
}) {
  const toast = useToast();
  const typeOptions = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; code: string }>();
    for (const d of board?.days ?? []) {
      for (const t of d.types) if (!seen.has(t.unitTypeId)) seen.set(t.unitTypeId, { id: t.unitTypeId, name: localized(t.unitTypeName), code: t.unitTypeCode });
    }
    return [...seen.values()];
  }, [board]);

  const [unitTypeId, setUnitTypeId] = useState(initialTypeId || typeOptions[0]?.id || '');
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(addDays(initialFrom, 7));
  const [poolUnits, setPoolUnits] = useState<Record<string, string>>({});
  const [safety, setSafety] = useState(String(board?.settings.directSafetyStock ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisable, setConfirmDisable] = useState(false);

  // Prefill from the selected day when opening
  useEffect(() => {
    if (!open || !board) return;
    const first = board.days[0];
    const chosen = unitTypeId || initialTypeId || first?.types[0]?.unitTypeId || '';
    setUnitTypeId(chosen);
    const dayType = first?.types.find((t) => t.unitTypeId === chosen);
    const next: Record<string, string> = {};
    for (const p of board.channels) {
      const alloc = dayType?.mode === 'allocated' ? dayType.pools.find((x) => x.channelCode === p.channelCode)?.allocated ?? 0 : 0;
      next[p.channelCode] = String(alloc);
    }
    setPoolUnits(next);
    setSafety(String(dayType?.mode === 'allocated' ? dayType.directSafetyStock : board.settings.directSafetyStock));
    setFrom(initialFrom);
    setTo(addDays(initialFrom, 7));
    setError(null);
    setConfirmDisable(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const total = (board?.channels ?? []).reduce((sum, c) => sum + Math.max(0, Number(poolUnits[c.channelCode] || 0) || 0), 0);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const pools = (board?.channels ?? []).map((c) => ({ channelCode: c.channelCode, units: Math.max(0, Math.floor(Number(poolUnits[c.channelCode] || 0) || 0)) }));
      await api('/allocations/plan', {
        method: 'PUT',
        body: { unitTypeId, from, to, pools, directSafetyStock: Math.max(0, Math.floor(Number(safety) || 0)) },
      });
      toast.success('Répartition enregistrée', `${formatDate(from)} → ${formatDate(to)} switched to channel pools.`);
      onSaved(from);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!confirmDisable) {
      setConfirmDisable(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/allocations/plan', { method: 'DELETE', body: { unitTypeId, from, to } });
      toast.success('Retour au stock commun', `${formatDate(from)} → ${formatDate(to)} are no longer under channel pools.`);
      onSaved(null);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Modifier la répartition"
      description="Répartissez les logements d'une catégorie entre les canaux pour une période. Les logements non répartis ne sont pas vendus."
      size="lg"
      busy={busy}
      footer={
        <>
          <Button variant="dangerSoft" size="sm" icon={ShieldAlert} onClick={() => void disable()} disabled={!canWrite || busy} className="me-auto">
            {confirmDisable ? 'Confirmer : revenir au stock commun' : 'Revenir au stock commun sur cette période'}
          </Button>
          <Button size="sm" onClick={onClose} disabled={busy}>Annuler</Button>
          <Button size="sm" variant="primary" loading={busy} disabled={!canWrite || !unitTypeId || from >= to} onClick={() => void save()}>
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Catégorie" required htmlFor="plan-unit-type">
            <Select id="plan-unit-type" value={unitTypeId} onChange={(e) => setUnitTypeId(e.target.value)} disabled={busy}>
              {typeOptions.map((t) => (
                <option key={t.id} value={t.id}>{t.name} ({t.code})</option>
              ))}
            </Select>
          </Field>
          <Field label="Du (première nuit)" required htmlFor="plan-from">
            <Input id="plan-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Au (jour du départ)" required error={from >= to ? 'Doit être après la date de début' : undefined} htmlFor="plan-to">
            <Input id="plan-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} disabled={busy} />
          </Field>
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[14px] font-medium text-ink-500 ">Logements par canal (par nuit)</span>
            <span className="text-[14px] text-ink-500">Total allocated: <strong className="tabular-nums text-ink-800">{total}</strong></span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(board?.channels ?? []).map((c) => (
              <Field
                key={c.channelCode}
                htmlFor={`pool-${c.channelCode}`}
                label={
                  <span className="flex items-center gap-1.5">
                    {c.channelName}
                    {c.isDirect ? <Badge tone="info">Direct</Badge> : null}
                    {c.disconnected ? <Badge tone="danger">Déconnecté</Badge> : null}
                  </span>
                }
                hint={c.isDirect ? `Shared by ${c.memberCodes.join(', ')}` : c.accountStatus.replace(/_/g, ' ')}
              >
                <Input
                  id={`pool-${c.channelCode}`}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={poolUnits[c.channelCode] ?? '0'}
                  disabled={busy}
                  onChange={(e) => setPoolUnits((m) => ({ ...m, [c.channelCode]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
        </div>

        <Field
          label="Réserve directe (logements par nuit)"
          hint="Logements gardés pour la vente directe, jamais transférés."
          className="max-w-xs"
          htmlFor="plan-safety"
        >
          <Input id="plan-safety" type="number" min={0} step={1} value={safety} disabled={busy} onChange={(e) => setSafety(e.target.value)} />
        </Field>

        <InfoNote tone="neutral">
          Enregistrer passe chaque nuit de la période en <strong>mode réparti</strong>: a channel can only sell its own pool
          (still capped by global availability). The sum of pools cannot exceed the sellable capacity (active units minus blocks)
          on any night. Existing bookings and holds keep counting against their channel's pool.
        </InfoNote>
        {confirmDisable ? (
          <InfoNote tone="warn">
            Disabling allocation removes the pools for these nights and returns the category-dates to shared inventory
            (every channel sells from the same stock again). Click the confirm button again to proceed.
          </InfoNote>
        ) : null}
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100 px-3 py-2 text-[14px] font-medium text-danger-700">{error}</div> : null}
      </div>
    </Modal>
  );
}

/* ───────────────────────── Approve / reject modals ───────────────────────── */

function ApproveModal({
  transfer,
  isManager,
  threshold,
  onClose,
  onDone,
}: {
  transfer: AllocationTransfer | null;
  isManager: boolean;
  threshold: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [qty, setQty] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (transfer) {
      setQty(String(transfer.quantity));
      setError(null);
    }
  }, [transfer]);
  if (!transfer) return null;
  const quantity = Math.max(1, Math.floor(Number(qty) || 0));
  const needsManager = quantity > threshold;
  const canConfirm = !needsManager || isManager;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/allocations/transfers/${transfer.id}/approve`, { method: 'POST', body: { quantity } });
      toast.success('Transfert effectué', `${quantity} unit(s) moved ${transfer.fromChannelName} → ${transfer.toChannelName}. Both pools were updated and the move is logged.`);
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(transfer)}
      onClose={onClose}
      title="Valider le transfert"
      description="Les logements libres sont recalculés avant le transfert. Si quelque chose a changé, rien n'est déplacé."
      busy={busy}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy}>Annuler</Button>
          <Button size="sm" variant="primary" loading={busy} disabled={!canConfirm} onClick={() => void confirm()}>
            Valider
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl border border-ink-200 bg-canvas/60 p-3 text-[14px] text-ink-700">
          <div className="font-medium text-ink-900">{localized(transfer.unitTypeName)} ({transfer.unitTypeCode})</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span>{transfer.fromChannelName}</span>
            <ArrowRight size={13} aria-hidden className="text-ink-400" />
            <span>{transfer.toChannelName}</span>
          </div>
          <div className="mt-1 text-ink-500">{formatDate(transfer.startDate)} → {formatDate(transfer.endDate)} · {transfer.nights} night(s)</div>
        </div>
        <Field label="Nombre à transférer (par nuit)" required hint={`Proposed: ${transfer.quantity}. You may reduce or increase it; it is re-validated on approval.`}>
          <Input type="number" min={1} step={1} value={qty} onChange={(e) => setQty(e.target.value)} disabled={busy} />
        </Field>
        {needsManager ? (
          <InfoNote tone={canConfirm ? 'warn' : 'danger'} icon={ShieldAlert}>
            {quantity} units is above the large-transfer threshold ({threshold}). {canConfirm ? 'Votre rôle peut valider les gros transferts.' : 'Seule la direction peut valider ce transfert.'}
          </InfoNote>
        ) : null}
        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100 px-3 py-2 text-[14px] font-medium text-danger-700">{error}</div> : null}
      </div>
    </Modal>
  );
}

function RejectModal({ transfer, onClose, onDone }: { transfer: AllocationTransfer | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setReason('');
    setError(null);
  }, [transfer]);
  if (!transfer) return null;
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/allocations/transfers/${transfer.id}/reject`, { method: 'POST', body: { reason: reason.trim() || null } });
      toast.info('Transfert refusé', 'Rien n\'a été déplacé.');
      onDone();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open={Boolean(transfer)}
      onClose={onClose}
      title="Refuser le transfert"
      description="Rien ne change. La proposition reste dans l'historique."
      busy={busy}
      footer={
        <>
          <Button size="sm" onClick={onClose} disabled={busy}>Annuler</Button>
          <Button size="sm" variant="dangerSoft" loading={busy} onClick={() => void confirm()}>Refuser le transfert</Button>
        </>
      }
    >
      <Field label="Raison (facultatif)">
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Direct pool needs the stock tonight" maxLength={280} disabled={busy} />
      </Field>
      {error ? <div role="alert" className="mt-3 rounded-lg border border-danger-600/25 bg-danger-100 px-3 py-2 text-[14px] font-medium text-danger-700">{error}</div> : null}
    </Modal>
  );
}

/* ───────────────────────── Page ───────────────────────── */

export default function AllocationPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [params] = useSearchParams();
  const initialDate = isValidDate(params.get('date')) ? (params.get('date') as string) : today;
  const initialType = params.get('type') ?? '';

  const [date, setDate] = useState(initialDate);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [tick, setTick] = useState(0);
  const reloadAll = () => setTick((t) => t + 1);

  const canWrite = can('allocations:write');
  const canApprove = can('allocations:approve');
  const isManager = user.roles.some((r) => r === 'general_manager' || r === 'owner');

  const board = useAsync(
    () => api<AllocationBoard>('/allocations/board', { query: { from: date, to: addDays(date, 1), unitTypeId: undefined } }),
    [date, tick],
  );
  const suggestions = useAsync(
    () => api<AllocationSuggestion[]>('/allocations/suggestions', { query: { from: date, to: addDays(date, 7), unitTypeId: typeFilter || undefined } }),
    [date, typeFilter, tick],
  );
  const transfers = useAsync(
    () => apiList<AllocationTransfer[]>('/allocations/transfers', { query: { limit: 50 } }),
    [tick],
  );

  const settings = board.data?.settings;

  // Policy form
  const [policy, setPolicy] = useState({ warnPercent: '70', suggestPercent: '85', criticalPercent: '95', largeTransferThreshold: '10', directSafetyStock: '0' });
  useEffect(() => {
    if (!settings) return;
    setPolicy({
      warnPercent: String(settings.warnPercent),
      suggestPercent: String(settings.suggestPercent),
      criticalPercent: String(settings.criticalPercent),
      largeTransferThreshold: String(settings.largeTransferThreshold),
      directSafetyStock: String(settings.directSafetyStock),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.updatedAt]);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const savePolicy = async () => {
    setSavingPolicy(true);
    try {
      await api('/allocations/settings', {
        method: 'PATCH',
        body: {
          warnPercent: Number(policy.warnPercent),
          suggestPercent: Number(policy.suggestPercent),
          criticalPercent: Number(policy.criticalPercent),
          largeTransferThreshold: Number(policy.largeTransferThreshold),
          directSafetyStock: Number(policy.directSafetyStock),
        },
      });
      toast.success('Réglages enregistrés', `Thresholds ${policy.warnPercent} / ${policy.suggestPercent} / ${policy.criticalPercent} %.`);
      reloadAll();
    } catch (err) {
      toast.error('Impossible d\'enregistrer', errorMessage(err));
    } finally {
      setSavingPolicy(false);
    }
  };

  const [togglingKill, setTogglingKill] = useState(false);
  const toggleKillSwitch = async (enabled: boolean) => {
    setTogglingKill(true);
    try {
      await api('/allocations/settings', { method: 'PATCH', body: { transfersEnabled: enabled } });
      toast.info(enabled ? 'Transferts actifs' : 'Transferts en pause', enabled ? 'Les transferts sont de nouveau possibles.' : 'Aucun transfert possible tant que c\'est en pause.');
      reloadAll();
    } catch (err) {
      toast.error('Impossible de changer ce réglage', errorMessage(err));
    } finally {
      setTogglingKill(false);
    }
  };

  const [planOpen, setPlanOpen] = useState(false);
  const [approving, setApproving] = useState<AllocationTransfer | null>(null);
  const [rejecting, setRejecting] = useState<AllocationTransfer | null>(null);
  const [proposingKey, setProposingKey] = useState<string | null>(null);

  const proposeFromSuggestion = async (s: AllocationSuggestion) => {
    setProposingKey(`${s.date}|${s.unitTypeId}|${s.fromChannelCode}|${s.toChannelCode}`);
    try {
      await api('/allocations/transfers', {
        method: 'POST',
        body: {
          unitTypeId: s.unitTypeId,
          fromChannelCode: s.fromChannelCode,
          toChannelCode: s.toChannelCode,
          startDate: s.date,
          endDate: addDays(s.date, 1),
          quantity: s.quantity,
        },
      });
      toast.success('Transfert proposé', `${s.quantity} unit(s) ${s.fromChannelName} → ${s.toChannelName} on ${formatDate(s.date)} — awaiting approval.`);
      reloadAll();
    } catch (err) {
      toast.error('Impossible de proposer le transfert', errorMessage(err));
    } finally {
      setProposingKey(null);
    }
  };

  const day = board.data?.days[0];
  const types = day?.types ?? [];
  const pendingTransfers = (transfers.data?.data ?? []).filter((t) => t.status === 'proposed');
  const sugList = suggestions.data ?? [];
  const criticalCount = sugList.filter((s) => s.level === 'critical').length;
  const suggestCount = sugList.length - criticalCount;

  const CH_COLOR: Record<string, string> = { website: '#C9BBF7', booking_com: '#B9D3F7', expedia: '#F7E08A', airbnb: '#F7C1B9', agoda: '#D7EDB4' };
  const chName = (c: string, n: string) => (c === 'website' ? 'Site web et réception' : n);
  const totalSell = types.reduce((n, t) => n + t.sellable, 0);
  const totalFree = types.reduce((n, t) => n + (t.mode === 'shared' ? t.sellable - t.pools.reduce((m, p) => m + p.consumed, 0) : t.pools.reduce((m, p) => m + p.free, 0)), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[clamp(2rem,3.6vw,3rem)] leading-[1.08] tracking-tight text-ink-900">Disponibilités</h1>
          <p className="mt-2 text-[17px] text-ink-600">Combien de logements sont libres, et qui peut les vendre.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setDate((d) => addDays(d, -1))} aria-label="Nuit précédente" className="grid h-12 w-12 place-items-center rounded-full bg-white hover:bg-ink-100"><ChevronLeft size={20} /></button>
          <label className="relative">
            <span className="flex h-12 items-center rounded-full bg-white px-5 text-[16px] text-ink-900">{date === today ? 'Ce soir' : formatDate(date, { weekday: true })}</span>
            <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Choisir une nuit" className="absolute inset-0 cursor-pointer opacity-0" />
          </label>
          <button type="button" onClick={() => setDate((d) => addDays(d, 1))} aria-label="Nuit suivante" className="grid h-12 w-12 place-items-center rounded-full bg-white hover:bg-ink-100"><ChevronRight size={20} /></button>
        </div>
      </div>

      {/* big summary */}
      <div className="rounded-[28px] bg-[#C9BBF7] p-6 md:p-8">
        <p className="text-[17px] text-ink-800">{date === today ? 'Ce soir' : `La nuit du ${formatDate(date, { weekday: true, year: true })}`}</p>
        <p className="mt-1 text-[clamp(2.4rem,5vw,3.6rem)] leading-none tracking-tight text-ink-900 tabular-nums">
          {board.data ? totalFree : '…'} <span className="text-[0.5em] text-ink-700">logements libres sur {totalSell}</span>
        </p>
        <p className="mt-3 max-w-[60ch] text-[16px] text-ink-800">Un logement réservé n’est jamais revendu : le système bloque toujours la double réservation.</p>
      </div>

      {pendingTransfers.length > 0 ? (
        <div className="rounded-[28px] bg-[#FCF1D2] p-6">
          <p className="text-[19px] text-ink-900">{pendingTransfers.length} déplacement{pendingTransfers.length > 1 ? 's' : ''} à valider</p>
          <ul className="mt-3 space-y-2">
            {pendingTransfers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 rounded-[18px] bg-white px-4 py-3">
                <span className="min-w-0 flex-1 text-[16px] text-ink-900">
                  {t.quantity} × {localized(t.unitTypeName)} : {t.fromChannelName} → {t.toChannelName}
                  <span className="block text-[14px] text-ink-500">du {formatDate(t.startDate)} au {formatDate(t.endDate)}</span>
                </span>
                {canApprove ? (
                  <span className="flex gap-2">
                    <Button size="sm" variant="primary" onClick={() => setApproving(t)}>Valider</Button>
                    <Button size="sm" onClick={() => setRejecting(t)}>Refuser</Button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {board.error ? (
        <Card><ErrorState error={board.error} onRetry={reloadAll} /></Card>
      ) : !board.data ? (
        <Skeleton className="h-64 w-full" />
      ) : types.length === 0 ? (
        <Card><EmptyState icon={Layers} title="Aucun logement" description="Ajoutez des types de logement dans Réglages." /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {types.map((t) => {
            const shared = t.mode === 'shared';
            const used = t.pools.reduce((m, p) => m + p.consumed, 0);
            const free = shared ? t.sellable - used : t.pools.reduce((m, p) => m + p.free, 0);
            const pools = t.pools.filter((p) => p.allocated > 0);
            return (
              <section key={t.unitTypeId} className="rounded-[28px] bg-white p-6">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-[21px] tracking-tight text-ink-900">{localized(t.unitTypeName)}</h2>
                    <p className="text-[15px] text-ink-500">{t.sellable} logements à vendre{t.blocked ? ` · ${t.blocked} fermés` : ''}</p>
                  </div>
                  <p className="shrink-0 text-right">
                    <span className="block text-[32px] leading-none tracking-tight text-ink-900 tabular-nums">{free}</span>
                    <span className="text-[15px] text-ink-500">libres</span>
                  </p>
                </div>

                {/* fill bar */}
                <div className="mt-5 h-3 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full rounded-full bg-ink-900" style={{ width: `${t.sellable ? Math.min(100, (used / t.sellable) * 100) : 0}%` }} />
                </div>
                <p className="mt-2 text-[15px] text-ink-600">{used} réservés sur {t.sellable}</p>

                {shared || pools.length === 0 ? (
                  <p className="mt-4 rounded-[18px] bg-canvas px-4 py-3 text-[16px] text-ink-700">Tous les canaux vendent ces logements ensemble.</p>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {pools.map((p) => (
                      <li key={p.channelId} className="flex items-center gap-3 rounded-[18px] bg-canvas px-4 py-3">
                        <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: CH_COLOR[p.channelCode] ?? '#D9D9E3' }} />
                        <span className="min-w-0 flex-1 truncate text-[16px] text-ink-900">{chName(p.channelCode, p.channelName)}</span>
                        <span className="text-[16px] text-ink-900 tabular-nums">{p.free} libres</span>
                        <span className="text-[15px] text-ink-500 tabular-nums">sur {p.allocated}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {canWrite ? (
                  <Button className="mt-4 w-full" icon={Pencil} onClick={() => { setTypeFilter(t.unitTypeId); setPlanOpen(true); }}>
                    {shared ? 'Donner une part à chaque canal' : 'Changer la part de chaque canal'}
                  </Button>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      <PlanModal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        board={board.data}
        initialTypeId={typeFilter || types[0]?.unitTypeId || ''}
        key={typeFilter}
        initialFrom={date}
        canWrite={canWrite}
        onSaved={(jumpTo) => {
          if (jumpTo) setDate(jumpTo);
          reloadAll();
        }}
      />
      <ApproveModal
        transfer={approving}
        isManager={isManager}
        threshold={settings?.largeTransferThreshold ?? 10}
        onClose={() => setApproving(null)}
        onDone={reloadAll}
      />
      <RejectModal transfer={rejecting} onClose={() => setRejecting(null)} onDone={reloadAll} />
    </div>
  );
}
