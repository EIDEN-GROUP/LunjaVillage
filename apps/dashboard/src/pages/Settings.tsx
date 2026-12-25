import { Fragment, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Check,
  Copy,
  FileClock,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  UserCog,
  Users,
} from 'lucide-react';
import type { AuditEvent, Permission, PropertySettingsAdmin, UserAdmin } from '@lunja/contracts';
import { type RoleCode } from '@lunja/contracts';
import { ROLE_LABELS } from '../lib/labels-fr';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDateTime, minorToMadInput, parseMadToMinor, relativeTime, roleLabel, todayInTz } from '../lib/format';
import { useAsync, useDebounced, useTabParam } from '../lib/hooks';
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
  Pagination,
  SectionCard,
  Select,
  Skeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const TABS = ['property', 'users', 'audit', 'security'] as const;

export default function SettingsPage() {
  const { can, user } = useAuth();
  const allowed = useMemo(() => {
    const list: string[] = [];
    if (can('settings:manage')) list.push('property');
    if (can('users:manage')) list.push('users');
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
        title="Settings"
        subtitle={`Property configuration, staff accounts, audit history and your account security${user ? ` · ${user.property.name}` : ''}`}
      />
      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTabParam}
        tabs={[
          ...(can('settings:manage') ? [{ id: 'property' as const, label: 'Property & policies', icon: Building2 }] : []),
          ...(can('users:manage') ? [{ id: 'users' as const, label: 'Users & roles', icon: UserCog }] : []),
          ...(can('audit:read') ? [{ id: 'audit' as const, label: 'Audit log', icon: FileClock }] : []),
          { id: 'security' as const, label: 'My security', icon: ShieldCheck },
        ]}
      />
      {tab === 'property' ? <PropertyTab /> : null}
      {tab === 'users' ? <UsersTab /> : null}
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
      toast.success('Settings saved', 'Changes are recorded in the audit log');
      reload();
    } catch (err) {
      const errs = validationErrors(err);
      setErrors(errs);
      toast.error('Could not save settings', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (initialLoading) return <Card className="p-4"><Skeleton className="h-[480px] w-full" /></Card>;
  if (error && !data) return <Card><ErrorState error={error} onRetry={reload} /></Card>;
  if (!data) return <LoadingBlock />;

  return (
    <form onSubmit={submit} className="space-y-4">
      <SectionCard title="Property identity" subtitle="Shown on the website, confirmations and invoices">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Property name" required error={errors['property.name']}>
            <Input value={property.name ?? ''} onChange={(e) => setProperty({ ...property, name: e.target.value })} />
          </Field>
          <Field label="Legal name" error={errors['property.legalName']}>
            <Input value={property.legalName ?? ''} onChange={(e) => setProperty({ ...property, legalName: e.target.value })} />
          </Field>
          <Field label="Phone" error={errors['property.phone']}>
            <Input value={property.phone ?? ''} onChange={(e) => setProperty({ ...property, phone: e.target.value })} />
          </Field>
          <Field label="Email" error={errors['property.email']}>
            <Input type="email" value={property.email ?? ''} onChange={(e) => setProperty({ ...property, email: e.target.value })} />
          </Field>
          <Field label="Address" className="sm:col-span-2" error={errors['property.addressLine']}>
            <Input value={property.addressLine ?? ''} onChange={(e) => setProperty({ ...property, addressLine: e.target.value })} />
          </Field>
          <Field label="City"><Input value={property.city ?? ''} onChange={(e) => setProperty({ ...property, city: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Region"><Input value={property.region ?? ''} onChange={(e) => setProperty({ ...property, region: e.target.value })} /></Field>
            <Field label="Postal code"><Input value={property.postalCode ?? ''} onChange={(e) => setProperty({ ...property, postalCode: e.target.value })} /></Field>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Operations & taxes" subtitle="Currency MAD · timezone Africa/Casablanca · all amounts and rules below are applied server-side">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <Field label="Check-in time" error={errors['settings.checkInTime']}><Input type="time" value={form.checkInTime ?? ''} onChange={(e) => set('checkInTime', e.target.value)} /></Field>
          <Field label="Check-out time" error={errors['settings.checkOutTime']}><Input type="time" value={form.checkOutTime ?? ''} onChange={(e) => set('checkOutTime', e.target.value)} /></Field>
          <Field label="VAT rate (%)" error={errors['settings.vatRatePercent']}><Input type="number" step="0.01" value={form.vatRatePercent ?? ''} onChange={(e) => set('vatRatePercent', e.target.value)} /></Field>
          <Field label="Tourist tax (MAD/adult/night)" error={errors['settings.touristTaxMinor'] ?? errors.touristTax}><Input type="number" step="0.01" value={form.touristTax ?? ''} onChange={(e) => set('touristTax', e.target.value)} /></Field>
          <Field label="Deposit (%)" hint="For bank transfers" error={errors['settings.depositPercent']}><Input type="number" step="0.01" value={form.depositPercent ?? ''} onChange={(e) => set('depositPercent', e.target.value)} /></Field>
          <Field label="Free cancellation (h)" error={errors['settings.freeCancelHours']}><Input type="number" value={form.freeCancelHours ?? ''} onChange={(e) => set('freeCancelHours', e.target.value)} /></Field>
          <Field label="Hold TTL (minutes)" error={errors['settings.holdTtlMinutes']}><Input type="number" min="5" max="120" value={form.holdTtlMinutes ?? ''} onChange={(e) => set('holdTtlMinutes', e.target.value)} /></Field>
          <Field label="Pending payment TTL (hours)" error={errors['settings.pendingBookingTtlHours']}><Input type="number" value={form.pendingBookingTtlHours ?? ''} onChange={(e) => set('pendingBookingTtlHours', e.target.value)} /></Field>
          <Field label="Booking window (days)" error={errors['settings.bookingWindowDays']}><Input type="number" value={form.bookingWindowDays ?? ''} onChange={(e) => set('bookingWindowDays', e.target.value)} /></Field>
          <Field label="Min nights" error={errors['settings.minNights']}><Input type="number" min="1" value={form.minNights ?? ''} onChange={(e) => set('minNights', e.target.value)} /></Field>
          <Field label="Max nights" error={errors['settings.maxNights']}><Input type="number" min="1" value={form.maxNights ?? ''} onChange={(e) => set('maxNights', e.target.value)} /></Field>
          <Field label="Max guests per booking" error={errors['settings.maxGuestsPerBooking']}><Input type="number" min="1" value={form.maxGuestsPerBooking ?? ''} onChange={(e) => set('maxGuestsPerBooking', e.target.value)} /></Field>
          <Field label="Invoice series" error={errors['settings.invoiceSeries']}><Input value={form.invoiceSeries ?? ''} onChange={(e) => set('invoiceSeries', e.target.value)} /></Field>
          <Field label="Invoice legal footer" className="col-span-2 md:col-span-3 xl:col-span-5" error={errors['settings.invoiceFooter']}>
            <Input value={form.invoiceFooter ?? ''} onChange={(e) => set('invoiceFooter', e.target.value)} placeholder="Legal name, ICE, RC, IF, address, VAT mention…" />
          </Field>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-canvas px-3 py-2 text-[14px] text-ink-500">
          <ShieldCheck size={14} className="text-ink-400" aria-hidden />
          Online card payments: <strong className={flags.cardGatewayEnabled ? 'text-success-700' : 'text-ink-700'}>{flags.cardGatewayEnabled ? 'enabled' : 'disabled (no approved PSP configured)'}</strong> — no card data is ever stored by this platform.
        </div>
      </SectionCard>

      <SectionCard title="Legal texts" subtitle="Rendered on the website in the guest’s language and shown before checkout. Keep each language complete.">
        <div className="space-y-5">
          {(
            [
              { key: 'terms', label: 'Booking terms' },
              { key: 'cancellationPolicy', label: 'Cancellation policy' },
              { key: 'privacy', label: 'Privacy notice' },
            ] as const
          ).map((group) => (
            <div key={group.key}>
              <h3 className="mb-2 text-[14px] font-bold tracking-wide text-ink-700 uppercase">{group.label}</h3>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <Field label="Français">
                  <Textarea rows={5} value={form[`${group.key}Fr`] ?? ''} onChange={(e) => set(`${group.key}Fr`, e.target.value)} />
                </Field>
                <Field label="English">
                  <Textarea rows={5} value={form[`${group.key}En`] ?? ''} onChange={(e) => set(`${group.key}En`, e.target.value)} />
                </Field>
                <Field label="العربية">
                  <Textarea rows={5} dir="rtl" className="text-right" value={form[`${group.key}Ar`] ?? ''} onChange={(e) => set(`${group.key}Ar`, e.target.value)} />
                </Field>
              </div>
            </div>
          ))}
        </div>
      </SectionCard>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
        <p className="text-[14px] text-ink-500">Every change is validated server-side and recorded in the audit log (action <code>settings.update</code>).</p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" icon={RefreshCw} onClick={() => reload()} disabled={saving}>Discard & reload</Button>
          <Button type="submit" variant="primary" icon={Save} loading={saving}>Save settings</Button>
        </div>
      </div>
      <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
    </form>
  );
}

/* ───────────────────────── Users & roles ───────────────────────── */

interface RoleRow {
  code: RoleCode;
  name: string;
  description: string | null;
  permissions: Permission[];
  usersCount: number;
}

function UsersTab() {
  const toast = useToast();
  const { user: me, refresh } = useAuth();
  const users = useAsync(() => api<UserAdmin[]>('/users'), []);
  const roles = useAsync(() => api<RoleRow[]>('/roles'), []);
  const [modal, setModal] = useState<{ open: boolean; row: UserAdmin | null }>({ open: false, row: null });

  const list = users.data ?? [];
  const roleList = roles.data ?? [];

  return (
    <>
      <SectionCard
        title="Staff accounts"
        subtitle="One account per person. Disabling an account or resetting its password immediately revokes all its sessions."
        noPadding
        action={<Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, row: null })}>New user</Button>}
      >
        {users.initialLoading ? (
          <LoadingBlock label="Loading users…" />
        ) : users.error && !users.data ? (
          <ErrorState error={users.error} onRetry={users.reload} />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse">
              <thead>
                <tr>
                  <th className="th">User</th>
                  <th className="th">Roles</th>
                  <th className="th">Status</th>
                  <th className="th">MFA</th>
                  <th className="th">Last sign-in</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.id} className="hover:bg-primary-50/30">
                    <td className="td">
                      <div className="font-bold text-ink-900">{u.fullName}{me?.id === u.id ? <span className="ml-1.5 text-[13px] font-semibold text-primary-700">(you)</span> : null}</div>
                      <div className="text-[14px] text-ink-500">{u.email}</div>
                    </td>
                    <td className="td"><div className="flex flex-wrap gap-1">{u.roles.map((r) => <Badge key={r} tone={r === 'general_manager' ? 'primary' : 'neutral'}>{ROLE_LABELS[r] ?? r}</Badge>)}</div></td>
                    <td className="td"><Badge tone={u.status === 'active' ? 'success' : 'danger'}>{u.status === 'active' ? 'Active' : 'Disabled'}</Badge></td>
                    <td className="td">{u.mfaEnabled ? <Badge tone="success" icon={ShieldCheck}>Enabled</Badge> : <Badge tone="neutral" icon={ShieldOff}>Not enrolled</Badge>}</td>
                    <td className="td text-xs text-ink-600">{u.lastLoginAt ? relativeTime(u.lastLoginAt) : 'Never'}</td>
                    <td className="td text-right"><Button size="sm" icon={Pencil} onClick={() => setModal({ open: true, row: u })}>Edit</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard className="mt-4" title="Role templates" subtitle="Permission sets are fixed and enforced server-side on every route. Assign one or more roles per user.">
        {roles.initialLoading ? (
          <LoadingBlock label="Loading roles…" />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {roleList.map((r) => (
              <div key={r.code} className="rounded-xl border border-ink-200 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-extrabold text-ink-900">{ROLE_LABELS[r.code] ?? r.name}</div>
                    <div className="mt-0.5 text-[14px] leading-snug text-ink-500">{r.description}</div>
                  </div>
                  <Badge tone="neutral">{r.usersCount} user{r.usersCount === 1 ? '' : 's'}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {r.permissions.length === 0 ? <span className="text-[13px] text-ink-400">No permissions</span> : r.permissions.map((p) => (
                    <span key={p} className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[13px] text-ink-600">{p}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {modal.open ? (
        <UserModal
          row={modal.row}
          roles={roleList}
          isSelf={modal.row?.id === me?.id}
          onClose={() => setModal({ open: false, row: null })}
          onSaved={async (wasSelf) => {
            setModal({ open: false, row: null });
            users.reload();
            roles.reload();
            if (wasSelf) await refresh();
          }}
        />
      ) : null}
    </>
  );
}

function UserModal({ row, roles, isSelf, onClose, onSaved }: { row: UserAdmin | null; roles: RoleRow[]; isSelf: boolean; onClose: () => void; onSaved: (wasSelf: boolean) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    fullName: row?.fullName ?? '',
    email: row?.email ?? '',
    phone: row?.phone ?? '',
    password: '',
    newPassword: '',
    status: row?.status ?? 'active',
    roleCodes: row?.roles ?? (['front_desk'] as RoleCode[]),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const toggleRole = (code: RoleCode) => {
    setForm((f) => ({ ...f, roleCodes: f.roleCodes.includes(code) ? f.roleCodes.filter((c) => c !== code) : [...f.roleCodes, code] }));
  };

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      if (row) {
        const body: Record<string, unknown> = {
          fullName: form.fullName.trim(),
          phone: form.phone.trim() || null,
          status: form.status,
          roleCodes: form.roleCodes,
        };
        if (form.newPassword.trim()) body.newPassword = form.newPassword.trim();
        await api(`/users/${row.id}`, { method: 'PATCH', body });
        toast.success('User updated', form.fullName.trim());
      } else {
        await api('/users', {
          method: 'POST',
          body: { email: form.email.trim().toLowerCase(), fullName: form.fullName.trim(), phone: form.phone.trim() || null, password: form.password, roleCodes: form.roleCodes, status: form.status },
        });
        toast.success('User created', `${form.fullName.trim()} can now sign in`);
      }
      onSaved(isSelf);
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not save the user', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={row ? `Edit user — ${row.fullName}` : 'New staff user'}
      description={isSelf ? 'You cannot disable your own account or change your own roles.' : 'Passwords must be at least 10 characters. Never share accounts between staff members.'}
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" icon={Save} onClick={() => void submit()} loading={saving}>{row ? 'Save changes' : 'Create user'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Full name" required error={errors.fullName}>
          <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
        </Field>
        <Field label="Email" required error={errors.email}>
          <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} disabled={Boolean(row)} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+212…" />
        </Field>
        <Field label="Status" error={errors.status}>
          <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'disabled' })} disabled={isSelf}>
            <option value="active">Active</option>
            <option value="disabled">Disabled (sessions revoked)</option>
          </Select>
        </Field>
        {row ? (
          <Field label="Reset password" hint="Leave empty to keep the current password. Resetting revokes all sessions." error={errors.newPassword} className="sm:col-span-2">
            <Input type="password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} autoComplete="new-password" placeholder="New strong password (min 10 chars)" />
          </Field>
        ) : (
          <Field label="Initial password" required error={errors.password} hint="Minimum 10 characters" className="sm:col-span-2">
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </Field>
        )}
        <Field label="Roles" required error={errors.roleCodes} className="sm:col-span-2" hint={isSelf ? 'You cannot change your own roles.' : 'Effective permissions are the union of the selected roles.'}>
          <div className={cn('grid grid-cols-1 gap-1.5 rounded-lg border border-ink-200 p-3 sm:grid-cols-2', isSelf && 'opacity-60')}>
            {(roles.length ? roles : Object.keys(ROLE_LABELS).map((code) => ({ code: code as RoleCode, name: ROLE_LABELS[code as RoleCode] }))).map((r) => (
              <label key={r.code} className="flex cursor-pointer items-start gap-2 text-[14px]">
                <input type="checkbox" className="mt-0.5 accent-[#0f6b78]" checked={form.roleCodes.includes(r.code)} disabled={isSelf} onChange={() => toggleRole(r.code)} />
                <span><strong className="text-ink-800">{ROLE_LABELS[r.code] ?? r.name}</strong><span className="block font-mono text-[13px] text-ink-400">{r.code}</span></span>
              </label>
            ))}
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
          <Input className="pl-9" placeholder="Search summary, action, actor, entity id…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} aria-label="Search audit log" />
        </div>
        <Field label="Action prefix" className="w-[180px]">
          <Input value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="e.g. reservation." />
        </Field>
        <Field label="Entity type" className="w-[150px]">
          <Input value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }} placeholder="reservation" />
        </Field>
        <Field label="From" className="w-[140px]"><Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></Field>
        <Field label="To" className="w-[140px]"><Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></Field>
      </Card>

      {initialLoading ? (
        <Card><LoadingBlock label="Loading audit events…" /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} /></Card>
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={FileClock} title="No audit events match" description="Widen the date range or clear the filters. Every sensitive action is recorded here in the same transaction as the change." /></Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse">
              <thead>
                <tr>
                  <th className="th">When</th>
                  <th className="th">Actor</th>
                  <th className="th">Action</th>
                  <th className="th">Entity</th>
                  <th className="th">Summary</th>
                  <th className="th text-right">Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <Fragment key={e.id}>
                    <tr className="cursor-pointer hover:bg-primary-50/30" onClick={() => setExpanded(expanded === e.id ? null : e.id)}>
                      <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(e.createdAt, tz)}<div className="text-[13px] text-ink-400">{relativeTime(e.createdAt)}</div></td>
                      <td className="td"><div className="text-[14px] font-semibold text-ink-800">{e.actorEmail ?? '—'}</div><div className="text-[13px] text-ink-400">{e.actorType}</div></td>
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
                              <div className="font-bold text-ink-700">Change / metadata</div>
                              <pre className="scroll-thin mt-1 max-h-64 overflow-auto rounded-lg border border-ink-200 bg-white p-2.5 font-mono text-[13px] text-ink-700">{e.diff ? JSON.stringify(e.diff, null, 2) : 'No detail recorded'}</pre>
                            </div>
                            <dl className="space-y-1 md:w-[200px]">
                              <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Event ID</dt><dd className="font-mono">{e.id}</dd></div>
                              <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">IP address</dt><dd className="font-mono">{e.ip ?? '—'}</dd></div>
                              <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Exact time</dt><dd>{formatDateTime(e.createdAt, tz)}</dd></div>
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
        Showing the last 30 days by default · <Link to="/settings?tab=users" className="hover:underline">Users & roles</Link> defines who can act.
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
      toast.error('Could not start MFA setup', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const enableMfa = async () => {
    if (!/^\d{6}$/.test(code.trim())) { setErrors({ code: 'Enter the 6-digit code from your authenticator app' }); return; }
    setBusy('enable');
    setErrors({});
    try {
      await api('/auth/mfa/enable', { method: 'POST', body: { code: code.trim() } });
      toast.success('Two-factor authentication enabled', 'You will be asked for a code at each sign-in.');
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
    if (!disablePassword) { setErrors({ disablePassword: 'Enter your password to confirm' }); return; }
    setBusy('disable');
    setErrors({});
    try {
      await api('/auth/mfa/disable', { method: 'POST', body: { password: disablePassword } });
      toast.success('Two-factor authentication disabled', 'Only your password is required at sign-in now.');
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
    if (pw.newPassword.length < 10) { setErrors({ newPassword: 'Use at least 10 characters' }); return; }
    if (pw.newPassword !== pw.confirm) { setErrors({ confirm: 'Passwords do not match' }); return; }
    setBusy('password');
    setErrors({});
    try {
      await api('/auth/password', { method: 'POST', body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      toast.success('Password changed', 'All other sessions were signed out.');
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
      toast.error('Could not copy', 'Copy it manually.');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <SectionCard title="Two-factor authentication (TOTP)" subtitle="Works with Google Authenticator, 1Password, Authy, iCloud Passwords and any RFC 6238 app.">
        <div className="flex items-center gap-2">
          <Badge tone={user?.mfaEnabled ? 'success' : 'warn'} icon={user?.mfaEnabled ? ShieldCheck : ShieldOff}>
            {user?.mfaEnabled ? 'Enabled on your account' : 'Not enabled yet'}
          </Badge>
        </div>

        {user?.mfaEnabled ? (
          <div className="mt-4 space-y-3">
            <p className="text-[15px] text-ink-600">At sign-in you will be asked for your password followed by a 6-digit code. Recovery is handled by a General Manager resetting the account.</p>
            <Field label="Confirm with your password to disable MFA" error={errors.disablePassword}>
              <Input type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} autoComplete="current-password" placeholder="Your password" />
            </Field>
            <Button variant="dangerSoft" icon={ShieldOff} loading={busy === 'disable'} onClick={() => void disableMfa()}>Disable two-factor authentication</Button>
          </div>
        ) : setup ? (
          <div className="mt-4 space-y-3">
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px] text-ink-700">
              <li>Open your authenticator app and add an account using a setup key.</li>
              <li>Enter the setup key below (time-based, 6 digits).</li>
              <li>Type the 6-digit code the app shows to finish.</li>
            </ol>
            <div className="rounded-xl border border-ink-200 bg-canvas p-3">
              <div className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Setup key</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 font-mono text-[15px] font-bold tracking-wider break-all text-ink-900">{setup.secret}</code>
                <Button size="sm" icon={copied ? Check : Copy} onClick={() => void copy(setup.secret, 'Setup key')}>Copy</Button>
              </div>
              <div className="mt-2 text-[13px] font-bold tracking-wide text-ink-400 uppercase">otpauth URI</div>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink-500" title={setup.otpauthUri}>{setup.otpauthUri}</code>
                <Button size="sm" icon={Copy} onClick={() => void copy(setup.otpauthUri, 'URI')}>Copy</Button>
              </div>
            </div>
            <Field label="6-digit code from your app" required error={errors.code}>
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456" className="w-[160px] text-center font-mono text-lg tracking-[0.3em]" />
            </Field>
            <div className="flex gap-2">
              <Button variant="primary" icon={ShieldCheck} loading={busy === 'enable'} onClick={() => void enableMfa()}>Enable MFA</Button>
              <Button variant="secondary" onClick={() => { setSetup(null); setErrors({}); }} disabled={busy === 'enable'}>Cancel</Button>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <p className="text-[15px] text-ink-600">Add a second factor to protect guest data and financial operations. Privileged roles are expected to enrol before production use.</p>
            <Button className="mt-3" variant="primary" icon={Smartphone} loading={busy === 'setup'} onClick={() => void startSetup()}>Set up authenticator app</Button>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Change password" subtitle="Minimum 10 characters. Changing it signs out every other session on your account.">
        <form onSubmit={changePassword} className="space-y-3">
          <Field label="Current password" required error={errors.currentPassword}>
            <Input type="password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} autoComplete="current-password" />
          </Field>
          <Field label="New password" required error={errors.newPassword} hint="Use a passphrase of several words — at least 10 characters.">
            <Input type="password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Confirm new password" required error={errors.confirm}>
            <Input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          <Button type="submit" variant="primary" icon={KeyRound} loading={busy === 'password'}>Update password</Button>
        </form>
      </SectionCard>

      <SectionCard title="Session & account" subtitle="Signed-in device and operator details">
        <dl className="grid grid-cols-1 gap-2 text-[15px] sm:grid-cols-2">
          <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Signed in as</dt><dd className="mt-0.5 font-semibold text-ink-900">{user?.fullName}</dd></div>
          <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Email</dt><dd className="mt-0.5 text-ink-700">{user?.email}</dd></div>
          <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Roles</dt><dd className="mt-0.5 flex flex-wrap gap-1">{user?.roles.map((r) => <Badge key={r} tone="neutral">{roleLabel(r)}</Badge>)}</dd></div>
          <div><dt className="text-[13px] font-bold tracking-wide text-ink-400 uppercase">Property</dt><dd className="mt-0.5 text-ink-700">{user?.property.name} · {user?.property.timezone}</dd></div>
        </dl>
        <p className="mt-3 text-[14px] text-ink-500">Sessions expire after 12 hours of inactivity (7 days maximum). Sign out from the user menu on the top bar. If you suspect a compromised account, change your password immediately and tell a General Manager.</p>
      </SectionCard>
    </div>
  );
}

