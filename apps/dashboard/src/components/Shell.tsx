import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  GraduationCap,
  Plus,
  Bell,
  BellOff,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  ChevronDown,
  ConciergeBell,
  CornerDownLeft,
  LayoutDashboard,
  BedDouble,
  Ticket,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings,
  Layers,
  ShieldCheck,
  User,
  Users,
  X,
  type LucideIcon,
  Globe,
} from './icons';
import type { ContactMessageRow, NotificationRow, OverviewData, Permission, SearchResults } from '@lunja/contracts';
import { useAuth, useSessionUser } from '../auth/AuthContext';
import { api, apiList } from '../lib/api';
import { GuideDock } from '../guide/GuideDock';
import { GuideProvider, useGuide } from '../guide/GuideContext';
import { cn } from '../lib/cn';
import { loginPortalHref, shouldUseLoginPortal } from '../lib/authUrls';
import { formatDate, formatDateLong, relativeTime, roleLabel, titleCase, todayInTz } from '../lib/format';
import { BookingLogo, ExpediaLogo } from './ChannelLogos';
import logoNavy from '../assets/wordmark-navy.svg';
import { useAsync, useClickOutside, useDebounced } from '../lib/hooks';
import { Avatar, Badge, Button, EmptyState, NoAccess, ReservationStatusBadge, Spinner } from './ui';

/* ───────────────────────── Brand mark ───────────────────────── */

export function LunjaMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('h-8 w-8', className)} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0f6b78" />
      <circle cx="21.5" cy="10.5" r="4" fill="#f0b27a" />
      <path d="M6 19c3.3-2.6 6.7-2.6 10 0s6.7 2.6 10 0" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <path d="M6 24.5c3.3-2.6 6.7-2.6 10 0s6.7 2.6 10 0" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" opacity=".6" />
    </svg>
  );
}

/* ───────────────────────── Navigation model ───────────────────────── */

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  permission: Permission | Permission[];
  isActive: (pathname: string) => boolean;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

const startsWith = (prefix: string) => (p: string) => p === prefix || p.startsWith(`${prefix}/`);

// Essentials first; everything else waits under "Plus" so staff are not lost.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Essentiel',
    items: [
      { to: '/', label: "Aujourd'hui", icon: LayoutDashboard, permission: 'overview:read', isActive: (p) => p === '/' },
      {
        to: '/reservations',
        label: 'Réservations',
        icon: CalendarDays,
        permission: 'reservations:read',
        isActive: (p) => startsWith('/reservations')(p) && !startsWith('/reservations/calendar')(p),
      },
      { to: '/reservations/calendar', label: 'Calendrier', icon: CalendarRange, permission: 'reservations:read', isActive: startsWith('/reservations/calendar') },
      { to: '/frontdesk', label: 'Arrivées et départs', icon: ConciergeBell, permission: 'frontdesk:read', isActive: startsWith('/frontdesk') },
      { to: '/allocation', label: 'Disponibilités', icon: Layers, permission: 'allocations:read', isActive: startsWith('/allocation') },
    ],
  },
  {
    label: 'Canaux',
    items: [
      { to: '/canaux/site', label: 'Site web', icon: Globe, permission: 'reservations:read', isActive: startsWith('/canaux/site') },
      { to: '/canaux/booking', label: 'Booking.com', icon: BookingLogo as unknown as LucideIcon, permission: 'reservations:read', isActive: startsWith('/canaux/booking') },
      { to: '/canaux/expedia', label: 'Expedia', icon: ExpediaLogo as unknown as LucideIcon, permission: 'reservations:read', isActive: startsWith('/canaux/expedia') },
    ],
  },
  {
    label: 'Messages',
    items: [
      { to: '/contact-messages', label: 'Messages du site', icon: MessageSquare, permission: 'overview:read', isActive: startsWith('/contact-messages') },
    ],
  },
  // Tarifs, Logements, Finances, Canaux, Rapports, Maintenance, Ménage stay in the system (and their URLs work)
  // but are left out of the menu: version 1 keeps only what the desk uses every day.
  {
    label: 'Réglages',
    items: [
      { to: '/settings', label: 'Réglages', icon: Settings, permission: ['settings:manage', 'users:manage'], isActive: startsWith('/settings') },
    ],
  },
];

export function resolvePage(pathname: string): { group: string; title: string; parent?: { label: string; to: string } } {
  if (pathname === '/') return { group: 'Essentiel', title: "Aujourd'hui" };
  if (pathname === '/frontdesk') return { group: 'Essentiel', title: 'Arrivées et départs' };
  if (pathname === '/allocation') return { group: 'Essentiel', title: 'Disponibilités' };
  if (pathname === '/reservations/calendar') return { group: 'Essentiel', title: 'Calendrier', parent: { label: 'Réservations', to: '/reservations' } };
  if (pathname === '/reservations') return { group: 'Essentiel', title: 'Réservations' };
  if (pathname.startsWith('/reservations/')) return { group: 'Essentiel', title: 'Réservation', parent: { label: 'Réservations', to: '/reservations' } };
  if (pathname === '/canaux/site') return { group: 'Canaux', title: 'Site web' };
  if (pathname === '/canaux/booking') return { group: 'Canaux', title: 'Booking.com' };
  if (pathname === '/canaux/expedia') return { group: 'Canaux', title: 'Expedia' };
  if (pathname === '/housekeeping') return { group: 'Plus', title: 'Ménage' };
  if (pathname === '/maintenance') return { group: 'Plus', title: 'Maintenance' };
  if (pathname === '/guests') return { group: 'Plus', title: 'Clients' };
  if (pathname.startsWith('/guests/')) return { group: 'Plus', title: 'Fiche client', parent: { label: 'Clients', to: '/guests' } };
  if (pathname === '/rates') return { group: 'Plus', title: 'Tarifs' };
  if (pathname === '/inventory') return { group: 'Plus', title: 'Logements' };
  if (pathname === '/finance') return { group: 'Plus', title: 'Finances' };
  if (pathname === '/distribution') return { group: 'Plus', title: 'Canaux de vente' };
  if (pathname === '/reports') return { group: 'Plus', title: 'Rapports' };
  if (pathname === '/contact-messages') return { group: 'Plus', title: 'Messages' };
  if (pathname === '/settings') return { group: 'Plus', title: 'Réglages' };
  return { group: 'Lunja', title: 'Page introuvable' };
}

/* ───────────────────────── Auth guards ───────────────────────── */

export function RequireAuth() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas">
        <LunjaMark className="h-11 w-11" />
        <div className="flex items-center gap-2 text-[15px] font-medium text-ink-500">
          <Spinner /> Chargement…
        </div>
      </div>
    );
  }
  if (!user) {
    const current = `${location.pathname}${location.search}`;
    if (shouldUseLoginPortal()) return <LoginPortalRedirect returnTo={current} />;
    return <Navigate to="/login" replace state={{ from: current }} />;
  }
  return <Outlet />;
}

/** Cross-origin sign-in: send the browser to the login subdomain with a validated return URL. */
function LoginPortalRedirect({ returnTo }: { returnTo: string }) {
  useEffect(() => {
    window.location.replace(loginPortalHref(new URL(returnTo, window.location.origin).toString()));
  }, [returnTo]);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas">
      <LunjaMark className="h-11 w-11" />
      <div className="text-[15px] font-medium text-ink-500">Redirection vers la connexion…</div>
    </div>
  );
}

/** Route-level permission gate: renders a friendly No access card instead of the page. */
export function Gate({ permission, children }: { permission: Permission | Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  if (!can(permission)) return <NoAccess />;
  return <>{children}</>;
}

/* ───────────────────────── Sidebar ───────────────────────── */

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { user, can } = useAuth();
  const location = useLocation();
  const today = todayInTz(user?.property.timezone ?? 'Africa/Casablanca');
  const ov = useAsync(() => api<OverviewData>('/overview', { query: { from: today, to: today } }), [today], { enabled: can('overview:read') });
  const counts: Record<string, number> = {
    '/frontdesk': (ov.data?.kpis.arrivalsToday ?? 0) + (ov.data?.kpis.departuresToday ?? 0),
    '/reservations': ov.data?.kpis.unpaidCount ?? 0,
  };
  const groups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((item) => can(item.permission)) })).filter((g) => g.items.length > 0),
    [can],
  );

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      <div className="px-5 pt-7 pb-5 max-md:pt-4">
        <img src={logoNavy} alt="Lunja Village" className="h-7 w-auto" />
      </div>
      <nav className="scroll-thin min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pt-2 pb-4" aria-label="Menu principal">
        {groups.map((group) => (
          <div key={group.label}>
            <div className="mb-2 px-3 text-[14px] text-ink-400">{group.items.length > 1 ? group.label : ''}</div>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = item.isActive(location.pathname);
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      onClick={onNavigate}
                      data-tour={`nav-${item.to === '/' ? 'overview' : item.to.replace(/^\//, '').replace(/\//g, '-')}`}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex items-center gap-3.5 rounded-[16px] px-3.5 py-3 text-[17px] transition-colors',
                        active ? 'bg-[#C9BBF7] text-ink-900' : 'text-ink-800 hover:bg-canvas',
                      )}
                    >
                      <Icon size={21} strokeWidth={1.6} className="shrink-0" aria-hidden />
                      <span className="flex-1">{item.label}</span>
                      {counts[item.to] ? (
                        <span className="rounded-full bg-canvas px-2 py-0.5 text-[13px] text-ink-600 tabular-nums">{counts[item.to]}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <SidebarFoot onNavigate={onNavigate} />
    </div>
  );
}

function SidebarFoot({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const g = useGuide();
  if (!user) return null;
  return (
    <div className="space-y-3 px-4 pb-5">
      {/* On phone and tablet the top bar has no room for these: they live here. */}
      <div className="flex gap-1 rounded-full bg-[#E2F0CC] p-1.5 2xl:hidden">
        <button type="button" onClick={() => { onNavigate?.(); g.startTour(); }} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white text-[15px] font-medium text-ink-900 hover:bg-ink-100">
          <GraduationCap size={18} aria-hidden /> Visite
        </button>
        <button type="button" onClick={() => { onNavigate?.(); g.setChatOpen(true); }} className="inline-flex h-11 flex-1 items-center justify-center rounded-full text-[15px] font-medium text-ink-900 hover:bg-white/60">
          Aide
        </button>
      </div>
      <div className="flex items-center gap-3 border-t border-ink-100 px-1 pt-4">
        <Link to="/settings?tab=security" onClick={() => onNavigate?.()} title="Mon profil" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl hover:opacity-80">
          <Avatar name={user.fullName} src={user.avatarUrl} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-medium text-ink-900">{user.fullName}</span>
            <span className="block truncate text-[14px] text-ink-500">{user.jobTitle || user.roles.map(roleLabel).join(', ')}</span>
          </span>
        </Link>
        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/login', { replace: true });
          }}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full text-ink-600 hover:bg-canvas"
          aria-label="Se déconnecter"
        >
          <LogOut size={19} aria-hidden />
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────── Notifications ───────────────────────── */

const SEVERITY_DOT: Record<string, string> = {
  info: 'bg-info-700',
  success: 'bg-success-500',
  warning: 'bg-warn-600',
  critical: 'bg-danger-600',
};

function NotificationsMenu() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false), open);
  const enabled = can('notifications:read');

  const { data, error, loading, reload } = useAsync(
    () => apiList<NotificationRow[]>('/notifications', { query: { limit: 15 } }),
    [location.pathname],
    { enabled },
  );

  useEffect(() => {
    if (!enabled) return;
    const t = window.setInterval(reload, 60_000);
    return () => window.clearInterval(t);
  }, [enabled, reload]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!enabled) return null;

  const items = data?.data ?? [];
  const unread = data ? (typeof data.meta.unread === 'number' ? data.meta.unread : items.filter((n) => !n.readAt).length) : 0;

  const openNotification = async (n: NotificationRow) => {
    setOpen(false);
    if (!n.readAt) {
      try {
        await api(`/notifications/${n.id}/read`, { method: 'PATCH' });
      } catch {
        /* navigation still useful even if the read marker fails */
      }
      reload();
    }
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    setMarkingAll(true);
    try {
      await api('/notifications/read-all', { method: 'POST' });
      reload();
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications${unread > 0 ? ` (${unread} non lues)` : ''}`}
        aria-expanded={open}
        className={cn(
          'relative inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-ink-900 transition-colors hover:bg-ink-100 sm:h-12 sm:w-12 xl:h-14 xl:w-14',
          open && 'bg-ink-100',
        )}
      >
        <Bell size={21} strokeWidth={1.7} aria-hidden />
        {unread > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-clay-500 px-1 text-[13px] leading-none font-medium text-white ring-2 ring-white tabular-nums">
            {unread > 99 ? '99+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="animate-pop absolute right-0 z-50 mt-2 w-[min(380px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-ink-200 bg-white shadow-xl shadow-ink-950/10">
          <div className="flex items-center justify-between border-b border-ink-200/70 px-4 py-2.5">
            <div className="text-[15px] font-medium text-ink-900">
              Notifications {unread > 0 ? <span className="ml-1 rounded-full bg-clay-100 px-1.5 py-0.5 text-[13px] font-medium text-clay-600 tabular-nums">{unread} unread</span> : null}
            </div>
            <button
              type="button"
              onClick={markAll}
              disabled={unread === 0 || markingAll}
              className="inline-flex items-center gap-1 text-[13px] font-medium text-primary-700 hover:underline disabled:cursor-not-allowed disabled:text-ink-400 disabled:no-underline"
            >
              {markingAll ? <Spinner size={12} /> : <CheckCheck size={13} aria-hidden />}
              Mark all read
            </button>
          </div>
          <div className="scroll-thin max-h-[420px] overflow-y-auto">
            {loading && items.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-ink-500"><Spinner /> Chargement…</div>
            ) : error && items.length === 0 ? (
              <div className="px-4 py-6 text-center text-xs text-ink-500">
                Could not load notifications.{' '}
                <button type="button" className="font-medium text-primary-700 hover:underline" onClick={reload}>Réessayer</button>
              </div>
            ) : items.length === 0 ? (
              <EmptyState icon={BellOff} title="You're all caught up" description="Les nouvelles réservations, paiements et alertes apparaîtront ici." className="py-8" />
            ) : (
              <ul className="divide-y divide-ink-100">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => void openNotification(n)}
                      className={cn('flex w-full items-start gap-2.5 px-4 py-2.5 text-left transition-colors hover:bg-ink-100/60', !n.readAt && 'bg-primary-50/50')}
                    >
                      <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', SEVERITY_DOT[n.severity] ?? 'bg-ink-400', n.readAt && 'opacity-35')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={cn('block truncate text-[15px]', n.readAt ? 'font-medium text-ink-600' : 'font-medium text-ink-900')}>{n.title}</span>
                        {n.body ? <span className="mt-0.5 line-clamp-2 block text-xs text-ink-500">{n.body}</span> : null}
                        <span className="mt-1 block text-[13px] text-ink-400">{relativeTime(n.createdAt)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── User menu ───────────────────────── */

function UserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false), open);
  if (!user) return null;

  const handleLogout = async () => {
    setBusy(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          'flex items-center gap-2 rounded-lg border border-transparent py-1 pr-1.5 pl-1 transition-colors hover:border-ink-200 hover:bg-white',
          open && 'border-ink-200 bg-white',
        )}
      >
        <Avatar name={user.fullName} src={user.avatarUrl} size="sm" />
        <span className="hidden min-w-0 text-left md:block">
          <span className="block max-w-[140px] truncate text-xs leading-tight font-medium text-ink-900">{user.fullName}</span>
          <span className="block max-w-[140px] truncate text-[13px] leading-tight font-medium text-ink-500">{user.roles.map(roleLabel).join(', ')}</span>
        </span>
        <ChevronDown size={14} className="text-ink-400" aria-hidden />
      </button>
      {open ? (
        <div role="menu" className="animate-pop absolute right-0 z-50 mt-2 w-64 overflow-hidden rounded-xl border border-ink-200 bg-white shadow-xl shadow-ink-950/10">
          <div className="border-b border-ink-200/70 px-4 py-3">
            <div className="truncate text-[15px] font-medium text-ink-900">{user.fullName}</div>
            <div className="truncate text-xs text-ink-500">{user.email}</div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {user.roles.map((r) => (
                <Badge key={r} tone="primary">{roleLabel(r)}</Badge>
              ))}
              {user.mfaEnabled ? <Badge tone="success" icon={ShieldCheck}>Double vérification active</Badge> : null}
            </div>
          </div>
          <div className="p-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                navigate('/settings?tab=security');
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[15px] font-medium text-ink-700 hover:bg-ink-100"
            >
              <User size={15} className="text-ink-400" aria-hidden /> Mon profil et mes réglages
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={() => void handleLogout()}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[15px] font-medium text-danger-700 hover:bg-danger-100/60 disabled:opacity-60"
            >
              {busy ? <Spinner size={14} /> : <LogOut size={15} aria-hidden />} Se déconnecter
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Global search palette ───────────────────────── */

type SearchRow =
  | { group: 'Réservations'; key: string; to: string; primary: string; secondary: string; right?: ReactNode }
  | { group: 'Clients'; key: string; to: string; primary: string; secondary: string; right?: ReactNode }
  | { group: 'Logements'; key: string; to: string; primary: string; secondary: string; right?: ReactNode }
  | { group: 'Interventions'; key: string; to: string; primary: string; secondary: string; right?: ReactNode };

function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const debounced = useDebounced(q.trim(), 220);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const enabled = open && can('search:use') && debounced.length >= 2;

  useEffect(() => {
    if (open) {
      setQ('');
      setActive(0);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const { data, loading, error } = useAsync(() => api<SearchResults>('/search', { query: { q: debounced } }), [debounced], { enabled });

  const rows = useMemo<SearchRow[]>(() => {
    if (!data) return [];
    const out: SearchRow[] = [];
    for (const r of data.reservations) {
      out.push({
        group: 'Réservations',
        key: `r-${r.id}`,
        to: `/reservations/${r.id}`,
        primary: `${r.guest.firstName} ${r.guest.lastName}`,
        secondary: `${r.reference} · ${r.unitType.name.fr || r.unitType.name.en} · ${formatDate(r.checkIn)} → ${formatDate(r.checkOut)}`,
        right: <ReservationStatusBadge status={r.status} />,
      });
    }
    for (const g of data.guests) {
      out.push({
        group: 'Clients',
        key: `g-${g.id}`,
        to: `/guests/${g.id}`,
        primary: `${g.firstName} ${g.lastName}`,
        secondary: [g.email || g.emailMasked, g.phone || g.phoneMasked, g.country].filter(Boolean).join(' · ') || 'Fiche client',
        right: g.vip ? <Badge tone="warn">VIP</Badge> : undefined,
      });
    }
    for (const u of data.units) {
      out.push({
        group: 'Logements',
        key: `u-${u.id}`,
        to: `/inventory?tab=units&search=${encodeURIComponent(u.code)}`,
        primary: u.code,
        secondary: `${u.unitTypeName.fr || u.unitTypeName.en} · ${titleCase(u.status)}`,
      });
    }
    for (const t of data.tickets) {
      out.push({
        group: 'Interventions',
        key: `t-${t.id}`,
        to: `/maintenance?search=${encodeURIComponent(t.title)}`,
        primary: t.title,
        secondary: `Intervention · ${titleCase(t.status)}`,
      });
    }
    return out;
  }, [data]);

  useEffect(() => {
    setActive(0);
  }, [data]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (rows.length ? (a + 1) % rows.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (rows.length ? (a - 1 + rows.length) % rows.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[active];
      if (row) go(row.to);
    }
  };

  let lastGroup = '';

  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center px-3 pt-[6vh] sm:px-4 sm:pt-[10vh]" role="dialog" aria-modal="true" aria-label="Recherche">
      <div className="animate-fade-in absolute inset-0 bg-ink-950/45 backdrop-blur-[2px]" onClick={onClose} aria-hidden />
      <div className="animate-pop relative flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] bg-white shadow-2xl sm:max-h-[76vh]">
        <div className="px-5 pt-5 sm:px-6 sm:pt-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[22px] font-medium tracking-tight text-ink-900">Chercher</h2>
              <p className="mt-0.5 text-[15px] text-ink-500">Un client, une réservation ou un logement.</p>
            </div>
            <button type="button" onClick={onClose} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-ink-100 px-4 text-[15px] font-medium text-ink-700 hover:bg-ink-200" aria-label="Fermer la recherche">
              <X size={16} aria-hidden /> Fermer
            </button>
          </div>
          <label className="mt-4 flex h-16 items-center gap-3 rounded-2xl bg-canvas px-4 ring-primary-500/40 transition-shadow focus-within:shadow-[inset_0_0_0_2px_#173D68]">
            <Search size={22} className="shrink-0 text-ink-500" aria-hidden />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={can('search:use') ? 'Ex. : Dupont, LJ-2026, 0612…' : 'La recherche n\'est pas disponible pour votre rôle'}
              disabled={!can('search:use')}
              className="h-full min-w-0 flex-1 bg-transparent text-[18px] text-ink-900 outline-none placeholder:text-ink-400"
              aria-label="Rechercher"
              role="combobox"
              aria-expanded={rows.length > 0}
              aria-controls="search-results"
            />
            {q ? (
              <button type="button" onClick={() => { setQ(''); inputRef.current?.focus(); }} className="inline-flex h-9 shrink-0 items-center rounded-full px-3 text-[14px] font-medium text-ink-600 hover:bg-white" aria-label="Effacer le texte">
                Effacer
              </button>
            ) : null}
          </label>
        </div>
        <div ref={listRef} id="search-results" className="scroll-thin mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-3 sm:px-4" role="listbox">
          {!can('search:use') ? (
            <EmptyState icon={Search} title="Votre rôle ne permet pas la recherche" description="Vous pouvez ouvrir chaque page depuis le menu." className="py-8" />
          ) : q.trim().length < 2 ? (
            <div className="px-2 pb-2">
              <p className="text-[15px] font-medium text-ink-700">Vous pouvez écrire :</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                {([
                  { icon: User, bg: 'bg-[#E2F0CC]', title: 'Le nom du client', ex: 'Ex. : Dupont', fill: '' },
                  { icon: CalendarDays, bg: 'bg-[#FCF1D2]', title: 'Le numéro de réservation', ex: 'Ex. : LJ-2026-000004', fill: 'LJ-' },
                  { icon: BedDouble, bg: 'bg-[#E4DCFB]', title: 'Le code du logement', ex: 'Ex. : B-G-001', fill: '' },
                ] as const).map((t) => (
                  <button
                    key={t.title}
                    type="button"
                    onClick={() => { if (t.fill) setQ(t.fill); inputRef.current?.focus(); }}
                    className={cn('flex items-center gap-3 rounded-2xl p-4 text-left transition-transform hover:-translate-y-0.5 sm:flex-col sm:items-start', t.bg)}
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-white text-ink-900"><t.icon size={20} aria-hidden /></span>
                    <span>
                      <span className="block text-[16px] font-medium text-ink-900">{t.title}</span>
                      <span className="block text-[14px] text-ink-600">{t.ex}</span>
                    </span>
                  </button>
                ))}
              </div>
              <p className="mt-4 text-[15px] text-ink-500">Les résultats apparaissent dès 2 lettres. Le téléphone et l'e-mail du client marchent aussi.</p>
            </div>
          ) : loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-10 text-[15px] text-ink-500"><Spinner /> Recherche en cours…</div>
          ) : error ? (
            <div className="px-4 py-10 text-center text-[16px] text-ink-600">La recherche n'a pas marché. Réessayez dans un instant.</div>
          ) : rows.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-[17px] font-medium text-ink-900">Rien trouvé pour « {debounced} »</p>
              <p className="mt-1 text-[15px] text-ink-500">Vérifiez l'orthographe, ou essayez le téléphone ou le numéro de réservation.</p>
            </div>
          ) : (
            rows.map((row, idx) => {
              const showGroup = row.group !== lastGroup;
              lastGroup = row.group;
              const Icon = row.group === 'Réservations' ? CalendarDays : row.group === 'Clients' ? User : row.group === 'Logements' ? BedDouble : Ticket;
              return (
                <div key={row.key}>
                  {showGroup ? <div className="px-2 pt-3 pb-1.5 text-[14px] font-medium text-ink-500">{row.group}</div> : null}
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === active}
                    data-idx={idx}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => go(row.to)}
                    className={cn('flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors', idx === active ? 'bg-canvas' : 'hover:bg-canvas/60')}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-ink-100 text-ink-700"><Icon size={18} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-medium text-ink-900">{row.primary}</span>
                      <span className="block truncate text-[14px] text-ink-500">{row.secondary}</span>
                    </span>
                    {row.right}
                  </button>
                </div>
              );
            })
          )}
        </div>
        {rows.length > 0 ? (
          <div className="flex items-center justify-between gap-3 border-t border-ink-200/70 px-5 py-3 text-[14px] text-ink-500 sm:px-6">
            <span>Cliquez sur un résultat pour l'ouvrir.</span>
            <span className="hidden items-center gap-1.5 sm:inline-flex">Clavier : ↑ ↓ puis <CornerDownLeft size={13} aria-hidden /> Entrée</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ───────────────────────── Phone: menu bar at the bottom ───────────────────────── */

const BOTTOM_TABS: { to: string; label: string; icon: LucideIcon; permission: Permission | Permission[]; isActive: (p: string) => boolean }[] = [
  { to: '/', label: 'Accueil', icon: LayoutDashboard, permission: 'overview:read', isActive: (p) => p === '/' },
  { to: '/reservations', label: 'Réservations', icon: CalendarDays, permission: 'reservations:read', isActive: (p) => p === '/reservations' || (p.startsWith('/reservations/') && !p.startsWith('/reservations/calendar')) },
  { to: '/reservations/calendar', label: 'Calendrier', icon: CalendarRange, permission: 'reservations:read', isActive: (p) => p.startsWith('/reservations/calendar') },
];

function BottomNav({ onMore, moreOpen }: { onMore: () => void; moreOpen: boolean }) {
  const { can } = useAuth();
  const location = useLocation();
  const tabs = BOTTOM_TABS.filter((t) => can(t.permission));
  const inTabs = tabs.some((t) => t.isActive(location.pathname));
  const cell = 'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-2xl py-1.5 text-[14px] leading-none tracking-[-0.02em] transition-colors';
  const pill = (on: boolean) => cn('grid h-8 w-14 place-items-center rounded-full transition-colors duration-200', on ? 'bg-[#C9BBF7] text-ink-900' : 'text-ink-600');
  return (
    <nav aria-label="Menu" className="fixed inset-x-0 bottom-0 z-[60] border-t border-ink-100 bg-white/95 px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
      <ul className="mx-auto flex max-w-lg items-stretch">
        {tabs.map((t) => {
          const on = t.isActive(location.pathname);
          const Icon = t.icon;
          return (
            <li key={t.to} className="flex min-w-0 flex-1">
              <Link to={t.to} aria-current={on ? 'page' : undefined} className={cn(cell, on ? 'text-ink-900' : 'text-ink-600')}>
                <span className={pill(on)}><Icon size={21} strokeWidth={1.7} aria-hidden /></span>
                <span className="max-w-full truncate">{t.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="flex min-w-0 flex-1">
          <button type="button" onClick={onMore} aria-expanded={moreOpen} className={cn(cell, moreOpen || !inTabs ? 'text-ink-900' : 'text-ink-600')}>
            <span className={pill(moreOpen || !inTabs)}><Menu size={21} strokeWidth={1.7} aria-hidden /></span>
            <span>Plus</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

/* ───────────────────────── Topbar & Shell ───────────────────────── */

function Greeting() {
  const user = useSessionUser();
  const today = todayInTz(user.property.timezone);
  const ov = useAsync(() => api<OverviewData>('/overview', { query: { from: today, to: today } }), [today]);
  const h = Number(new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', hour12: false, timeZone: user.property.timezone }).format(new Date()));
  const first = user.fullName.split(/\s+/)[0] ?? '';
  const k = ov.data?.kpis;
  return (
    <div>
      <h1 className="truncate text-[clamp(1.6rem,3vw,2.75rem)] leading-tight font-medium tracking-tight text-ink-900">{h >= 18 ? 'Bonsoir' : 'Bonjour'}, Lunja</h1>
      <p className="mt-1 hidden truncate text-[16px] text-ink-500 sm:block">
        {formatDateLong(today)}
        {k ? ` · ${k.arrivalsToday} arrivée(s), ${k.inHouseToday} client(s) sur place` : ''}
      </p>
    </div>
  );
}

function Topbar({ onOpenMenu, onOpenSearch }: { onOpenMenu: () => void; onOpenSearch: () => void }) {
  const location = useLocation();
  const page = resolvePage(location.pathname);
  const { can } = useAuth();
  const guide = useGuide();
  return (
    <header className="relative z-40 flex min-h-[64px] items-center gap-3 bg-canvas px-4 pt-4 sm:px-6 lg:px-8 lg:pt-7">
      <button
        type="button"
        onClick={onOpenMenu}
        className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-700 hover:bg-white md:inline-flex lg:hidden"
        aria-label="Ouvrir le menu"
      >
        <Menu size={19} aria-hidden />
      </button>
      <div className="min-w-0 flex-1">
        {location.pathname === '/' ? <Greeting /> : <span className="block truncate text-[16px] text-ink-500 lg:hidden">{page.title}</span>}
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2" data-tour="topbar-tools">
        {can('search:use') ? (
          <button
            type="button"
            onClick={onOpenSearch}
            data-tour="global-search"
            className="hidden h-14 w-56 items-center gap-3 rounded-full bg-white px-5 text-left text-[16px] text-ink-400 transition-colors hover:text-ink-600 2xl:flex 2xl:w-72"
            aria-label="Ouvrir la recherche"
          >
            <Search size={20} aria-hidden />
            <span className="flex-1 truncate">Chercher…</span>
          </button>
        ) : null}
        {can('search:use') ? (
          <button type="button" onClick={onOpenSearch} className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white text-ink-700 hover:bg-ink-100 sm:h-12 sm:w-12 2xl:hidden" aria-label="Rechercher">
            <Search size={19} aria-hidden />
          </button>
        ) : null}
        <div data-tour="guide-buttons" className="hidden items-center gap-1 rounded-full bg-[#E2F0CC] p-1.5 2xl:flex">
          <button type="button" onClick={guide.startTour} className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-4 text-[15px] font-medium text-ink-900 hover:bg-ink-100">
            <GraduationCap size={18} aria-hidden /> Visite
          </button>
          <button type="button" onClick={() => guide.setChatOpen(!guide.chatOpen)} className="inline-flex h-11 items-center rounded-full px-4 text-[15px] font-medium text-ink-900 hover:bg-white/60">
            Aide
          </button>
        </div>
        <Link to="/contact-messages" className="hidden h-14 w-14 items-center justify-center rounded-full bg-white text-ink-900 hover:bg-ink-100 2xl:inline-flex" aria-label="Messages">
          <MessageSquare size={21} strokeWidth={1.7} aria-hidden />
        </Link>
        <NotificationsMenu />
        {can('reservations:write') ? (
          <Link to="/reservations?new=1" data-tour="new-booking" aria-label="Nouvelle réservation" className="inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded-full bg-ink-900 text-[16px] font-medium text-white hover:bg-ink-800 sm:h-12 sm:w-12 xl:h-14 xl:w-auto xl:px-7">
            <Plus size={20} aria-hidden /> <span className="hidden xl:inline">Nouvelle réservation</span>
          </Link>
        ) : null}
      </div>
    </header>
  );
}

export function Shell() {
  const [mobileNav, setMobileNav] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const location = useLocation();

  const openSearch = useCallback(() => setSearchOpen(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setMobileNav(false);
  }, [location.pathname]);

  return (
    <GuideProvider>
    <div className="min-h-screen bg-canvas">
      <aside className="fixed inset-y-5 left-5 z-40 hidden w-[17rem] overflow-hidden rounded-[30px] bg-white lg:block" data-tour="nav-sidebar">
        <SidebarContent />
      </aside>

      {mobileNav ? (
        <div className="fixed inset-0 z-[80] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="animate-fade-in absolute inset-0 bg-ink-950/50" onClick={() => setMobileNav(false)} aria-hidden />
          <aside className="animate-sheet-up absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col overflow-hidden rounded-t-[30px] bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl md:animate-drawer-left md:inset-y-0 md:right-auto md:left-0 md:h-full md:max-h-none md:w-[272px] md:max-w-[85vw] md:rounded-none">
            <span aria-hidden className="mx-auto mt-3 block h-1.5 w-12 shrink-0 rounded-full bg-ink-200 md:hidden" />
            <button
              type="button"
              onClick={() => setMobileNav(false)}
              className="absolute top-4 right-3 inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-600 hover:bg-canvas"
              aria-label="Fermer le menu"
            >
              <X size={19} aria-hidden />
            </button>
            <SidebarContent onNavigate={() => setMobileNav(false)} />
          </aside>
        </div>
      ) : null}

      <BottomNav onMore={() => setMobileNav(true)} moreOpen={mobileNav} />

      <div className="flex min-h-screen flex-col lg:pl-[19rem]">
        <Topbar onOpenMenu={() => setMobileNav(true)} onOpenSearch={openSearch} />
        <main className="w-full flex-1 px-4 py-5 max-md:pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:py-6" data-tour="page-content">
          <Outlet />
        </main>
      </div>

      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <GuideDock />
    </div>
    </GuideProvider>
  );
}

export { User as UserIcon };
