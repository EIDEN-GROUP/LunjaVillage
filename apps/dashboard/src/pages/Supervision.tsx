import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { addDays, formatMoney, formatTime, relativeTime, todayInTz } from '../lib/format';
import { useAsync, useDebounced } from '../lib/hooks';
import { ROLE_LABELS } from '../lib/labels-fr';
import {
  CHANNELS,
  KINDS,
  dayTitle,
  deviceName,
  mondayOf,
  standalone,
  tone,
  verb,
  weekTitle,
  type Kind,
  type SupEvent,
  type SupOverview,
  type SupPerson,
} from '../lib/supervision';
import { BookingLogo, ExpediaLogo } from '../components/ChannelLogos';
import { ChevronLeft, ChevronRight, Download, Globe, LogOut, Monitor, Search, ShieldAlert, Smartphone, Workflow } from '../components/icons';
import { ConfirmDialog, useToast } from '../components/overlays';
import { Avatar, Button, ErrorState, Input, Select, Skeleton, Tabs } from '../components/ui';
import { WeeklyReport, buildReportPdf } from '../components/WeeklyReport';
import NotFoundPage from './NotFound';

type View = 'apercu' | 'journal' | 'equipe' | 'securite';
const VIEWS: View[] = ['apercu', 'journal', 'equipe', 'securite'];

const roleName = (r: string | null) => (r ? (ROLE_LABELS as Record<string, string>)[r] ?? r : '');

export default function SupervisionPage() {
  const user = useSessionUser();
  if (!user.supervisor) return <NotFoundPage />;
  return (
    <EidenFrame>
      <Supervision />
    </EidenFrame>
  );
}

/* The Eiden Group workspace has its own frame: no hotel menu, its own name at the top. */
function EidenFrame({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    const prev = document.title;
    document.title = 'Eiden Group · Supervision';
    return () => {
      document.title = prev;
    };
  }, []);
  if (!user) return null;
  return (
    <div className="min-h-screen bg-canvas">
      <header className="sticky top-0 z-30 border-b border-ink-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-[72px] max-w-[1400px] items-center gap-3 px-4 sm:px-8">
          <Link to="/eiden" className="flex items-baseline gap-3">
            <span className="font-display text-[2rem] leading-none tracking-wide text-ink-900 uppercase">Eiden Group</span>
            <span className="hidden text-[15px] text-ink-500 sm:inline">Supervision</span>
          </Link>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="hidden h-11 items-center rounded-full bg-canvas px-4 text-[15px] font-medium text-ink-900 hover:bg-ink-100 md:inline-flex">
              Ouvrir le système de l’hôtel
            </Link>
            <span className="hidden items-center gap-2.5 pl-2 lg:flex">
              <Avatar name={user.fullName} src={user.avatarUrl} size="sm" />
              <span className="text-[15px] text-ink-900">{user.fullName}</span>
            </span>
            <button
              type="button"
              onClick={() => void logout().then(() => navigate('/login'))}
              aria-label="Se déconnecter"
              title="Se déconnecter"
              className="grid h-11 w-11 place-items-center rounded-full hover:bg-canvas"
            >
              <LogOut size={20} aria-hidden />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      <footer className="mx-auto max-w-[1400px] px-4 pb-8 text-[14px] text-ink-500 sm:px-8">
        Espace réservé à Eiden Group. L’équipe de l’hôtel ne le voit pas. <Link to="/" className="underline underline-offset-4 md:hidden">Système de l’hôtel</Link>
      </footer>
    </div>
  );
}

function Supervision() {
  const user = useSessionUser();
  const tz = user.property.timezone;
  const today = todayInTz(tz);
  const [params, setParams] = useSearchParams();
  const weekStart = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(params.get('semaine') ?? '') ? (params.get('semaine') as string) : today);
  const from = weekStart;
  const to = addDays(weekStart, 6);
  const view = (VIEWS.includes(params.get('vue') as View) ? params.get('vue') : 'apercu') as View;
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v));
    setParams(next, { replace: true });
  };
  const isThisWeek = weekStart === mondayOf(today);

  const overview = useAsync(() => api<SupOverview>('/supervision/overview', { query: { from, to } }), [from, to]);
  const ov = overview.data;
  const dangers = ov?.alerts.filter((a) => a.level === 'danger').length ?? 0;

  const [reporting, setReporting] = useState<null | { ov: SupOverview; events: SupEvent[] }>(null);
  const toast = useToast();
  const makeReport = async () => {
    try {
      const [o, j] = await Promise.all([
        ov ? Promise.resolve(ov) : api<SupOverview>('/supervision/overview', { query: { from, to } }),
        apiList<SupEvent[]>('/supervision/journal', { query: { from, to, pageSize: 300 } }),
      ]);
      setReporting({ ov: o, events: j.data });
    } catch (err) {
      toast.error('Le rapport n’a pas pu être préparé', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div>
      {/* Header: the week being read, and the report */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[16px] text-ink-500">Établissement suivi</p>
          <h1 className="font-display text-[clamp(2.6rem,5vw,4rem)] leading-[0.95] text-ink-900 uppercase">{user.property.name}</h1>
          <div className="mt-3 flex max-w-full flex-nowrap items-center gap-2">
            <button type="button" onClick={() => set({ semaine: addDays(weekStart, -7) })} aria-label="Semaine précédente" className="grid h-11 w-11 place-items-center rounded-full bg-white hover:bg-ink-100">
              <ChevronLeft size={20} />
            </button>
            <span className="min-w-0 truncate rounded-full bg-white px-4 py-2.5 text-[16px] text-ink-900"><span className="hidden sm:inline">Semaine </span>{weekTitle(from, to)}</span>
            <button type="button" onClick={() => set({ semaine: addDays(weekStart, 7) })} disabled={isThisWeek} aria-label="Semaine suivante" className="grid h-11 w-11 place-items-center rounded-full bg-white hover:bg-ink-100 disabled:opacity-40">
              <ChevronRight size={20} />
            </button>
            {!isThisWeek ? (
              <button type="button" onClick={() => set({ semaine: null })} className="h-11 rounded-full px-4 text-[15px] font-medium text-ink-700 hover:bg-white">Cette semaine</button>
            ) : null}
          </div>
        </div>
        <Button variant="primary" icon={Download} loading={!!reporting} onClick={() => void makeReport()}>Rapport PDF de la semaine</Button>
      </div>

      <Tabs
        className="mb-5"
        value={view}
        onChange={(v) => set({ vue: v === 'apercu' ? null : v })}
        tabs={[
          { id: 'apercu', label: 'Vue d’ensemble' },
          { id: 'journal', label: 'Journal' },
          { id: 'equipe', label: 'Équipe', count: ov?.people.length },
          { id: 'securite', label: 'Sécurité', count: dangers || undefined },
        ]}
      />

      {overview.error ? (
        <ErrorState error={overview.error} onRetry={overview.reload} />
      ) : view === 'journal' ? (
        <Journal from={from} to={to} tz={tz} people={ov?.people ?? []} userId={params.get('personne')} onUser={(id) => set({ personne: id })} />
      ) : !ov ? (
        <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-48 rounded-[28px]" />)}</div>
      ) : view === 'apercu' ? (
        <Overview ov={ov} from={from} today={today} tz={tz} onTab={(v) => set({ vue: v })} />
      ) : view === 'equipe' ? (
        <Team ov={ov} tz={tz} onChanged={overview.reload} onJournal={(id) => set({ vue: 'journal', personne: id })} />
      ) : (
        <Security ov={ov} from={from} to={to} tz={tz} />
      )}

      {reporting ? (
        <ReportRunner
          data={reporting}
          from={from}
          to={to}
          tz={tz}
          propertyName={user.property.name}
          onDone={(err) => {
            setReporting(null);
            if (err) toast.error('Le PDF n’a pas pu être créé', err);
            else toast.success('Rapport téléchargé', `Semaine ${weekTitle(from, to)}`);
          }}
        />
      ) : null}
    </div>
  );
}

function ReportRunner({ data, from, to, tz, propertyName, onDone }: { data: { ov: SupOverview; events: SupEvent[] }; from: string; to: string; tz: string; propertyName: string; onDone: (err?: string) => void }) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!node) return;
    let cancelled = false;
    buildReportPdf(node, `Lunja-rapport-semaine-${from}.pdf`)
      .then(() => !cancelled && onDone())
      .catch((e: unknown) => !cancelled && onDone(e instanceof Error ? e.message : 'Erreur inconnue'));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node]);
  return (
    <div style={{ position: 'fixed', left: -20000, top: 0 }} aria-hidden>
      <div ref={setNode}>
        <WeeklyReport ov={data.ov} events={data.events} from={from} to={to} tz={tz} propertyName={propertyName} />
      </div>
    </div>
  );
}

/* ───────────────────────── Vue d’ensemble ───────────────────────── */

function ChannelMark({ code, size = 28 }: { code: string; size?: number }) {
  if (code === 'booking_com') return <BookingLogo size={size} />;
  if (code === 'expedia') return <ExpediaLogo size={size} />;
  return (
    <span className="inline-flex items-center justify-center rounded-full bg-white/70 text-[#2A1C6B]" style={{ width: size, height: size }}>
      <Globe size={Math.round(size * 0.62)} aria-hidden />
    </span>
  );
}

function Overview({ ov, from, today, tz, onTab }: { ov: SupOverview; from: string; today: string; tz: string; onTab: (v: View) => void }) {
  const money = (m: number) => formatMoney(m, ov.currency, { decimals: 'auto' });
  const rows = CHANNELS.map((c) => ({ ...c, ...(ov.channels.find((x) => x.code === c.code) ?? { bookings: 0, cancelled: 0, nights: 0, revenueMinor: 0 }) }));
  const total = rows.reduce((a, r) => a + r.bookings, 0);
  const revenue = rows.reduce((a, r) => a + r.revenueMinor, 0);
  const nights = rows.reduce((a, r) => a + r.nights, 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const per = new Map(ov.byDay.map((d) => [d.date, d]));
  const maxStaff = Math.max(4, ...ov.byDay.map((d) => d.staff));
  const t = ov.totals;

  return (
    <div className="space-y-5">
      {/* Sales by channel */}
      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[22px] font-semibold text-ink-900">Réservations prises cette semaine</h2>
            <p className="text-[15px] text-ink-500">Comptées le jour où le client a réservé, annulations à part.</p>
          </div>
          <p className="text-right">
            <span className="font-display text-[3.2rem] leading-none text-ink-900">{total}</span>
            <span className="ml-2 text-[16px] text-ink-600">{total > 1 ? 'réservations' : 'réservation'} · {nights} nuits · {money(revenue)}</span>
          </p>
        </div>

        {/* Share bar */}
        <div className="mt-5 flex h-4 overflow-hidden rounded-full bg-canvas" role="img" aria-label="Part de chaque canal">
          {total > 0
            ? rows.filter((r) => r.bookings > 0).map((r) => <span key={r.code} style={{ width: `${(r.bookings / total) * 100}%`, background: r.bg }} />)
            : null}
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {rows.map((r) => (
            <div key={r.code} className="rounded-[22px] p-5" style={{ background: r.bg, color: r.ink }}>
              <div className="flex items-center gap-2.5">
                <ChannelMark code={r.code} />
                <span className="text-[17px] font-semibold">{r.label}</span>
                <span className="ml-auto text-[15px] opacity-85">{total ? Math.round((r.bookings / total) * 100) : 0} %</span>
              </div>
              <p className="mt-4 font-display text-[4.2rem] leading-[0.85]">{r.bookings}</p>
              <p className="text-[16px] opacity-90">{r.bookings > 1 ? 'réservations' : 'réservation'}</p>
              <dl className="mt-4 grid grid-cols-2 gap-y-1 text-[15px]">
                <dt className="opacity-80">Nuits</dt>
                <dd className="text-right font-semibold tabular-nums">{r.nights}</dd>
                <dt className="opacity-80">Montant</dt>
                <dd className="text-right font-semibold tabular-nums">{money(r.revenueMinor)}</dd>
                <dt className="opacity-80">Annulées</dt>
                <dd className="text-right font-semibold tabular-nums">{r.cancelled}</dd>
              </dl>
            </div>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <Origins ov={ov} />

        {/* What needs a look */}
        <section className="rounded-[28px] bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[20px] font-semibold text-ink-900">À regarder</h2>
            <button type="button" onClick={() => onTab('securite')} className="h-10 rounded-full px-3 text-[15px] font-medium text-ink-700 hover:bg-canvas">Tout voir</button>
          </div>
          {ov.alerts.length === 0 ? (
            <p className="mt-4 rounded-[18px] bg-[#E2F0CC] px-4 py-4 text-[16px] text-[#1F3D0C]">Rien d’anormal cette semaine.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {ov.alerts.slice(0, 5).map((a, i) => <AlertRow key={i} a={a} tz={tz} />)}
            </ul>
          )}
        </section>
      </div>

      {/* The week, day by day */}
      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-[20px] font-semibold text-ink-900">La semaine, jour par jour</h2>
          <p className="text-[15px] text-ink-500">
            {[[t.staffActions, 'action de l’équipe', 'actions de l’équipe'], [t.checkIns, 'arrivée', 'arrivées'], [t.checkOuts, 'départ', 'départs'], [t.invoices, 'facture', 'factures'], [t.payments, 'paiement', 'paiements']].map(([n, one, many]) => `${n} ${Number(n) > 1 ? many : one}`).join(' · ')}
          </p>
        </div>
        <div className="mt-5 grid grid-cols-7 items-end gap-2 sm:gap-3">
          {days.map((d) => {
            const v = per.get(d);
            const h = v ? Math.max(6, Math.round((v.staff / maxStaff) * 100)) : 0;
            const future = d > today;
            return (
              <div key={d} className="flex flex-col items-center gap-2">
                <span className="text-[15px] font-semibold tabular-nums text-ink-900">{future ? '' : v?.staff ?? 0}</span>
                <div className="flex h-32 w-full items-end rounded-[14px] bg-canvas">
                  <span className={`w-full rounded-[14px] ${d === today ? 'bg-[#9CC46A]' : 'bg-[#C9BBF7]'}`} style={{ height: `${h}%` }} />
                </div>
                <span className={`text-[14px] capitalize ${d === today ? 'font-semibold text-ink-900' : 'text-ink-500'}`}>
                  {new Date(`${d}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', timeZone: 'UTC' })}
                </span>
                <span className="min-h-[1.25rem] text-[14px] text-ink-600">
                  {v?.bookings ? `${v.bookings} résa` : ''}
                  {v?.failed ? <span className="ml-1 text-[#B42318]">· {v.failed} échec{v.failed > 1 ? 's' : ''}</span> : null}
                </span>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[14px] text-ink-500">Hauteur des barres : actions faites par l’équipe (réservations, arrivées, factures, réglages…).</p>
      </section>

      {/* The team, in one glance */}
      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[20px] font-semibold text-ink-900">L’équipe cette semaine</h2>
          <button type="button" onClick={() => onTab('equipe')} className="h-10 rounded-full px-3 text-[15px] font-medium text-ink-700 hover:bg-canvas">Détails</button>
        </div>
        <ul className="mt-3 divide-y divide-ink-100">
          {ov.people.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
              <Avatar name={p.name} src={p.avatarUrl} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[16px] font-semibold text-ink-900">{p.name}</p>
                <p className="truncate text-[14px] text-ink-500">{roleName(p.role)}{p.status !== 'active' ? ' · compte désactivé' : ''}</p>
              </div>
              <span className="text-[15px] text-ink-700"><b className="font-semibold tabular-nums text-ink-900">{p.actions}</b> action{p.actions > 1 ? 's' : ''}</span>
              <span className="text-[15px] text-ink-700"><b className="font-semibold tabular-nums text-ink-900">{p.logins}</b> connexion{p.logins > 1 ? 's' : ''}</span>
              <span className="w-full text-[14px] text-ink-500 sm:w-60 sm:text-right">{p.lastLoginAt ? `dernière connexion ${relativeTime(p.lastLoginAt)}` : 'aucune connexion'}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Origins({ ov }: { ov: SupOverview }) {
  const money = (m: number) => formatMoney(m, ov.currency, { decimals: 'auto' });
  const rows = ov.origins;
  const max = Math.max(1, ...rows.map((r) => r.bookings));
  const untracked = rows.reduce((a, r) => a + r.untracked, 0);
  const label = (s: string) => (s === 'direct' ? 'Venu directement' : s);
  return (
    <section className="rounded-[28px] bg-white p-5 sm:p-6">
      <h2 className="text-[20px] font-semibold text-ink-900">D’où viennent les clients du site</h2>
      <p className="text-[15px] text-ink-500">Réservations du site web, selon le lien qui a amené le client (UTM).</p>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-[18px] bg-canvas px-4 py-4 text-[16px] text-ink-600">Aucune réservation sur le site cette semaine.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((r, i) => (
            <li key={i}>
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-[16px] font-semibold text-ink-900">{label(r.source)}</span>
                {r.medium !== 'none' ? <span className="text-[15px] text-ink-500">{r.medium}</span> : null}
                {r.campaign ? <span className="text-[15px] text-ink-500">· campagne « {r.campaign} »</span> : null}
                <span className="ml-auto text-[15px] tabular-nums text-ink-700">{r.bookings} · {money(r.revenueMinor)}</span>
              </div>
              <div className="mt-1.5 h-3 rounded-full bg-canvas">
                <span className="block h-3 rounded-full bg-[#C9BBF7]" style={{ width: `${(r.bookings / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {untracked > 0 ? (
        <p className="mt-4 text-[14px] text-ink-500">
          {untracked} réservation{untracked > 1 ? 's' : ''} faite{untracked > 1 ? 's' : ''} avant la mise en place du suivi : comptée{untracked > 1 ? 's' : ''} en « Venu directement ».
        </p>
      ) : null}
      <details className="mt-4 rounded-[18px] bg-canvas px-4 py-3 text-[15px] text-ink-700">
        <summary className="cursor-pointer font-medium text-ink-900">Comment taguer un lien</summary>
        <p className="mt-2">Ajoutez ces mots à la fin du lien que vous publiez (Instagram, Google, e-mail…) :</p>
        <p className="mt-2 rounded-xl bg-white px-3 py-2 break-all text-ink-900">lunjavillage.online/?utm_source=instagram&utm_medium=social&utm_campaign=reveillon</p>
        <p className="mt-2">Le site retient l’origine pendant 30 jours, même si le client revient plus tard pour réserver.</p>
      </details>
    </section>
  );
}

function AlertRow({ a, tz }: { a: SupOverview['alerts'][number]; tz: string }) {
  const color = a.level === 'danger' ? 'bg-[#F9D3CB] text-[#6E1A10]' : a.level === 'warn' ? 'bg-[#FCF1D2] text-[#5A4100]' : 'bg-canvas text-ink-800';
  return (
    <li className={`flex items-start gap-3 rounded-[18px] px-4 py-3 ${color}`}>
      <ShieldAlert size={20} aria-hidden className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold">{a.text}</p>
        <p className="truncate text-[14px] opacity-85">
          {[a.email, a.ip ? `IP ${a.ip}` : null, new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(a.at))].filter(Boolean).join(' · ')}
        </p>
      </div>
    </li>
  );
}

/* ───────────────────────── Journal ───────────────────────── */

function Journal({ from, to, tz, people, userId, onUser, fixedKind }: { from: string; to: string; tz: string; people: SupPerson[]; userId: string | null; onUser: (id: string | null) => void; fixedKind?: Kind }) {
  const [kind, setKind] = useState<Kind>(fixedKind ?? 'all');
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 300);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<SupEvent[]>([]);
  useEffect(() => setPage(1), [from, to, kind, q, userId]);
  const res = useAsync(
    () => apiList<SupEvent[]>('/supervision/journal', { query: { from, to, kind, search: q || undefined, userId: userId ?? undefined, page, pageSize: 60 } }),
    [from, to, kind, q, userId, page],
  );
  useEffect(() => {
    if (!res.data) return;
    setItems((prev) => (page === 1 ? res.data!.data : [...prev, ...res.data!.data]));
  }, [res.data, page]);
  const total = res.data?.meta.total ?? 0;

  const groups = useMemo(() => {
    const m = new Map<string, SupEvent[]>();
    for (const e of items) {
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(e.at));
      m.set(d, [...(m.get(d) ?? []), e]);
    }
    return [...m.entries()];
  }, [items, tz]);

  return (
    <section className="rounded-[28px] bg-white p-5 sm:p-6">
      {!fixedKind ? (
        <div className="flex flex-wrap items-center gap-2">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              aria-pressed={kind === k.id}
              className={`h-11 rounded-full px-4 text-[15px] font-medium ${kind === k.id ? 'bg-ink-900 text-white' : 'bg-canvas text-ink-800 hover:bg-ink-100'}`}
            >
              {k.label}
            </button>
          ))}
          <div className="ml-auto flex w-full flex-wrap gap-2 md:w-auto">
            <Select value={userId ?? ''} onChange={(e) => onUser(e.target.value || null)} className="h-11 min-w-[12rem] flex-1 md:flex-none" aria-label="Personne">
              <option value="">Toute l’équipe</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <div className="relative flex-1 md:w-64 md:flex-none">
              <Search size={18} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-400" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, LJ-2027…" className="h-11 pl-10" aria-label="Chercher dans le journal" />
            </div>
          </div>
        </div>
      ) : null}

      {res.error ? (
        <div className="mt-4"><ErrorState error={res.error} onRetry={res.reload} /></div>
      ) : res.initialLoading && page === 1 ? (
        <div className="mt-5 space-y-2">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-[16px]" />)}</div>
      ) : items.length === 0 ? (
        <p className="mt-5 rounded-[18px] bg-canvas px-4 py-6 text-center text-[16px] text-ink-600">Rien à montrer pour ce choix.</p>
      ) : (
        <div className="mt-5 space-y-6">
          {groups.map(([d, evs]) => (
            <div key={d}>
              <h3 className="sticky top-0 z-[1] bg-white py-1 text-[15px] font-semibold text-ink-500 capitalize">{dayTitle(d)}</h3>
              <ol className="mt-1 divide-y divide-ink-100">
                {evs.map((e) => <EventRow key={e.id} e={e} tz={tz} />)}
              </ol>
            </div>
          ))}
          {items.length < total ? (
            <div className="text-center">
              <Button loading={res.loading} onClick={() => setPage((p) => p + 1)}>Voir plus ({total - items.length})</Button>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}

function EventRow({ e, tz }: { e: SupEvent; tz: string }) {
  const t = tone(e);
  const dot = t === 'danger' ? 'bg-[#B42318]' : t === 'warn' ? 'bg-[#E8B800]' : t === 'ok' ? 'bg-[#5E9E2E]' : 'bg-ink-300';
  const alone = standalone(e);
  const who = e.actorType === 'guest' ? 'Un client' : e.actor?.name ?? 'Système';
  return (
    <li className="flex items-start gap-3 py-3">
      <span className="w-12 shrink-0 pt-2 text-[14px] tabular-nums text-ink-500">{formatTime(e.at, tz)}</span>
      <span className="relative shrink-0">
        {e.actor && e.actorType === 'user' ? (
          <Avatar name={e.actor.name} src={e.actor.avatarUrl} size="sm" />
        ) : (
          <span className="grid h-9 w-9 place-items-center rounded-full bg-canvas text-ink-600">
            {e.actorType === 'guest' ? <Globe size={18} aria-hidden /> : <Workflow size={18} aria-hidden />}
          </span>
        )}
        <span className={`absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full ring-2 ring-white ${dot}`} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <p className="text-[15px] leading-snug text-ink-800">
          {alone ? null : <b className="font-semibold text-ink-900">{who} </b>}
          {verb(e)}
          {e.reservation ? (
            <>
              {' '}
              <Link to={`/reservations/${e.reservation.id}`} className="font-medium text-ink-900 underline decoration-ink-300 underline-offset-4 hover:decoration-ink-900">
                {e.reservation.guestName || e.reservation.reference}
              </Link>
              <span className="text-ink-500"> · {e.reservation.reference}</span>
            </>
          ) : null}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-2 text-[14px] text-ink-500">
          {e.actor?.role ? <span>{roleName(e.actor.role)}</span> : null}
          {e.action.startsWith('auth.') && e.userAgent ? <span>{deviceName(e.userAgent)}</span> : null}
          {e.action.startsWith('auth.') && e.ip ? <span>IP {e.ip}</span> : null}
          {e.newDevice ? <span className="rounded-full bg-[#FCF1D2] px-2 text-[#5A4100]">nouvel appareil</span> : null}
        </p>
      </div>
    </li>
  );
}

/* ───────────────────────── Équipe ───────────────────────── */

function Team({ ov, tz, onChanged, onJournal }: { ov: SupOverview; tz: string; onChanged: () => void; onJournal: (id: string) => void }) {
  const toast = useToast();
  const [target, setTarget] = useState<SupPerson | null>(null);
  const [busy, setBusy] = useState(false);
  const logout = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const r = await api<{ revoked: number }>(`/supervision/users/${target.id}/logout`, { method: 'POST' });
      toast.success(`Déconnexion faite pour ${target.name}`, `${r.revoked} appareil${r.revoked > 1 ? 's' : ''} fermé${r.revoked > 1 ? 's' : ''}.`);
      setTarget(null);
      onChanged();
    } catch (err) {
      toast.error('Impossible de déconnecter', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        {ov.people.map((p) => (
          <article key={p.id} className="rounded-[28px] bg-white p-5 sm:p-6">
            <header className="flex items-center gap-4">
              <Avatar name={p.name} src={p.avatarUrl} size="lg" />
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-[19px] font-semibold text-ink-900">{p.name}</h3>
                <p className="truncate text-[15px] text-ink-500">{[roleName(p.role), p.jobTitle, p.email].filter(Boolean).join(' · ')}</p>
              </div>
              <span className={`shrink-0 rounded-full px-3 py-1 text-[14px] font-medium ${p.lockedUntil ? 'bg-[#F9D3CB] text-[#6E1A10]' : p.status === 'active' ? 'bg-[#E2F0CC] text-[#1F3D0C]' : 'bg-ink-100 text-ink-600'}`}>
                {p.lockedUntil ? 'Bloqué' : p.status === 'active' ? 'Actif' : 'Désactivé'}
              </span>
            </header>

            <dl className="mt-5 grid grid-cols-3 gap-2">
              {[
                ['Actions', p.actions],
                ['Connexions', p.logins],
                ['Mots de passe faux', p.failedLogins],
              ].map(([k, v]) => (
                <div key={k as string} className={`rounded-[18px] px-3 py-3 ${k === 'Mots de passe faux' && Number(v) >= 3 ? 'bg-[#F9D3CB] text-[#6E1A10]' : 'bg-canvas text-ink-900'}`}>
                  <dd className="font-display text-[2.2rem] leading-none">{v}</dd>
                  <dt className="mt-1 text-[14px] opacity-80">{k}</dt>
                </div>
              ))}
            </dl>

            <p className="mt-4 text-[15px] text-ink-700">
              {p.lastActionAt ? (
                <>Dernière action {relativeTime(p.lastActionAt)} : {verb({ action: p.lastAction ?? '', actorType: 'user', summary: null } as SupEvent)}.</>
              ) : (
                'Aucune action enregistrée.'
              )}{' '}
              {p.lastLoginAt ? `Dernière connexion ${relativeTime(p.lastLoginAt)}.` : 'Aucune connexion pour l’instant.'}
            </p>

            <h4 className="mt-5 text-[15px] font-semibold text-ink-900">Appareils ouverts ({p.sessions.length})</h4>
            {p.sessions.length === 0 ? (
              <p className="mt-1 text-[15px] text-ink-500">Aucun appareil connecté en ce moment.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {p.sessions.map((s) => (
                  <li key={s.id} className="flex items-center gap-3 rounded-[16px] bg-canvas px-3 py-2.5">
                    {/iPhone|Android|Mobile/.test(s.userAgent ?? '') ? <Smartphone size={18} aria-hidden /> : <Monitor size={18} aria-hidden />}
                    <span className="min-w-0 flex-1 truncate text-[15px] text-ink-900">{deviceName(s.userAgent)}</span>
                    <span className="shrink-0 text-[14px] text-ink-500">{s.ip ? `IP ${s.ip} · ` : ''}{new Intl.DateTimeFormat('fr-FR', { timeZone: tz, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(s.lastUsedAt))}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              <Button onClick={() => onJournal(p.id)}>Voir son journal</Button>
              {p.sessions.length > 0 ? (
                <Button variant="dangerSoft" icon={LogOut} onClick={() => setTarget(p)}>Déconnecter partout</Button>
              ) : null}
            </div>
          </article>
        ))}
      </div>
      <ConfirmDialog
        open={!!target}
        onClose={() => setTarget(null)}
        onConfirm={() => void logout()}
        loading={busy}
        tone="danger"
        title={target ? `Déconnecter ${target.name} de tous ses appareils ?` : ''}
        description="La personne devra retaper son mot de passe. Utile si un téléphone est perdu ou si quelqu’un quitte l’équipe."
        confirmLabel="Déconnecter partout"
        cancelLabel="Annuler"
      />
    </>
  );
}

/* ───────────────────────── Sécurité ───────────────────────── */

function Security({ ov, from, to, tz }: { ov: SupOverview; from: string; to: string; tz: string }) {
  const t = ov.totals;
  const tiles = [
    { k: 'Connexions réussies', v: t.logins, bg: 'bg-[#E2F0CC] text-[#1F3D0C]' },
    { k: 'Mots de passe faux', v: t.failedLogins, bg: t.failedLogins >= 3 ? 'bg-[#F9D3CB] text-[#6E1A10]' : 'bg-white text-ink-900' },
    { k: 'Comptes bloqués', v: t.locked, bg: t.locked ? 'bg-[#F9D3CB] text-[#6E1A10]' : 'bg-white text-ink-900' },
    { k: 'Points à regarder', v: ov.alerts.length, bg: 'bg-[#C9BBF7] text-[#2A1C6B]' },
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((x) => (
          <div key={x.k} className={`rounded-[24px] p-5 ${x.bg}`}>
            <p className="font-display text-[3.4rem] leading-[0.9]">{x.v}</p>
            <p className="mt-1 text-[15px] opacity-85">{x.k}</p>
          </div>
        ))}
      </div>
      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <h2 className="text-[20px] font-semibold text-ink-900">À regarder</h2>
        <p className="text-[15px] text-ink-500">Mots de passe faux répétés, comptes bloqués, connexions la nuit ou depuis un nouvel appareil, comptes modifiés.</p>
        {ov.alerts.length === 0 ? (
          <p className="mt-4 rounded-[18px] bg-[#E2F0CC] px-4 py-4 text-[16px] text-[#1F3D0C]">Rien d’anormal cette semaine.</p>
        ) : (
          <ul className="mt-3 space-y-2">{ov.alerts.map((a, i) => <AlertRow key={i} a={a} tz={tz} />)}</ul>
        )}
      </section>
      <div>
        <h2 className="mb-3 text-[20px] font-semibold text-ink-900">Toutes les connexions</h2>
        <Journal from={from} to={to} tz={tz} people={ov.people} userId={null} onUser={() => undefined} fixedKind="logins" />
      </div>
    </div>
  );
}
