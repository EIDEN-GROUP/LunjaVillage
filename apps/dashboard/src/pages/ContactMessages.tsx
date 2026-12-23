import { useState } from 'react';
import { CheckCheck, Inbox, Mail, MessageSquare, Phone, RotateCcw } from 'lucide-react';
import type { ContactMessageRow } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList, errorMessage } from '../lib/api';
import { cn } from '../lib/cn';
import { formatDate, formatDateTime, relativeTime } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { Drawer, useToast } from '../components/overlays';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  PageHeader,
  Pagination,
  SectionCard,
  Select,
  Tabs,
} from '../components/ui';

const PAGE_SIZE = 15;
const TOPIC_LABELS: Record<string, string> = {
  general: 'General',
  wedding: 'Wedding',
  yoga: 'Yoga retreat',
  events: 'Meeting / event',
  nomads: 'Digital nomads',
  group: 'Group',
  press: 'Press',
};
const STATUS_TABS = ['', 'new', 'in_progress', 'resolved', 'spam'] as const;
const STATUS_META: Record<ContactMessageRow['status'], { label: string; tone: 'primary' | 'warn' | 'success' | 'neutral' }> = {
  new: { label: 'New', tone: 'primary' },
  in_progress: { label: 'In progress', tone: 'warn' },
  resolved: { label: 'Resolved', tone: 'success' },
  spam: { label: 'Spam', tone: 'neutral' },
};

export default function ContactMessagesPage() {
  const user = useSessionUser();
  const { can } = useAuth();
  const tz = user.property.timezone;
  const canUpdate = can('reservations:write');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<ContactMessageRow | null>(null);

  const { data: payload, error, loading, initialLoading, reload } = useAsync(
    () => apiList<ContactMessageRow[]>('/contact-messages', { query: { status: status || undefined, page, pageSize: PAGE_SIZE } }),
    [status, page],
  );
  const rows = payload?.data ?? [];
  const total = payload?.meta?.total ?? 0;

  return (
    <div>
      <PageHeader
        title="Website enquiries"
        subtitle="Messages sent from the website contact form — weddings, retreats, events, groups and general questions."
      />

      <Tabs
        className="mb-4"
        value={status}
        onChange={(v) => { setStatus(v); setPage(1); }}
        tabs={STATUS_TABS.map((s) => ({ id: s, label: s === '' ? 'All messages' : STATUS_META[s as ContactMessageRow['status']].label }))}
      />

      {initialLoading ? (
        <Card><LoadingBlock label="Loading enquiries…" /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} onRetry={reload} /></Card>
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={Inbox} title="No enquiries here" description={status ? 'No messages with this status — try another filter.' : 'New messages from the website contact form will appear here.'} /></Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Received</th>
                  <th className="th">From</th>
                  <th className="th">Topic</th>
                  <th className="th">Message</th>
                  <th className="th">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id} className="cursor-pointer transition-colors hover:bg-primary-50/40" onClick={() => setSelected(m)}>
                    <td className="td text-xs whitespace-nowrap text-ink-600">
                      {formatDate(m.createdAt.slice(0, 10), { weekday: false })}
                      <div className="text-[11px] text-ink-400">{relativeTime(m.createdAt)}</div>
                    </td>
                    <td className="td">
                      <div className="font-bold text-ink-900">{m.name}</div>
                      <div className="flex items-center gap-1 text-[11px] text-ink-500"><Mail size={11} aria-hidden />{m.email}</div>
                    </td>
                    <td className="td"><Badge tone={m.topic === 'wedding' ? 'clay' : m.topic === 'group' ? 'info' : 'neutral'}>{TOPIC_LABELS[m.topic] ?? m.topic}</Badge></td>
                    <td className="td max-w-[360px]"><p className="line-clamp-2 text-[12.5px] text-ink-700">{m.message}</p></td>
                    <td className="td"><Badge tone={STATUS_META[m.status].tone}>{STATUS_META[m.status].label}</Badge></td>
                    <td className="td text-right"><Button size="sm" icon={MessageSquare} onClick={(e) => { e.stopPropagation(); setSelected(m); }}>Open</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </Card>
      )}

      {selected ? (
        <MessageDrawer
          message={selected}
          tz={tz}
          canUpdate={canUpdate}
          onClose={() => setSelected(null)}
          onUpdated={(updated) => {
            setSelected(updated);
            reload();
          }}
        />
      ) : null}
    </div>
  );
}

function MessageDrawer({
  message,
  tz,
  canUpdate,
  onClose,
  onUpdated,
}: {
  message: ContactMessageRow;
  tz: string;
  canUpdate: boolean;
  onClose: () => void;
  onUpdated: (m: ContactMessageRow) => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<ContactMessageRow['status']>(message.status);
  const [saving, setSaving] = useState(false);

  const save = async (next?: ContactMessageRow['status']) => {
    const target = next ?? status;
    setSaving(true);
    try {
      const updated = await api<ContactMessageRow>(`/contact-messages/${message.id}`, { method: 'PATCH', body: { status: target } });
      setStatus(updated.status);
      toast.success('Enquiry updated', `Marked as ${STATUS_META[updated.status].label.toLowerCase()}`);
      onUpdated(updated);
    } catch (err) {
      toast.error('Could not update the enquiry', errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open
      onClose={() => !saving && onClose()}
      title={`Enquiry from ${message.name}`}
      description={`${TOPIC_LABELS[message.topic] ?? message.topic} · received ${formatDateTime(message.createdAt, tz)} · ${message.locale.toUpperCase()}`}
      size="lg"
      busy={saving}
      footer={
        canUpdate ? (
          <>
            <Button variant="secondary" onClick={onClose} disabled={saving}>Close</Button>
            <Button variant="primary" icon={CheckCheck} onClick={() => void save()} loading={saving}>Save status</Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>Close</Button>
        )
      }
    >
      <div className="space-y-4">
        <SectionCard title="Contact details">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[13px] text-ink-700">
            <a className="inline-flex items-center gap-1.5 font-semibold text-primary-700 hover:underline" href={`mailto:${message.email}`}><Mail size={14} aria-hidden />{message.email}</a>
            {message.phone ? <a className="inline-flex items-center gap-1.5 hover:underline" href={`tel:${message.phone}`}><Phone size={14} aria-hidden />{message.phone}</a> : null}
            {message.preferredDates ? <span className="text-ink-500">Preferred dates: <strong className="text-ink-800">{message.preferredDates}</strong></span> : null}
          </div>
        </SectionCard>

        <SectionCard title="Message">
          <p className="text-[14px] leading-relaxed whitespace-pre-line text-ink-800">{message.message}</p>
        </SectionCard>

        <SectionCard title="Follow-up status" subtitle="Workflow state for the team — handled enquiries get a timestamp">
          {canUpdate ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Status" className="w-[200px]">
                <Select value={status} onChange={(e) => setStatus(e.target.value as ContactMessageRow['status'])}>
                  <option value="new">New</option>
                  <option value="in_progress">In progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="spam">Spam</option>
                </Select>
              </Field>
              <Button variant="primary" icon={CheckCheck} loading={saving} onClick={() => void save()}>Update</Button>
              {message.status !== 'new' ? <Button icon={RotateCcw} disabled={saving} onClick={() => void save('new')}>Reopen</Button> : null}
            </div>
          ) : (
            <p className="text-[13px] text-ink-500">Your role can read enquiries but not change their status (requires reservation write access).</p>
          )}
          {message.handledAt ? <p className="mt-2 text-[11px] text-ink-400">Last handled {formatDateTime(message.handledAt, tz)}</p> : null}
        </SectionCard>
      </div>
    </Drawer>
  );
}
