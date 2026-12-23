import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** Editorial section heading: eyebrow + serif display title with an italic accent + lead paragraph. */
export function SectionHeading({
  eyebrow,
  before,
  accent,
  after,
  lead,
  align = 'start',
  onDark = false,
  className,
  children,
}: {
  eyebrow?: string;
  before: string;
  accent?: string;
  after?: string;
  lead?: string;
  align?: 'start' | 'center';
  onDark?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('max-w-3xl', align === 'center' && 'mx-auto text-center', className)}>
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h2 className={cn('display mt-4 text-[clamp(2rem,4.2vw,3.4rem)]', onDark ? 'text-white' : 'text-navy-900')}>
        {before}
        {accent ? <em className={cn('italic-accent italic', onDark ? 'text-sky-300' : 'text-clay-500')}>{accent}</em> : null}
        {after}
      </h2>
      {lead ? <p className={cn('lead mt-5', onDark ? 'text-sand-100/75' : 'text-ink-600')}>{lead}</p> : null}
      {children}
    </div>
  );
}
