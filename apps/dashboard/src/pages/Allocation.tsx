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
} from 'lucide-react';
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
    () => api<AllocationBoard>('/allocations/board', { query: { from: date, to: addDays(date, 1), unitTypeId: typeFilter || undefined } }),
    [date, typeFilter, tick],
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

  return (
    <div className="space-y-5">
      <PageHeader
        title="Disponibilités"
        subtitle="Logements réservés à chaque canal, par catégorie et par nuit. Alertes à 70, 85 et 95 %. Rien ne bouge sans validation de l'équipe."
        actions={
          <>
            {canWrite ? (
              <Button size="sm" variant="primary" icon={Pencil} onClick={() => setPlanOpen(true)} disabled={!board.data}>
                Modifier la répartition
              </Button>
            ) : null}
            <Button size="sm" icon={RefreshCw} loading={board.loading || transfers.loading || suggestions.loading} onClick={reloadAll}>
              Actualiser
            </Button>
          </>
        }
      />

      <InfoNote tone="info" icon={Layers}>
        <strong>Comment ça marche.</strong> Par défaut, tous les canaux vendent les mêmes logements (stock commun). Vous pouvez
        réserver des logements à chaque canal : le site, la réception et le téléphone partagent la <strong>vente directe</strong>, chaque
        plateforme a sa part. Un transfert ne déplace que des logements <strong>libres</strong>, et il est toujours validé par l'équipe.
        Un même logement ne peut jamais être réservé deux fois.
      </InfoNote>

      {settings && !settings.transfersEnabled ? (
        <InfoNote tone="danger" icon={ShieldAlert}>
          <strong>Les transferts sont en pause.</strong> Personne ne peut proposer ou valider de transfert tant qu'ils ne sont pas réactivés plus bas. Les réservations continuent de fonctionner.
        </InfoNote>
      ) : null}

      {/* Summary tiles */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="flex flex-col p-6">
          <div className="text-[16px] text-ink-700">Presque complet (7 nuits)</div>
          <div className={cn('mt-4 text-[clamp(2rem,2.6vw,2.6rem)] leading-none tracking-tight tabular-nums', criticalCount > 0 ? 'text-danger-700' : 'text-ink-900')}>{criticalCount}</div>
          <div className="mt-auto pt-4 text-[14px] text-ink-500">≥ {settings?.criticalPercent ?? 95}% rempli : arrêt des ventes ou transfert urgent</div>
        </Card>
        <Card className="flex flex-col p-6">
          <div className="text-[16px] text-ink-700">Transferts conseillés (7 nuits)</div>
          <div className={cn('mt-4 text-[clamp(2rem,2.6vw,2.6rem)] leading-none tracking-tight tabular-nums', suggestCount > 0 ? 'text-clay-600' : 'text-ink-900')}>{suggestCount}</div>
          <div className="mt-auto pt-4 text-[14px] text-ink-500">≥ {settings?.suggestPercent ?? 85}% rempli, un autre canal a des logements libres</div>
        </Card>
        <Card className="flex flex-col p-6">
          <div className="text-[16px] text-ink-700">À valider</div>
          <div className={cn('mt-4 text-[clamp(2rem,2.6vw,2.6rem)] leading-none tracking-tight tabular-nums', pendingTransfers.length > 0 ? 'text-warn-700' : 'text-ink-900')}>{pendingTransfers.length}</div>
          <div className="mt-auto pt-4 text-[14px] text-ink-500">Transferts proposés en attente</div>
        </Card>
        <Card className="flex flex-col p-6">
          <div className="text-[16px] text-ink-700">Transferts actifs</div>
          <div className="mt-4 flex items-center gap-3">
            <Toggle
              checked={settings?.transfersEnabled ?? true}
              onChange={(v) => void toggleKillSwitch(v)}
              label={settings?.transfersEnabled ? 'Transferts actifs, cliquez pour mettre en pause' : 'Transferts en pause, cliquez pour réactiver'}
              disabled={!canWrite || togglingKill || !settings}
            />
            <span className={cn('text-[22px]', settings?.transfersEnabled ? 'text-ink-800' : 'text-danger-700')}>
              {settings?.transfersEnabled ? 'Actifs' : 'En pause'}
            </span>
          </div>
          <div className="mt-auto pt-4 text-[14px] text-ink-500">Arrêter tous les transferts tout de suite</div>
        </Card>
      </div>

      {/* Date selector + board */}
      <SectionCard
        title={`Tableau du ${formatDate(date, { weekday: true, year: true })}`}
        subtitle="Par canal : attribués, réservés, bloqués, libres et transférables pour la nuit choisie."
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            {typeFilter ? (
              <button
                type="button"
                onClick={() => setTypeFilter('')}
                className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-2.5 py-1 text-[13px] font-medium text-primary-700 hover:bg-primary-100"
              >
                Catégorie filtrée <X size={12} aria-hidden /> effacer
              </button>
            ) : null}
            <Button size="sm" icon={ChevronLeft} onClick={() => setDate((d) => addDays(d, -1))} aria-label="Nuit précédente">
              <span className="sr-only">Nuit précédente</span>
            </Button>
            <Input
              type="date"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              className="h-8 w-[150px] text-xs"
              aria-label="Date"
            />
            <Button size="sm" icon={ChevronRight} onClick={() => setDate((d) => addDays(d, 1))} aria-label="Nuit suivante">
              <span className="sr-only">Nuit suivante</span>
            </Button>
            <Button size="sm" onClick={() => setDate(today)} disabled={date === today}>Aujourd'hui</Button>
          </div>
        }
      >
        {board.error ? (
          <ErrorState error={board.error} onRetry={reloadAll} />
        ) : board.initialLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : types.length === 0 ? (
          <EmptyState icon={CalendarDays} title="Aucune catégorie" description="Aucun type de logement en service." />
        ) : (
          <div className="space-y-4">
            {types.map((t) => (
              <div key={t.unitTypeId} className="rounded-xl border border-ink-200/80 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[16px] font-medium tracking-tight text-ink-900">{localized(t.unitTypeName)}</span>
                    <Badge tone="neutral">{t.unitTypeCode}</Badge>
                    {t.mode === 'allocated' ? <Badge tone="primary">Mode réparti</Badge> : <Badge tone="neutral">Stock commun</Badge>}
                    {t.overAllocated ? <Badge tone="danger">Trop réparti : moins de logements que prévu</Badge> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-ink-600 tabular-nums">
                    <span>À vendre <strong className="text-ink-900">{t.sellable}</strong>{t.blocked > 0 ? ` (${t.activeUnits} active − ${t.blocked} blocked)` : ''}</span>
                    {t.mode === 'allocated' ? (
                      <>
                        <span>Attribués <strong className="text-ink-900">{t.allocatedTotal}</strong></span>
                        <span className={t.unallocated < 0 ? 'text-danger-700' : ''}>Non répartis <strong>{t.unallocated}</strong></span>
                        <span>Réserve directe <strong className="text-ink-900">{t.directSafetyStock}</strong></span>
                      </>
                    ) : (
                      <span className="text-ink-500">tous les canaux vendent les mêmes {t.sellable} logements</span>
                    )}
                  </div>
                </div>
                <div className="px-4 pb-4">
                  {t.mode === 'allocated' ? (
                    <PoolTable typeDay={t} />
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-ink-200 bg-canvas/40 px-3 py-3">
                      <p className="max-w-2xl text-[14px] leading-relaxed text-ink-600">
                        <strong>Stock commun</strong> : cette nuit, tous les canaux vendent les mêmes logements. Cliquez sur Répartir pour en réserver à chaque canal.
                      </p>
                      {canWrite ? (
                        <Button size="sm" icon={Pencil} onClick={() => setPlanOpen(true)}>Répartir</Button>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Suggestions */}
      <SectionCard
        title="Transferts conseillés (7 nuits)"
        subtitle={`Pools at or above the suggestion threshold between ${formatDate(date)} and ${formatDate(addDays(date, 7))} with another pool that has spare free units. Proposing creates a pending transfer — staff still approve it.`}
        action={<Badge tone={sugList.length > 0 ? 'clay' : 'neutral'}>{sugList.length} suggestion{sugList.length === 1 ? '' : 's'}</Badge>}
      >
        {suggestions.error ? (
          <ErrorState error={suggestions.error} onRetry={reloadAll} />
        ) : suggestions.initialLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : sugList.length === 0 ? (
          <EmptyState icon={Lightbulb} title="Aucun transfert conseillé" description="Rien à transférer sur les 7 prochaines nuits." />
        ) : (
          <ul className="divide-y divide-ink-100">
            {sugList.map((s) => {
              const key = `${s.date}|${s.unitTypeId}|${s.fromChannelCode}|${s.toChannelCode}`;
              return (
                <li key={key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={s.level === 'critical' ? 'danger' : 'clay'}>{s.level === 'critical' ? 'Critical' : 'Transfert conseillé'}</Badge>
                      <span className="text-[14px] font-medium text-ink-800">{formatDate(s.date, { weekday: true })}</span>
                      <span className="text-[14px] text-ink-500">· {localized(s.unitTypeName)} ({s.unitTypeCode})</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px] text-ink-700">
                      <span className="font-medium">{s.fromChannelName}</span>
                      <ArrowRight size={12} aria-hidden className="text-ink-400" />
                      <span className="font-medium">{s.toChannelName}</span>
                      <span className="text-ink-500">· move {s.quantity} unit(s) of the {s.fromAvailable} free</span>
                    </div>
                    <div className="text-[14px] text-ink-500">{s.message}</div>
                  </div>
                  {canWrite ? (
                    <Button
                      size="sm"
                      variant="primary"
                      icon={Split}
                      loading={proposingKey === key}
                      disabled={settings ? !settings.transfersEnabled : true}
                      title={settings && !settings.transfersEnabled ? 'Les transferts sont en pause' : undefined}
                      onClick={() => void proposeFromSuggestion(s)}
                    >
                      Proposer un transfert
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>

      {/* Transfers */}
      <SectionCard
        title="Transfers"
        subtitle="Proposer, puis valider (accepter, changer la quantité ou refuser). Au-delà du seuil, seule la direction peut valider."
        noPadding
        action={<Badge tone={pendingTransfers.length > 0 ? 'warn' : 'neutral'}>{pendingTransfers.length} pending</Badge>}
      >
        {transfers.error ? (
          <div className="p-4"><ErrorState error={transfers.error} onRetry={reloadAll} /></div>
        ) : transfers.initialLoading ? (
          <div className="p-4"><Skeleton className="h-24 w-full" /></div>
        ) : (transfers.data?.data ?? []).length === 0 ? (
          <div className="p-4">
            <EmptyState icon={Split} title="Aucun transfert pour l'instant" description="Proposez-en un depuis les conseils ou le tableau." />
          </div>
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Proposé</th>
                  <th className="th">Catégorie</th>
                  <th className="th">Transfert</th>
                  <th className="th">Nuits</th>
                  <th className="th text-right">Qty</th>
                  <th className="th">Statut</th>
                  <th className="th">Décision</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(transfers.data?.data ?? []).map((t) => {
                  const needsManager = t.requiresManagerApproval;
                  const blockedManager = needsManager && !isManager;
                  return (
                    <tr key={t.id}>
                      <td className="td text-[14px] text-ink-500">
                        <div>{relativeTime(t.createdAt)}</div>
                        <div className="text-ink-400">{t.createdByName ?? '—'}</div>
                      </td>
                      <td className="td">
                        <div className="text-[14px] font-medium text-ink-800">{localized(t.unitTypeName)}</div>
                        <div className="text-[13px] text-ink-400">{t.unitTypeCode}</div>
                      </td>
                      <td className="td text-[14px]">
                        <span className="font-medium text-ink-800">{t.fromChannelName}</span>
                        <ArrowRight size={11} aria-hidden className="mx-1 inline text-ink-400" />
                        <span className="font-medium text-ink-800">{t.toChannelName}</span>
                        {t.note ? <div className="text-[13px] text-ink-400">{t.note}</div> : null}
                      </td>
                      <td className="td text-[14px] whitespace-nowrap text-ink-600 tabular-nums">
                        {formatDate(t.startDate)} → {formatDate(t.endDate)}
                        <div className="text-[13px] text-ink-400">{t.nights} night{t.nights === 1 ? '' : 's'}</div>
                      </td>
                      <td className="td text-right font-medium tabular-nums text-ink-900">
                        {t.quantity}
                        {needsManager ? <div className="text-[13px] font-medium text-clay-600">important</div> : null}
                      </td>
                      <td className="td">
                        <Badge tone={TRANSFER_STATUS_TONE[t.status]}>{ALLOCATION_TRANSFER_STATUS_LABELS[t.status]}</Badge>
                        {t.status === 'applied' && t.applied && t.applied.length > 0 ? (
                          <div className="mt-1 text-[13px] text-ink-400">
                            {t.applied[0].fromAllocatedBefore}→{t.applied[0].fromAllocatedAfter} / {t.applied[0].toAllocatedBefore}→{t.applied[0].toAllocatedAfter} (v{t.applied[0].fromVersion})
                            {t.applied.length > 1 ? ` · ${t.applied.length} nights` : ''}
                          </div>
                        ) : null}
                      </td>
                      <td className="td text-[14px] text-ink-500">
                        {t.approvedByName ? (
                          <>
                            <div className="font-medium text-ink-700">Applied by {t.approvedByName}</div>
                            <div>{t.approvedAt ? relativeTime(t.approvedAt) : ''}</div>
                          </>
                        ) : t.rejectedByName ? (
                          <>
                            <div className="font-medium text-ink-700">Rejected by {t.rejectedByName}</div>
                            {t.reason ? <div className="text-ink-500">“{t.reason}”</div> : null}
                          </>
                        ) : (
                          <span>Awaiting a decision{needsManager ? ' (GM / Owner)' : ''}</span>
                        )}
                      </td>
                      <td className="td text-right">
                        {t.status === 'proposed' && canApprove ? (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => setApproving(t)}
                              disabled={settings ? !settings.transfersEnabled : true}
                              title={
                                settings && !settings.transfersEnabled
                                  ? 'Les transferts sont en pause'
                                  : blockedManager
                                    ? `Needs General Manager or Owner approval (above ${settings?.largeTransferThreshold ?? 10} units)`
                                    : undefined
                              }
                            >
                              {blockedManager ? 'Direction seulement' : 'Approve'}
                            </Button>
                            <Button size="sm" onClick={() => setRejecting(t)}>Refuser</Button>
                          </div>
                        ) : t.status === 'proposed' ? (
                          <span className="text-[13px] text-ink-400">Votre rôle ne permet pas de valider</span>
                        ) : (
                          <span className="text-[13px] text-ink-400">—</span>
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

      {/* Policy panel */}
      <SectionCard
        title="Seuils et règles"
        subtitle="Seuils de départ : 70 % alerte, 85 % transfert conseillé, 95 % critique. Chaque changement est enregistré."
        action={<Settings2 size={16} aria-hidden className="text-ink-400" />}
      >
        {board.initialLoading || !settings ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Field label="Alerte %" hint="Alerte seulement">
                <Input type="number" min={1} max={100} value={policy.warnPercent} disabled={!canWrite || savingPolicy} onChange={(e) => setPolicy((p) => ({ ...p, warnPercent: e.target.value }))} />
              </Field>
              <Field label="Transfert conseillé %" hint="Un canal a des logements en trop">
                <Input type="number" min={1} max={100} value={policy.suggestPercent} disabled={!canWrite || savingPolicy} onChange={(e) => setPolicy((p) => ({ ...p, suggestPercent: e.target.value }))} />
              </Field>
              <Field label="Critique %" hint="Arrêt des ventes ou transfert urgent">
                <Input type="number" min={1} max={100} value={policy.criticalPercent} disabled={!canWrite || savingPolicy} onChange={(e) => setPolicy((p) => ({ ...p, criticalPercent: e.target.value }))} />
              </Field>
              <Field label="Seuil de gros transfert" hint="Au-delà : direction seulement">
                <Input type="number" min={0} max={1000} value={policy.largeTransferThreshold} disabled={!canWrite || savingPolicy} onChange={(e) => setPolicy((p) => ({ ...p, largeTransferThreshold: e.target.value }))} />
              </Field>
              <Field label="Réserve directe (par défaut)" hint="Gardés pour la vente directe">
                <Input type="number" min={0} max={1000} value={policy.directSafetyStock} disabled={!canWrite || savingPolicy} onChange={(e) => setPolicy((p) => ({ ...p, directSafetyStock: e.target.value }))} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[14px] text-ink-500">
                Les seuils doivent suivre l'ordre : alerte ≤ conseil ≤ critique.
              </p>
              {canWrite ? (
                <Button size="sm" variant="primary" loading={savingPolicy} onClick={() => void savePolicy()}>Enregistrer</Button>
              ) : (
                <span className="text-[14px] text-ink-400">Votre rôle ne permet pas de modifier ces réglages.</span>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      <p className="text-[13px] text-ink-400">
        Times shown in {tz}. Transfers update the platform pools atomically; channels without a live connector (Booking.com, Expedia, …) must be
        adjusted manually in their extranet, and live connectors push the new allocation on their next sync. Channels in error or disabled are
        shown as disconnected and cannot send or receive transfers.
      </p>

      <PlanModal
        open={planOpen}
        onClose={() => setPlanOpen(false)}
        board={board.data}
        initialTypeId={typeFilter || types[0]?.unitTypeId || ''}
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
