import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Mail, Pencil, Phone, Save, ShieldCheck, Star, Users } from '../components/icons';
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
  const name = `${g.firstName} ${g.lastName}`.trim();
  const today = new Date().toISOString().slice(0, 10);
  const stays = g.reservations ?? [];
  const upcoming = stays.filter((r) => r.checkIn >= today && r.status !== 'cancelled' && r.status !== 'no_show').sort((a, b) => a.checkIn.localeCompare(b.checkIn));
  const unpaid = stays.filter((r) => r.paymentStatus === 'unpaid' || r.paymentStatus === 'partial').length;
  const since = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' }).format(new Date(g.createdAt));
  const email = displayContact(g.email, g.emailMasked);
  const phone = displayContact(g.phone, g.phoneMasked);
  const dm = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const day = (iso: string) => dm(iso).getUTCDate();
  const mon = (iso: string) => new Intl.DateTimeFormat('fr-FR', { month: 'short', timeZone: 'UTC' }).format(dm(iso));
  const facts: [string, string | null][] = [
    ['Pays', g.country],
    ['Ville', g.city],
    ['Adresse', g.addressLine],
    ['Langue', LANGUAGES.find((l) => l.id === g.preferredLanguage)?.label ?? g.preferredLanguage],
    ['Nationalité', g.documentNationality],
    ['Pièce d’identité', g.documentNumberMasked ? `${g.documentType ?? 'Pièce'} ··${g.documentNumberMasked.slice(-4)}` : null],
  ];
  const PAY: Record<string, string> = { paid: 'bg-[#E2F0CC] text-[#3C5A12]', unpaid: 'bg-[#FCF1D2] text-[#8A6200]', partial: 'bg-[#FCF1D2] text-[#8A6200]' };
  const PAYTXT: Record<string, string> = { paid: 'Payé', unpaid: 'Non payé', partial: 'Payé en partie', refunded: 'Remboursé', partially_refunded: 'Remboursé en partie' };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link to="/guests" className="inline-flex items-center gap-1.5 text-[15px] text-ink-500 hover:text-ink-900">
            <ArrowLeft size={16} aria-hidden /> Clients
          </Link>
          <h1 className="mt-2 text-[clamp(2rem,3.4vw,2.9rem)] leading-tight tracking-tight text-ink-900">{name}</h1>
          <p className="mt-1 text-[16px] text-ink-500">Client depuis {since}{g.vip ? ' · VIP' : ''}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {g.email ? (
            <a href={`mailto:${g.email}`} className="inline-flex h-12 items-center gap-2 rounded-full border border-ink-900 px-5 text-[16px] text-ink-900 hover:bg-white">
              <Mail size={18} aria-hidden /> Écrire
            </a>
          ) : null}
          {canWrite ? (
            <button type="button" onClick={() => setEditOpen(true)} className="inline-flex h-12 items-center gap-2 rounded-full bg-ink-900 px-6 text-[16px] text-white hover:bg-ink-800">
              <Pencil size={17} aria-hidden /> Modifier
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.25fr_1fr_1fr_1fr] [&>*]:min-w-0">
        <section className="relative overflow-hidden rounded-[30px] bg-[#C9BBF7] p-7 xl:row-span-1" aria-label="Client">
          <div className="flex items-center gap-4">
            <span className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-white text-[22px] text-[#6A4EE6]">{(g.firstName[0] ?? '') + (g.lastName[0] ?? '')}</span>
            <span className="rounded-full bg-white px-3 py-1 text-[15px] text-[#6A4EE6]">{g.marketingConsent ? 'Accepte nos nouvelles' : 'Pas de newsletter'}</span>
          </div>
          <p className="mt-6 text-[clamp(2.2rem,3vw,3rem)] leading-[1.05] tracking-tight text-ink-950">
            {stays.length} <span className="rounded-full bg-white px-4 text-[#6A4EE6]">{stays.length === 1 ? 'séjour' : 'séjours'}</span>
            <br />chez nous
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {email !== '—' ? (
              <a href={g.email ? `mailto:${g.email}` : undefined} className="inline-flex w-fit max-w-full items-center gap-2 truncate rounded-full bg-white/80 px-4 py-2 text-[16px] text-ink-900">
                <Mail size={16} aria-hidden /> {email}
              </a>
            ) : null}
            {phone !== '—' ? (
              <a href={g.phone ? `tel:${g.phone}` : undefined} className="inline-flex w-fit items-center gap-2 rounded-full bg-white/80 px-4 py-2 text-[16px] text-ink-900">
                <Phone size={16} aria-hidden /> {phone}
              </a>
            ) : null}
          </div>
        </section>

        {[
          { icon: Star, label: 'Séjours', value: String(g.stays ?? 0), chip: stays.length ? `${stays.length} en tout` : 'Aucun', note: 'réservés chez nous' },
          { icon: Crown, label: 'Dépensé', value: formatMoney(g.totalSpentMinor ?? 0, 'MAD', { decimals: 'never' }), chip: 'Séjours partis', note: 'sans les annulations' },
          {
            icon: ShieldCheck,
            label: 'Prochaine arrivée',
            value: upcoming[0] ? `${day(upcoming[0].checkIn)} ${mon(upcoming[0].checkIn)}` : '—',
            chip: unpaid ? `${unpaid} non payée${unpaid > 1 ? 's' : ''}` : 'Tout est payé',
            note: upcoming[0] ? localized(upcoming[0].unitTypeName).replace(' — ', ', ') : 'rien de prévu',
            warn: unpaid > 0,
          },
        ].map((s) => (
          <div key={s.label} className="flex flex-col rounded-[26px] bg-white p-6">
            <div className="flex items-center gap-3 text-[16px] text-ink-700">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-canvas text-ink-900"><s.icon size={19} strokeWidth={1.6} aria-hidden /></span>
              {s.label}
            </div>
            <div className="mt-6 text-[clamp(2rem,2.8vw,2.7rem)] leading-none tracking-tight text-ink-900 tabular-nums">{s.value}</div>
            <div className="mt-auto flex flex-wrap items-center gap-2 pt-5 text-[14px] text-ink-500">
              <span className={`rounded-lg px-2 py-0.5 text-[14px] font-medium ${'warn' in s && s.warn ? 'bg-[#FCF1D2] text-[#8A6200]' : 'bg-[#EEE9FD] text-ink-800'}`}>{s.chip}</span>
              <span className="truncate">{s.note}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[2fr_1fr] [&>*]:min-w-0">
        <section className="rounded-[30px] bg-white p-7" aria-label="Ses séjours">
          <h2 className="text-[clamp(1.6rem,2vw,2rem)] tracking-tight text-ink-900">Ses séjours</h2>
          <p className="mt-1 text-[16px] text-ink-500">Toutes ses réservations, de la plus récente à la plus ancienne.</p>
          {stays.length === 0 ? (
            <p className="mt-6 rounded-2xl bg-canvas px-4 py-8 text-center text-[16px] text-ink-600">Aucune réservation pour l’instant.</p>
          ) : (
            <ul className="mt-6 space-y-2">
              {stays.map((r, i) => (
                <li key={r.id}>
                  <Link to={`/reservations/${r.id}`} className={`flex flex-wrap items-center gap-4 rounded-[20px] p-3 pr-5 transition-colors sm:flex-nowrap ${i === 0 ? 'bg-[#EEE9FD]' : 'hover:bg-canvas'}`}>
                    <span className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-white">
                      <span className="text-[24px] leading-none text-ink-900 tabular-nums">{day(r.checkIn)}</span>
                      <span className="text-[14px] text-ink-500">{mon(r.checkIn)}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[17px] text-ink-900">{localized(r.unitTypeName).replace(' — ', ', ')}</span>
                      <span className="block text-[15px] text-ink-500">
                        {r.nights} {r.nights === 1 ? 'nuit' : 'nuits'}, jusqu’au {day(r.checkOut)} {mon(r.checkOut)} · {r.reference}
                      </span>
                    </span>
                    <ReservationStatusBadge status={r.status} />
                    <span className={`rounded-lg px-2.5 py-1 text-[14px] ${PAY[r.paymentStatus] ?? 'bg-canvas text-ink-700'}`}>{PAYTXT[r.paymentStatus] ?? r.paymentStatus}</span>
                    <span className="w-28 text-right text-[17px] text-ink-900 tabular-nums">{formatMoney(r.totalMinor, r.currency, { decimals: 'never' })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          <section className="rounded-[30px] bg-white p-7" aria-label="Sa fiche">
            <h2 className="text-[24px] tracking-tight text-ink-900">Sa fiche</h2>
            <dl className="mt-4 divide-y divide-ink-100">
              {facts.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 py-3">
                  <dt className="text-[15px] text-ink-500">{k}</dt>
                  <dd className={v ? 'text-right text-[16px] text-ink-900' : 'text-right text-[15px] text-ink-400'}>
                    {v ?? (canWrite ? <button type="button" onClick={() => setEditOpen(true)} className="underline-offset-4 hover:text-ink-900 hover:underline">À compléter</button> : 'Non renseigné')}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[14px] text-ink-400">Mis à jour {relativeTime(g.updatedAt)}. Seuls les derniers chiffres de la pièce sont gardés.</p>
          </section>
          <section className="rounded-[30px] bg-[#E2F0CC] p-7" aria-label="Notes">
            <h2 className="text-[20px] text-ink-900">Notes de l’équipe</h2>
            <p className="mt-2 whitespace-pre-line text-[16px] text-ink-800">{g.notes?.trim() || 'Rien pour l’instant. Ajoutez ses préférences, allergies ou habitudes.'}</p>
            {canWrite ? (
              <button type="button" onClick={() => setEditOpen(true)} className="mt-4 rounded-full bg-white px-4 py-2 text-[15px] text-ink-900 hover:bg-ink-100">
                {g.notes?.trim() ? 'Modifier la note' : 'Ajouter une note'}
              </button>
            ) : null}
          </section>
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
