import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, type LucideIcon } from './icons';

/*
 * Building blocks of the Eiden Group workspace look:
 * colour cards with a cut corner holding a round arrow, white panels whose title sits in a tab,
 * and striped bars for the week's numbers.
 */

type Icon = LucideIcon;

const CANVAS = 'var(--color-canvas)';
const R = 24; // radius of the cut corner

/** Round arrow in the cut corner of a card or next to a panel title. */
export function RoundLink({ to, label, dark = false }: { to: string; label: string; dark?: boolean }) {
  return (
    <Link
      to={to}
      aria-label={label}
      title={label}
      className={`grid h-12 w-12 place-items-center rounded-full border-[1.5px] border-ink-900 transition-colors ${dark ? 'bg-ink-900 text-white hover:bg-ink-700' : 'bg-white text-ink-900 hover:bg-ink-900 hover:text-white'}`}
    >
      <ArrowUpRight size={20} aria-hidden />
    </Link>
  );
}

/** A colour card whose top-right corner is cut out to hold a round arrow. */
export function NotchCard({
  bg,
  ink,
  icon: I,
  mark,
  title,
  to,
  linkLabel,
  children,
}: {
  bg: string;
  ink: string;
  icon: Icon;
  /** Replaces the icon chip, e.g. a channel logo. */
  mark?: ReactNode;
  title: string;
  to: string;
  linkLabel: string;
  children: ReactNode;
}) {
  const cut = 70;
  return (
    <article className="relative min-h-[212px] rounded-[26px] p-5 pr-6" style={{ background: bg, color: ink }}>
      {/* the cut: page colour square with a rounded inner corner, plus two small curves so the card corners stay round */}
      <span aria-hidden className="absolute top-0 right-0" style={{ width: cut, height: cut, background: CANVAS, borderBottomLeftRadius: R }} />
      <span aria-hidden className="absolute top-0" style={{ right: cut, width: R, height: R, background: `radial-gradient(circle at 0 100%, transparent ${R - 0.5}px, ${CANVAS} ${R}px)` }} />
      <span aria-hidden className="absolute right-0" style={{ top: cut, width: R, height: R, background: `radial-gradient(circle at 0 100%, transparent ${R - 0.5}px, ${CANVAS} ${R}px)` }} />
      <span className="absolute top-1 right-1">
        <RoundLink to={to} label={linkLabel} />
      </span>

      <div className="flex items-center gap-3 pr-16">
        {mark ?? (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-ink-900 text-white">
            <I size={22} aria-hidden />
          </span>
        )}
        <h3 className="text-[17px] leading-tight font-semibold">{title}</h3>
      </div>
      <div className="mt-4">{children}</div>
    </article>
  );
}

/** A white panel whose title sits in a tab on its top-left edge; actions sit on the page beside the tab. */
export function TabPanel({
  icon: I,
  title,
  action,
  children,
  className = '',
}: {
  icon: Icon;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`flex min-w-0 flex-col ${className}`}>
      <div className="flex items-end gap-3">
        <div className="relative flex min-w-0 items-center gap-3 rounded-t-[26px] bg-white py-3 pr-5 pl-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#F9D3CB] text-ink-900">
            <I size={20} aria-hidden />
          </span>
          <h2 className="text-[18px] leading-tight font-semibold text-ink-900">{title}</h2>
          <span
            aria-hidden
            className="absolute bottom-0"
            style={{ right: -R, width: R, height: R, background: `radial-gradient(circle at 100% 0, transparent ${R - 0.5}px, #fff ${R}px)` }}
          />
        </div>
        {action ? <div className="ml-auto shrink-0 pb-2">{action}</div> : null}
      </div>
      <div className="flex-1 rounded-tr-[26px] rounded-b-[26px] bg-white p-5 sm:p-6">{children}</div>
    </section>
  );
}

/** Striped bar fill; a solid colour for the bar that matters (today). */
export function stripes(color: string, solid = false): string {
  if (solid) return color;
  return `repeating-linear-gradient(135deg, ${color} 0 7px, color-mix(in srgb, ${color} 62%, white) 7px 13px)`;
}
