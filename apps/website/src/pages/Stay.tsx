import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, CalendarX2, Percent, UtensilsCrossed } from 'lucide-react';
import { MEAL_PLAN_LABELS } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useRatePlans, useUnitTypes } from '../lib/content';
import { fill, formatMoney } from '../lib/format';
import { PageHero } from '../components/PageHero';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { ErrorBlock, Skeleton } from '../components/States';
import { UnitCard } from '../components/UnitCard';

export default function StayPage() {
  const { t, locale } = useI18n();
  usePageMeta(t.meta.stay.title, t.meta.stay.description);
  const { data: unitTypes, loading, error, reload } = useUnitTypes();
  const { data: ratePlans } = useRatePlans();

  return (
    <>
      <PageHero
        eyebrow={t.stay.hero.eyebrow}
        before={t.stay.hero.titleBefore}
        accent={t.stay.hero.titleAccent}
        after={t.stay.hero.titleAfter}
        lead={t.stay.hero.lead}
        image="/images/apartment-sea.svg"
        size="md"
      />

      <section className="bg-sand-50 py-16 sm:py-20">
        <div className="wrap">
          <p className="lead max-w-3xl text-ink-600">{t.stay.intro}</p>

          {error && !unitTypes ? (
            <ErrorBlock error={error} title={t.stay.errorText} onRetry={reload} className="mt-10" />
          ) : loading && !unitTypes ? (
            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="card overflow-hidden">
                  <Skeleton className="aspect-[4/3] rounded-none" />
                  <div className="space-y-3 p-6">
                    <Skeleton className="h-7 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {(unitTypes ?? []).map((unit, i) => (
                <UnitCard key={unit.id} unit={unit} index={i} />
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="bg-white py-20 sm:py-24">
        <div className="wrap">
          <SectionHeading eyebrow={t.stay.rates.eyebrow} before={t.stay.rates.title.split(' ')[0] ?? ''} accent={t.stay.rates.title.split(' ').slice(1).join(' ')} lead={t.stay.rates.lead} />
          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {(ratePlans ?? []).map((plan, i) => {
              const name = pick(plan.name, locale);
              const meta = [
                plan.mealPlan !== 'room_only' ? { Icon: UtensilsCrossed, text: MEAL_PLAN_LABELS[plan.mealPlan] } : null,
                plan.refundable
                  ? { Icon: BadgeCheck, text: fill(t.stay.rates.cancellationHours, { hours: plan.cancellationHours }) }
                  : { Icon: CalendarX2, text: t.stay.rates.noCancellation },
                plan.modifierPercent !== 0
                  ? { Icon: Percent, text: `${plan.modifierPercent > 0 ? '+' : ''}${plan.modifierPercent}%` }
                  : plan.adjustmentMinor > 0
                    ? { Icon: Percent, text: `+${formatMoney(plan.adjustmentMinor, 'MAD', locale)}${t.common.perNight}` }
                    : { Icon: Percent, text: t.common.from },
              ].filter(Boolean) as { Icon: typeof Percent; text: string }[];

              return (
                <Reveal key={plan.id} delay={i * 70} className="h-full">
                  <article className="card-soft flex h-full flex-col p-6">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-sky-300">
                      {plan.refundable ? <BadgeCheck size={18} aria-hidden /> : <CalendarX2 size={18} aria-hidden />}
                    </span>
                    <h3 className="display mt-4 text-[1.3rem] leading-tight text-navy-900">{name}</h3>
                    <p className="mt-2 flex-1 text-[13px] leading-relaxed text-ink-600">{pick(plan.description, locale)}</p>
                    <ul className="mt-4 space-y-1.5 border-t border-navy-900/8 pt-4 text-[12.5px] text-ink-600">
                      {meta.map((m) => (
                        <li key={m.text} className="flex items-center gap-2">
                          <m.Icon size={13} className="shrink-0 text-clay-500" aria-hidden />
                          {m.text}
                        </li>
                      ))}
                    </ul>
                  </article>
                </Reveal>
              );
            })}
          </div>
          <p className="mt-6 text-[12.5px] text-ink-500">{t.stay.rates.note}</p>
          <div className="mt-8">
            <Link to="/book" className="btn btn-clay">
              {t.common.bookNow}
              <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
