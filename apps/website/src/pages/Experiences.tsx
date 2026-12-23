import { Link } from 'react-router-dom';
import { ArrowRight, Check, Info } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { PageHero } from '../components/PageHero';
import { Reveal } from '../components/Reveal';

const PILLARS = [
  { key: 'weddings', image: '/images/wedding.svg', topic: 'wedding' },
  { key: 'yoga', image: '/images/yoga.svg', topic: 'yoga' },
  { key: 'events', image: '/images/events.svg', topic: 'events' },
  { key: 'nomads', image: '/images/nomad.svg', topic: 'nomads' },
] as const;

export default function ExperiencesPage() {
  const { t } = useI18n();
  usePageMeta(t.meta.experiences.title, t.meta.experiences.description);

  return (
    <>
      <PageHero
        eyebrow={t.experiences.hero.eyebrow}
        before={t.experiences.hero.titleBefore}
        accent={t.experiences.hero.titleAccent}
        after={t.experiences.hero.titleAfter}
        lead={t.experiences.hero.lead}
        image="/images/wedding.svg"
      />

      <section className="bg-sand-50 py-12 sm:py-16">
        <div className="wrap">
          <div className="flex items-start gap-3 rounded-2xl border border-navy-900/8 bg-white px-5 py-4 text-[13px] leading-relaxed text-ink-600">
            <Info size={17} className="mt-0.5 shrink-0 text-clay-500" aria-hidden />
            <p>{t.experiences.note}</p>
          </div>
        </div>
      </section>

      {PILLARS.map((p, idx) => {
        const item = (t.experiences.pillars as unknown as Record<string, {
          tag: string; title: string; imageAlt: string; lead: string; paragraphs: string[]; bullets: string[];
        }>)[p.key];
        const reversed = idx % 2 === 1;
        return (
          <section key={p.key} id={p.key} className={idx % 2 === 0 ? 'scroll-mt-24 bg-white py-16 sm:py-20' : 'scroll-mt-24 bg-sand-50 py-16 sm:py-20'}>
            <div className={`wrap grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-16 ${reversed ? 'lg:[&>*:first-child]:order-2' : ''}`}>
              <Reveal>
                <div className="relative overflow-hidden rounded-[2rem] shadow-[0_36px_80px_-44px_rgba(10,19,41,0.55)]">
                  <img src={p.image} alt={item.imageAlt} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  <div className="absolute inset-0 bg-gradient-to-t from-navy-950/30 to-transparent" aria-hidden />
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
                <ul className="mt-6 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {item.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2 text-[13.5px] font-semibold text-navy-900">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sea-700">
                        <Check size={12} aria-hidden />
                      </span>
                      {b}
                    </li>
                  ))}
                </ul>
                <Link
                  to={`/contact?topic=${p.topic}`}
                  className="btn btn-clay mt-8"
                >
                  {t.experiences.cta}
                  <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
                </Link>
              </Reveal>
            </div>
          </section>
        );
      })}

      <section className="on-dark relative overflow-hidden bg-navy-900 py-20 text-white sm:py-24">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-25" aria-hidden />
        <div className="wrap relative flex flex-col items-center text-center">
          <h2 className="display max-w-2xl text-[clamp(2rem,4.2vw,3.2rem)]">{t.experiences.closing.title}</h2>
          <p className="lead mt-4 max-w-2xl text-sand-100/75">{t.experiences.closing.text}</p>
          <Link to="/contact" className="btn btn-light btn-lg mt-8">
            {t.experiences.closing.cta}
            <ArrowRight size={17} aria-hidden className="rtl:rotate-180" />
          </Link>
        </div>
      </section>
    </>
  );
}
