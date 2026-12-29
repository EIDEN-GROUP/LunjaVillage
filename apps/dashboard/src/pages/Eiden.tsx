import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { SessionUser } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { addDays, formatMoney, relativeTime, todayInTz } from '../lib/format';
import { useAsync } from '../lib/hooks';
import { ROLE_LABELS } from '../lib/labels-fr';
import { CHANNELS, mondayOf, weekTitle, type SupEvent, type SupOverview } from '../lib/supervision';
import {
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Globe,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from '../components/icons';
import { Avatar, Button, ErrorState, Field, Input, Skeleton } from '../components/ui';
import { useToast } from '../components/overlays';
import { AlertRow, ChannelMark, Journal, Origins, ReportRunner, Security, Team } from '../components/EidenParts';
import { NotchCard, RoundLink, TabPanel, stripes } from '../components/EidenUI';
import { loginErrorText } from './Login';

/*
 * Eiden Group workspace: the owner's own system, apart from the hotel's.
 * Its own login (/eiden/login), its own menu and pages. Only @eiden-group.com accounts get in.
 */

const roleName = (r: string | null) => (r ? (ROLE_LABELS as Record<string, string>)[r] ?? r : '');

/* ───────────────────────── Login ───────────────────────── */

export function EidenLogin() {
  const { user, loading, login, logout, refresh } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);

  useEffect(() => {
    document.title = 'Eiden Group · Connexion';
  }, []);
  if (!loading && user?.supervisor) return <Navigate to={from?.startsWith('/eiden') ? from : '/eiden'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError({ title: 'Informations manquantes', body: 'Entrez votre e-mail et votre mot de passe.' });
      return;
    }
    setBusy(true);
    try {
      await login(email.trim(), password);
      const me = await api<{ user: SessionUser }>('/auth/me');
      if (!me.user.supervisor) {
        await logout();
        // Same answer as a wrong password: this page must not reveal anything to other accounts.
        setError({ title: 'E-mail ou mot de passe incorrect', body: 'Vérifiez vos informations et réessayez.' });
        return;
      }
      // Put the full account (with its Eiden flag) in memory before entering, or the gate sends us back here.
      await refresh();
      navigate(from?.startsWith('/eiden') ? from : '/eiden', { replace: true });
    } catch (err) {
      setError(loginErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between bg-ink-900 px-6 py-7 text-white sm:px-14 sm:py-10 lg:py-14">
        <p className="font-display text-[2.4rem] leading-none tracking-wide uppercase">Eiden Group</p>
        <div className="pt-6 sm:py-10 lg:py-0">
          <h1 className="font-display text-[clamp(2.6rem,8vw,7rem)] leading-[0.86] uppercase">
            Supervision
            <br />
            des établissements
          </h1>
          <p className="mt-6 hidden max-w-md text-[18px] leading-relaxed text-white/80 sm:block">
            Les ventes de chaque canal, ce que fait chaque personne de l’équipe, la sécurité des comptes et le rapport de chaque semaine.
          </p>
        </div>
        <p className="hidden text-[15px] text-white/60 lg:block">Accès privé.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12 sm:px-12">
        <form onSubmit={submit} className="w-full max-w-[420px]" noValidate>
          <h2 className="text-[30px] font-semibold tracking-tight text-ink-900">Connexion</h2>
          <p className="mt-1 text-[16px] text-ink-500">Accès privé Eiden Group.</p>
          <div className="mt-8 space-y-4">
            <Field label="E-mail" htmlFor="eid-email">
              <Input id="eid-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="h-12 text-[16px]" />
            </Field>
            <Field label="Mot de passe" htmlFor="eid-pw">
              <Input id="eid-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-12 text-[16px]" />
            </Field>
          </div>
          {error ? (
            <div role="alert" className="mt-6 rounded-[18px] bg-[#F9D3CB] px-5 py-4 text-[#6E1A10]">
              <p className="text-[15px] font-semibold">{error.title}</p>
              <p className="mt-0.5 text-[15px] leading-relaxed">{error.body}</p>
            </div>
          ) : null}
          <Button type="submit" variant="primary" loading={busy} className="mt-8 h-12 w-full text-[16px]">Entrer</Button>
        </form>
      </section>
    </div>
  );
}

/* ───────────────────────── Gate and frame ───────────────────────── */

export function EidenGate() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="min-h-screen bg-canvas" />;
  if (!user || !user.supervisor) return <Navigate to="/eiden/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
  return <EidenLayout />;
}

const NAV: { to: string; label: string; icon: typeof LayoutDashboard; end?: boolean }[] = [
  { to: '/eiden', label: 'Tableau de bord', icon: LayoutDashboard, end: true },
  { to: '/eiden/ventes', label: 'Ventes et canaux', icon: BarChart3 },
  { to: '/eiden/journal', label: 'Journal', icon: History },
  { to: '/eiden/equipe', label: 'Équipe', icon: Users },
  { to: '/eiden/securite', label: 'Sécurité', icon: ShieldCheck },
  { to: '/eiden/rapports', label: 'Rapports', icon: FileText },
];

/** The week every page reads, kept in the address (?semaine=YYYY-MM-DD, a Monday). */
function useWeek() {
  const user = useSessionUser();
  const today = todayInTz(user.property.timezone);
  const [params, setParams] = useSearchParams();
  const raw = params.get('semaine') ?? '';
  const from = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : today);
  const to = addDays(from, 6);
  const go = (monday: string | null) => {
    const next = new URLSearchParams(params);
    if (monday === null || monday === mondayOf(today)) next.delete('semaine');
    else next.set('semaine', monday);
    setParams(next, { replace: true });
  };
  return { from, to, today, isThisWeek: from === mondayOf(today), go, tz: user.property.timezone, search: params.get('semaine') ? `?semaine=${params.get('semaine')}` : '' };
}

/** Downloads the PDF report of a week; render `runner` somewhere on the page. */
function useWeeklyPdf() {
  const user = useSessionUser();
  const tz = user.property.timezone;
  const toast = useToast();
  const [job, setJob] = useState<null | { from: string; to: string; data?: { ov: SupOverview; events: SupEvent[] } }>(null);
  const start = async (from: string) => {
    const to = addDays(from, 6);
    setJob({ from, to });
    try {
      const [o, j] = await Promise.all([
        api<SupOverview>('/supervision/overview', { query: { from, to } }),
        apiList<SupEvent[]>('/supervision/journal', { query: { from, to, pageSize: 300 } }),
      ]);
      setJob({ from, to, data: { ov: o, events: j.data } });
    } catch (err) {
      setJob(null);
      toast.error('Le rapport n’a pas pu être préparé', err instanceof Error ? err.message : undefined);
    }
  };
  const runner = job?.data ? (
    <ReportRunner
      data={job.data}
      from={job.from}
      to={job.to}
      tz={tz}
      propertyName={user.property.name}
      onDone={(err) => {
        const f = job.from;
        setJob(null);
        if (err) toast.error('Le PDF n’a pas pu être créé', err);
        else toast.success('Rapport téléchargé', `Semaine ${weekTitle(f, addDays(f, 6))}`);
      }}
    />
  ) : null;
  return { busyWeek: job?.from ?? null, start, runner };
}

function EidenLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const week = useWeek();
  const pdf = useWeeklyPdf();
  useEffect(() => {
    document.title = 'Eiden Group · Supervision';
  }, []);
  if (!user) return null;
  const page = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));
  const isHome = location.pathname === '/eiden';
  const firstName = user.fullName.split(' ')[0] || user.fullName;

  return (
    <div className="min-h-screen bg-canvas">
      <header className="w-full px-4 pt-4 sm:px-8 sm:pt-6 2xl:px-12">
        <div className="flex items-center gap-4">
          <Link to={`/eiden${week.search}`} className="shrink-0">
            <span className="font-display text-[2.1rem] leading-none tracking-wide text-ink-900 uppercase">Eiden Group</span>
          </Link>
          <nav aria-label="Espace Eiden Group" className="hidden min-w-0 flex-1 items-center gap-1 overflow-x-auto px-4 lg:flex">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={`${n.to}${week.search}`}
                end={n.end}
                className={({ isActive }) =>
                  `flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-medium whitespace-nowrap ${isActive ? 'bg-ink-900 text-white' : 'text-ink-700 hover:bg-white'}`
                }
              >
                <n.icon size={19} aria-hidden />
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Avatar name={user.fullName} src={user.avatarUrl} size="sm" />
            <button
              type="button"
              onClick={() => void logout().then(() => navigate('/eiden/login', { replace: true }))}
              aria-label="Se déconnecter"
              title="Se déconnecter"
              className="grid h-11 w-11 place-items-center rounded-[14px] bg-ink-900 text-white hover:bg-ink-700"
            >
              <LogOut size={19} aria-hidden />
            </button>
          </div>
        </div>
        {/* Phone and tablet: the tabs scroll sideways under the name */}
        <nav aria-label="Espace Eiden Group" className="-mx-4 mt-3 flex gap-1 overflow-x-auto px-4 pb-1 lg:hidden">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={`${n.to}${week.search}`}
              end={n.end}
              className={({ isActive }) =>
                `flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-[15px] font-medium whitespace-nowrap ${isActive ? 'bg-ink-900 text-white' : 'bg-white text-ink-700'}`
              }
            >
              <n.icon size={18} aria-hidden />
              {n.label}
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="w-full px-4 pt-6 pb-12 sm:px-8 sm:pt-8 2xl:px-12">
        <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="font-sans text-[clamp(2rem,3.4vw,2.9rem)] leading-tight font-semibold tracking-tight text-ink-900 normal-case">
              {isHome ? `Bonjour ${firstName}` : page?.label ?? 'Équipe'}
            </h1>
            <p className="text-[16px] text-ink-500">{user.property.name}</p>
          </div>
          {location.pathname !== '/eiden/rapports' ? (
            <div className="flex max-w-full flex-wrap items-center gap-2">
              <div className="flex h-12 min-w-0 items-center rounded-full bg-ink-200/70 pr-1 pl-1">
                <button type="button" onClick={() => week.go(addDays(week.from, -7))} aria-label="Semaine précédente" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white">
                  <ChevronLeft size={19} />
                </button>
                <span className="flex min-w-0 items-center gap-2 px-1 text-[15px] font-medium text-ink-900">
                  <CalendarDays size={18} aria-hidden className="shrink-0" />
                  <span className="truncate">{weekTitle(week.from, week.to)}</span>
                </span>
                <button type="button" onClick={() => week.go(addDays(week.from, 7))} disabled={week.isThisWeek} aria-label="Semaine suivante" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white disabled:opacity-35">
                  <ChevronRight size={19} />
                </button>
              </div>
              {!week.isThisWeek ? (
                <button type="button" onClick={() => week.go(null)} className="h-12 rounded-full px-4 text-[15px] font-medium text-ink-800 hover:bg-white">
                  Cette semaine
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void pdf.start(week.from)}
                disabled={!!pdf.busyWeek}
                className="flex h-12 items-center gap-2 rounded-[14px] bg-ink-900 pr-3 pl-4 text-[15px] font-medium text-white hover:bg-ink-700 disabled:opacity-70"
              >
                <Download size={18} aria-hidden />
                {pdf.busyWeek ? 'Préparation…' : 'Rapport PDF'}
                <ChevronRight size={17} aria-hidden />
              </button>
            </div>
          ) : null}
        </div>
        <Outlet />
        {pdf.runner}
      </main>
    </div>
  );
}

/* ───────────────────────── Pages ───────────────────────── */

function useOverview() {
  const { from, to } = useWeek();
  return useAsync(() => api<SupOverview>('/supervision/overview', { query: { from, to } }), [from, to]);
}

function Loading() {
  return <div className="grid gap-4 md:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-56 rounded-[28px]" />)}</div>;
}

const CARD = {
  total: { bg: '#E2F0CC', ink: '#1F3A0E' },
  website: { bg: '#C9BBF7', ink: '#2A1C6B' },
  booking_com: { bg: '#BCD3F7', ink: '#002A70' },
  expedia: { bg: '#FCE7A0', ink: '#4A3A00' },
} as const;

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** The four colour cards: all bookings, then one per channel. */
function SalesCards({ ov, to }: { ov: SupOverview; to: string }) {
  const money = (m: number) => formatMoney(m, ov.currency, { decimals: 'auto' });
  const rows = CHANNELS.map((c) => ({ ...c, ...(ov.channels.find((x) => x.code === c.code) ?? { bookings: 0, cancelled: 0, nights: 0, revenueMinor: 0 }) }));
  const total = rows.reduce((a, r) => a + r.bookings, 0);
  const revenue = rows.reduce((a, r) => a + r.revenueMinor, 0);
  const nights = rows.reduce((a, r) => a + r.nights, 0);
  const maxDay = Math.max(1, ...ov.byDay.map((d) => d.bookings));
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <NotchCard bg={CARD.total.bg} ink={CARD.total.ink} icon={CalendarDays} title="Réservations de la semaine" to={to} linkLabel="Voir les ventes">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-display text-[4.2rem] leading-[0.85]">{total}</p>
            <p className="mt-3 text-[15px] leading-snug">
              {plural(nights, 'nuit', 'nuits')} · {money(revenue)}
              {ov.totals.cancellations ? <><br />{plural(ov.totals.cancellations, 'annulation', 'annulations')}</> : null}
            </p>
          </div>
          <div className="flex h-[74px] items-end gap-1.5" aria-hidden>
            {ov.byDay.map((d) => (
              <span key={d.date} className="w-3.5 rounded-full" style={{ height: `${Math.max(12, (d.bookings / maxDay) * 74)}px`, background: d.bookings ? stripes('#1F3A0E', d.bookings === maxDay) : 'rgba(31,58,14,0.16)' }} />
            ))}
          </div>
        </div>
      </NotchCard>
      {rows.map((r) => {
        const c = CARD[r.code as keyof typeof CARD];
        const share = total ? Math.round((r.bookings / total) * 100) : 0;
        return (
          <NotchCard key={r.code} bg={c.bg} ink={c.ink} icon={Globe} mark={r.code === 'website' ? undefined : <ChannelMark code={r.code} size={44} />} title={r.label} to={to} linkLabel={`Voir les ventes ${r.label}`}>
            <div className="flex items-baseline gap-3">
              <p className="font-display text-[4.2rem] leading-[0.85]">{r.bookings}</p>
              <span className="rounded-full bg-white/70 px-2.5 py-1 text-[14px] font-semibold tabular-nums">{share} %</span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-white/60" aria-hidden>
              <div className="h-full rounded-full" style={{ width: `${share}%`, background: c.ink }} />
            </div>
            <p className="mt-3 text-[15px] leading-snug">
              {plural(r.nights, 'nuit', 'nuits')} · {money(r.revenueMinor)}
              {r.cancelled ? ` · ${plural(r.cancelled, 'annulée', 'annulées')}` : ''}
            </p>
          </NotchCard>
        );
      })}
    </div>
  );
}

const DAY = ['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'];

export function EidenDashboard() {
  const ov = useOverview();
  const { from, today, tz, search } = useWeek();
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (!ov.data) return <Loading />;
  const d = ov.data;
  const money = (m: number) => formatMoney(m, d.currency, { decimals: 'auto' });
  const per = new Map(d.byDay.map((x) => [x.date, x]));
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const maxStaff = Math.max(4, ...d.byDay.map((x) => x.staff));
  const t = d.totals;
  const people = [...d.people].sort((a, b) => b.actions - a.actions);
  const site = d.origins.slice(0, 5);
  const siteMax = Math.max(1, ...site.map((o) => o.bookings));

  return (
    <div className="space-y-7">
      <SalesCards ov={d} to={`/eiden/ventes${search}`} />

      <div className="grid gap-6 xl:grid-cols-[1.5fr_1fr]">
        <TabPanel icon={Users} title="Activité de l’équipe" action={<RoundLink to={`/eiden/journal${search}`} label="Ouvrir le journal" />}>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <p className="text-[2.2rem] leading-none font-semibold tabular-nums text-ink-900">{t.staffActions}</p>
            <p className="text-[16px] text-ink-600">actions cette semaine</p>
            <p className="ml-auto text-[15px] text-ink-500">
              {[plural(t.checkIns, 'arrivée', 'arrivées'), plural(t.checkOuts, 'départ', 'départs'), plural(t.invoices, 'facture', 'factures'), plural(t.payments, 'paiement', 'paiements')].join(' · ')}
            </p>
          </div>
          <div className="mt-6 grid grid-cols-7 items-end gap-2 sm:gap-4" style={{ height: 210 }}>
            {days.map((day) => {
              const v = per.get(day)?.staff ?? 0;
              const isToday = day === today;
              const future = day > today;
              return (
                <div key={day} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className={`text-[15px] font-semibold tabular-nums ${v ? 'text-ink-900' : 'text-ink-400'}`}>{future ? '' : v}</span>
                  <span
                    className="w-full max-w-[64px] rounded-[16px]"
                    style={{ height: `${future ? 8 : Math.max(8, (v / maxStaff) * 150)}px`, background: future ? '#E4E4EA' : stripes(isToday ? '#0F1222' : '#8FB6F0', isToday) }}
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-7 gap-2 sm:gap-4">
            {days.map((day, i) => (
              <span key={day} className={`text-center text-[14px] ${day === today ? 'font-semibold text-ink-900' : 'text-ink-500'}`}>
                {DAY[i]}
              </span>
            ))}
          </div>
        </TabPanel>

        <TabPanel icon={ShieldAlert} title="À regarder" action={<RoundLink to={`/eiden/securite${search}`} label="Ouvrir la sécurité" />}>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['Connexions', t.logins, ''],
              ['Mots de passe faux', t.failedLogins, t.failedLogins ? '#F9D3CB' : ''],
              ['Comptes bloqués', t.locked, t.locked ? '#F9D3CB' : ''],
            ].map(([k, v, bg]) => (
              <div key={k as string} className="rounded-[18px] px-3 py-3" style={{ background: (bg as string) || 'var(--color-canvas)' }}>
                <p className="text-[1.8rem] leading-none font-semibold tabular-nums text-ink-900">{v}</p>
                <p className="mt-1 text-[14px] leading-tight text-ink-600">{k}</p>
              </div>
            ))}
          </div>
          {d.alerts.length ? (
            <ul className="mt-4 space-y-2">{d.alerts.slice(0, 4).map((a, i) => <AlertRow key={i} a={a} tz={tz} />)}</ul>
          ) : (
            <p className="mt-4 rounded-[18px] bg-[#E2F0CC] px-4 py-4 text-[16px] text-[#1F3A0E]">Rien d’inhabituel cette semaine.</p>
          )}
        </TabPanel>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <TabPanel icon={Users} title="L’équipe" action={<RoundLink to={`/eiden/equipe${search}`} label="Toute l’équipe" />}>
          {people.length ? (
            <ul className="divide-y divide-dashed divide-ink-200">
              {people.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link to={`/eiden/equipe/${p.id}${search}`} className="flex items-center gap-3 py-3 hover:opacity-80">
                    <Avatar name={p.name} src={p.avatarUrl} size="md" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold text-ink-900">{p.name}</span>
                      <span className="block truncate text-[14px] text-ink-500">
                        {roleName(p.role)}
                        {p.lastLoginAt ? ` · connexion ${relativeTime(p.lastLoginAt)}` : ' · aucune connexion'}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block text-[18px] font-semibold tabular-nums text-ink-900">{p.actions}</span>
                      <span className="block text-[14px] text-ink-500">{p.actions > 1 ? 'actions' : 'action'}</span>
                    </span>
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] border-[1.5px] border-ink-900 text-ink-900">
                      <ArrowUpRight size={17} aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[16px] text-ink-600">Personne dans l’équipe pour l’instant.</p>
          )}
        </TabPanel>

        <TabPanel icon={Globe} title="D’où viennent les clients du site" action={<RoundLink to={`/eiden/ventes${search}`} label="Voir les ventes" />}>
          {site.length ? (
            <ul className="space-y-3.5">
              {site.map((o, i) => (
                <li key={i}>
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-[16px] text-ink-900">
                      <b className="font-semibold">{o.source === 'direct' ? 'Venu directement' : o.source}</b>
                      <span className="text-ink-500">{[o.medium && o.source !== 'direct' ? o.medium : '', o.campaign ? `« ${o.campaign} »` : ''].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
                    </p>
                    <p className="shrink-0 text-[15px] tabular-nums text-ink-700">
                      {plural(o.bookings, 'résa', 'résas')} · {money(o.revenueMinor)}
                    </p>
                  </div>
                  <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-canvas" aria-hidden>
                    <div className="h-full rounded-full" style={{ width: `${(o.bookings / siteMax) * 100}%`, background: stripes('#9B86F0', i === 0) }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-[18px] bg-canvas px-4 py-5 text-[16px] text-ink-600">Aucune réservation du site cette semaine.</p>
          )}
        </TabPanel>
      </div>
    </div>
  );
}

interface SupBooking {
  id: string;
  reference: string;
  channelCode: string;
  status: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  totalMinor: number;
  createdAt: string;
  guestName: string;
  unitName: string;
  attribution: Record<string, string> | null;
}

export function EidenSales() {
  const ov = useOverview();
  const { from, to, tz } = useWeek();
  const list = useAsync(() => api<SupBooking[]>('/supervision/bookings', { query: { from, to } }), [from, to]);
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (!ov.data) return <Loading />;
  const money = (m: number) => formatMoney(m, ov.data!.currency, { decimals: 'auto' });
  const label = (code: string) => CHANNELS.find((c) => c.code === code)?.label ?? code;
  const origin = (b: SupBooking) => {
    if (b.channelCode !== 'website') return '';
    const a = b.attribution;
    if (!a) return 'Venu directement';
    const src = a.source || (a.referrer ? a.referrer.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : '') || 'Venu directement';
    return [src, a.medium, a.campaign ? `« ${a.campaign} »` : ''].filter(Boolean).join(' · ');
  };
  return (
    <div className="space-y-5">
      <SalesCards ov={ov.data} to="/eiden/journal" />
      <Origins ov={ov.data} />
      <section className="rounded-[28px] bg-white p-5 sm:p-6">
        <h2 className="text-[20px] font-semibold text-ink-900">Chaque réservation de la semaine</h2>
        <p className="text-[15px] text-ink-500">Dans l’ordre où elles ont été prises, la plus récente en haut.</p>
        {list.error ? (
          <div className="mt-4"><ErrorState error={list.error} onRetry={list.reload} /></div>
        ) : !list.data ? (
          <Skeleton className="mt-4 h-40 rounded-[18px]" />
        ) : list.data.length === 0 ? (
          <p className="mt-4 rounded-[18px] bg-canvas px-4 py-6 text-center text-[16px] text-ink-600">Aucune réservation prise cette semaine.</p>
        ) : (
          <ul className="mt-4 divide-y divide-ink-100">
            {list.data.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
                <ChannelMark code={b.channelCode} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[16px] font-semibold text-ink-900">
                    {b.guestName} <span className="font-normal text-ink-500">· {b.reference}</span>
                  </p>
                  <p className="truncate text-[15px] text-ink-600">
                    {label(b.channelCode)}
                    {origin(b) ? ` · ${origin(b)}` : ''} · {b.unitName}, {b.nights} nuit{b.nights > 1 ? 's' : ''} du{' '}
                    {new Date(`${b.checkIn}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })}
                  </p>
                </div>
                <div className="text-right">
                  <p className={`text-[16px] font-semibold tabular-nums ${b.status === 'cancelled' ? 'text-ink-400 line-through' : 'text-ink-900'}`}>{money(b.totalMinor)}</p>
                  <p className="text-[14px] text-ink-500">
                    {b.status === 'cancelled' ? 'annulée · ' : ''}
                    {new Intl.DateTimeFormat('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(b.createdAt))}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function EidenJournal() {
  const ov = useOverview();
  const { from, to, tz } = useWeek();
  const [params, setParams] = useSearchParams();
  return (
    <Journal
      from={from}
      to={to}
      tz={tz}
      people={ov.data?.people ?? []}
      userId={params.get('personne')}
      onUser={(id) => {
        const next = new URLSearchParams(params);
        if (id) next.set('personne', id);
        else next.delete('personne');
        setParams(next, { replace: true });
      }}
    />
  );
}

export function EidenTeam() {
  const ov = useOverview();
  const { tz, search } = useWeek();
  const navigate = useNavigate();
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (!ov.data) return <Loading />;
  return <Team ov={ov.data} tz={tz} onChanged={ov.reload} onJournal={(id) => navigate(`/eiden/equipe/${id}${search}`)} />;
}

export function EidenPerson() {
  const { id } = useParams();
  const ov = useOverview();
  const { from, to, tz, search } = useWeek();
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (!ov.data) return <Loading />;
  const p = ov.data.people.find((x) => x.id === id);
  if (!p) return <p className="rounded-[28px] bg-white p-6 text-[16px] text-ink-600">Cette personne ne fait pas partie de l’équipe.</p>;
  const mine = ov.data.alerts.filter((a) => a.email === p.email);
  return (
    <div className="space-y-5">
      <Link to={`/eiden/equipe${search}`} className="inline-flex h-11 items-center gap-1.5 rounded-full bg-white px-4 text-[15px] font-medium text-ink-800 hover:bg-ink-100">
        <ChevronLeft size={18} aria-hidden /> Toute l’équipe
      </Link>
      <section className="flex flex-wrap items-center gap-5 rounded-[28px] bg-white p-6">
        <Avatar name={p.name} src={p.avatarUrl} size="xl" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[28px] font-semibold tracking-tight text-ink-900">{p.name}</h2>
          <p className="text-[16px] text-ink-500">{[roleName(p.role), p.jobTitle, p.email].filter(Boolean).join(' · ')}</p>
          <p className="mt-1 text-[15px] text-ink-600">{p.lastLoginAt ? `Dernière connexion ${relativeTime(p.lastLoginAt)}` : 'Aucune connexion pour l’instant'}</p>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            ['Actions', p.actions],
            ['Connexions', p.logins],
            ['Mots de passe faux', p.failedLogins],
          ].map(([k, v]) => (
            <div key={k as string} className="min-w-[7.5rem] rounded-[18px] bg-canvas px-4 py-3">
              <p className="font-display text-[2.4rem] leading-none text-ink-900">{v}</p>
              <p className="mt-1 text-[14px] text-ink-600">{k}</p>
            </div>
          ))}
        </div>
      </section>
      {mine.length ? (
        <section className="rounded-[28px] bg-white p-5 sm:p-6">
          <h2 className="text-[20px] font-semibold text-ink-900">À regarder pour cette personne</h2>
          <ul className="mt-3 space-y-2">{mine.map((a, i) => <AlertRow key={i} a={a} tz={tz} />)}</ul>
        </section>
      ) : null}
      <div>
        <h2 className="mb-3 text-[20px] font-semibold text-ink-900">Ce que {p.name} a fait cette semaine</h2>
        <Journal from={from} to={to} tz={tz} people={ov.data.people} userId={p.id} onUser={() => undefined} fixedKind="all" />
      </div>
    </div>
  );
}

export function EidenSecurity() {
  const ov = useOverview();
  const { from, to, tz } = useWeek();
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (!ov.data) return <Loading />;
  return <Security ov={ov.data} from={from} to={to} tz={tz} />;
}

export function EidenReports() {
  const user = useSessionUser();
  const thisMonday = mondayOf(todayInTz(user.property.timezone));
  const weeks = Array.from({ length: 12 }, (_, i) => addDays(thisMonday, -7 * i));
  const pdf = useWeeklyPdf();
  return (
    <TabPanel icon={FileText} title="Un rapport par semaine">
      <p className="text-[15px] text-ink-500">Deux pages A4 : ventes par canal, origine des clients du site, équipe, sécurité et ce qui s’est passé.</p>
      <ul className="mt-3 divide-y divide-ink-100">
        {weeks.map((w, i) => (
          <li key={w} className="flex flex-wrap items-center gap-3 py-3.5">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-[14px] bg-canvas text-ink-700">
              <FileText size={22} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-semibold text-ink-900">Semaine {weekTitle(w, addDays(w, 6))}</p>
              <p className="text-[14px] text-ink-500">{i === 0 ? 'Semaine en cours : ce qui s’est passé jusqu’à maintenant' : 'Semaine terminée'}</p>
            </div>
            <Button icon={Download} variant={i === 0 ? 'secondary' : 'primary'} loading={pdf.busyWeek === w} disabled={!!pdf.busyWeek && pdf.busyWeek !== w} onClick={() => void pdf.start(w)}>
              Télécharger le PDF
            </Button>
          </li>
        ))}
      </ul>
      {pdf.runner}
    </TabPanel>
  );
}

export function EidenNotFound(): ReactNode {
  return <Navigate to="/eiden" replace />;
}
