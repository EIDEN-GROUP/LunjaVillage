import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Mail, Pencil, Phone, Save, ShieldCheck, Star, Users } from 'lucide-react';
import type { GuestDetail, GuestHistoryRow } from '@lunja/contracts';
import { useAuth } from '../auth/AuthContext';
import { api, errorMessage, validationErrors } from '../lib/api';
import { displayContact, formatDate, formatMoney, localized, relativeTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Drawer, useToast } from '../components/overlays';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DL,
  DLItem,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  PaymentStatusBadge,
  ReservationStatusBadge,
  Select,
  SectionCard,
  Skeleton,
  Textarea,
} from '../components/ui';

const LANGUAGES = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
  { id: 'ar', label: 'العربية' },
];

export default function GuestDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const canWrite = can('guests:write');
  const { data, error, initialLoading, reload } = useAsync(() => api<GuestDetail>(`/guests/${id}`), [id]);
  const [editOpen, setEditOpen] = useState(false);

  if (initialLoading) {
    return (
      <div>
        <Skeleton className="mb-4 h-8 w-64" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card className="p-4 lg:col-span-1"><Skeleton className="h-56 w-full" /></Card>
          <Card className="p-4 lg:col-span-2"><Skeleton className="h-56 w-full" /></Card>
        </div>
      </div>
    );
  }
  if (error && !data) {
    return (
      <Card>
        <ErrorState error={error} onRetry={reload} />
        <div className="border-t border-ink-100 p-3 text-center">
          <Button icon={ArrowLeft} onClick={() => navigate('/guests')}>Back to guests</Button>
        </div>
      </Card>
    );
  }
  const g = data!;

  return (
    <div>
      <PageHeader
        title={`${g.firstName} ${g.lastName}`}
        subtitle={`Guest profile · ${g.stays ?? 0} stay${(g.stays ?? 0) === 1 ? '' : 's'} · ${g.vip ? 'VIP' : 'Standard guest'}`}
        actions={
          <>
            <Button icon={ArrowLeft} onClick={() => navigate('/guests')}>All guests</Button>
            {canWrite ? <Button variant="primary" icon={Pencil} onClick={() => setEditOpen(true)}>Edit profile</Button> : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <Card className="p-5">
            <div className="flex items-center gap-3">
              <Avatar name={`${g.firstName} ${g.lastName}`} size="lg" />
              <div className="min-w-0">
                <div className="truncate text-lg font-extrabold tracking-tight text-ink-900">{g.firstName} {g.lastName}</div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {g.vip ? <Badge tone="clay" icon={Crown}>VIP</Badge> : null}
                  {g.marketingConsent ? <Badge tone="info" icon={Star}>Marketing consent</Badge> : null}
                  {!g.marketingConsent ? <Badge tone="neutral">No marketing consent</Badge> : null}
                </div>
              </div>
            </div>
            <div className="mt-4 space-y-2 text-[13px]">
              <div className="flex items-center gap-2 text-ink-700"><Mail size={14} className="text-ink-400" aria-hidden />{displayContact(g.email, g.emailMasked) || '—'}</div>
              <div className="flex items-center gap-2 text-ink-700"><Phone size={14} className="text-ink-400" aria-hidden />{displayContact(g.phone, g.phoneMasked) || '—'}</div>
              <div className="flex items-center gap-2 text-ink-700"><ShieldCheck size={14} className="text-ink-400" aria-hidden />Document: {g.documentType ? `${g.documentType.toUpperCase()} · ${g.documentNumberMasked ?? '••••'}` : 'Not recorded'}</div>
            </div>
            <p className="mt-3 text-[11px] text-ink-500">
              {g.email === null && g.emailMasked ? 'Contact details are masked for your role.' : 'Raw identity document numbers are never stored — only the last digits.'}
            </p>
          </Card>

          <SectionCard title="Profile details">
            <DL cols={1}>
              <DLItem label="Country">{g.country ?? '—'}</DLItem>
              <DLItem label="City">{g.city ?? '—'}</DLItem>
              <DLItem label="Address">{[g.addressLine, g.postalCode].filter(Boolean).join(', ') || '—'}</DLItem>
              <DLItem label="Preferred language">{LANGUAGES.find((l) => l.id === g.preferredLanguage)?.label ?? g.preferredLanguage}</DLItem>
              <DLItem label="Document nationality">{g.documentNationality ?? '—'}</DLItem>
              <DLItem label="Guest since">{formatDate(g.createdAt.slice(0, 10), { year: true, weekday: false })}</DLItem>
              <DLItem label="Last updated">{relativeTime(g.updatedAt)}</DLItem>
            </DL>
          </SectionCard>

          <SectionCard title="Internal notes">
            {g.notes ? <p className="text-[13px] whitespace-pre-line text-ink-700">{g.notes}</p> : <p className="text-[13px] text-ink-400">No notes yet. Notes are visible to staff only.</p>}
          </SectionCard>
        </div>

        <div className="space-y-4 lg:col-span-2">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Card className="p-4">
              <div className="text-[11px] font-bold tracking-wide text-ink-400 uppercase">Completed stays</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-ink-900">{g.stays ?? 0}</div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] font-bold tracking-wide text-ink-400 uppercase">Lifetime value</div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums text-ink-900">{formatMoney(g.totalSpentMinor ?? 0)}</div>
              <div className="text-[11px] text-ink-500">checked-out stays</div>
            </Card>
            <Card className="p-4">
              <div className="text-[11px] font-bold tracking-wide text-ink-400 uppercase">Marketing consent</div>
              <div className="mt-1 text-2xl font-extrabold text-ink-900">{g.marketingConsent ? 'Yes' : 'No'}</div>
              <div className="text-[11px] text-ink-500">separate from booking notices</div>
            </Card>
          </div>

          <SectionCard title="Stay history" subtitle="All reservations linked to this profile" noPadding>
            {g.reservations.length === 0 ? (
              <EmptyState icon={Users} title="No stays yet" description="Reservations created for this guest will show up here." />
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full min-w-[760px] border-collapse">
                  <thead>
                    <tr>
                      <th className="th">Reference</th>
                      <th className="th">Stay</th>
                      <th className="th">Unit type</th>
                      <th className="th">Channel</th>
                      <th className="th">Status</th>
                      <th className="th">Payment</th>
                      <th className="th text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.reservations.map((r: GuestHistoryRow) => (
                      <tr key={r.id} className="cursor-pointer transition-colors hover:bg-primary-50/40" onClick={() => navigate(`/reservations/${r.id}`)}>
                        <td className="td font-mono text-[12px] font-semibold text-primary-700">{r.reference}</td>
                        <td className="td tabular-nums">
                          {formatDate(r.checkIn)} → {formatDate(r.checkOut)}
                          <div className="text-[11px] text-ink-500">{r.nights} {r.nights === 1 ? 'night' : 'nights'}</div>
                        </td>
                        <td className="td">{localized(r.unitTypeName)}</td>
                        <td className="td text-xs text-ink-600">{r.channelCode}</td>
                        <td className="td"><ReservationStatusBadge status={r.status} /></td>
                        <td className="td"><PaymentStatusBadge status={r.paymentStatus} /></td>
                        <td className="td text-right font-semibold tabular-nums">{formatMoney(r.totalMinor, r.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          <div className="flex items-center justify-between text-xs text-ink-500">
            <Link to="/guests" className="font-semibold text-primary-700 hover:underline">← Back to guest directory</Link>
          </div>
        </div>
      </div>

      {editOpen ? <EditGuestDrawer guest={g} onClose={() => setEditOpen(false)} onSaved={() => { setEditOpen(false); reload(); }} /> : null}
    </div>
  );
}

function EditGuestDrawer({ guest, onClose, onSaved }: { guest: GuestDetail; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    firstName: guest.firstName,
    lastName: guest.lastName,
    email: guest.email ?? '',
    phone: guest.phone ?? '',
    country: guest.country ?? '',
    city: guest.city ?? '',
    addressLine: guest.addressLine ?? '',
    postalCode: guest.postalCode ?? '',
    preferredLanguage: guest.preferredLanguage,
    marketingConsent: guest.marketingConsent,
    vip: guest.vip,
    notes: guest.notes ?? '',
    documentType: guest.documentType ?? '',
    documentNumber: '',
    documentNationality: guest.documentNationality ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const body: Record<string, unknown> = {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim() || null,
        country: form.country.trim().toUpperCase() || null,
        city: form.city.trim() || null,
        addressLine: form.addressLine.trim() || null,
        postalCode: form.postalCode.trim() || null,
        preferredLanguage: form.preferredLanguage,
        marketingConsent: form.marketingConsent,
        vip: form.vip,
        notes: form.notes.trim() || null,
        documentType: form.documentType || null,
        documentNationality: form.documentNationality.trim().toUpperCase() || null,
      };
      if (guest.email !== null && form.email.trim()) body.email = form.email.trim().toLowerCase();
      if (form.documentNumber.trim()) body.documentNumber = form.documentNumber.trim();
      await api(`/guests/${guest.id}`, { method: 'PATCH', body });
      toast.success('Guest profile updated', `${form.firstName} ${form.lastName}`);
      onSaved();
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not update the guest', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open
      onClose={() => !saving && onClose()}
      title="Edit guest profile"
      description="Changes are audited. Marketing consent is never inferred from a booking."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" icon={Save} onClick={() => void submit()} loading={saving}>Save profile</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="First name" required error={errors.firstName}>
          <Input value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
        </Field>
        <Field label="Last name" required error={errors.lastName}>
          <Input value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
        </Field>
        <Field label="Email" error={errors.email} hint={guest.email === null ? 'Hidden for your role' : undefined}>
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} disabled={guest.email === null} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+212…" disabled={guest.phone === null && guest.email === null} />
        </Field>
        <Field label="Country (ISO-2)" error={errors.country}>
          <Input value={form.country} maxLength={2} onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })} placeholder="MA" />
        </Field>
        <Field label="Preferred language">
          <Select value={form.preferredLanguage} onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value })}>
            {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </Select>
        </Field>
        <Field label="City" className="sm:col-span-2">
          <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        </Field>
        <Field label="Address" className="sm:col-span-2">
          <Input value={form.addressLine} onChange={(e) => setForm({ ...form, addressLine: e.target.value })} />
        </Field>
        <Field label="Document type" hint="Only the last digits are stored (masked)">
          <Select value={form.documentType} onChange={(e) => setForm({ ...form, documentType: e.target.value })}>
            <option value="">Not recorded</option>
            <option value="cin">CIN (Moroccan ID)</option>
            <option value="passport">Passport</option>
            <option value="other">Other</option>
          </Select>
        </Field>
        <Field label="Document number" hint="Entering a number replaces the masked value; raw numbers are never stored">
          <Input value={form.documentNumber} onChange={(e) => setForm({ ...form, documentNumber: e.target.value })} placeholder={guest.documentNumberMasked ?? '••••••'} autoComplete="off" />
        </Field>
        <Field label="Document nationality" className="sm:col-span-2">
          <Input value={form.documentNationality} maxLength={2} onChange={(e) => setForm({ ...form, documentNationality: e.target.value.toUpperCase() })} placeholder="MA" />
        </Field>
        <Field label="Internal notes" className="sm:col-span-2" hint="Visible to staff only — never shown to the guest">
          <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        <div className="flex items-center gap-6 rounded-lg border border-ink-200 bg-canvas p-3 sm:col-span-2">
          <Checkbox checked={form.vip} onChange={(v) => setForm({ ...form, vip: v })} label="VIP guest" />
          <Checkbox checked={form.marketingConsent} onChange={(v) => setForm({ ...form, marketingConsent: v })} label="Marketing consent (explicit)" />
        </div>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Drawer>
  );
}
