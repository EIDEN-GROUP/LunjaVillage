import { Link } from 'react-router-dom';
import { ArrowRight, BedDouble, Users } from 'lucide-react';
import type { PublicUnitType } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { fill, formatMoney, plural } from '../lib/format';
import { cn } from '../lib/cn';
import { Reveal } from './Reveal';

/** Editorial card for one accommodation category. */
export function UnitCard({ unit, index = 0, showPrice = true, className }: { unit: PublicUnitType; index?: number; showPrice?: boolean; className?: string }) {
  const { t, locale } = useI18n();
  const name = pick(unit.name, locale);
  const photo = unit.photos[0] ?? '/images/bungalow-garden.svg';

  return (
    <Reveal as="article" delay={(index % 3) * 90} className={cn('h-full', className)}>
      <Link
        to={`/stay/${unit.slug}`}
        className="card group flex h-full flex-col overflow-hidden transition-[transform,box-shadow] duration-500 hover:-translate-y-1 hover:shadow-[0_34px_70px_-38px_rgba(10,19,41,0.55)]"
        aria-label={`${name} — ${t.common.viewAndBook}`}
      >
        <div className="relative aspect-[4/3] overflow-hidden bg-sand-100">
          <img
            src={photo}
            alt={name}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.06]"
          />
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-navy-950/45 to-transparent" aria-hidden />
          <div className="absolute start-3 top-3 flex flex-wrap gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-navy-900 backdrop-blur">
              <Users size={12} aria-hidden /> {plural(locale, unit.maxOccupancy, t.common.personsUpTo)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-navy-900 backdrop-blur">
              <BedDouble size={12} aria-hidden /> {plural(locale, unit.bedrooms, t.common.bedroomsCount)}
            </span>
          </div>
          {unit.sizeSqm ? (
            <span className="absolute end-3 top-3 rounded-full bg-navy-900/75 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur">{fill(t.stayDetail.sqm, { n: unit.sizeSqm })}</span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col p-5 sm:p-6">
          <h3 className="display text-[1.6rem] leading-[1.1] text-navy-900">{name}</h3>
          <p className="mt-2 line-clamp-2 text-[0.92rem] leading-relaxed text-ink-600">{pick(unit.shortDesc, locale)}</p>
          <div className="mt-5 flex items-end justify-between gap-3 border-t border-navy-900/8 pt-4">
            {showPrice ? (
              <div>
                <span className="block text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.common.from}</span>
                <span className="font-display text-[1.45rem] leading-none font-semibold text-navy-900">
                  {formatMoney(unit.baseRateMinor, unit.currency || 'MAD', locale)}
                  <span className="ms-1 font-sans text-xs font-semibold text-ink-500">{t.common.perNight}</span>
                </span>
              </div>
            ) : <span />}
            <span className="link-arrow text-[13px] font-bold">
              {t.common.viewAndBook}
              <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
            </span>
          </div>
        </div>
      </Link>
    </Reveal>
  );
}
