import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { CalendarCheck, ChevronDown, Globe, Menu, X } from 'lucide-react';
import { LOCALES, type Locale } from '@lunja/contracts';
import { useI18n } from '../i18n';
import { cn } from '../lib/cn';

export function LunjaLogo({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden>
        <rect width="40" height="40" rx="12" fill={inverted ? '#c2deef' : '#0f1b37'} />
        <circle cx="26.5" cy="13" r="5" fill="#f0b27a" />
        <path d="M7 23.5c4.2-3.2 8.5-3.2 12.7 0s8.5 3.2 12.8 0" stroke={inverted ? '#0f1b37' : '#ffffff'} strokeWidth="2.6" fill="none" strokeLinecap="round" />
        <path d="M7 30c4.2-3.2 8.5-3.2 12.7 0s8.5 3.2 12.8 0" stroke={inverted ? '#0f1b37' : '#c2deef'} strokeWidth="2.6" fill="none" strokeLinecap="round" opacity="0.75" />
      </svg>
      <span className="flex flex-col leading-none">
        <span className="font-display text-[1.28rem] font-semibold tracking-[-0.02em]">Lunja Village</span>
        <span className="mt-1 text-[0.6rem] font-bold tracking-[0.2em] uppercase opacity-60">Imi Ouaddar · Taghazout</span>
      </span>
    </span>
  );
}

export function Header() {
  const { t, locale, setLocale } = useI18n();
  const { pathname } = useLocation();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [langOpen, setLangOpen] = useState(false);
  const overlay = pathname === '/' && !scrolled && !menuOpen;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setLangOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const links = [
    { to: '/stay', label: t.nav.stay },
    { to: '/experiences', label: t.nav.experiences },
    { to: '/activities', label: t.nav.activities },
    { to: '/gallery', label: t.nav.gallery },
    { to: '/contact', label: t.nav.contact },
  ];

  return (
    <>
      <a href="#main" className="skip-link">
        {t.nav.skip}
      </a>
      <header className="site-header" data-mode={overlay ? 'overlay' : 'solid'}>
        <div className="wrap flex h-[4.5rem] items-center justify-between gap-4 lg:h-20">
          <Link to="/" aria-label={t.nav.brandHome} className="shrink-0">
            <LunjaLogo />
          </Link>

          <nav className="hidden items-center lg:flex" aria-label={t.nav.primary}>
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} className="nav-link">
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-1.5">
            {/* Language switcher */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setLangOpen((o) => !o)}
                aria-expanded={langOpen}
                aria-haspopup="listbox"
                aria-label={t.nav.language}
                className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-bold tracking-wide hover:bg-current/5"
              >
                <Globe size={15} aria-hidden />
                {locale.toUpperCase()}
                <ChevronDown size={13} aria-hidden className={cn('transition-transform', langOpen && 'rotate-180')} />
              </button>
              {langOpen ? (
                <>
                  <button type="button" className="fixed inset-0 z-30 cursor-default" aria-label={t.common.close} tabIndex={-1} onClick={() => setLangOpen(false)} />
                  <ul
                    role="listbox"
                    aria-label={t.nav.language}
                    className="animate-pop-in absolute end-0 z-40 mt-2 w-44 overflow-hidden rounded-2xl border border-navy-900/10 bg-white p-1.5 text-navy-900 shadow-2xl"
                  >
                    {LOCALES.map((code: Locale) => (
                      <li key={code} role="option" aria-selected={code === locale}>
                        <button
                          type="button"
                          onClick={() => {
                            setLocale(code);
                            setLangOpen(false);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-semibold hover:bg-sand-100',
                            code === locale && 'bg-sand-100 text-clay-600',
                          )}
                        >
                          {t.langNames[code]}
                          <span className="text-[11px] font-bold tracking-widest opacity-60 uppercase">{code}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </div>

            <Link
              to="/manage"
              className={cn(
                'hidden h-10 items-center rounded-full px-3 text-[13px] font-semibold xl:inline-flex',
                overlay ? 'text-white/85 hover:bg-white/10' : 'text-navy-900/70 hover:bg-navy-900/5',
              )}
            >
              {t.nav.manage}
            </Link>
            <Link to="/book" className={cn('btn btn-sm hidden sm:inline-flex', overlay ? 'btn-light' : 'btn-clay')}>
              <CalendarCheck size={15} aria-hidden />
              {t.nav.bookNow}
            </Link>

            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label={t.nav.openMenu}
              aria-expanded={menuOpen}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full hover:bg-current/5 lg:hidden"
            >
              <Menu size={21} aria-hidden />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile menu */}
      {menuOpen ? (
        <div className="fixed inset-0 z-[70] lg:hidden" role="dialog" aria-modal="true" aria-label={t.nav.mobile}>
          <div className="animate-fade-in absolute inset-0 bg-navy-950/60" onClick={() => setMenuOpen(false)} aria-hidden />
          <div className="animate-rise-in absolute inset-y-0 end-0 flex w-[min(360px,90vw)] flex-col bg-navy-900 text-white shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4">
              <LunjaLogo />
              <button type="button" onClick={() => setMenuOpen(false)} aria-label={t.nav.closeMenu} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10">
                <X size={20} aria-hidden />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-5 pt-2" aria-label={t.nav.mobile}>
              {links.map((l) => (
                <NavLink
                  key={l.to}
                  to={l.to}
                  className={({ isActive }) =>
                    cn(
                      'block border-b border-white/10 py-3.5 font-display text-2xl tracking-tight',
                      isActive ? 'text-sky-300 italic' : 'text-white hover:text-sky-300',
                    )
                  }
                >
                  {l.label}
                </NavLink>
              ))}
              <NavLink to="/manage" className="block py-3.5 text-sm font-semibold text-white/80 hover:text-white">
                {t.nav.manage}
              </NavLink>
            </nav>
            <div className="space-y-3 border-t border-white/10 p-5">
              <Link to="/book" className="btn btn-clay w-full">
                <CalendarCheck size={16} aria-hidden />
                {t.nav.bookNow}
              </Link>
              <div className="flex gap-2">
                {LOCALES.map((code: Locale) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLocale(code)}
                    className={cn(
                      'flex-1 rounded-full border px-2 py-1.5 text-xs font-bold',
                      code === locale ? 'border-sky-300 bg-sky-300/15 text-sky-300' : 'border-white/20 text-white/70',
                    )}
                  >
                    {t.langNames[code]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
