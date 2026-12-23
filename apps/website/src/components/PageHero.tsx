import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** Inner-page hero: deep Atlantic navy band with editorial serif title. */
export function PageHero({
  eyebrow,
  before,
  accent,
  after,
  lead,
  children,
  image,
  size = 'md',
  className,
}: {
  eyebrow?: string;
  before: string;
  accent?: string;
  after?: string;
  lead?: string;
  children?: ReactNode;
  image?: string;
  size?: 'md' | 'lg' | 'sm';
  className?: string;
}) {
  return (
    <section className={cn('on-dark relative overflow-hidden bg-navy-900 text-white', className)}>
      {image ? (
        <>
          <img src={image} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover opacity-35" />
          <div className="absolute inset-0 bg-gradient-to-b from-navy-950/80 via-navy-900/80 to-navy-900" aria-hidden />
        </>
      ) : (
        <>
          <div className="bg-dots pointer-events-none absolute inset-0 opacity-40" aria-hidden />
          <div className="pointer-events-none absolute -top-40 end-[-10%] h-[420px] w-[420px] rounded-full bg-sky-300/15 blur-3xl" aria-hidden />
          <div className="pointer-events-none absolute -bottom-48 start-[-8%] h-[380px] w-[380px] rounded-full bg-clay-500/25 blur-3xl" aria-hidden />
        </>
      )}
      <div className={cn('wrap relative', size === 'lg' ? 'pt-36 pb-20 sm:pt-44 sm:pb-28' : size === 'sm' ? 'pt-28 pb-12 sm:pt-32 sm:pb-14' : 'pt-32 pb-16 sm:pt-40 sm:pb-20')}>
        {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
        <h1 className={cn('display mt-4 max-w-4xl', size === 'sm' ? 'text-[clamp(2rem,4.4vw,3.2rem)]' : 'text-[clamp(2.4rem,5.4vw,4.4rem)]')}>
          {before}
          {accent ? <em className="italic-accent text-sky-300 italic">{accent}</em> : null}
          {after}
        </h1>
        {lead ? <p className="lead mt-5 max-w-2xl text-sand-100/75">{lead}</p> : null}
        {children}
      </div>
    </section>
  );
}
