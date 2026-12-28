import { Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Workflow,
  Building2,
  Camera,
  Check,
  Copy,
  FileClock,
  KeyRound,
  LogOut,
  Monitor,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  UserCog,
  Users,
} from '../components/icons';
import type { AuditEvent, Permission, PropertySettingsAdmin, SessionUser, UserAdmin, UserSession } from '@lunja/contracts';
import { type RoleCode } from '@lunja/contracts';
import { OFFERED_ROLES, ROLE_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDateTime, minorToMadInput, parseMadToMinor, relativeTime, roleLabel, todayInTz } from '../lib/format';
import { useAsync, useDebounced, useTabParam } from '../lib/hooks';
import { Modal, useToast } from '../components/overlays';
import { AutomationTab } from '../components/AutomationTab';
import {
  Avatar,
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
  Pagination,
  SectionCard,
  Select,
  Skeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const TABS = ['property', 'users', 'automation', 'audit', 'security'] as const;

export default function SettingsPage() {
  const { can, user } = useAuth();
  const allowed = useMemo(() => {
    const list: string[] = [];
    if (can('settings:manage')) list.push('property');
    if (can('users:manage')) list.push('users');
    if (can('channels:read')) list.push('automation');
    if (can('audit:read')) list.push('audit');
    list.push('security');
    return list;
  }, [can]);
  const fallback = (allowed[0] ?? 'security') as (typeof TABS)[number];
  const [tabParam, setTabParam] = useTabParam(TABS, fallback);
  const tab = allowed.includes(tabParam) ? tabParam : fallback;

  return (
    <div>
      <PageHeader
        title="Réglages"
        subtitle="Quatre choses à régler, pas plus."
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTabParam}
        tabs={[
          ...(can('settings:manage') ? [{ id: 'property' as const, label: 'Établissement', icon: Building2 }] : []),
          ...(can('users:manage') ? [{ id: 'users' as const, label: 'Équipe', icon: UserCog }] : []),
          ...(can('channels:read') ? [{ id: 'automation' as const, label: 'n8n', icon: Workflow }] : []),
                    { id: 'security' as const, label: 'Mon profil', icon: ShieldCheck },
        ]}
      />
      {tab === 'property' ? <PropertyTab /> : null}
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'automation' ? <AutomationTab /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
      {tab === 'security' ? <SecurityTab /> : null}
    </div>
  );
}

/* ───────────────────────── Property & policies ───────────────────────── */

function PropertyTab() {
  const toast = useToast();
  const { data, error, initialLoading, reload } = useAsync(() => api<PropertySettingsAdmin>('/settings/property'), []);
  const [form, setForm] = useState<Record<string, string>>({});
  const [property, setProperty] = useState<Record<string, string>>({});
  const [flags, setFlags] = useState({ cardGatewayEnabled: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    const s = data.settings;
    setForm({
      checkInTime: s.checkInTime,
      checkOutTime: s.checkOutTime,
      vatRatePercent: String(s.vatRatePercent),
      touristTax: minorToMadInput(s.touristTaxMinor),
      depositPercent: String(s.depositPercent),
      holdTtlMinutes: String(s.holdTtlMinutes),
      pendingBookingTtlHours: String(s.pendingBookingTtlHours),
      freeCancelHours: String(s.freeCancelHours),
      bookingWindowDays: String(s.bookingWindowDays),
      minNights: String(s.minNights),
      maxNights: String(s.maxNights),
      maxGuestsPerBooking: String(s.maxGuestsPerBooking),
      invoiceSeries: s.invoiceSeries,
      invoiceFooter: s.invoiceFooter ?? '',
      termsFr: s.termsFr ?? '',
      termsEn: s.termsEn ?? '',
      termsAr: s.termsAr ?? '',
      privacyFr: s.privacyFr ?? '',
      privacyEn: s.privacyEn ?? '',
      privacyAr: s.privacyAr ?? '',
      cancellationPolicyFr: s.cancellationPolicyFr ?? '',
      cancellationPolicyEn: s.cancellationPolicyEn ?? '',
      cancellationPolicyAr: s.cancellationPolicyAr ?? '',
    });
    setFlags({ cardGatewayEnabled: s.cardGatewayEnabled });
    setProperty({
      name: data.property.name,
      legalName: data.property.legalName ?? '',
      addressLine: data.property.addressLine ?? '',
      city: data.property.city ?? '',
      region: data.property.region ?? '',
      postalCode: data.property.postalCode ?? '',
      phone: data.property.phone ?? '',
      email: data.property.email ?? '',
    });
  }, [data]);

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const tax = parseMadToMinor(form.touristTax || '0');
    if (tax === null) { setErrors({ touristTax: 'Enter a valid MAD amount' }); return; }
    setSaving(true);
    setErrors({});
    try {
      const body = {
        property: {
          name: property.name.trim(),
          legalName: property.legalName.trim() || null,
          addressLine: property.addressLine.trim() || null,
          city: property.city.trim() || null,
          region: property.region.trim() || null,
          postalCode: property.postalCode.trim() || null,
          phone: property.phone.trim() || null,
          email: property.email.trim() || null,
        },
        settings: {
          checkInTime: form.checkInTime,
          checkOutTime: form.checkOutTime,
          vatRatePercent: Number(form.vatRatePercent),
          touristTaxMinor: tax,
          depositPercent: Number(form.depositPercent),
          holdTtlMinutes: Number(form.holdTtlMinutes),
          pendingBookingTtlHours: Number(form.pendingBookingTtlHours),
          freeCancelHours: Number(form.freeCancelHours),
          bookingWindowDays: Number(form.bookingWindowDays),
          minNights: Number(form.minNights),
          maxNights: Number(form.maxNights),
          maxGuestsPerBooking: Number(form.maxGuestsPerBooking),
          invoiceSeries: form.invoiceSeries.trim().toUpperCase(),
          invoiceFooter: form.invoiceFooter.trim() || null,
          termsFr: form.termsFr.trim() || null,
          termsEn: form.termsEn.trim() || null,
          termsAr: form.termsAr.trim() || null,
          privacyFr: form.privacyFr.trim() || null,
          privacyEn: form.privacyEn.trim() || null,
          privacyAr: form.privacyAr.trim() || null,
          cancellationPolicyFr: form.cancellationPolicyFr.trim() || null,
          cancellationPolicyEn: form.cancellationPolicyEn.trim() || null,
          cancellationPolicyAr: form.cancellationPolicyAr.trim() || null,
        },
      };
      await api('/settings/property', { method: 'PATCH', body });
      toast.success('Réglages enregistrés', 'Les changements sont enregistrés dans l\'historique');
      reload();
    } catch (err) {
      const errs = validationErrors(err);
      setErrors(errs);
      toast.error('Impossible d\'enregistrer', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (initialLoading) return <Card className="p-4"><Skeleton className="h-[480px] w-full" /></Card>;
  if (error && !data) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <LoadingBlock />;

  return (
    <form onSubmit={submit} className="space-y-4">
      <SectionCard title="L'établissement" subtitle="Affiché sur le site, les confirmations et les factures">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Nom" required error={errors['property.name']}>
            <Input value={property.name ?? ''} onChange={(e) => setProperty({ ...property, name: e.target.value })} />
          </Field>
          <Field label="Raison sociale" error={errors['property.legalName']}>
            <Input value={property.legalName ?? ''} onChange={(e) => setProperty({ ...property, legalName: e.target.value })} />
          </Field>
          <Field label="Téléphone" error={errors['property.phone']}>
            <Input value={property.phone ?? ''} onChange={(e) => setProperty({ ...property, phone: e.target.value })} />
          </Field>
          <Field label="E-mail" error={errors['property.email']}>
            <Input type="email" value={property.email ?? ''} onChange={(e) => setProperty({ ...property, email: e.target.value })} />
          </Field>
          <Field label="Adresse" className="sm:col-span-2" error={errors['property.addressLine']}>
            <Input value={property.addressLine ?? ''} onChange={(e) => setProperty({ ...property, addressLine: e.target.value })} />
          </Field>
          <Field label="Ville"><Input value={property.city ?? ''} onChange={(e) => setProperty({ ...property, city: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Région"><Input value={property.region ?? ''} onChange={(e) => setProperty({ ...property, region: e.target.value })} /></Field>
            <Field label="Code postal"><Input value={property.postalCode ?? ''} onChange={(e) => setProperty({ ...property, postalCode: e.target.value })} /></Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Séjour" subtitle="Heures, annulation et taxes, en MAD">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Field label="Heure d'arrivée" error={errors['settings.checkInTime']}><Input type="time" value={form.checkInTime ?? ''} onChange={(e) => set('checkInTime', e.target.value)} /></Field>
          <Field label="Heure de départ" error={errors['settings.checkOutTime']}><Input type="time" value={form.checkOutTime ?? ''} onChange={(e) => set('checkOutTime', e.target.value)} /></Field>
          <Field label="TVA (%)" error={errors['settings.vatRatePercent']}><Input type="number" step="0.01" value={form.vatRatePercent ?? ''} onChange={(e) => set('vatRatePercent', e.target.value)} /></Field>
          <Field label="Taxe de séjour (MAD/adulte/nuit)" error={errors['settings.touristTaxMinor'] ?? errors.touristTax}><Input type="number" step="0.01" value={form.touristTax ?? ''} onChange={(e) => set('touristTax', e.target.value)} /></Field>
          <Field label="Annulation gratuite (h)" error={errors['settings.freeCancelHours']}><Input type="number" value={form.freeCancelHours ?? ''} onChange={(e) => set('freeCancelHours', e.target.value)} /></Field>
        </div>
      </SectionCard>


      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur max-md:bottom-[calc(5.75rem+env(safe-area-inset-bottom))] max-sm:px-3">
        <p className="text-[14px] text-ink-500 max-sm:hidden">Pensez à enregistrer vos changements.</p>
        <div className="flex gap-2 max-sm:w-full [&>*]:max-sm:flex-1">
          <Button type="button" variant="secondary" icon={RefreshCw} onClick={() => reload()} disabled={saving}><span className="sm:hidden">Annuler</span><span className="max-sm:hidden">Annuler les changements</span></Button>
          <Button type="submit" variant="primary" icon={Save} loading={saving}>Enregistrer</Button>
        </div>
      </div>
      <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
    </form>
  );
}

/* ───────────────────────── Users & roles ───────────────────────── */

function UsersTab() {
  const toast = useToast();
  const { user: me, refresh } = useAuth();
  const users = useAsync(() => api<UserAdmin[]>('/users'), []);
  const [modal, setModal] = useState<{ open: boolean; row: UserAdmin | null }>({ open: false, row: null });

  const list = users.data ?? [];

  return (
    <>
      <SectionCard
        title="Comptes de l'équipe"
        subtitle="Un compte par personne. Désactiver un compte le déconnecte tout de suite."
        noPadding
        action={<Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, row: null })}>Nouvel utilisateur</Button>}
      >
        {users.initialLoading ? (
          <LoadingBlock label="Chargement…" />
        ) : users.error && !users.data ? (
          <ErrorState error={users.error} onRetry={users.reload} />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Utilisateur</th>
                  <th className="th">Rôles</th>
                  <th className="th">Statut</th>
                  <th className="th">MFA</th>
                  <th className="th">Dernière connexion</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id} className="hover:bg-primary-50/30">
                    <td className="td">
                      <div className="flex items-center gap-3">
                        <Avatar name={u.fullName} src={u.avatarUrl} size="sm" />
                        <div className="min-w-0">
                          <div className="font-medium text-ink-900">{u.fullName}{me?.id === u.id ? <span className="ml-1.5 text-[13px] font-medium text-primary-700">(vous)</span> : null}</div>
                          <div className="text-[14px] text-ink-500">{u.jobTitle ? `${u.jobTitle} · ` : ''}{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="td"><div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} tone={r === 'general_manager' ? 'primary' : 'neutral'}>{ROLE_LABELS[r] ?? r}</Badge>)}</div></td>
                    <td className="td"><Badge tone={u.status === 'active' ? 'success' : 'danger'}>{u.status === 'active' ? 'Actif' : 'Désactivé'}</Badge></td>
                    <td className="td">{u.mfaEnabled ? <Badge tone="success" icon={ShieldCheck}>Activée</Badge> : <Badge tone="neutral" icon={ShieldOff}>Non activée</Badge>}</td>
                    <td className="td text-xs text-ink-600">{u.lastLoginAt ? relativeTime(u.lastLoginAt) : 'Jamais'}</td>
                    <td className="td text-right"><Button size="sm" icon={Pencil} onClick={() => setModal({ open: true, row: u })}>Modifier</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>


      {modal.open ? (
        <UserModal
          row={modal.row}
          isSelf={modal.row?.id === me?.id}
          onClose={() => setModal({ open: false, row: null })}
          onSaved={async (wasSelf) => {
            setModal({ open: false, row: null });
            users.reload();
            if (wasSelf) await refresh();
          }}
        />
      ) : null}
    </>
  );
}

function UserModal({ row, isSelf, onClose, onSaved }: { row: UserAdmin | null; isSelf: boolean; onClose: () => void; onSaved: (wasSelf: boolean) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    fullName: row?.fullName ?? '',
    email: row?.email ?? '',
    phone: row?.phone ?? '',
    password: '',
    newPassword: '',
    status: row?.status ?? 'active',
    roleCodes: (row?.roles ?? ['front_desk'] as RoleCode[]).filter((c) => OFFERED_ROLES.some((o) => o.code === c)).slice(0, 1) as RoleCode[],
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  /* One role per person: simpler to understand, and the four roles already nest. */
  const pickRole = (code: RoleCode) => setForm((f) => ({ ...f, roleCodes: [code] }));
  const oldRoles = (row?.roles ?? []).filter((c) => !OFFERED_ROLES.some((o) => o.code === c));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isSelf && form.roleCodes.length === 0) { setErrors({ roleCodes: 'Choisissez un rôle' }); return; }
    setSaving(true);
    setErrors({});
    try {
      if (row) {
        const body: Record<string, unknown> = {
          fullName: form.fullName.trim(),
          phone: form.phone.trim() || null,
          status: form.status,
        };
        // Your own role is never sent: it cannot be changed from your own account.
        if (!isSelf) body.roleCodes = form.roleCodes;
        if (form.newPassword.trim()) body.newPassword = form.newPassword.trim();
        await api(`/users/${row.id}`, { method: 'PATCH', body });
        toast.success('Utilisateur modifié', form.fullName.trim());
      } else {
        await api('/users', {
          method: 'POST',
          body: { email: form.email.trim().toLowerCase(), fullName: form.fullName.trim(), phone: form.phone.trim() || null, password: form.password, roleCodes: form.roleCodes, status: form.status },
        });
        toast.success('Compte créé', `${form.fullName.trim()} peut maintenant se connecter`);
      }
      onSaved(isSelf);
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Impossible d\'enregistrer', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={row ? `Modifier · ${row.fullName}` : 'Nouveau compte'}
      description={isSelf ? 'Vous ne pouvez pas désactiver votre propre compte.' : '10 caractères minimum. Ne partagez jamais un compte.'}
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Annuler</Button>
          <Button variant="primary" icon={Save} onClick={() => void submit()} loading={saving}>{row ? 'Enregistrer' : 'Créer le compte'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Nom complet" required error={errors.fullName}>
          <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        </Field>
        <Field label="E-mail" required error={errors.email}>
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} disabled={Boolean(row)} />
        </Field>
        <Field label="Téléphone" error={errors.phone}>
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+212…" />
        </Field>
        <Field label="Statut" error={errors.status}>
          <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'disabled' })} disabled={isSelf}>
            <option value="active">Actif</option>
            <option value="disabled">Désactivé</option>
          </Select>
        </Field>
        {row ? (
          <Field label="Nouveau mot de passe" hint="Laissez vide pour garder le mot de passe actuel." error={errors.newPassword} className="sm:col-span-2">
            <Input type="password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" placeholder="Nouveau mot de passe (10 caractères min.)" />
          </Field>
        ) : (
          <Field label="Mot de passe" required error={errors.password} hint="10 caractères minimum" className="sm:col-span-2">
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </Field>
        )}
        <Field label="Rôle" required error={errors.roleCodes} className="sm:col-span-2" hint={isSelf ? 'Vous ne pouvez pas changer votre propre rôle.' : oldRoles.length ? `Ancien rôle : ${oldRoles.map((c) => ROLE_LABELS[c] ?? c).join(', ')}. Choisissez un des quatre rôles.` : undefined}>
          <div role="radiogroup" aria-label="Rôle" className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2', isSelf && 'opacity-60')}>
            {OFFERED_ROLES.map((r) => {
              const on = form.roleCodes[0] === r.code;
              return (
                <label key={r.code} className={cn('flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors', on ? 'border-ink-900 bg-[#EEE9FD]' : 'border-ink-200 hover:bg-canvas', isSelf && 'cursor-not-allowed')}>
                  <input type="radio" name="role" className="mt-1 accent-[#173D68]" checked={on} disabled={isSelf} onChange={() => pickRole(r.code)} />
                  <span>
                    <strong className="block text-[15px] font-semibold text-ink-900">{r.label}</strong>
                    <span className="block text-[14px] text-ink-600">{r.text}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

/* ───────────────────────── Audit log ───────────────────────── */

const PAGE_SIZE = 25;

function AuditTab() {
  const user = useSessionUser();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [search, setSearch] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [from, setFrom] = useState(addDays(today, -29));
  const [to, setTo] = useState(today);
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<number | null>(null);
  const q = useDebounced(search, 250);

  const { data: payload, error, loading, initialLoading } = useAsync(
    () =>
      apiList<AuditEvent[]>('/audit', {
        query: { search: q || undefined, action: action || undefined, entityType: entityType || undefined, from, to, page, pageSize: PAGE_SIZE },
      }),
    [q, action, entityType, from, to, page],
  );
  const rows = payload?.data ?? [];
  const total = payload?.meta?.total ?? 0;

  return (
    <>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input className="pl-9" placeholder="Rechercher…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Rechercher dans l'historique" />
        </div>
        <Field label="Action" className="w-[180px]">
          <Input value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="e.g. reservation." />
        </Field>
        <Field label="Type" className="w-[150px]">
          <Input value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }} placeholder="reservation" />
        </Field>
        <Field label="De" className="w-[140px]"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></Field>
        <Field label="To" className="w-[140px]"><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></Field>
      </Card>

      {initialLoading ? (
        <Card><LoadingBlock label="Chargement…" /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} /></Card>
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={FileClock} title="Aucun résultat" description="Élargissez les dates ou effacez les filtres." /></Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse">
              <thead>
                <tr>
                  <th className="th">When</th>
                  <th className="th">Par</th>
                  <th className="th">Action</th>
                  <th className="th">Élément</th>
                  <th className="th">Résumé</th>
                  <th className="th text-right">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="cursor-pointer hover:bg-primary-50/30" onClick={() => setExpanded(expanded === e.id ? null : e.id)}>
                      <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(e.createdAt, tz)}<div className="text-[13px] text-ink-400">{relativeTime(e.createdAt)}</div></td>
                      <td className="td"><div className="text-[14px] font-medium text-ink-800">{e.actorEmail ?? '—'}</div><div className="text-[13px] text-ink-400">{e.actorType}</div></td>
                      <td className="td"><code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[13px] text-primary-700">{e.action}</code></td>
                      <td className="td text-[14px] text-ink-700">{e.entityType}<div className="font-mono text-[13px] text-ink-400">{e.entityId ? e.entityId.slice(0, 18) : '—'}</div></td>
                      <td className="td max-w-[340px] text-[14px] text-ink-700">{e.summary ?? '—'}</td>
                      <td className="td text-right"><Button size="sm" variant="ghost" onClick={(ev) => { ev.stopPropagation(); setExpanded(expanded === e.id ? null : e.id); }}>{expanded === e.id ? 'Hide' : 'View'}</Button></td>
                    </tr>
                    {expanded === e.id ? (
                      <tr>
                        <td colSpan={6} className="bg-canvas/70 px-4 py-3">
                          <div className="grid grid-cols-1 gap-3 text-[14px] text-ink-500 md:grid-cols-[1fr_auto]">
                            <div>
                              <div className="font-medium text-ink-700">Détail</div>
                              <pre className="scroll-thin mt-1 max-h-64 overflow-auto rounded-lg border border-ink-200 bg-white p-2.5 font-mono text-[13px] text-ink-700">{e.diff ? JSON.stringify(e.diff, null, 2) : 'Pas de détail'}</pre>
                            </div>
                            <dl className="space-y-1 md:w-[200px]">
                              <div><dt className="text-[13px] font-medium text-ink-400 ">Event ID</dt><dd className="font-mono">{e.id}</dd></div>
                              <div><dt className="text-[13px] font-medium text-ink-400 ">Adresse IP</dt><dd className="font-mono">{e.ip ?? '—'}</dd></div>
                              <div><dt className="text-[13px] font-medium text-ink-400 ">Heure exacte</dt><dd>{formatDateTime(e.createdAt, tz)}</dd></div>
                            </dl>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </Card>
      )}
      <p className="mt-3 text-[13px] text-ink-400">
        Showing the last 30 days by default · <Link to="/settings?tab=users" className="hover:underline">Équipe et rôles</Link> définit qui peut agir.
      </p>
    </>
  );
}

/* ───────────────────────── My security ───────────────────────── */

function SecurityTab() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'setup' | 'enable' | 'disable' | 'password' | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);

  const startSetup = async () => {
    setBusy('setup');
    setErrors({});
    try {
      const res = await api<{ secret: string; otpauthUri: string }>('/auth/mfa/setup', { method: 'POST' });
      setSetup(res);
      setCode('');
    } catch (err) {
      toast.error('Impossible de lancer la configuration', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const enableMfa = async () => {
    if (!/^\d{6}$/.test(code.trim())) { setErrors({ code: 'Entrez le code à 6 chiffres' }); return; }
    setBusy('enable');
    setErrors({});
    try {
      await api('/auth/mfa/enable', { method: 'POST', body: { code: code.trim() } });
      toast.success('Double vérification activée', 'Un code vous sera demandé à chaque connexion.');
      setSetup(null);
      setCode('');
      await refresh();
    } catch (err) {
      setErrors({ code: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const disableMfa = async () => {
    if (!disablePassword) { setErrors({ disablePassword: 'Entrez votre mot de passe' }); return; }
    setBusy('disable');
    setErrors({});
    try {
      await api('/auth/mfa/disable', { method: 'POST', body: { password: disablePassword } });
      toast.success('Double vérification désactivée', 'Seul le mot de passe est demandé maintenant.');
      setDisablePassword('');
      await refresh();
    } catch (err) {
      setErrors({ disablePassword: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const changePassword = async (e?: FormEvent) => {
    e?.preventDefault();
    if (pw.newPassword.length < 10) { setErrors({ newPassword: '10 caractères minimum' }); return; }
    if (pw.newPassword !== pw.confirm) { setErrors({ confirm: 'Les mots de passe ne correspondent pas' }); return; }
    setBusy('password');
    setErrors({});
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      toast.success('Mot de passe changé', 'Vos autres appareils ont été déconnectés.');
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      const errs = validationErrors(err);
      setErrors(Object.keys(errs).length ? errs : { currentPassword: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success(`${label} copied`);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error('Could not copy', 'Copiez-la à la main.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ProfileCard />
      <div className="flex min-w-0 flex-col gap-4">
      <SectionCard title="Double vérification" subtitle="Fonctionne avec Google Authenticator, 1Password, Authy…">
        <div className="flex items-center gap-2">
          <Badge tone={user?.mfaEnabled ? 'success' : 'warn'} icon={user?.mfaEnabled ? ShieldCheck : ShieldOff}>
            {user?.mfaEnabled ? 'Activée sur votre compte' : 'Pas encore activée'}
          </Badge>
        </div>

        {user?.mfaEnabled ? (
          <div className="mt-4 space-y-3">
            <p className="text-[15px] text-ink-600">À la connexion, on vous demandera votre mot de passe puis un code à 6 chiffres. En cas de perte, la direction réinitialise le compte.</p>
            <Field label="Confirmez avec votre mot de passe" error={errors.disablePassword}>
              <Input type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} autoComplete="current-password" placeholder="Votre mot de passe" />
            </Field>
            <Button variant="dangerSoft" icon={ShieldOff} loading={busy === 'disable'} onClick={() => void disableMfa()}>Désactiver la double vérification</Button>
          </div>
        ) : setup ? (
          <div className="mt-4 space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-ink-700">
              <li>Open your authenticator app and add an account using a setup key.</li>
              <li>Enter the setup key below (time-based, 6 digits).</li>
              <li>Tapez le code à 6 chiffres affiché par l’application.</li>
            </ol>
            <div className="rounded-xl border border-ink-200 bg-canvas p-3">
              <div className="text-[13px] font-medium text-ink-400 ">Clé</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 font-mono text-[15px] font-medium tracking-wider break-all text-ink-900">{setup.secret}</code>
                <Button size="sm" icon={copied ? Check : Copy} onClick={() => void copy(setup.secret, 'Clé')}>Copy</Button>
              </div>
              <div className="mt-2 text-[13px] font-medium text-ink-400 ">otpauth URI</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-500" title={setup.otpauthUri}>{setup.otpauthUri}</code>
                <Button size="sm" icon={Copy} onClick={() => void copy(setup.otpauthUri, 'URI')}>Copy</Button>
              </div>
            </div>
            <Field label="Code à 6 chiffres de l’application" required error={errors.code}>
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" className="w-[160px] text-center font-mono text-lg tracking-[0.3em]" />
            </Field>
            <div className="flex gap-2">
              <Button variant="primary" icon={ShieldCheck} loading={busy === 'enable'} onClick={() => void enableMfa()}>Activer</Button>
              <Button variant="secondary" onClick={() => { setSetup(null); setErrors({}); }} disabled={busy === 'enable'}>Annuler</Button>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-[15px] text-ink-600">Ajoutez un code sur votre téléphone pour protéger les données des clients.</p>
            <Button className="mt-3" variant="primary" icon={Smartphone} loading={busy === 'setup'} onClick={() => void startSetup()}>Configurer l'application</Button>
          </div>
        )}
      </SectionCard>

      <DevicesCard />
      </div>
      <SectionCard title="Changer le mot de passe" subtitle="10 caractères minimum. Vos autres appareils seront déconnectés.">
        <form onSubmit={changePassword} className="space-y-3">
          <Field label="Mot de passe actuel" required error={errors.currentPassword}>
            <Input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" />
          </Field>
          <Field label="Nouveau mot de passe" required error={errors.newPassword} hint="Une phrase de plusieurs mots, 10 caractères minimum.">
            <Input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Confirmer" required error={errors.confirm}>
            <Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          <Button type="submit" variant="primary" icon={KeyRound} loading={busy === 'password'}>Changer le mot de passe</Button>
        </form>
      </SectionCard>
    </div>
  );
}


/* ───────────────────────── Mon profil: photo, name, job title, phone ───────────────────────── */

/* Crop the picture to a centred square and shrink it to 320 px, in the browser, before sending. */
async function squarePhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Cette image ne peut pas être lue. Essayez une photo JPEG ou PNG.'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const size = Math.min(320, side);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Votre navigateur ne peut pas préparer la photo.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
    const webp = canvas.toDataURL('image/webp', 0.85);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ProfileCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ fullName: '', jobTitle: '', phone: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'save' | 'photo' | 'remove' | null>(null);

  useEffect(() => {
    if (user) setForm({ fullName: user.fullName, jobTitle: user.jobTitle ?? '', phone: user.phone ?? '' });
  }, [user?.id, user?.fullName, user?.jobTitle, user?.phone]);

  if (!user) return null;
  const dirty = form.fullName !== user.fullName || form.jobTitle !== (user.jobTitle ?? '') || form.phone !== (user.phone ?? '');

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (form.fullName.trim().length < 2) { setErrors({ fullName: 'Entrez votre nom' }); return; }
    setBusy('save');
    setErrors({});
    try {
      await api<{ user: SessionUser }>('/auth/profile', { method: 'PATCH', body: { fullName: form.fullName.trim(), jobTitle: form.jobTitle.trim() || null, phone: form.phone.trim() || null } });
      await refresh();
      toast.success('Profil enregistré');
    } catch (err) {
      const errs = validationErrors(err);
      setErrors(Object.keys(errs).length ? errs : { fullName: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const pickPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Ce fichier n’est pas une image', 'Choisissez une photo JPEG, PNG ou WebP.'); return; }
    if (file.size > 15_000_000) { toast.error('Photo trop lourde', '15 Mo maximum.'); return; }
    setBusy('photo');
    try {
      const image = await squarePhoto(file);
      await api('/auth/avatar', { method: 'PUT', body: { image } });
      await refresh();
      toast.success('Photo de profil changée');
    } catch (err) {
      toast.error('La photo n’a pas été enregistrée', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const removePhoto = async () => {
    setBusy('remove');
    try {
      await api('/auth/avatar', { method: 'DELETE' });
      await refresh();
      toast.success('Photo retirée');
    } catch (err) {
      toast.error('La photo n’a pas été retirée', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard title="Mon profil" subtitle="Votre photo et votre nom apparaissent dans le menu et la liste de l’équipe" className="lg:col-span-2">
      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <div className="flex shrink-0 items-center gap-4 md:w-56 md:flex-col md:items-start">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy !== null} className="group relative shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4B33B8]" aria-label="Changer la photo de profil">
            <Avatar name={user.fullName} src={user.avatarUrl} size="xl" />
            <span className="absolute -right-1 -bottom-1 grid h-10 w-10 place-items-center rounded-full border-4 border-white bg-ink-900 text-white transition-transform group-hover:scale-105">
              <Camera size={18} aria-hidden />
            </span>
          </button>
          <div className="flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/heic,image/*" className="hidden" onChange={(e) => void pickPhoto(e)} />
            <Button size="sm" variant="secondary" icon={Camera} loading={busy === 'photo'} onClick={() => fileRef.current?.click()}>
              {user.avatarUrl ? 'Changer la photo' : 'Ajouter une photo'}
            </Button>
            {user.avatarUrl ? (
              <Button size="sm" variant="ghost" icon={Trash2} loading={busy === 'remove'} onClick={() => void removePhoto()}>Retirer la photo</Button>
            ) : null}
            <p className="text-[14px] text-ink-500">Une photo de face, bien éclairée. Elle est recadrée en carré.</p>
          </div>
        </div>

        <form onSubmit={save} className="grid min-w-0 flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field htmlFor="pf-name" label="Nom complet" required error={errors.fullName}>
            <Input id="pf-name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} autoComplete="name" maxLength={120} />
          </Field>
          <Field htmlFor="pf-job" label="Poste" error={errors.jobTitle} hint="Par exemple : Réception, Gouvernante, Direction">
            <Input id="pf-job" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} maxLength={60} placeholder="Réception" />
          </Field>
          <Field htmlFor="pf-phone" label="Téléphone" error={errors.phone} hint="Pour que l’équipe puisse vous joindre">
            <Input id="pf-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} autoComplete="tel" maxLength={40} placeholder="+212 6 00 00 00 00" />
          </Field>
          <Field htmlFor="pf-email" label="E-mail de connexion" hint="Pour le changer, demandez à la direction.">
            <Input id="pf-email" value={user.email} readOnly disabled />
          </Field>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            {user.roles.map((r) => <Badge key={r} tone="neutral">{roleLabel(r)}</Badge>)}
            <span className="text-[14px] text-ink-500">{user.property.name}</span>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" icon={Save} loading={busy === 'save'} disabled={!dirty}>Enregistrer</Button>
          </div>
        </form>
      </div>
    </SectionCard>
  );
}

/* ───────────────────────── Mes appareils ───────────────────────── */

function deviceName(ua: string | null): { label: string; phone: boolean } {
  if (!ua || !/Mozilla\//.test(ua)) return { label: 'Appareil inconnu', phone: false };
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Appareil';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'navigateur';
  return { label: `${browser} sur ${os}`, phone: /iPhone|Android|Mobile/.test(ua) };
}

function DevicesCard() {
  const toast = useToast();
  const list = useAsync(() => api<{ sessions: UserSession[] }>('/auth/sessions'), []);
  const [busy, setBusy] = useState<string | null>(null);
  const sessions = list.data?.sessions ?? [];
  const others = sessions.filter((x) => !x.current).length;

  const signOut = async (id: string) => {
    setBusy(id);
    try {
      const res = await api<{ revoked: number }>(`/auth/sessions/${id}`, { method: 'DELETE' });
      toast.success(id === 'others' ? `${res.revoked} appareil${res.revoked > 1 ? 's' : ''} déconnecté${res.revoked > 1 ? 's' : ''}` : 'Appareil déconnecté');
      list.reload();
    } catch (err) {
      toast.error('Impossible de déconnecter', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard title="Mes appareils" subtitle="Où votre compte est ouvert en ce moment">
      {list.loading && !list.data ? (
        <LoadingBlock />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : (
        <>
          <ul className="divide-y divide-ink-100">
            {sessions.map((x) => {
              const d = deviceName(x.userAgent);
              const Icon = d.phone ? Smartphone : Monitor;
              return (
                <li key={x.id} className="flex items-center gap-3 py-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-canvas"><Icon size={20} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-ink-900">{d.label}</span>
                    <span className="block truncate text-[14px] text-ink-500">
                      {x.current ? 'Cet appareil' : `Actif ${relativeTime(x.lastUsedAt)}`} · connecté le {formatDateTime(x.createdAt)}
                    </span>
                  </span>
                  {x.current ? (
                    <Badge tone="success">Vous êtes ici</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" icon={LogOut} loading={busy === x.id} onClick={() => void signOut(x.id)}>Déconnecter</Button>
                  )}
                </li>
              );
            })}
          </ul>
          {others > 0 ? (
            <Button className="mt-3" variant="dangerSoft" icon={LogOut} loading={busy === 'others'} onClick={() => void signOut('others')}>
              Déconnecter les {others} autre{others > 1 ? 's' : ''} appareil{others > 1 ? 's' : ''}
            </Button>
          ) : (
            <p className="mt-2 text-[14px] text-ink-500">Votre compte n’est ouvert nulle part ailleurs.</p>
          )}
          <p className="mt-3 text-[14px] text-ink-500">Vous êtes déconnecté après 12 heures sans activité. Un appareil que vous ne reconnaissez pas ? Déconnectez-le et changez votre mot de passe.</p>
        </>
      )}
    </SectionCard>
  );
}
