import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crown, Mail, Phone, Search, Star, Users } from 'lucide-react';
import type { GuestSummary } from '@lunja/contracts';
import { apiList } from '../lib/api';
import { cn } from '../lib/cn';
import { displayContact, formatDate, formatMoney, initials, relativeTime } from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import {
  Avatar,
  Badge,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Pagination,
  Select,
  TableSkeleton,
} from '../components/ui';

const PAGE_SIZE = 25;

export default function GuestsPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 250);
  const [vip, setVip] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [page, setPage] = useState(1);

  const { data: payload, error, loading, initialLoading } = useAsync(async () => {
    const res = await apiList<GuestSummary[]>('/guests', {
      query: { search: q || undefined, vip: vip ? 'true' : undefined, marketingConsent: marketing ? 'true' : undefined, page, pageSize: PAGE_SIZE },
    });
    return res;
  }, [q, vip, marketing, page]);

  const guests = payload?.data ?? [];
  const total = payload?.meta?.total ?? 0;

  return (
    <div>
      <PageHeader
        title="Guests"
        subtitle="Fiches clients et historique des séjours. Les coordonnées sont masquées selon votre rôle."
      />

      <Card className="mb-4 flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-400" aria-hidden />
          <Input
            className="pl-9"
            placeholder="Nom, e-mail ou téléphone…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            aria-label="Rechercher un client"
          />
        </div>
        <Checkbox checked={vip} onChange={(v) => { setVip(v); setPage(1); }} label="VIP uniquement" />
        <Checkbox checked={marketing} onChange={(v) => { setMarketing(v); setPage(1); }} label="Marketing consent" />
      </Card>

      {initialLoading ? (
        <Card><TableSkeleton rows={8} cols={6} /></Card>
      ) : error && !payload ? (
        <Card><ErrorState error={error} /></Card>
      ) : guests.length === 0 ? (
        <Card>
          <EmptyState
            icon={Users}
            title="Aucun client trouvé"
            description={q ? `Nothing matches “${q}”. Try a shorter search or clear the filters.` : 'Les clients apparaissent ici après leur première réservation, en ligne ou à la réception.'}
          />
        </Card>
      ) : (
        <Card className={cn('overflow-hidden', loading && 'opacity-70')}>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse">
              <thead>
                <tr>
                  <th className="th">Guest</th>
                  <th className="th">Contact</th>
                  <th className="th">Pays</th>
                  <th className="th text-right">Séjours</th>
                  <th className="th text-right">Lifetime value</th>
                  <th className="th">Dernier séjour</th>
                  <th className="th">Repères</th>
                </tr>
              </thead>
              <tbody>
                {guests.map((g) => (
                  <tr
                    key={g.id}
                    className="cursor-pointer transition-colors hover:bg-primary-50/40"
                    onClick={() => navigate(`/guests/${g.id}`)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/guests/${g.id}`)}
                  >
                    <td className="td">
                      <div className="flex items-center gap-2.5">
                        <Avatar name={`${g.firstName} ${g.lastName}`} size="sm" />
                        <div>
                          <div className="font-bold text-ink-900">{g.firstName} {g.lastName}</div>
                          <div className="text-[13px] text-ink-500">Guest since {formatDate(g.createdAt.slice(0, 10), { year: true, weekday: false })}</div>
                        </div>
                      </div>
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-1.5 text-[14px] text-ink-700">
                        <Mail size={12} className="text-ink-400" aria-hidden />
                        {displayContact(g.email, g.emailMasked) || '—'}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[14px] text-ink-600">
                        <Phone size={12} className="text-ink-400" aria-hidden />
                        {displayContact(g.phone, g.phoneMasked) || '—'}
                      </div>
                    </td>
                    <td className="td">
                      <span className="font-semibold">{g.country ?? '—'}</span>
                      <div className="text-[13px] text-ink-500 uppercase">{g.preferredLanguage}</div>
                    </td>
                    <td className="td text-right font-bold tabular-nums">{g.stays ?? 0}</td>
                    <td className="td text-right font-semibold tabular-nums">{formatMoney(g.totalSpentMinor ?? 0)}</td>
                    <td className="td text-xs text-ink-600">{g.lastStayCheckIn ? formatDate(g.lastStayCheckIn, { weekday: false }) : '—'}</td>
                    <td className="td">
                      <div className="flex flex-wrap gap-1">
                        {g.vip ? <Badge tone="clay" icon={Crown}>VIP</Badge> : null}
                        {g.marketingConsent ? <Badge tone="info" icon={Star}>Newsletter</Badge> : null}
                        {!g.vip && !g.marketingConsent ? <span className="text-xs text-ink-400">—</span> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
        </Card>
      )}
      <p className="mt-3 text-[13px] text-ink-400">
        Showing {guests.length} of {total} guest profiles · {relativeTime(new Date().toISOString())} refresh
      </p>
    </div>
  );
}

// keep initials referenced (avatar uses name directly)
void initials;
