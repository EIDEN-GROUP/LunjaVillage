import { useEffect, useState, type FormEvent } from 'react';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod, type ReservationDetail, type ReservationSummary } from '@lunja/contracts';
import { api, ApiError, errorMessage, validationErrors } from '../lib/api';
import { formatDate, formatMoney, minorToMadInput, parseMadToMinor } from '../lib/format';
import { useToast } from './overlays';
import { Button, Field, InfoNote, Input, Select, Textarea } from './ui';
import { Modal } from './overlays';
import { LogIn, LogOut, UserCheck, Wallet } from 'lucide-react';

type AnyReservation = Pick<ReservationSummary, 'id' | 'reference' | 'currency' | 'totalMinor' | 'paidMinor' | 'balanceMinor'> & {
  guest?: { firstName: string; lastName: string };
  unitType?: { name: { fr: string; en: string; ar: string } };
  checkIn?: string;
  checkOut?: string;
};

function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100/70 px-3 py-2 text-xs font-semibold text-danger-700">
      {error}
    </div>
  );
}

/* ───────────────────────── Check-in ───────────────────────── */

export function CheckInDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: (AnyReservation & { availableUnits?: { id: string; code: string }[]; unit?: { id: string; code: string } | null }) | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [unitId, setUnitId] = useState('');
  const [idVerified, setIdVerified] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && reservation) {
      setUnitId(reservation.unit?.id ?? '');
      setIdVerified(false);
      setNotes('');
      setError(null);
    }
  }, [open, reservation]);

  if (!reservation) return null;
  const units = reservation.availableUnits ?? [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!idVerified) {
      setError('Confirm that you have verified the guest’s identity document before checking in.');
      return;
    }
    setSaving(true);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/check-in`, {
        method: 'POST',
        body: { unitId: unitId || undefined, idVerified: true, notes: notes.trim() || undefined },
      });
      toast.success(`Checked in — ${reservation.reference}`, detail.unit ? `Unit ${detail.unit.code} assigned.` : undefined);
      onDone(detail);
      onClose();
    } catch (err) {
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
      title="Check in guest"
      description={`${reservation.reference}${reservation.guest ? ` · ${reservation.guest.firstName} ${reservation.guest.lastName}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="checkin-form" loading={saving} icon={LogIn}>Check in</Button>
        </>
      }
    >
      <form id="checkin-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        <Field label="Assign unit" hint={units.length === 0 ? 'No unit is currently free for this stay — the server will try to auto-assign and may reject if none is available.' : 'Choose a unit or let the system pick the first assignable one.'}>
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Auto-assign first available unit</option>
            {units.map((u) => (
              <option key={u.id} value={u.id}>Unit {u.code}</option>
            ))}
          </Select>
        </Field>
        <label className="flex items-start gap-2.5 rounded-lg border border-ink-200 bg-canvas/60 px-3 py-2.5 text-[13px] text-ink-800">
          <input type="checkbox" checked={idVerified} onChange={(e) => setIdVerified(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0f6b78]" />
          <span>
            I verified the guest’s ID document <span className="text-clay-500">*</span>
            <span className="mt-0.5 block text-xs text-ink-500">Required for guest registration and police declarations.</span>
          </span>
        </label>
        <Field label="Front desk note (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Early arrival, room upgraded" />
        </Field>
      </form>
    </Modal>
  );
}

/* ───────────────────────── Check-out ───────────────────────── */

export function CheckOutDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: AnyReservation | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setNotes('');
      setError(null);
    }
  }, [open]);

  if (!reservation) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/check-out`, {
        method: 'POST',
        body: { notes: notes.trim() || undefined },
      });
      toast.success(`Checked out — ${reservation.reference}`, 'Folio closed and a departure clean task was queued.');
      onDone(detail);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const balance = reservation.balanceMinor;
  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="Check out guest"
      description={`${reservation.reference}${reservation.guest ? ` · ${reservation.guest.firstName} ${reservation.guest.lastName}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="checkout-form" loading={saving} icon={LogOut}>Check out</Button>
        </>
      }
    >
      <form id="checkout-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        {balance > 0 ? (
          <InfoNote tone="warn">
            This reservation still has an outstanding balance of <strong>{formatMoney(balance, reservation.currency)}</strong>. You can still check out; record a payment afterwards from the reservation or finance screen.
          </InfoNote>
        ) : (
          <InfoNote tone="success">Balance is settled. Checking out closes the folio and flags the unit for departure cleaning.</InfoNote>
        )}
        <Field label="Check-out note (optional)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Left luggage until 16:00" />
        </Field>
      </form>
    </Modal>
  );
}

/* ───────────────────────── Assign unit ───────────────────────── */

export function AssignUnitDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: (AnyReservation & { availableUnits: { id: string; code: string }[]; unit?: { id: string; code: string } | null }) | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [unitId, setUnitId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && reservation) {
      setUnitId(reservation.unit?.id ?? '');
      setError(null);
    }
  }, [open, reservation]);

  if (!reservation) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!unitId) {
      setError('Select a unit to assign.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/assign-unit`, { method: 'POST', body: { unitId } });
      toast.success('Unit assigned', detail.unit ? `Unit ${detail.unit.code} is now linked to ${reservation.reference}.` : undefined);
      onDone(detail);
      onClose();
    } catch (err) {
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
      title="Assign unit"
      description={`${reservation.reference} · ${formatDate(reservation.checkIn)} → ${formatDate(reservation.checkOut)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="assign-unit-form" loading={saving} icon={UserCheck}>Assign unit</Button>
        </>
      }
    >
      <form id="assign-unit-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        {reservation.availableUnits.length === 0 ? (
          <InfoNote tone="warn">No unit of this type is free for the full stay. Adjust the dates or resolve the conflicting booking first.</InfoNote>
        ) : null}
        <Field label="Available units" required>
          <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            <option value="">Select a unit…</option>
            {reservation.availableUnits.map((u) => (
              <option key={u.id} value={u.id}>Unit {u.code}{reservation.unit?.id === u.id ? ' (currently assigned)' : ''}</option>
            ))}
          </Select>
        </Field>
      </form>
    </Modal>
  );
}

/* ───────────────────────── Record payment ───────────────────────── */

export function PaymentDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: AnyReservation | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [direction, setDirection] = useState<'payment' | 'refund'>('payment');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && reservation) {
      setDirection('payment');
      setAmount(minorToMadInput(Math.max(0, reservation.balanceMinor)));
      setMethod('cash');
      setReference('');
      setNotes('');
      setError(null);
      setFieldErrors({});
    }
  }, [open, reservation]);

  if (!reservation) return null;
  const currency = reservation.currency;
  const netPaid = Math.max(0, reservation.paidMinor);

  const switchDirection = (d: 'payment' | 'refund') => {
    setDirection(d);
    setAmount(minorToMadInput(d === 'payment' ? Math.max(0, reservation.balanceMinor) : netPaid));
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    const amountMinor = parseMadToMinor(amount);
    if (amountMinor === null || amountMinor <= 0) {
      setFieldErrors({ amountMinor: 'Enter an amount greater than zero.' });
      return;
    }
    if (direction === 'refund' && amountMinor > netPaid) {
      setFieldErrors({ amountMinor: `Refund cannot exceed the net amount paid (${formatMoney(netPaid, currency)}).` });
      return;
    }
    setSaving(true);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/payments`, {
        method: 'POST',
        body: { amountMinor, method, direction, reference: reference.trim() || null, notes: notes.trim() || null },
      });
      toast.success(direction === 'payment' ? 'Payment recorded' : 'Refund recorded', `${formatMoney(amountMinor, currency)} · ${PAYMENT_METHOD_LABELS[method]} · ${reservation.reference}`);
      onDone(detail);
      onClose();
    } catch (err) {
      setFieldErrors(validationErrors(err));
      setError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      busy={saving}
      title="Record payment or refund"
      description={`${reservation.reference} · Total ${formatMoney(reservation.totalMinor, currency)} · Paid ${formatMoney(reservation.paidMinor, currency)} · Balance ${formatMoney(reservation.balanceMinor, currency)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" type="submit" form="payment-form" loading={saving} icon={Wallet}>
            {direction === 'payment' ? 'Record payment' : 'Record refund'}
          </Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error && Object.keys(fieldErrors).length === 0 ? error : null} />
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-ink-100 p-1">
          {(['payment', 'refund'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => switchDirection(d)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold capitalize transition-colors ${direction === d ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}
            >
              {d === 'payment' ? 'Payment received' : 'Refund to guest'}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`Amount (${currency})`} error={fieldErrors.amountMinor} required>
            <Input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" invalid={!!fieldErrors.amountMinor} data-autofocus />
          </Field>
          <Field label="Method" error={fieldErrors.method} required>
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Reference (optional)" hint="Receipt number, transfer reference or terminal slip." error={fieldErrors.reference}>
          <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={160} placeholder="e.g. TXN-48213" />
        </Field>
        <Field label="Notes (optional)" error={fieldErrors.notes}>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} />
        </Field>
        {direction === 'refund' ? (
          <InfoNote tone="info">Refunds cannot exceed the net amount already paid ({formatMoney(netPaid, currency)}).</InfoNote>
        ) : reservation.balanceMinor > 0 ? (
          <InfoNote tone="neutral">Outstanding balance on this reservation: <strong>{formatMoney(reservation.balanceMinor, currency)}</strong>.</InfoNote>
        ) : null}
      </form>
    </Modal>
  );
}

/* ───────────────────────── Cancel ───────────────────────── */

export function CancelDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: (AnyReservation & { canCancel?: boolean }) | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [waivePenalty, setWaivePenalty] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setWaivePenalty(false);
      setRefundAmount('');
      setError(null);
      setFieldErrors({});
    }
  }, [open]);

  if (!reservation) return null;
  const currency = reservation.currency;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (reason.trim().length < 2) {
      setFieldErrors({ reason: 'Give a short reason for the cancellation.' });
      return;
    }
    let refundAmountMinor: number | undefined;
    if (refundAmount.trim() !== '') {
      const parsed = parseMadToMinor(refundAmount);
      if (parsed === null || parsed < 0) {
        setFieldErrors({ refundAmountMinor: 'Enter a valid refund amount in MAD, or leave blank for the policy default.' });
        return;
      }
      refundAmountMinor = parsed;
    }
    setSaving(true);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/cancel`, {
        method: 'POST',
        body: { reason: reason.trim(), waivePenalty, ...(refundAmountMinor !== undefined ? { refundAmountMinor } : {}) },
      });
      toast.success(`Reservation cancelled — ${reservation.reference}`, detail.paidMinor !== reservation.paidMinor ? 'Any applicable refund was recorded on the folio.' : undefined);
      onDone(detail);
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
      title="Cancel reservation"
      description={`${reservation.reference} · ${formatMoney(reservation.totalMinor, currency)} · Paid ${formatMoney(reservation.paidMinor, currency)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Keep reservation</Button>
          <Button variant="danger" type="submit" form="cancel-form" loading={saving}>Cancel reservation</Button>
        </>
      }
    >
      <form id="cancel-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error && Object.keys(fieldErrors).length === 0 ? error : null} />
        <InfoNote tone="warn">
          Cancelling releases the room nights. The cancellation penalty follows the rate plan policy unless you waive it; any refund is recorded as a refund payment.
        </InfoNote>
        <Field label="Reason" error={fieldErrors.reason} required>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Guest requested cancellation by phone" invalid={!!fieldErrors.reason} data-autofocus />
        </Field>
        <label className="flex items-start gap-2.5 text-[13px] text-ink-800">
          <input type="checkbox" checked={waivePenalty} onChange={(e) => setWaivePenalty(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#0f6b78]" />
          <span>Waive cancellation penalty<span className="mt-0.5 block text-xs text-ink-500">No penalty is charged regardless of rate plan or timing.</span></span>
        </label>
        <Field label={`Refund amount (${currency}, optional)`} hint="Leave blank to refund whatever remains after the policy penalty." error={fieldErrors.refundAmountMinor}>
          <Input value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} inputMode="decimal" placeholder="Policy default" invalid={!!fieldErrors.refundAmountMinor} />
        </Field>
      </form>
    </Modal>
  );
}

/* ───────────────────────── No-show ───────────────────────── */

export function NoShowDialog({
  reservation,
  open,
  onClose,
  onDone,
}: {
  reservation: AnyReservation | null;
  open: boolean;
  onClose: () => void;
  onDone: (detail: ReservationDetail) => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setError(null);
    }
  }, [open]);

  if (!reservation) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const detail = await api<ReservationDetail>(`/reservations/${reservation.id}/no-show`, {
        method: 'POST',
        body: { reason: reason.trim() || null },
      });
      toast.success(`Marked as no-show — ${reservation.reference}`);
      onDone(detail);
      onClose();
    } catch (err) {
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
      title="Mark as no-show"
      description={`${reservation.reference}${reservation.guest ? ` · ${reservation.guest.firstName} ${reservation.guest.lastName}` : ''}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="danger" type="submit" form="noshow-form" loading={saving}>Mark no-show</Button>
        </>
      }
    >
      <form id="noshow-form" onSubmit={submit} className="space-y-4">
        <ErrorBanner error={error} />
        <InfoNote tone="warn">The guest did not arrive. Inventory is released and the reservation can no longer be checked in.</InfoNote>
        <Field label="Reason (optional)">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Guest did not arrive and could not be reached" data-autofocus />
        </Field>
      </form>
    </Modal>
  );
}
