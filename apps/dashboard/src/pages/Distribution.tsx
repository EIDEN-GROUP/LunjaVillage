import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Cable,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  Upload,
  Globe,
  KeyRound,
  Link2,
  Mail,
  Pencil,
  Play,
  Plus,
  Power,
  Trash2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Webhook,
} from 'lucide-react';
import type {
  BookingComEmailImportOutcome,
  BookingComEmailPreview,
  BookingComImportPreview,
  BookingComImportResult,
  EmailImportRecord,
  ChannelListing,
  ChannelRow,
  ChannelOtaInfo,
  IcalFeed,
  OtaChannelCode,
  RatePlanAdmin,
  ReservationDetail,
  SyncJob,
  UnitTypeAdmin,
  WebhookDelivery,
  WebhookEndpoint,
  WebhookEndpointCreated,
  WebhookEvent,
} from '@lunja/contracts';
import { WEBHOOK_EVENTS, WEBHOOK_EVENT_LABELS } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage, validationErrors } from '../lib/api';
import { cn } from '../lib/cn';
import { addDays, formatDate, formatDateTime, formatMoney, localized, relativeTime, todayInTz } from '../lib/format';
import { useAsync, useTabParam } from '../lib/hooks';
import { ConfirmDialog, Modal, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  ChannelHealthBadge,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  InfoNote,
  Input,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
  Select,
  TableSkeleton,
  Tabs,
  Textarea,
} from '../components/ui';

const TABS = ['channels', 'listings', 'jobs', 'ical', 'webhooks', 'imports'] as const;

export default function DistributionPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const canWrite = can('channels:write');
  const [tab, setTab] = useTabParam(TABS, 'channels');
  const [pageParams] = useSearchParams();
  const requestedChannel = (pageParams.get('channel') ?? '').toLowerCase();
  const tz = user.property.timezone;

  const channels = useAsync(() => api<ChannelRow[]>('/channels'), []);
  const listings = useAsync(() => api<ChannelListing[]>('/channels/listings'), []);
  const jobs = useAsync(() => api<SyncJob[]>('/integrations/jobs', { query: { limit: 60 } }), []);
  const webhooks = useAsync(() => api<WebhookEvent[]>('/integrations/webhooks', { query: { limit: 60 } }), []);
  const ical = useAsync(() => api<IcalFeed[]>('/integrations/ical'), []);
  const unitTypes = useAsync(() => api<UnitTypeAdmin[]>('/unit-types'), []);
  const plans = useAsync(() => api<RatePlanAdmin[]>('/rates/plans'), []);
  const list = channels.data ?? [];
  const mockChannels = list.filter((c) => c.connectorType === 'mock');
  const otaChannels = list.filter((c) => Boolean(c.ota));
  const selectedOtaRow = otaChannels.find((c) => c.ota && (c.ota.slug === requestedChannel || c.code === requestedChannel));
  const importChannel: OtaChannelCode = (selectedOtaRow?.code as OtaChannelCode | undefined) ?? 'booking_com';
  const importChannelRow = otaChannels.find((c) => c.code === importChannel) ?? null;
  const importChannelInfo: ChannelOtaInfo | null = importChannelRow?.ota ?? null;

  const [syncBusy, setSyncBusy] = useState<string | null>(null);
  const [inboundOpen, setInboundOpen] = useState(false);
  const [listingModal, setListingModal] = useState<{ open: boolean; row: ChannelListing | null }>({ open: false, row: null });
  const [icalModal, setIcalModal] = useState(false);
  const [partnerChannel, setPartnerChannel] = useState<ChannelRow | null>(null);

  const selectImportChannel = (code: OtaChannelCode) => {
    const slug = otaChannels.find((c) => c.code === code)?.ota?.slug ?? code;
    setTab('imports');
    navigate(`/distribution?tab=imports&channel=${slug}`);
  };

  const doSync = async (c: ChannelRow) => {
    setSyncBusy(c.code);
    try {
      const job = await api<SyncJob>(`/channels/${c.code}/sync`, { method: 'POST' });
      if (job.status === 'failed') {
        toast.error(`${c.name} partner API check failed`, job.lastError ?? 'The partner API rejected the credentials.');
      } else if (job.operation === 'partner_api_verify') {
        toast.success(`${c.name} partner API check passed`, 'Partner credentials accepted — no OTA data was modified.');
      } else {
        toast.success(`${c.name} sync simulated`, `Job ${job.status} · ${job.operation}`);
      }
      channels.reload();
      jobs.reload();
    } catch (err) {
      toast.error(`Sync refused for ${c.name}`, errorMessage(err));
    } finally {
      setSyncBusy(null);
    }
  };

  const retryJob = async (job: SyncJob) => {
    setSyncBusy(job.id);
    try {
      await api(`/integrations/jobs/${job.id}/retry`, { method: 'POST' });
      toast.success('Retry job recorded', `${job.operation} on ${job.channelName}`);
      jobs.reload();
      channels.reload();
    } catch (err) {
      toast.error('Retry refused', errorMessage(err));
    } finally {
      setSyncBusy(null);
    }
  };

  const toggleIcal = async (feed: IcalFeed) => {
    try {
      await api(`/integrations/ical/${feed.id}`, { method: 'PATCH', body: { active: !feed.active } });
      toast.success(feed.active ? 'iCal feed deactivated' : 'iCal feed activated', feed.name);
      ical.reload();
    } catch (err) {
      toast.error('Could not update the iCal feed', errorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Distribution"
        subtitle="Channel registry, listing mapping, sync activity and iCal exports. Every OTA channel supports manual CSV/email import; live API sync is optional and opens only with a partner agreement."
      />

      <InfoNote tone="info" icon={ShieldAlert} className="mb-4">
        <strong>Manual import works for every OTA.</strong> Booking.com, Expedia, Airbnb, Agoda, Accor and Yanolja/eZee are all available under <em>Channel imports</em> (reservations report or notification email). None of them gives a single property self-serve API access — their APIs are partner-only, so nothing syncs live by default. If you hold a partner agreement, open <em>Partner API</em> on a channel card to enable the optional connection with server-side credentials.
      </InfoNote>

      <Tabs
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'channels', label: 'Channels & health', icon: Cable, count: list.length },
          { id: 'listings', label: 'Listing mapping', icon: Link2, count: listings.data?.length },
          { id: 'jobs', label: 'Sync jobs', icon: Activity, count: jobs.data?.length },
          { id: 'ical', label: 'iCal feeds', icon: Globe, count: ical.data?.length },
          { id: 'webhooks', label: 'Webhooks', icon: Webhook, count: webhooks.data?.length },
          { id: 'imports', label: 'Channel imports', icon: Upload },
        ]}
      />

      {tab === 'channels' ? (
        channels.initialLoading ? (
          <Card><TableSkeleton rows={6} cols={6} /></Card>
        ) : channels.error && !channels.data ? (
          <Card><ErrorState error={channels.error} onRetry={channels.reload} /></Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.map((c) => (
              <Card key={c.code} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-extrabold tracking-tight text-ink-900">{c.name}</div>
                    <div className="mt-0.5 text-[11px] text-ink-500">
                      <span className="font-mono">{c.code}</span> · {c.kind} · commission {c.commissionPercent}%
                    </div>
                  </div>
                  <ChannelHealthBadge status={c.health} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
                  <div><dt className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Connector</dt><dd className="font-semibold text-ink-800">{c.connectorType === 'mock' ? 'Mock (test only)' : c.connectorType === 'api' ? 'API' : c.connectorType === 'ical' ? 'iCal' : 'None'}</dd></div>
                  <div><dt className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Account</dt><dd className="font-semibold text-ink-800">{c.accountStatus.replace(/_/g, ' ')}</dd></div>
                  <div><dt className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Listings mapped</dt><dd className="font-semibold tabular-nums text-ink-800">{c.listingsCount}</dd></div>
                  <div><dt className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Reservations</dt><dd className="font-semibold tabular-nums text-ink-800">{c.reservationsCount ?? 0}</dd></div>
                </dl>
                <div className="mt-2 text-[11px] text-ink-500">
                  {c.lastSyncAt ? `Last sync ${relativeTime(c.lastSyncAt)}` : 'Never synced'}
                  {c.configFlag === false && c.connectorType !== 'none' ? ' · disabled by config flag' : ''}
                </div>
                {c.lastError ? (
                  <p className={cn('mt-2 rounded-lg px-2.5 py-2 text-[11px] leading-snug', c.accountStatus === 'pending_approval' ? 'bg-warn-100/70 text-warn-700' : 'bg-danger-100/60 text-danger-700')}>{c.lastError}</p>
                ) : null}
                {c.kind === 'ota' && c.ota ? (
                  <div className="mt-3 space-y-2 border-t border-ink-100 pt-3">
                    {c.ota.api.enabled ? (
                      <div className="flex items-start gap-2 rounded-lg bg-success-100/60 px-2.5 py-2 text-[11px] leading-snug text-success-700">
                        <KeyRound size={13} className="mt-0.5 shrink-0" aria-hidden />
                        <span>
                          <strong>Partner API enabled</strong>
                          {c.ota.api.partnerId ? <> · partner {c.ota.api.partnerId}</> : null}
                          {c.ota.api.lastCheck ? <> · last check {relativeTime(c.ota.api.lastCheck.at)}: {c.ota.api.lastCheck.ok ? 'credentials accepted' : 'failed'}</> : <> · not checked yet</>}
                        </span>
                      </div>
                    ) : (
                      <p className="flex items-start gap-1.5 rounded-lg bg-canvas px-2.5 py-2 text-[11px] leading-snug text-ink-600">
                        <ShieldAlert size={13} className="mt-0.5 shrink-0 text-warn-700" aria-hidden />
                        <span><strong>Not connected live</strong> — manual import &amp; email only. {c.ota.api.network} is partner-only.</span>
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1.5">
                      {can('reservations:write') ? (
                        <Button size="sm" variant="primary" icon={Upload} onClick={() => selectImportChannel(c.code as OtaChannelCode)}>
                          Import {c.name} reservations
                        </Button>
                      ) : null}
                      {c.ota.api.enabled && canWrite ? (
                        <Button size="sm" icon={RefreshCw} loading={syncBusy === c.code} onClick={() => void doSync(c)}>Check partner API</Button>
                      ) : null}
                      {canWrite ? (
                        <Button size="sm" variant="secondary" icon={KeyRound} onClick={() => setPartnerChannel(c)}>
                          Partner API
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : canWrite || can('reservations:write') ? (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-ink-100 pt-3">
                    {c.connectorType === 'mock' ? (
                      canWrite ? (
                        <>
                          <Button size="sm" variant="primary" icon={RefreshCw} loading={syncBusy === c.code} onClick={() => void doSync(c)}>Sync now</Button>
                          <Button size="sm" icon={Send} onClick={() => setInboundOpen(true)}>Simulate inbound booking</Button>
                        </>
                      ) : (
                        <span className="text-[11px] text-ink-400">Mock connector — read-only for your role</span>
                      )
                    ) : (
                      <span className="text-[11px] text-ink-400">Internal channel — always available</span>
                    )}
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )
      ) : null}

      {tab === 'listings' ? (
        <ListingsTab
          listings={listings}
          channels={list}
          unitTypes={unitTypes.data ?? []}
          canWrite={canWrite}
          onOpen={(row) => setListingModal({ open: true, row })}
        />
      ) : null}

      {tab === 'jobs' ? (
        jobs.initialLoading ? (
          <Card><TableSkeleton rows={8} cols={6} /></Card>
        ) : jobs.error && !jobs.data ? (
          <Card><ErrorState error={jobs.error} onRetry={jobs.reload} /></Card>
        ) : (jobs.data ?? []).length === 0 ? (
          <Card><EmptyState icon={Activity} title="No sync jobs yet" description="Trigger a mock sync from the Channels tab to create activity." /></Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse">
                <thead>
                  <tr>
                    <th className="th">When</th>
                    <th className="th">Channel</th>
                    <th className="th">Direction</th>
                    <th className="th">Operation</th>
                    <th className="th">Status</th>
                    <th className="th">Result / error</th>
                    <th className="th text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(jobs.data ?? []).map((j) => (
                    <tr key={j.id}>
                      <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(j.createdAt, tz)}</td>
                      <td className="td"><div className="font-semibold text-ink-800">{j.channelName}</div><div className="font-mono text-[11px] text-ink-500">{j.channelCode}</div></td>
                      <td className="td"><Badge tone={j.direction === 'inbound' ? 'info' : 'neutral'}>{j.direction}</Badge></td>
                      <td className="td font-mono text-[12px]">{j.operation}</td>
                      <td className="td">
                        <Badge tone={j.status === 'succeeded' ? 'success' : j.status === 'failed' ? 'danger' : j.status === 'skipped' ? 'warn' : j.status === 'running' ? 'primary' : 'neutral'}>{j.status}</Badge>
                      </td>
                      <td className="td max-w-[340px] text-[11px] text-ink-600">
                        {j.lastError ? <span className="text-danger-700">{j.lastError}</span> : j.result ? <code className="block truncate rounded bg-canvas px-1.5 py-0.5 font-mono text-[10.5px] text-ink-600" title={JSON.stringify(j.result)}>{JSON.stringify(j.result)}</code> : '—'}
                        <div className="mt-0.5 text-[10.5px] text-ink-400">attempts {j.attempts}</div>
                      </td>
                      <td className="td text-right">
                        {canWrite && (j.status === 'failed' || j.status === 'skipped') ? (
                          <Button size="sm" icon={RotateCcw} loading={syncBusy === j.id} onClick={() => void retryJob(j)}>Retry</Button>
                        ) : (
                          <span className="text-xs text-ink-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : null}

      {tab === 'ical' ? (
        <IcalTab feeds={ical} unitTypes={unitTypes.data ?? []} canWrite={canWrite} onToggle={(f) => void toggleIcal(f)} onNew={() => setIcalModal(true)} />
      ) : null}

      {tab === 'webhooks' ? <WebhooksTab canWrite={canWrite} tz={tz} /> : null}
      {tab === 'imports' ? (
        <BookingComImportTab
          key={importChannel}
          channel={importChannel}
          otaChannels={otaChannels.map((c) => c.ota!).filter(Boolean)}
          info={importChannelInfo}
          canWrite={can('reservations:write')}
          tz={tz}
          onSelectChannel={selectImportChannel}
          onDone={() => { jobs.reload(); channels.reload(); }}
        />
      ) : null}

      {inboundOpen ? (
        <MockInboundModal
          channels={mockChannels.length ? mockChannels : list.filter((c) => c.connectorType === 'mock')}
          unitTypes={(unitTypes.data ?? []).filter((u) => u.active)}
          plans={(plans.data ?? []).filter((p) => p.active)}
          today={todayInTz(tz)}
          onClose={() => setInboundOpen(false)}
          onCreated={(detail, duplicate) => {
            setInboundOpen(false);
            channels.reload();
            jobs.reload();
            webhooks.reload();
            toast.success(duplicate ? 'Duplicate ignored — existing booking returned' : 'Mock booking imported', `${detail.reference} · ${detail.guest.firstName} ${detail.guest.lastName}`);
          }}
        />
      ) : null}

      {listingModal.open ? (
        <ListingModal
          row={listingModal.row}
          channels={list}
          unitTypes={unitTypes.data ?? []}
          onClose={() => setListingModal({ open: false, row: null })}
          onSaved={() => { setListingModal({ open: false, row: null }); listings.reload(); channels.reload(); }}
        />
      ) : null}

      {partnerChannel ? (
        <PartnerApiModal
          channel={partnerChannel}
          onClose={() => setPartnerChannel(null)}
          onSaved={() => { setPartnerChannel(null); channels.reload(); jobs.reload(); }}
        />
      ) : null}

      {icalModal ? (
        <IcalCreateModal
          unitTypes={unitTypes.data ?? []}
          channels={list}
          onClose={() => setIcalModal(false)}
          onSaved={() => { setIcalModal(false); ical.reload(); }}
        />
      ) : null}
    </div>
  );
}

/* ───────────────────────── Listings ───────────────────────── */

function ListingsTab({
  listings,
  channels,
  unitTypes,
  canWrite,
  onOpen,
}: {
  listings: ReturnType<typeof useAsync<ChannelListing[]>>;
  channels: ChannelRow[];
  unitTypes: UnitTypeAdmin[];
  canWrite: boolean;
  onOpen: (row: ChannelListing | null) => void;
}) {
  const [channelFilter, setChannelFilter] = useState('');
  const rows = (listings.data ?? []).filter((l) => !channelFilter || l.channelCode === channelFilter);

  if (listings.initialLoading) return <Card><TableSkeleton rows={6} cols={6} /></Card>;
  if (listings.error && !listings.data) return <Card><ErrorState error={listings.error} onRetry={listings.reload} /></Card>;

  return (
    <>
      <Card className="mb-3 flex flex-wrap items-end gap-3 p-3">
        <Field label="Channel" className="w-[230px]">
          <Select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)}>
            <option value="">All channels</option>
            {channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
        </Field>
        <div className="flex-1" />
        {canWrite ? <Button variant="primary" icon={Plus} onClick={() => onOpen(null)}>Add mapping</Button> : null}
      </Card>
      {rows.length === 0 ? (
        <Card><EmptyState icon={Link2} title="No listing mappings" description="Map external room names from each channel to our canonical unit types (e.g. “Bungalow-Garden View” → Garden-view bungalow)." /></Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Channel</th>
                  <th className="th">External listing</th>
                  <th className="th">External room name</th>
                  <th className="th">Maps to our unit type</th>
                  <th className="th">Active</th>
                  <th className="th">Notes</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} className="hover:bg-primary-50/30">
                    <td className="td"><div className="font-semibold text-ink-800">{l.channelName}</div><div className="font-mono text-[11px] text-ink-500">{l.channelCode}</div></td>
                    <td className="td font-mono text-[12px]">{l.externalListingId ?? '—'}</td>
                    <td className="td font-semibold text-ink-800">{l.externalRoomName}<div className="text-[11px] font-normal text-ink-500">{l.externalRateName ?? ''}</div></td>
                    <td className="td">{localized(l.unitTypeName)}</td>
                    <td className="td"><Badge tone={l.active ? 'success' : 'neutral'}>{l.active ? 'Active' : 'Inactive'}</Badge></td>
                    <td className="td max-w-[260px] text-[11px] text-ink-500">{l.notes ?? '—'}</td>
                    <td className="td text-right">
                      {canWrite ? <Button size="sm" icon={Pencil} onClick={() => onOpen(l)}>Edit</Button> : <span className="text-xs text-ink-400">Read only</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <p className="mt-3 text-[11px] text-ink-400">{unitTypes.length} canonical unit types · external names are documented from public listings only.</p>
    </>
  );
}

function ListingModal({
  row,
  channels,
  unitTypes,
  onClose,
  onSaved,
}: {
  row: ChannelListing | null;
  channels: ChannelRow[];
  unitTypes: UnitTypeAdmin[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    channelCode: row?.channelCode ?? channels[0]?.code ?? '',
    unitTypeId: row?.unitTypeId ?? unitTypes[0]?.id ?? '',
    externalListingId: row?.externalListingId ?? '',
    externalRoomName: row?.externalRoomName ?? '',
    externalRateName: row?.externalRateName ?? '',
    notes: row?.notes ?? '',
    active: row?.active ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const body = {
        externalListingId: form.externalListingId.trim() || null,
        externalRoomName: form.externalRoomName.trim(),
        externalRateName: form.externalRateName.trim() || null,
        unitTypeId: form.unitTypeId,
        active: form.active,
        notes: form.notes.trim() || null,
      };
      if (row) await api(`/channels/listings/${row.id}`, { method: 'PATCH', body });
      else await api('/channels/listings', { method: 'POST', body: { ...body, channelCode: form.channelCode } });
      toast.success(row ? 'Mapping updated' : 'Mapping created', form.externalRoomName);
      onSaved();
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not save the mapping', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={row ? 'Edit listing mapping' : 'Add listing mapping'}
      description="Translate an external channel room name into one of our canonical unit types."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={saving}>{row ? 'Save mapping' : 'Create mapping'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Channel" required error={errors.channelCode}>
          <Select value={form.channelCode} onChange={(e) => setForm({ ...form, channelCode: e.target.value })} disabled={Boolean(row)}>
            {channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Our unit type" required error={errors.unitTypeId}>
          <Select value={form.unitTypeId} onChange={(e) => setForm({ ...form, unitTypeId: e.target.value })}>
            {unitTypes.map((u) => <option key={u.id} value={u.id}>{localized(u.name)} ({u.code})</option>)}
          </Select>
        </Field>
        <Field label="External listing / hotel ID" error={errors.externalListingId}>
          <Input value={form.externalListingId} onChange={(e) => setForm({ ...form, externalListingId: e.target.value })} placeholder="e.g. lunja-village or C477" />
        </Field>
        <Field label="External room name" required error={errors.externalRoomName}>
          <Input value={form.externalRoomName} onChange={(e) => setForm({ ...form, externalRoomName: e.target.value })} placeholder="e.g. Bungalow-Garden View" />
        </Field>
        <Field label="External rate name" error={errors.externalRateName}>
          <Input value={form.externalRateName} onChange={(e) => setForm({ ...form, externalRateName: e.target.value })} placeholder="Optional" />
        </Field>
        <div className="flex items-end pb-2">
          <Checkbox checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Active mapping" />
        </div>
        <Field label="Notes" className="sm:col-span-2" error={errors.notes}>
          <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Where this name was observed, caveats…" />
        </Field>
      </form>
    </Modal>
  );
}

/* ───────────────────────── iCal ───────────────────────── */

function IcalTab({
  feeds,
  unitTypes,
  canWrite,
  onToggle,
  onNew,
}: {
  feeds: ReturnType<typeof useAsync<IcalFeed[]>>;
  unitTypes: UnitTypeAdmin[];
  canWrite: boolean;
  onToggle: (feed: IcalFeed) => void;
  onNew: () => void;
}) {
  const toast = useToast();
  if (feeds.initialLoading) return <Card><LoadingBlock label="Loading iCal feeds…" /></Card>;
  if (feeds.error && !feeds.data) return <Card><ErrorState error={feeds.error} onRetry={feeds.reload} /></Card>;
  const list = feeds.data ?? [];

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Feed URL copied', url);
    } catch {
      toast.error('Could not copy', 'Select and copy the URL manually.');
    }
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-[12px] text-ink-500">
          One-way export feeds list booked nights and blocked periods without guest details. Calendar sync is a limited fallback (providers refresh infrequently) and is never the only double-booking control.
        </p>
        {canWrite ? <Button variant="primary" icon={Plus} onClick={onNew}>New export feed</Button> : null}
      </div>
      {list.length === 0 ? (
        <Card><EmptyState icon={Globe} title="No iCal feeds" description="Create a read-only export URL to share availability blocks with a mapped calendar." /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {list.map((f) => (
            <Card key={f.id} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[14px] font-extrabold text-ink-900">{f.name}</div>
                  <div className="mt-0.5 text-[11px] text-ink-500">
                    {f.direction} · {f.unitTypeName ? localized(f.unitTypeName) : 'All unit types'}{f.channelCode ? ` · ${f.channelCode}` : ''}
                  </div>
                </div>
                <Badge tone={f.active ? 'success' : 'neutral'}>{f.active ? 'Active' : 'Inactive'}</Badge>
              </div>
              <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-canvas px-2.5 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-600">{f.url}</code>
                <Button size="sm" icon={Copy} onClick={() => void copy(f.url)}>Copy</Button>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-ink-500">
                <span>{f.lastPolledAt ? `Last polled ${relativeTime(f.lastPolledAt)}` : 'Export endpoint — read-only'}</span>
                {canWrite ? <Button size="sm" onClick={() => onToggle(f)}>{f.active ? 'Deactivate' : 'Activate'}</Button> : null}
              </div>
            </Card>
          ))}
        </div>
      )}
      <p className="mt-3 text-[11px] text-ink-400">{unitTypes.length} unit types available for filtering.</p>
    </>
  );
}

function IcalCreateModal({
  unitTypes,
  channels,
  onClose,
  onSaved,
}: {
  unitTypes: UnitTypeAdmin[];
  channels: ChannelRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [unitTypeId, setUnitTypeId] = useState('');
  const [channelCode, setChannelCode] = useState('mock_ota');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api('/integrations/ical', { method: 'POST', body: { name: name.trim(), unitTypeId: unitTypeId || null, channelCode: channelCode || null } });
      toast.success('iCal export feed created', name.trim());
      onSaved();
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not create the feed', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title="New iCal export feed"
      description="Produces a secret read-only URL that lists booked nights and blocks (no guest names)."
      size="md"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={saving}>Create feed</Button>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3">
        <Field label="Feed name" required error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Airbnb — Bungalows garden" />
        </Field>
        <Field label="Unit type filter" hint="Leave “All unit types” to export every booked night">
          <Select value={unitTypeId} onChange={(e) => setUnitTypeId(e.target.value)}>
            <option value="">All unit types</option>
            {unitTypes.map((u) => <option key={u.id} value={u.id}>{localized(u.name)}</option>)}
          </Select>
        </Field>
        <Field label="Channel (label only)">
          <Select value={channelCode} onChange={(e) => setChannelCode(e.target.value)}>
            <option value="">None</option>
            {channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}

/* ───────────────────────── Mock inbound ───────────────────────── */

function MockInboundModal({
  channels,
  unitTypes,
  plans,
  today,
  onClose,
  onCreated,
}: {
  channels: ChannelRow[];
  unitTypes: UnitTypeAdmin[];
  plans: RatePlanAdmin[];
  today: string;
  onClose: () => void;
  onCreated: (detail: ReservationDetail, duplicate: boolean) => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    channelCode: channels[0]?.code ?? 'mock_ota',
    externalRef: '',
    unitTypeId: unitTypes[0]?.id ?? '',
    ratePlanId: plans[0]?.id ?? '',
    checkIn: addDays(today, 3),
    checkOut: addDays(today, 5),
    adults: '2',
    children: '0',
    guestFirstName: '',
    guestLastName: '',
    guestEmail: '',
    guestPhone: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ detail: ReservationDetail; duplicate: boolean } | null>(null);

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const res = await apiList<ReservationDetail>(`/channels/${form.channelCode}/mock-inbound`, {
        method: 'POST',
        body: {
          channelCode: form.channelCode,
          externalRef: form.externalRef.trim() || undefined,
          unitTypeId: form.unitTypeId,
          ratePlanId: form.ratePlanId,
          checkIn: form.checkIn,
          checkOut: form.checkOut,
          adults: Number(form.adults || 1),
          children: Number(form.children || 0),
          guestFirstName: form.guestFirstName.trim(),
          guestLastName: form.guestLastName.trim(),
          guestEmail: form.guestEmail.trim(),
          guestPhone: form.guestPhone.trim() || null,
        },
      });
      const duplicate = Boolean(res.meta?.duplicate);
      setResult({ detail: res.data, duplicate });
      onCreated(res.data, duplicate);
    } catch (err) {
      const errs = validationErrors(err);
      setErrors(errs);
      toast.error('Mock booking rejected', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <Modal
        open
        onClose={onClose}
        title={result.duplicate ? 'Duplicate ignored — existing booking' : 'Mock booking imported'}
        description={`${result.detail.reference} · ${result.detail.guest.firstName} ${result.detail.guest.lastName}`}
        size="md"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>Close</Button>
            <Button variant="primary" icon={Play} onClick={() => navigate(`/reservations/${result.detail.id}`)}>Open reservation</Button>
          </>
        }
      >
        <div className="space-y-1.5 text-[13px]">
          <div className="flex justify-between"><span className="text-ink-500">Status</span><Badge tone="success">{result.detail.status}</Badge></div>
          <div className="flex justify-between"><span className="text-ink-500">Payment</span><Badge tone="success">{result.detail.paymentStatus} (OTA collect)</Badge></div>
          <div className="flex justify-between"><span className="text-ink-500">Channel</span><span className="font-semibold">{result.detail.channelName}</span></div>
          <div className="flex justify-between"><span className="text-ink-500">External ref</span><span className="font-mono text-[12px]">{result.detail.externalRef ?? '—'}</span></div>
          <div className="flex justify-between"><span className="text-ink-500">Stay</span><span className="font-semibold">{formatDate(result.detail.checkIn)} → {formatDate(result.detail.checkOut)}</span></div>
          <div className="flex justify-between"><span className="text-ink-500">Commission</span><span className="font-semibold tabular-nums">{formatDate(today, { weekday: false })} · {result.detail.commissionMinor}</span></div>
        </div>
        <p className="mt-3 rounded-lg bg-canvas px-3 py-2 text-[11.5px] text-ink-500">
          {result.duplicate ? 'The same external reference already exists; no second reservation was created and no new webhook was stored.' : 'Saved with a processed webhook-inbox row. Re-sending the same external reference returns this booking (idempotent).'}
        </p>
      </Modal>
    );
  }

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title="Simulate inbound booking (mock OTA)"
      description="Tests the connector pipeline end to end: pricing, commission, OTA payment, webhook inbox and idempotency. Nothing leaves this machine."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" icon={Send} onClick={() => void submit()} loading={saving}>Import mock booking</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Mock channel">
          <Select value={form.channelCode} onChange={(e) => setForm({ ...form, channelCode: e.target.value })}>
            {channels.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="External reference" error={errors.externalRef} hint="Leave empty to auto-generate. Reusing a reference tests idempotency.">
          <Input value={form.externalRef} onChange={(e) => setForm({ ...form, externalRef: e.target.value })} placeholder="MOC-123456" />
        </Field>
        <Field label="Unit type" required error={errors.unitTypeId}>
          <Select value={form.unitTypeId} onChange={(e) => setForm({ ...form, unitTypeId: e.target.value })}>
            {unitTypes.map((u) => <option key={u.id} value={u.id}>{localized(u.name)}</option>)}
          </Select>
        </Field>
        <Field label="Rate plan" required error={errors.ratePlanId}>
          <Select value={form.ratePlanId} onChange={(e) => setForm({ ...form, ratePlanId: e.target.value })}>
            {plans.map((p) => <option key={p.id} value={p.id}>{localized(p.name)}</option>)}
          </Select>
        </Field>
        <Field label="Check-in" required error={errors.checkIn}>
          <Input type="date" value={form.checkIn} onChange={(e) => { setForm({ ...form, checkIn: e.target.value, checkOut: e.target.value >= form.checkOut ? addDays(e.target.value, 1) : form.checkOut }); }} />
        </Field>
        <Field label="Check-out" required error={errors.checkOut}>
          <Input type="date" value={form.checkOut} min={addDays(form.checkIn, 1)} onChange={(e) => setForm({ ...form, checkOut: e.target.value })} />
        </Field>
        <Field label="Adults" required>
          <Input type="number" min="1" max="8" value={form.adults} onChange={(e) => setForm({ ...form, adults: e.target.value })} />
        </Field>
        <Field label="Children">
          <Input type="number" min="0" max="6" value={form.children} onChange={(e) => setForm({ ...form, children: e.target.value })} />
        </Field>
        <Field label="Guest first name" required error={errors.guestFirstName}>
          <Input value={form.guestFirstName} onChange={(e) => setForm({ ...form, guestFirstName: e.target.value })} />
        </Field>
        <Field label="Guest last name" required error={errors.guestLastName}>
          <Input value={form.guestLastName} onChange={(e) => setForm({ ...form, guestLastName: e.target.value })} />
        </Field>
        <Field label="Guest email" required error={errors.guestEmail}>
          <Input type="email" value={form.guestEmail} onChange={(e) => setForm({ ...form, guestEmail: e.target.value })} placeholder="guest@example.test" />
        </Field>
        <Field label="Guest phone" error={errors.guestPhone}>
          <Input value={form.guestPhone} onChange={(e) => setForm({ ...form, guestPhone: e.target.value })} placeholder="+212…" />
        </Field>
        <div className="rounded-lg bg-canvas p-3 text-[11.5px] text-ink-500 sm:col-span-2">
          The import recalculates the price server-side, applies the channel commission, records an <code>ota_collect</code> payment, posts the folio and writes a processed webhook row. If the dates are sold out the import is rejected with <code>SOLD_OUT</code>.
        </div>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}


/* ───────────────────────── Outbound webhooks (n8n automation) ───────────────────────── */

function deliveryReference(payload: unknown): string | null {
  try {
    const p = payload as { data?: { reservation?: { reference?: string } } } | null;
    return p?.data?.reservation?.reference ?? null;
  } catch {
    return null;
  }
}

function WebhooksTab({ canWrite, tz }: { canWrite: boolean; tz: string }) {
  const toast = useToast();
  const endpoints = useAsync(() => api<WebhookEndpoint[]>('/webhooks/endpoints'), []);
  const [statusFilter, setStatusFilter] = useState('');
  const deliveries = useAsync(
    () => api<WebhookDelivery[]>('/webhooks/deliveries', { query: { limit: 60, status: statusFilter || undefined } }),
    [statusFilter],
  );
  const inbound = useAsync(() => api<WebhookEvent[]>('/integrations/webhooks', { query: { limit: 60 } }), []);
  const [modal, setModal] = useState<{ open: boolean; row: WebhookEndpoint | null }>({ open: false, row: null });
  const [secret, setSecret] = useState<{ name: string; url: string; secret: string } | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<WebhookEndpoint | null>(null);

  const refreshSoon = () => {
    deliveries.reload();
    endpoints.reload();
    window.setTimeout(() => {
      deliveries.reload();
      endpoints.reload();
    }, 3200);
  };

  const sendTest = async (ep: WebhookEndpoint) => {
    setTesting(ep.id);
    try {
      await api<WebhookDelivery>(`/webhooks/endpoints/${ep.id}/test`, { method: 'POST' });
      toast.success('Test event queued', `${ep.name} — delivered within a few seconds`);
      refreshSoon();
    } catch (err) {
      toast.error('Could not queue the test event', errorMessage(err));
    } finally {
      setTesting(null);
    }
  };

  const toggleActive = async (ep: WebhookEndpoint) => {
    setBusy(ep.id);
    try {
      await api(`/webhooks/endpoints/${ep.id}`, { method: 'PATCH', body: { active: !ep.active } });
      toast.success(ep.active ? 'Endpoint paused' : 'Endpoint activated', ep.name);
      refreshSoon();
    } catch (err) {
      toast.error('Could not update the endpoint', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const retry = async (d: WebhookDelivery) => {
    setBusy(d.id);
    try {
      await api(`/webhooks/deliveries/${d.id}/retry`, { method: 'POST' });
      toast.success('Delivery re-queued', `${d.eventType} → ${d.endpointName}`);
      refreshSoon();
    } catch (err) {
      toast.error('Could not retry the delivery', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await api(`/webhooks/endpoints/${deleting.id}`, { method: 'DELETE' });
      toast.success('Endpoint deleted', deleting.name);
      setDeleting(null);
      refreshSoon();
    } catch (err) {
      toast.error('Could not delete the endpoint', errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const rows = deliveries.data ?? [];
  const eps = endpoints.data ?? [];

  return (
    <div className="space-y-4">
      <InfoNote tone="info" icon={Webhook}>
        <strong>Outbound webhooks → n8n.</strong> Booking events are queued in the same transaction as the reservation and delivered by the worker as signed JSON (<code>X-Lunja-Event</code>, <code>X-Lunja-Event-Id</code>, <code>X-Lunja-Delivery</code>, <code>X-Lunja-Timestamp</code>, <code>X-Lunja-Signature: sha256=HMAC</code>, <code>X-Lunja-Token</code>). Failed deliveries retry with backoff; payloads contain guest PII, so only point endpoints at trusted automation.
      </InfoNote>

      <SectionCard
        title="Outbound endpoints"
        subtitle="Each active endpoint receives every event it subscribes to. The local n8n workflow listens on /webhook/lunja-booking."
        noPadding
        action={canWrite ? <Button variant="primary" icon={Plus} onClick={() => setModal({ open: true, row: null })}>Add endpoint</Button> : null}
      >
        {endpoints.initialLoading ? (
          <div className="p-4"><TableSkeleton rows={3} cols={4} /></div>
        ) : endpoints.error && !endpoints.data ? (
          <ErrorState error={endpoints.error} onRetry={endpoints.reload} />
        ) : eps.length === 0 ? (
          <EmptyState icon={Webhook} title="No outbound webhook endpoints" description="Add an endpoint pointing to your n8n Webhook node URL to start receiving booking events." />
        ) : (
          <div className="grid grid-cols-1 gap-3 p-4 xl:grid-cols-2">
            {eps.map((ep) => (
              <div key={ep.id} className="flex flex-col rounded-xl border border-ink-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-extrabold tracking-tight text-ink-900">{ep.name}</span>
                      <Badge tone={ep.active ? 'success' : 'neutral'} icon={Power}>{ep.active ? 'Active' : 'Paused'}</Badge>
                    </div>
                    <code className="mt-1.5 block truncate rounded-md bg-canvas px-2 py-1 font-mono text-[11px] text-ink-600" title={ep.url}>{ep.url}</code>
                  </div>
                  <Badge tone="neutral" icon={KeyRound}>{ep.secretMasked}</Badge>
                </div>
                {ep.description ? <p className="mt-2 text-[11.5px] leading-snug text-ink-500">{ep.description}</p> : null}
                <div className="mt-2 flex flex-wrap gap-1">
                  {ep.events.includes('*') ? (
                    <Badge tone="primary">All events</Badge>
                  ) : (
                    ep.events.map((ev) => (
                      <span key={ev} className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-ink-600">{ev}</span>
                    ))
                  )}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-ink-100 pt-3 text-center">
                  <div><div className="text-[17px] font-extrabold tabular-nums text-success-700">{ep.deliveredCount ?? 0}</div><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Delivered</div></div>
                  <div><div className="text-[17px] font-extrabold tabular-nums text-warn-700">{ep.pendingCount ?? 0}</div><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Pending</div></div>
                  <div><div className="text-[17px] font-extrabold tabular-nums text-danger-700">{ep.failedCount ?? 0}</div><div className="text-[10px] font-bold tracking-wide text-ink-400 uppercase">Failed</div></div>
                </div>
                <div className="mt-2 text-[11px] text-ink-500">
                  {ep.lastSuccessAt ? `Last delivery ${relativeTime(ep.lastSuccessAt)}` : 'No successful delivery yet'}
                  {ep.lastFailureAt ? ` · last failure ${relativeTime(ep.lastFailureAt)}` : ''}
                </div>
                {ep.lastError ? <p className="mt-1.5 rounded-lg bg-danger-100/60 px-2.5 py-1.5 text-[11px] text-danger-700">Last error: {ep.lastError}</p> : null}
                {canWrite ? (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-ink-100 pt-3">
                    <Button size="sm" variant="primary" icon={Play} loading={testing === ep.id} onClick={() => void sendTest(ep)}>Send test event</Button>
                    <Button size="sm" icon={Power} loading={busy === ep.id} onClick={() => void toggleActive(ep)}>{ep.active ? 'Pause' : 'Activate'}</Button>
                    <Button size="sm" icon={Pencil} onClick={() => setModal({ open: true, row: ep })}>Edit</Button>
                    <Button size="sm" variant="dangerSoft" icon={Trash2} onClick={() => setDeleting(ep)}>Delete</Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Delivery log"
        subtitle="Signed POST attempts, newest first. Deliveries retry automatically with backoff (15 s, 60 s, 135 s …) up to 6 attempts."
        noPadding
        action={
          <Select className="h-8 w-[150px] text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter deliveries by status">
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="succeeded">Succeeded</option>
            <option value="failed">Failed</option>
          </Select>
        }
      >
        {deliveries.initialLoading ? (
          <div className="p-4"><TableSkeleton rows={5} cols={7} /></div>
        ) : deliveries.error && !deliveries.data ? (
          <ErrorState error={deliveries.error} onRetry={deliveries.reload} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Activity} title="No deliveries yet" description="Create or cancel a booking (or send a test event) and the worker will deliver it here." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Queued</th>
                  <th className="th">Event</th>
                  <th className="th">Endpoint</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Attempts</th>
                  <th className="th text-right">HTTP</th>
                  <th className="th">Reference / error</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(d.createdAt, tz)}<div className="text-[10.5px] text-ink-400">{d.durationMs !== null ? `${d.durationMs} ms` : '—'}</div></td>
                    <td className="td"><code className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-primary-700">{d.eventType}</code></td>
                    <td className="td text-[12px] font-semibold text-ink-800">{d.endpointName}</td>
                    <td className="td">
                      <Badge tone={d.status === 'succeeded' ? 'success' : d.status === 'failed' ? 'danger' : 'warn'}>{d.status}</Badge>
                      {d.deliveredAt ? <div className="mt-0.5 text-[10.5px] text-ink-400">{relativeTime(d.deliveredAt)}</div> : null}
                    </td>
                    <td className="td text-right tabular-nums">{d.attempts} / {d.maxAttempts}</td>
                    <td className="td text-right tabular-nums">{d.httpStatus ?? '—'}</td>
                    <td className="td max-w-[280px] text-[11.5px]">
                      {d.lastError ? <span className="text-danger-700">{d.lastError}</span> : <span className="font-mono text-ink-600">{deliveryReference(d.payload) ?? d.eventId.slice(0, 8)}</span>}
                    </td>
                    <td className="td text-right">
                      {canWrite && d.status !== 'succeeded' ? (
                        <Button size="sm" icon={RotateCcw} loading={busy === d.id} onClick={() => void retry(d)}>Retry</Button>
                      ) : (
                        <span className="text-xs text-ink-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      <SectionCard title="Inbound webhook inbox" subtitle="Events received from channels (mock OTA test traffic) — deduplicated by provider + event id" noPadding>
        {inbound.initialLoading ? (
          <div className="p-4"><TableSkeleton rows={3} cols={5} /></div>
        ) : (inbound.data ?? []).length === 0 ? (
          <EmptyState icon={Webhook} title="No inbound webhook events" description="Mock inbound bookings are recorded here." />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse">
              <thead>
                <tr><th className="th">Received</th><th className="th">Provider</th><th className="th">Event ID</th><th className="th">Status</th><th className="th">Processed</th><th className="th">Error</th></tr>
              </thead>
              <tbody>
                {(inbound.data ?? []).map((w) => (
                  <tr key={w.id}>
                    <td className="td text-xs whitespace-nowrap text-ink-600">{formatDateTime(w.receivedAt, tz)}</td>
                    <td className="td font-mono text-[12px] font-semibold">{w.provider}</td>
                    <td className="td font-mono text-[11px] text-ink-600">{w.eventId}</td>
                    <td className="td"><Badge tone={w.status === 'processed' ? 'success' : w.status === 'rejected' || w.status === 'failed' ? 'danger' : w.status === 'duplicate' ? 'warn' : 'neutral'}>{w.status}</Badge></td>
                    <td className="td text-xs text-ink-600">{w.processedAt ? formatDateTime(w.processedAt, tz) : '—'}</td>
                    <td className="td max-w-[320px] text-xs text-danger-700">{w.error ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {modal.open ? (
        <EndpointModal
          row={modal.row}
          onClose={() => setModal({ open: false, row: null })}
          onSaved={(created) => {
            setModal({ open: false, row: null });
            endpoints.reload();
            if (created) setSecret({ name: created.name, url: created.url, secret: created.secret });
          }}
        />
      ) : null}

      {secret ? (
        <Modal
          open
          onClose={() => setSecret(null)}
          title="Signing secret created"
          description={`${secret.name} → ${secret.url}`}
          size="md"
          footer={<Button variant="primary" onClick={() => setSecret(null)}>Done — I saved the secret</Button>}
        >
          <p className="text-[12.5px] leading-relaxed text-ink-600">
            Copy this secret now — it is shown only once. In n8n, verify <code>X-Lunja-Token</code> equals this value or recompute <code>X-Lunja-Signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + rawBody)</code>.
          </p>
          <code className="mt-3 block rounded-lg border border-ink-200 bg-canvas p-3 font-mono text-[12px] break-all text-ink-800">{secret.secret}</code>
          <div className="mt-3">
            <Button
              size="sm"
              icon={Copy}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(secret.secret);
                  toast.success('Secret copied');
                } catch {
                  toast.error('Could not copy', 'Select and copy the secret manually.');
                }
              }}
            >
              Copy secret
            </Button>
          </div>
        </Modal>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => !busy && setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        title={`Delete webhook endpoint “${deleting?.name ?? ''}”?`}
        description="Pending deliveries for this endpoint are removed and no further events will be sent to it."
        confirmLabel="Delete endpoint"
        cancelLabel="Keep endpoint"
        tone="danger"
        loading={busy === deleting?.id}
      />
    </div>
  );
}

function EndpointModal({ row, onClose, onSaved }: { row: WebhookEndpoint | null; onClose: () => void; onSaved: (created: WebhookEndpointCreated | null) => void }) {
  const toast = useToast();
  const [name, setName] = useState(row?.name ?? 'n8n — booking automation');
  const [url, setUrl] = useState(row?.url ?? 'http://localhost:5678/webhook/lunja-booking');
  const [description, setDescription] = useState(row?.description ?? '');
  const [allEvents, setAllEvents] = useState(row ? row.events.includes('*') : false);
  const [events, setEvents] = useState<string[]>(row && !row.events.includes('*') ? row.events : ['reservation.created', 'reservation.cancelled', 'payment.recorded']);
  const [active, setActive] = useState(row?.active ?? true);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const toggleEvent = (ev: string) => setEvents((cur) => (cur.includes(ev) ? cur.filter((x) => x !== ev) : [...cur, ev]));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    const selected = allEvents ? ['*'] : events;
    if (!allEvents && selected.length === 0) {
      setErrors({ events: 'Select at least one event (or choose “All events”).' });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const body = { name: name.trim(), url: url.trim(), description: description.trim() || null, events: selected, active };
      if (row) {
        await api(`/webhooks/endpoints/${row.id}`, { method: 'PATCH', body });
        toast.success('Webhook endpoint updated', body.name);
        onSaved(null);
      } else {
        const created = await api<WebhookEndpointCreated>('/webhooks/endpoints', { method: 'POST', body });
        toast.success('Webhook endpoint created', created.name);
        onSaved(created);
      }
    } catch (err) {
      setErrors(validationErrors(err));
      toast.error('Could not save the endpoint', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={row ? `Edit endpoint — ${row.name}` : 'Add webhook endpoint'}
      description="The worker POSTs signed JSON events to this URL. For n8n, use the production webhook URL of a Webhook node (http://<n8n>/webhook/<path>)."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={saving}>{row ? 'Save changes' : 'Create endpoint'}</Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Name" required error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="n8n — booking automation" />
        </Field>
        <Field label="Active">
          <div className="flex h-10 items-center">
            <Checkbox checked={active} onChange={setActive} label="Deliver events to this endpoint" />
          </div>
        </Field>
        <Field label="Endpoint URL" required error={errors.url} className="sm:col-span-2" hint="http:// or https:// — redirects are not followed">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://localhost:5678/webhook/lunja-booking" />
        </Field>
        <Field label="Events" required error={errors.events} className="sm:col-span-2">
          <div className="rounded-lg border border-ink-200 p-3">
            <Checkbox checked={allEvents} onChange={setAllEvents} label="All events (*)" hint="Subscribe to every event type, including future ones." />
            {!allEvents ? (
              <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-ink-100 pt-3 sm:grid-cols-2">
                {WEBHOOK_EVENTS.map((ev) => (
                  <label key={ev} className="flex cursor-pointer items-start gap-2 text-[12px]">
                    <input type="checkbox" className="mt-0.5 accent-[#0f6b78]" checked={events.includes(ev)} onChange={() => toggleEvent(ev)} />
                    <span><strong className="font-mono text-[11px] text-ink-800">{ev}</strong><span className="block text-[10.5px] leading-snug text-ink-500">{WEBHOOK_EVENT_LABELS[ev]}</span></span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </Field>
        <Field label="Description" error={errors.description} className="sm:col-span-2">
          <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this automation does with the events" />
        </Field>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}


/* ───────────────────────── Booking.com manual-mode importer ───────────────────────── */

type OtaUiMeta = { code: OtaChannelCode; slug: string; label: string; exportPath: string; sampleSender: string; sampleSubject: string; sampleBookingNumber: string; numberLabel: string };

const OTA_FALLBACK: Record<OtaChannelCode, OtaUiMeta> = {
  booking_com: { code: 'booking_com', slug: 'bookingcom', label: 'Booking.com', exportPath: 'Booking.com Extranet → Reservations → Download', sampleSender: 'Booking.com <noreply@booking.com>', sampleSubject: 'New booking confirmed - Lunja Village', sampleBookingNumber: '4829173654', numberLabel: 'Booking number' },
  expedia: { code: 'expedia', slug: 'expedia', label: 'Expedia', exportPath: 'Expedia Partner Central → Reservations → Download list', sampleSender: 'Expedia <noreply@expedia.com>', sampleSubject: 'New reservation - Lunja Village', sampleBookingNumber: '7310045528816', numberLabel: 'Reservation ID' },
  airbnb: { code: 'airbnb', slug: 'airbnb', label: 'Airbnb', exportPath: 'Airbnb → Reservations → Export (or the Airbnb confirmation email)', sampleSender: 'Airbnb <automated@airbnb.com>', sampleSubject: 'Reservation confirmed - Lunja Village', sampleBookingNumber: 'HMAB12CD34', numberLabel: 'Confirmation code' },
  agoda: { code: 'agoda', slug: 'agoda', label: 'Agoda', exportPath: 'Agoda YCS → Bookings → Export', sampleSender: 'Agoda <noreply@agoda.com>', sampleSubject: 'New booking - Lunja Village', sampleBookingNumber: '918273645', numberLabel: 'Booking ID' },
  accor: { code: 'accor', slug: 'accor', label: 'Accor (C477)', exportPath: 'Accor partner portal → reservations report', sampleSender: 'Accor <noreply@accor.com>', sampleSubject: 'New reservation - Lunja Village', sampleBookingNumber: 'AC7741289', numberLabel: 'Booking reference' },
  yanolja_ezee: { code: 'yanolja_ezee', slug: 'ezee', label: 'Yanolja / eZee (legacy)', exportPath: 'eZee / Yanolja Cloud Solution extranet → reservations export', sampleSender: 'eZee <noreply@ezee.com>', sampleSubject: 'New reservation - Lunja Village', sampleBookingNumber: 'EZ5501937', numberLabel: 'Reservation No.' },
};
const OTA_ORDER: OtaChannelCode[] = ['booking_com', 'expedia', 'airbnb', 'agoda', 'accor', 'yanolja_ezee'];

function sampleChannelCsv(channel: OtaChannelCode): string {
  const today = todayInTz('Africa/Casablanca');
  const d = (n: number) => addDays(today, n);
  const eu = (iso: string) => {
    const [y, m, day] = iso.split('-');
    return `${day}/${m}/${y}`;
  };
  const tag = `${Date.now()}`.slice(-7);
  const prefix = ({ booking_com: 'BC', expedia: 'EXP', airbnb: 'AIR', agoda: 'AGD', accor: 'ACC', yanolja_ezee: 'EZE' } as Record<OtaChannelCode, string>)[channel];
  const numberHeader = OTA_FALLBACK[channel].numberLabel;
  const header = [numberHeader, 'Booked on', 'Status', 'Guest name', 'Guest e-mail', 'Guest phone', 'Check-in', 'Check-out', 'Room type', 'Rate plan', 'Adults', 'Children', 'Rooms', 'Total price', 'Currency', 'Commission'].join(';');
  const newStatus = channel === 'expedia' ? 'Booked' : channel === 'booking_com' ? 'ok' : 'confirmed';
  const rows = [
    [`${prefix}-${tag}-01`, `${today} 10:42:00`, newStatus, 'Claire Martin', `claire.martin.${tag}@example.test`, '+33 6 12 34 56 78', eu(d(45)), eu(d(48)), 'Bungalow-Garden View', 'Breakfast included', 2, 1, 1, '"MAD 4.380,00"', 'MAD', '"657,00"'].join(';'),
    [`${prefix}-${tag}-02`, `${today} 16:05:00`, newStatus, 'Youssef El Amrani', `youssef.elamrani.${tag}@example.test`, '+212 6 61 22 33 44', eu(d(52)), eu(d(54)), 'Bungalow-Pool View', 'Non-refundable', 2, 0, 1, '"3,560.00"', 'MAD', '"534.00"'].join(';'),
    [`${prefix}-${tag}-03`, `${today} 09:15:00`, 'cancelled', 'Lena Hoffmann', `lena.hoffmann.${tag}@example.test`, '+49 151 23456789', eu(d(58)), eu(d(61)), 'Apartment-Sea View', 'Half board', 2, 0, 1, '"5,400.00"', 'MAD', '"0.00"'].join(';'),
  ];
  return [header, ...rows].join('\n');
}

function BookingComImportTab({
  channel,
  otaChannels,
  info,
  canWrite,
  tz,
  onSelectChannel,
  onDone,
}: {
  channel: OtaChannelCode;
  otaChannels: ChannelOtaInfo[];
  info: ChannelOtaInfo | null;
  canWrite: boolean;
  tz: string;
  onSelectChannel: (code: OtaChannelCode) => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const fallback = OTA_FALLBACK[channel];
  const slug = info?.slug ?? fallback.slug;
  const label = info?.label ?? fallback.label;
  const exportPath = info?.exportPath ?? fallback.exportPath;
  const apiEnabled = Boolean(info?.api.enabled);
  const uiChannels: { code: OtaChannelCode; label: string; slug: string; apiEnabled: boolean }[] = OTA_ORDER.map((code) => {
    const ci = otaChannels.find((o) => o.slug === OTA_FALLBACK[code].slug);
    return { code, label: ci?.label ?? OTA_FALLBACK[code].label, slug: ci?.slug ?? OTA_FALLBACK[code].slug, apiEnabled: Boolean(ci?.api.enabled) };
  });
  const switchChannel = (next: OtaChannelCode) => {
    if (next === channel) return;
    onSelectChannel(next);
  };
  const unitTypes = useAsync(() => api<UnitTypeAdmin[]>('/unit-types'), []);
  const plans = useAsync(() => api<RatePlanAdmin[]>('/rates/plans'), []);
  const [csvText, setCsvText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [defaultUnitTypeId, setDefaultUnitTypeId] = useState('');
  const [defaultRatePlanId, setDefaultRatePlanId] = useState('');
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<BookingComImportPreview | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BookingComImportResult | null>(null);

  // Defaults once reference data is loaded
  useEffect(() => {
    const uts = (unitTypes.data ?? []).filter((u) => u.active);
    if (!defaultUnitTypeId && uts.length) setDefaultUnitTypeId(uts[0].id);
  }, [unitTypes.data, defaultUnitTypeId]);
  useEffect(() => {
    const ps = (plans.data ?? []).filter((p) => p.active);
    if (!defaultRatePlanId && ps.length) {
      const flex = ps.find((p) => p.code === 'flex') ?? ps.find((p) => p.refundable) ?? ps[0];
      setDefaultRatePlanId(flex.id);
    }
  }, [plans.data, defaultRatePlanId]);

  const resetPreview = () => {
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const analyse = async (opts: { csv?: string; mappingOverride?: Record<string, number>; unitTypeId?: string; ratePlanId?: string; keepResult?: boolean } = {}) => {
    const text = opts.csv ?? csvText;
    if (!text.trim()) {
      setError('Load or paste a CSV file first.');
      return;
    }
    if (!opts.unitTypeId && !defaultUnitTypeId) {
      setError('Choose a default unit type first.');
      return;
    }
    if (!opts.ratePlanId && !defaultRatePlanId) {
      setError('Choose a default rate plan first.');
      return;
    }
    setAnalysing(true);
    setError(null);
    if (!opts.keepResult) setResult(null);
    try {
      const res = await api<BookingComImportPreview>(`/imports/${slug}/preview`, {
        method: 'POST',
        body: {
          csv: text,
          mapping: opts.mappingOverride ?? (Object.keys(mapping).length ? mapping : undefined),
          defaultUnitTypeId: opts.unitTypeId ?? defaultUnitTypeId,
          defaultRatePlanId: opts.ratePlanId ?? defaultRatePlanId,
        },
      });
      setPreview(res);
      setMapping(res.mapping);
      if (res.errorRows > 0 && res.validRows === 0 && res.duplicateRows === 0) {
        setError('Every row in this file has an error. Check the column mapping and the preview issues below.');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setAnalysing(false);
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > 2_000_000) {
      setError('The file is larger than 2 MB. Split the export into smaller files.');
      return;
    }
    const text = await file.text();
    setCsvText(text);
    setFileName(file.name);
    setMapping({});
    resetPreview();
    void analyse({ csv: text, mappingOverride: {} });
  };

  const loadSample = () => {
    const text = sampleChannelCsv(channel);
    setCsvText(text);
    setFileName(`${slug}-reservations-sample.csv`);
    setMapping({});
    resetPreview();
    void analyse({ csv: text, mappingOverride: {} });
  };

  const commit = async () => {
    if (!preview) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await api<BookingComImportResult>(`/imports/${slug}/commit`, {
        method: 'POST',
        body: { csv: csvText, mapping, defaultUnitTypeId, defaultRatePlanId, skipInvalid: true },
      });
      setResult(res);
      if (res.imported > 0) {
        toast.success(`Imported ${res.imported} reservation${res.imported === 1 ? '' : 's'}`, `${res.duplicates} duplicate${res.duplicates === 1 ? '' : 's'} skipped · ${res.failed} error${res.failed === 1 ? '' : 's'}${res.overbooked ? ` · ${res.overbooked} overbooking flag${res.overbooked === 1 ? '' : 's'}` : ''}`);
        onDone();
      } else if (res.failed > 0) {
        toast.error('Nothing was imported', `${res.failed} row${res.failed === 1 ? '' : 's'} failed — see the details below.`);
      } else {
        toast.info('Nothing new to import', `${res.duplicates} row${res.duplicates === 1 ? '' : 's'} already imported earlier.`);
      }
      // Refresh preview so duplicate flags reflect the new state
      void analyse({ keepResult: true });
    } catch (err) {
      setError(errorMessage(err));
      toast.error('Import failed', errorMessage(err));
    } finally {
      setCommitting(false);
    }
  };

  const rows = preview?.rows ?? [];
  const validCount = preview?.validRows ?? 0;
  const syncable = rows.filter((r) => r.duplicate && r.warnings.some((w) => w.includes('will be updated'))).length;
  const mappedFields = preview?.fields ?? [];
  const activeUnitTypes = (unitTypes.data ?? []).filter((u) => u.active);
  const activePlans = (plans.data ?? []).filter((p) => p.active);
  const staleMapping = Boolean(preview) && JSON.stringify(mapping) !== JSON.stringify(preview?.mapping ?? {});

  return (
    <div className="space-y-4">
      {/* Channel selector + manual-mode notice */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-semibold text-ink-500">Import from</span>
          {uiChannels.map((o) => (
            <Button key={o.code} size="sm" variant={channel === o.code ? 'primary' : 'secondary'} icon={Globe} title={o.apiEnabled ? `${o.label} — partner API enabled` : `${o.label} — manual import only (not connected live)`} onClick={() => switchChannel(o.code)}>
              {o.label}
            </Button>
          ))}
          <span className="text-[11.5px] text-ink-400">CSV report or notification email — no extranet automation or scraping.</span>
        </div>
        {!apiEnabled ? (
          <p className="flex items-start gap-1.5 text-[11.5px] font-medium text-warn-700">
            <ShieldAlert size={13} className="mt-0.5 shrink-0" aria-hidden />
            <span><strong>{label} is not connected live</strong> — this channel is manual only here (no automatic sync). Import its CSV report or notification email below; nothing is sent to {label}.</span>
          </p>
        ) : null}
      </div>
      <InfoNote tone="info" icon={FileSpreadsheet}>
        <strong>{label} manual mode.</strong> {label} does not give single properties self-serve API access — its API is partner-only. Export the reservations report from {exportPath}, then load the CSV here. The importer maps room names to our unit types through the listing mappings / name heuristics, stores the {label} booking reference as external reference (idempotent re-import), keeps the file amounts and commission, flags overbookings instead of rejecting them, and emits the usual <code>reservation.*</code> webhooks to n8n. You can also paste a {label} confirmation or cancellation email below (or drop <code>.eml</code> files in <code>data/inbox</code>): the booking is created or cancelled automatically.
      </InfoNote>

      {/* Step 1 — file */}
      <SectionCard title={`1 · Load the ${label} reservations CSV`} subtitle="Comma, semicolon or tab separated · UTF-8 · up to 2 MB" noPadding>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <label className={cn('btn btn-outline btn-sm cursor-pointer', (!canWrite || analysing) && 'pointer-events-none opacity-50')}>
            <Upload size={14} aria-hidden />
            Choose CSV file
            <input
              type="file"
              accept=".csv,.txt,text/csv"
              className="sr-only"
              disabled={!canWrite || analysing}
              onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <Button size="sm" icon={FileSpreadsheet} disabled={!canWrite || analysing} onClick={loadSample}>Load sample CSV (3 test {label} bookings)</Button>
          <span className="text-[12px] text-ink-500">{fileName ? <>Loaded <strong className="font-semibold text-ink-800">{fileName}</strong> · {csvText.split(/\r?\n/).filter((l) => l.trim()).length} line(s) · {(csvText.length / 1024).toFixed(1)} KB</> : 'No file loaded yet'}</span>
          <div className="ms-auto">
            <Button size="sm" variant="primary" icon={FileSpreadsheet} loading={analysing} disabled={!csvText || !canWrite} onClick={() => void analyse()}>Analyse file</Button>
          </div>
        </div>
        {!canWrite ? <div className="border-t border-ink-100 px-4 py-2 text-[11.5px] text-ink-500">Your role can view imports but not run them (requires reservation write access).</div> : null}
      </SectionCard>

      {error ? (
        <div role="alert" className="rounded-xl border border-danger-600/25 bg-danger-100 px-4 py-3 text-[13px] font-semibold text-danger-700">{error}</div>
      ) : null}

      {/* Step 2 — mapping */}
      {preview ? (
        <SectionCard
          title="2 · Check the column mapping & defaults"
          subtitle={`Detected delimiter “${preview.delimiter === '\t' ? 'tab' : preview.delimiter}” · ${preview.columns.length} column(s) · ${preview.totalRows} data row(s)`}
          action={<Button size="sm" icon={RefreshCw} loading={analysing} disabled={!canWrite} onClick={() => void analyse()}>Refresh preview{staleMapping ? ' (mapping changed)' : ''}</Button>}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Default unit type" required hint="Used when a room type is not in the listing mapping and cannot be guessed from its name">
              <Select value={defaultUnitTypeId} onChange={(e) => { setDefaultUnitTypeId(e.target.value); setPreview(null); setResult(null); }}>
                {activeUnitTypes.map((u) => <option key={u.id} value={u.id}>{localized(u.name)} ({u.code})</option>)}
              </Select>
            </Field>
            <Field label="Default rate plan" required hint="Used when the file's rate plan name has no keyword match (breakfast, non-refundable, half board…)">
              <Select value={defaultRatePlanId} onChange={(e) => { setDefaultRatePlanId(e.target.value); setPreview(null); setResult(null); }}>
                {activePlans.map((p) => <option key={p.id} value={p.id}>{localized(p.name)} ({p.code})</option>)}
              </Select>
            </Field>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {mappedFields.map((f) => (
              <Field key={f.key} label={<span>{f.label}{f.required ? <span className="text-clay-500"> *</span> : null}</span>} hint={f.hint}>
                <Select
                  className="h-9 text-xs"
                  value={String(mapping[f.key] ?? -1)}
                  disabled={!canWrite}
                  onChange={(e) => {
                    const idx = Number(e.target.value);
                    setMapping((m) => ({ ...m, [f.key]: idx }));
                  }}
                >
                  <option value="-1">— Not in file —</option>
                  {preview.columns.map((col, i) => (
                    <option key={i} value={i}>{i + 1}. {col || `(column ${i + 1})`}</option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        </SectionCard>
      ) : null}

      {/* Step 3 — preview + commit */}
      {preview ? (
        <SectionCard
          title="3 · Review & import"
          subtitle={preview.truncated ? `Showing the first ${rows.length} of ${preview.totalRows} rows — the whole file will be imported.` : `${preview.totalRows} row(s) in the file.`}
          noPadding
          action={
            <Button
              variant="primary"
              icon={CheckCircle2}
              loading={committing}
              disabled={!canWrite || committing || preview.totalRows === 0 || (validCount === 0 && syncable === 0)}
              onClick={() => void commit()}
            >
              {validCount + syncable === 0 ? 'Nothing new to import' : `Import ${validCount + syncable} reservation${validCount + syncable === 1 ? '' : 's'}`}
            </Button>
          }
        >
          <div className="flex flex-wrap gap-2 border-b border-ink-100 px-4 py-3">
            <Badge tone={preview.validRows > 0 ? 'success' : 'neutral'}>{preview.validRows} new</Badge>
            <Badge tone={preview.duplicateRows > 0 ? 'warn' : 'neutral'}>{preview.duplicateRows} already imported</Badge>
            {syncable > 0 ? <Badge tone="info">{syncable} status update{syncable === 1 ? '' : 's'} (cancel / no-show)</Badge> : null}
            <Badge tone={preview.warningRows > 0 ? 'warn' : 'neutral'}>{preview.warningRows} with warnings</Badge>
            <Badge tone={preview.errorRows > 0 ? 'danger' : 'neutral'}>{preview.errorRows} error{preview.errorRows === 1 ? '' : 's'}</Badge>
          </div>
          <div className="scroll-thin max-h-[520px] overflow-auto">
            <table className="w-full min-w-[1080px] border-collapse">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="th">Line</th>
                  <th className="th">Booking nº</th>
                  <th className="th">Status</th>
                  <th className="th">Guest</th>
                  <th className="th">Stay</th>
                  <th className="th">Room type → mapped</th>
                  <th className="th text-right">Total (file)</th>
                  <th className="th">Checks</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className={cn(r.issues.length > 0 && 'bg-danger-100/30', r.duplicate && r.issues.length === 0 && 'bg-warn-100/30')}>
                    <td className="td text-xs text-ink-500 tabular-nums">{r.line}</td>
                    <td className="td font-mono text-[12px] font-semibold text-ink-900">{r.bookingNumber || '—'}</td>
                    <td className="td">
                      {r.mappedStatus ? (
                        <Badge tone={r.mappedStatus === 'confirmed' ? 'success' : r.mappedStatus === 'cancelled' ? 'danger' : r.mappedStatus === 'no_show' ? 'clay' : 'warn'}>{r.mappedStatus.replace('_', '-')}</Badge>
                      ) : (
                        <Badge tone="danger">unknown: {r.status || '—'}</Badge>
                      )}
                    </td>
                    <td className="td">
                      <div className="text-[12.5px] font-semibold text-ink-800">{r.guestName}</div>
                      <div className="text-[11px] text-ink-500">{r.email ?? 'no e-mail'}{r.phone ? ` · ${r.phone}` : ''}</div>
                    </td>
                    <td className="td text-xs whitespace-nowrap text-ink-700 tabular-nums">
                      {r.checkIn ? formatDate(r.checkIn, { weekday: false }) : '?'} → {r.checkOut ? formatDate(r.checkOut, { weekday: false }) : '?'}
                      <div className="text-[10.5px] text-ink-500">{r.nights ? `${r.nights} night${r.nights === 1 ? '' : 's'}` : 'invalid dates'} · {r.adults}A{r.children ? ` ${r.children}C` : ''}{r.rooms > 1 ? ` · ${r.rooms} rooms` : ''}</div>
                    </td>
                    <td className="td">
                      <div className="text-[12px] text-ink-700">{r.roomType || '—'}</div>
                      {r.mappedUnitTypeName ? (
                        <div className="mt-0.5 text-[11px] font-semibold text-primary-700">→ {localized(r.mappedUnitTypeName)}</div>
                      ) : (
                        <div className="mt-0.5 text-[11px] font-semibold text-danger-700">→ not mapped</div>
                      )}
                      {r.ratePlan ? <div className="text-[10.5px] text-ink-500">{r.ratePlan}{r.mappedRatePlanName ? ` → ${localized(r.mappedRatePlanName)}` : ''}</div> : null}
                    </td>
                    <td className="td text-right whitespace-nowrap tabular-nums">
                      <div className="font-semibold text-ink-900">{r.totalMinor !== null ? formatMoney(r.totalMinor, r.currency) : <span className="text-ink-400">platform price</span>}</div>
                      {r.commissionMinor !== null ? <div className="text-[10.5px] text-ink-500">commission {formatMoney(r.commissionMinor, r.currency)}</div> : null}
                    </td>
                    <td className="td max-w-[300px] text-[11px] leading-snug">
                      {r.issues.map((x) => <div key={x} className="font-semibold text-danger-700">✕ {x}</div>)}
                      {r.warnings.map((x) => <div key={x} className="text-warn-700">! {x}</div>)}
                      {r.duplicate && r.issues.length === 0 ? <div className="text-ink-500">Already imported — will be skipped{r.warnings.some((w) => w.includes('will be updated')) ? ' (status updated)' : ''}</div> : null}
                      {r.issues.length === 0 && r.warnings.length === 0 && !r.duplicate ? <span className="text-success-700">Ready</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      ) : null}

      {/* Result */}
      {result ? (
        <SectionCard
          title="Import result"
          subtitle={`${result.total} row(s) processed · ${result.imported} imported · ${result.duplicates} duplicate(s) skipped · ${result.failed} error(s)${result.overbooked ? ` · ${result.overbooked} overbooking flag(s)` : ''}`}
          action={<Button size="sm" icon={Play} onClick={() => navigate('/reservations')}>Open reservations</Button>}
          noPadding
        >
          <div className="flex flex-wrap gap-2 border-b border-ink-100 px-4 py-3">
            <Badge tone={result.imported > 0 ? 'success' : 'neutral'}>{result.imported} imported</Badge>
            <Badge tone={result.duplicates > 0 ? 'warn' : 'neutral'}>{result.duplicates} duplicates skipped</Badge>
            <Badge tone={result.failed > 0 ? 'danger' : 'neutral'}>{result.failed} failed</Badge>
            {result.overbooked > 0 ? <Badge tone="danger">{result.overbooked} overbooking flag(s) — alerted staff</Badge> : null}
          </div>
          <div className="scroll-thin max-h-[320px] overflow-auto">
            <table className="w-full min-w-[760px] border-collapse">
              <thead><tr><th className="th">Line</th><th className="th">Booking nº</th><th className="th">Outcome</th><th className="th">Local reference</th><th className="th">Details</th></tr></thead>
              <tbody>
                {result.results.map((r) => (
                  <tr key={`${r.line}-${r.bookingNumber}`}>
                    <td className="td text-xs text-ink-500 tabular-nums">{r.line}</td>
                    <td className="td font-mono text-[12px] font-semibold">{r.bookingNumber}</td>
                    <td className="td">
                      <Badge tone={r.status === 'imported' ? (r.overbooked ? 'warn' : 'success') : r.status === 'duplicate' ? 'neutral' : 'danger'}>
                        {r.status === 'imported' && r.overbooked ? 'imported · overbooked' : r.status}
                      </Badge>
                    </td>
                    <td className="td">{r.reservationId ? <Link className="font-mono text-[12px] font-semibold text-primary-700 hover:underline" to={`/reservations/${r.reservationId}`}>{r.reference ?? 'open'}</Link> : '—'}</td>
                    <td className="td max-w-[420px] text-[12px] text-ink-600">{r.message ?? (r.mappedStatus ? `status: ${r.mappedStatus}` : '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>
      ) : null}
      <BookingComEmailPanel canWrite={canWrite} onDone={onDone} slug={slug} label={label} channel={channel} info={info} />
      <p className="text-[11px] text-ink-400">Times are shown in {tz}. Imported reservations appear in Reservations with channel <code>{channel}</code> and source <code>import</code>; status changes in later reports (cancelled / no-show) are applied to already-imported bookings.</p>
    </div>
  );
}

/* ───────────────────────── Booking.com email tracking (confirmation / cancellation emails) ───────────────────────── */

const EMAIL_KIND_LABEL: Record<string, string> = {
  confirmation: 'Confirmation',
  cancellation: 'Cancellation',
  modification: 'Modification',
  unknown: 'Unrecognised',
};

function BookingComEmailPanel({ canWrite, onDone, slug, label, channel, info }: { canWrite: boolean; onDone: () => void; slug: string; label: string; channel: OtaChannelCode; info: ChannelOtaInfo | null }) {
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const [raw, setRaw] = useState('');
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [preview, setPreview] = useState<BookingComEmailPreview | null>(null);
  const [outcome, setOutcome] = useState<BookingComEmailImportOutcome | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useAsync(() => apiList<EmailImportRecord[]>(`/imports/${slug}/emails`, { query: { limit: 15 } }), [tick]);
  const reload = () => setTick((t) => t + 1);

  const analyse = async (text?: string) => {
    const value = (text ?? raw).trim();
    if (!value) {
      setError(`Paste the ${label} email first, or load a .eml file.`);
      return;
    }
    setAnalysing(true);
    setError(null);
    setOutcome(null);
    try {
      const p = await api<BookingComEmailPreview>(`/imports/${slug}/email/preview`, { method: 'POST', body: { raw: value } });
      setPreview(p);
    } catch (err) {
      setPreview(null);
      setError(errorMessage(err));
    } finally {
      setAnalysing(false);
    }
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > 1_500_000) {
      setError('This file is larger than 1.5 MB.');
      return;
    }
    const text = await file.text();
    setRaw(text);
    setSourceName(file.name);
    setPreview(null);
    setOutcome(null);
    void analyse(text);
  };

  const doImport = async () => {
    if (!preview) return;
    setImporting(true);
    setError(null);
    try {
      const out = await api<BookingComEmailImportOutcome>(`/imports/${slug}/email/commit`, { method: 'POST', body: { raw } });
      setOutcome(out);
      if (out.ok) {
        if (out.importStatus === 'imported') {
          toast.success(out.kind === 'cancellation' ? 'Cancellation applied' : 'Booking imported from email', out.message ?? '');
        } else {
          toast.info('Nothing new to import', out.message ?? '');
        }
        onDone();
      } else {
        toast.error('Email not imported', out.message ?? '');
      }
      reload();
      try {
        const p = await api<BookingComEmailPreview>(`/imports/${slug}/email/preview`, { method: 'POST', body: { raw } });
        setPreview(p);
      } catch {
        /* keep the previous preview */
      }
    } catch (err) {
      setError(errorMessage(err));
      toast.error('Email not imported', errorMessage(err));
    } finally {
      setImporting(false);
    }
  };

  return (
    <SectionCard
      title={`Or track an email from ${label}`}
      subtitle={`Paste a ${label} confirmation or cancellation email (or load a .eml file). Confirmations create the reservation, cancellations release the room. The same email is never applied twice. The channel is detected from the email itself — Booking.com, Expedia, Airbnb, Agoda, Accor and eZee emails are all recognised.`}
      action={
        <label className={cn('btn btn-outline btn-sm cursor-pointer', (!canWrite || analysing || importing) && 'pointer-events-none opacity-50')}>
          <Upload size={14} aria-hidden /> Load .eml file
          <input
            type="file"
            accept=".eml,.txt,message/rfc822,text/plain"
            className="sr-only"
            disabled={!canWrite || analysing || importing}
            onChange={(e) => void onFile(e.target.files?.[0] ?? null)}
          />
        </label>
      }
    >
      <div className="space-y-3">
        <Textarea
          rows={6}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setPreview(null);
            setOutcome(null);
          }}
          placeholder={`Paste the full ${label} email here (headers and body), for example:\nFrom: ${info?.sampleSender ?? OTA_FALLBACK[channel].sampleSender}\nSubject: ${info?.sampleSubject ?? OTA_FALLBACK[channel].sampleSubject}\n\n${info?.numberLabel ?? OTA_FALLBACK[channel].numberLabel}: ${info?.sampleBookingNumber ?? OTA_FALLBACK[channel].sampleBookingNumber}\nGuest name: Claire Martin\nCheck-in: 12 January 2027\nCheck-out: 15 January 2027\nRoom type: Bungalow-Garden View\nTotal price: MAD 4,380.00`}
          disabled={!canWrite || analysing || importing}
          aria-label={`${label} email source`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="primary" icon={Mail} loading={analysing} disabled={!canWrite || !raw.trim() || importing} onClick={() => void analyse()}>
            Analyse email
          </Button>
          {preview ? (
            <Button
              size="sm"
              variant={preview.ready ? 'primary' : 'secondary'}
              icon={CheckCircle2}
              loading={importing}
              disabled={!canWrite || !preview.ready || importing}
              onClick={() => void doImport()}
            >
              {preview.kind === 'cancellation' ? 'Apply cancellation' : preview.duplicate ? 'Already imported' : 'Import this booking'}
            </Button>
          ) : null}
          {sourceName ? (
            <span className="text-[12px] text-ink-500">
              Loaded <strong className="font-semibold text-ink-800">{sourceName}</strong>
            </span>
          ) : null}
        </div>

        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-danger-700">{error}</div> : null}

        {preview ? (
          <div className="rounded-xl border border-ink-200/80 bg-canvas/40 p-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={preview.kind === 'cancellation' ? 'danger' : preview.kind === 'unknown' ? 'neutral' : 'success'}>{EMAIL_KIND_LABEL[preview.kind] ?? preview.kind}</Badge>
              {preview.parsed.bookingNumber ? <span className="font-mono text-[12px] font-semibold text-ink-900">#{preview.parsed.bookingNumber}</span> : null}
              {preview.alreadyProcessed ? <Badge tone="neutral">Already handled</Badge> : null}
              {preview.duplicate && preview.existing ? <Badge tone="warn">Existing {preview.existing.reference} · {preview.existing.status}</Badge> : null}
              {preview.ready ? <Badge tone="success">Ready to import</Badge> : null}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12px] sm:grid-cols-3">
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Guest</dt>
                <dd className="font-semibold text-ink-800">{preview.parsed.guestName || '—'}</dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Stay</dt>
                <dd className="text-ink-800">
                  {preview.parsed.checkIn ? `${formatDate(preview.parsed.checkIn)} → ${preview.parsed.checkOut ? formatDate(preview.parsed.checkOut) : '?'}` : 'Not in this email'}
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Room type → mapped</dt>
                <dd className="text-ink-800">
                  {preview.parsed.roomType || '—'}
                  {preview.mappedUnitTypeName ? <span className="block text-[11px] font-semibold text-primary-700">→ {localized(preview.mappedUnitTypeName)}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Rate plan</dt>
                <dd className="text-ink-800">
                  {preview.parsed.ratePlan || '—'}
                  {preview.mappedRatePlanName ? <span className="block text-[11px] text-ink-500">→ {localized(preview.mappedRatePlanName)}</span> : null}
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Guests &amp; rooms</dt>
                <dd className="text-ink-800">
                  {preview.parsed.adults ?? 2} adult(s){preview.parsed.children ? ` · ${preview.parsed.children} child(ren)` : ''} · {preview.parsed.rooms ?? 1} room(s)
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-semibold text-ink-400">Total in email</dt>
                <dd className="font-semibold text-ink-800">
                  {preview.parsed.totalMinor !== null ? formatMoney(preview.parsed.totalMinor, preview.parsed.currency || 'MAD') : 'Platform price'}
                </dd>
              </div>
            </dl>
            {preview.parsed.subject ? <p className="mt-2 truncate text-[11px] text-ink-500">Subject: {preview.parsed.subject}</p> : null}
            {preview.issues.length > 0 ? (
              <div className="mt-2 space-y-0.5 text-[11.5px] font-semibold text-danger-700">
                {preview.issues.map((x) => (
                  <div key={x}>✕ {x}</div>
                ))}
              </div>
            ) : null}
            {preview.warnings.length > 0 ? (
              <div className="mt-2 space-y-0.5 text-[11.5px] text-warn-700">
                {preview.warnings.map((x) => (
                  <div key={x}>! {x}</div>
                ))}
              </div>
            ) : null}
            {preview.message ? <p className="mt-2 text-[12px] text-ink-600">{preview.message}</p> : null}
          </div>
        ) : null}

        {outcome ? (
          <div className={cn('rounded-xl border px-3.5 py-3 text-[12.5px]', outcome.ok ? 'border-success-500/25 bg-success-100/60 text-success-700' : 'border-danger-600/25 bg-danger-100 text-danger-700')}>
            <div className="font-bold">
              {outcome.ok ? (outcome.status === 'duplicate' ? 'Nothing new to import' : outcome.kind === 'cancellation' ? 'Cancellation applied' : 'Booking imported') : 'Not imported'}
            </div>
            <div className="mt-0.5">{outcome.message}</div>
            {outcome.reservationId ? (
              <Link to={`/reservations/${outcome.reservationId}`} className="mt-1 inline-block font-mono text-[12px] font-semibold underline">
                {outcome.reference ?? 'Open reservation'}
              </Link>
            ) : null}
          </div>
        ) : null}

        <div>
          <div className="mb-1.5 text-[11px] font-bold tracking-wide text-ink-500 uppercase">Recent email imports</div>
          {log.data && log.data.data.length > 0 ? (
            <div className="scroll-thin max-h-[220px] overflow-auto rounded-xl border border-ink-200/70">
              <table className="w-full min-w-[760px] border-collapse">
                <thead>
                  <tr>
                    <th className="th">When</th>
                    <th className="th">Type</th>
                    <th className="th">Booking nº</th>
                    <th className="th">Result</th>
                    <th className="th">Reference</th>
                    <th className="th">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {log.data.data.map((r) => (
                    <tr key={r.id}>
                      <td className="td text-[11.5px] whitespace-nowrap text-ink-500">{relativeTime(r.createdAt)}</td>
                      <td className="td">
                        <Badge tone={r.kind === 'cancellation' ? 'danger' : r.kind === 'unknown' ? 'neutral' : 'success'}>{EMAIL_KIND_LABEL[r.kind] ?? r.kind}</Badge>
                      </td>
                      <td className="td font-mono text-[12px] font-semibold text-ink-800">{r.bookingNumber ?? '—'}</td>
                      <td className="td">
                        <Badge tone={r.status === 'processed' ? 'success' : r.status === 'duplicate' ? 'warn' : r.status === 'failed' ? 'danger' : 'neutral'}>{r.status}</Badge>
                        {r.message ? <div className="mt-0.5 max-w-[340px] text-[11px] text-ink-500">{r.message}</div> : null}
                      </td>
                      <td className="td text-[12px]">
                        {r.reservationId ? (
                          <Link className="font-mono font-semibold text-primary-700 hover:underline" to={`/reservations/${r.reservationId}`}>
                            {r.reference ?? 'open'}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="td text-[11px] text-ink-500">
                        {r.source}
                        {r.createdByName ? ` · ${r.createdByName}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[12px] text-ink-500">No {label} email has been handled yet.</p>
          )}
        </div>

        <InfoNote tone="neutral" icon={Mail}>
          <strong>Unattended tracking.</strong> Drop <code>.eml</code> / <code>.txt</code> OTA emails into <code>data/inbox</code>, configure an IMAP mailbox (<code>IMAP_URL</code>, polled by the worker — it watches Booking.com, Expedia, Airbnb, Agoda, Accor and eZee senders) or let an email automation such as n8n POST them to <code>/api/v1/automation/inbox/ota</code> with the bearer token. Confirmations create the booking, cancellations cancel it and release the room; every message is deduplicated by Message-ID and booking number.
        </InfoNote>
      </div>
    </SectionCard>
  );
}


/* ───────────────────────── Optional Partner API modal ───────────────────────── */

function PartnerApiModal({ channel, onClose, onSaved }: { channel: ChannelRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const ota = channel.ota ?? null;
  const [partnerId, setPartnerId] = useState(ota?.api.partnerId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ota) return null;
  const apiInfo = ota.api;
  const save = async (enabled: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await api(`/channels/${channel.code}/api-partner`, { method: 'PUT', body: { enabled, partnerId: partnerId.trim() || null } });
      toast.success(
        enabled ? `${ota.label} Partner API enabled` : `${ota.label} Partner API disabled`,
        enabled ? 'Use “Check partner API” on the channel card to verify the credentials.' : 'Manual import and email capture remain available.',
      );
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={`${ota.label} — Partner API (optional)`}
      description="Only approved partners can use the OTA API. Leave this off to keep using manual CSV import and email capture."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Close</Button>
          {apiInfo.enabled ? (
            <Button variant="danger" loading={saving} onClick={() => void save(false)}>Disable Partner API</Button>
          ) : (
            <Button variant="primary" icon={KeyRound} loading={saving} disabled={!apiInfo.credentialsConfigured} onClick={() => void save(true)}>
              Enable Partner API
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-3 text-[12.5px] leading-relaxed text-ink-700">
        <InfoNote tone="warn" icon={ShieldAlert}>
          <strong>{apiInfo.network} is partner-only.</strong> {apiInfo.requirements}
        </InfoNote>

        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-xl border border-ink-200/70 bg-canvas/40 p-3.5 sm:grid-cols-2">
          <div><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Network &amp; protocol</dt><dd className="font-semibold text-ink-800">{apiInfo.network} · {apiInfo.protocol}</dd></div>
          <div><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Authentication</dt><dd className="text-ink-800">{apiInfo.auth}</dd></div>
          <div><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Token endpoint</dt><dd className="break-all font-mono text-[11px] text-ink-700">{apiInfo.tokenUrl ?? 'supplied by the partner (*_API_TOKEN_URL)'}</dd></div>
          <div><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Base URL</dt><dd className="break-all font-mono text-[11px] text-ink-700">{apiInfo.baseUrl ?? 'supplied by the partner (*_API_BASE_URL)'}</dd></div>
          <div className="sm:col-span-2"><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Published rate limits</dt><dd className="text-ink-700">{apiInfo.rateLimits}</dd></div>
          <div className="sm:col-span-2"><dt className="text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">Notes</dt><dd className="text-ink-700">{apiInfo.notes}</dd></div>
          <div className="sm:col-span-2">
            <a href={apiInfo.docsUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-primary-700 hover:underline">
              <Link2 size={13} aria-hidden /> Official documentation
            </a>
            <span className="ms-2 break-all text-[11px] text-ink-400">{apiInfo.docsUrl}</span>
          </div>
        </dl>

        <div className={cn('rounded-xl border p-3.5', apiInfo.credentialsConfigured ? 'border-success-500/25 bg-success-100/40' : 'border-warn-500/30 bg-warn-100/50')}>
          <div className="text-[11px] font-bold tracking-wide text-ink-600 uppercase">Server credentials checklist</div>
          <ul className="mt-2 space-y-1.5">
            {apiInfo.requiredEnv.map((name) => {
              const missing = apiInfo.missingEnv.includes(name);
              return (
                <li key={name} className="flex items-center gap-2 text-[12px]">
                  <span className={cn('inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', missing ? 'bg-danger-100 text-danger-700' : 'bg-success-100 text-success-700')}>{missing ? '✕' : '✓'}</span>
                  <code className="font-mono text-[11.5px] text-ink-800">{name}</code>
                  <span className="text-[11px] text-ink-500">{missing ? 'not set in the server environment' : 'configured'}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11.5px] text-ink-600">
            {apiInfo.credentialsConfigured
              ? 'Credentials are present in the server environment (they are never stored in the database or shown here).'
              : 'Add the missing variables to the API server .env and restart the API before enabling Partner API. Manual import / email capture works without them.'}
          </p>
        </div>

        <Field label="Partner ID (optional)" hint="Your provider / partner identifier, kept for reference and written to the audit log.">
          <Input value={partnerId} onChange={(e) => setPartnerId(e.target.value)} maxLength={120} disabled={saving || apiInfo.enabled} placeholder="e.g. provider 1507 · property 17930643" />
        </Field>

        {apiInfo.enabled ? (
          <InfoNote tone="success" icon={CheckCircle2}>
            <strong>Partner API is enabled for {ota.label}.</strong>
            {apiInfo.partnerId ? <> Partner ID <code>{apiInfo.partnerId}</code>.</> : null}
            {apiInfo.enabledAt ? <> Enabled {formatDateTime(apiInfo.enabledAt, timezoneLabel())}.</> : null}
            {apiInfo.lastCheck ? (
              <> Last check {relativeTime(apiInfo.lastCheck.at)} — {apiInfo.lastCheck.ok ? 'credentials accepted' : `failed: ${apiInfo.lastCheck.message}`}.</>
            ) : (
              <> Run “Check partner API” on the channel card to verify the credentials.</>
            )}
          </InfoNote>
        ) : null}

        {error ? <div role="alert" className="rounded-lg border border-danger-600/25 bg-danger-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-danger-700">{error}</div> : null}
      </div>
    </Modal>
  );
}

function timezoneLabel(): string {
  return 'Africa/Casablanca';
}

void ConfirmDialog;
