import { Link } from 'react-router-dom';
import { ArrowRight, Check, Info } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { PageHero } from '../components/PageHero';
import { Reveal } from '../components/Reveal';

const ITEMS = [
  { key: 'surf', image: '/images/surf.svg' },
  { key: 'aquapark', image: '/images/aquapark.svg' },
  { key: 'pools', image: '/images/resort-pool.svg' },
  { key: 'dining', image: '/images/dining.svg' },
  { key: 'wellness', image: '/images/yoga.svg' },
] as const;

export default function ActivitiesPage() {
  const { t } = useI18n();
  usePageMeta(t.meta.activities.title, t.meta.activities.description);

  return (
    <>
      <PageHero
        eyebrow={t.activities.hero.eyebrow}
        before={t.activities.hero.titleBefore}
        accent={t.activities.hero.titleAccent}
        after={t.activities.hero.titleAfter}
        lead={t.activities.hero.lead}
        image="/images/surf.svg"
      />

      <section className="bg-sand-50 py-12 sm:py-16">
        <div className="wrap">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-navy-900/8 bg-white px-5 py-4">
            <div className="flex items-start gap-3 text-[13px] leading-relaxed text-ink-600">
              <Info size={17} className="mt-0.5 shrink-0 text-clay-500" aria-hidden />
              <p><strong className="font-bold text-navy-900">{t.activities.noteTitle}.</strong> {t.activities.note}</p>
            </div>
            <Link to="/contact" className="link-arrow text-[13px] font-bold">
              {t.activities.noteCta}
              <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </section>

      {ITEMS.map((it, idx) => {
        const item = (t.activities.items as unknown as Record<string, {
          tag: string; title: string; imageAlt: string; lead: string; paragraphs: string[]; tips: string[];
        }>)[it.key];
        const reversed = idx % 2 === 1;
        const wide = it.key === 'pools';
        return (
          <section key={it.key} id={it.key} className={idx % 2 === 0 ? 'scroll-mt-24 bg-white py-16 sm:py-20' : 'scroll-mt-24 bg-sand-50 py-16 sm:py-20'}>
            <div className={`wrap grid grid-cols-1 items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16 ${reversed ? 'lg:[&>*:first-child]:order-2' : ''}`}>
              <Reveal>
                <div className="relative overflow-hidden rounded-[2rem] shadow-[0_36px_80px_-44px_rgba(10,19,41,0.55)]">
                  <img src={it.image} alt={item.imageAlt} loading="lazy" className={`w-full object-cover ${wide ? 'aspect-[16/10]' : 'aspect-[4/3]'}`} />
                  <span className="absolute start-5 top-5 rounded-full bg-navy-950/70 px-3.5 py-1.5 text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase backdrop-blur">{item.tag}</span>
                </div>
              </Reveal>
              <Reveal delay={120}>
                <p className="eyebrow">{item.tag}</p>
                <h2 className="display mt-4 text-[clamp(2rem,3.8vw,3rem)] text-navy-900">{item.title}</h2>
                <p className="lead mt-4 text-ink-600">{item.lead}</p>
                <div className="mt-4 space-y-3 text-[0.98rem] leading-relaxed text-ink-600">
                  {item.paragraphs.map((para) => (
                    <p key={para}>{para}</p>
                  ))}
                </div>
                <div className="mt-6 rounded-2xl bg-navy-900/[0.04] p-4">
                  <p className="text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.activities.goodToKnow}</p>
                  <ul className="mt-2.5 space-y-2">
                    {item.tips.map((tip) => (
                      <li key={tip} className="flex items-start gap-2 text-[13.5px] font-semibold text-navy-900">
                        <Check size={15} className="mt-0.5 shrink-0 text-clay-500" aria-hidden />
                        {tip}
                      </li>
                    ))}
                  </ul>
                </div>
              </Reveal>
            </div>
          </section>
        );
      })}

      <section className="bg-white py-16 sm:py-20">
        <div className="wrap">
          <div className="on-dark relative overflow-hidden rounded-[2rem] bg-navy-900 px-7 py-12 text-white sm:px-12 sm:py-14">
            <div className="bg-dots pointer-events-none absolute inset-0 opacity-25" aria-hidden />
            <div className="relative flex flex-wrap items-center justify-between gap-6">
              <div className="max-w-xl">
                <h2 className="display text-[clamp(1.9rem,3.6vw,2.8rem)]">{t.activities.cta.title}</h2>
                <p className="mt-3 text-[0.98rem] leading-relaxed text-sand-100/75">{t.activities.cta.text}</p>
              </div>
              <div className="flex flex-wrap gap-3">
                <Link to="/book" className="btn btn-clay">
                  {t.activities.cta.primary}
                  <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
                </Link>
                <Link to="/contact" className="btn btn-ghost-light">{t.activities.cta.secondary}</Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
