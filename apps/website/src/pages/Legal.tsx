import { Link, Navigate, useParams } from 'react-router-dom';
import { ArrowRight, FileText, Info, Mail } from 'lucide-react';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty } from '../lib/content';
import { HOTEL } from '../lib/constants';
import { fill } from '../lib/format';
import { PageHero } from '../components/PageHero';

const PAGES = ['terms', 'privacy', 'cancellation'] as const;
type LegalPageKey = (typeof PAGES)[number];

export default function LegalPage() {
  const { page = '' } = useParams();
  const { t, locale } = useI18n();
  const { data: property } = useProperty();
  const valid = (PAGES as readonly string[]).includes(page);
  const key = (valid ? page : 'terms') as LegalPageKey;

  const meta = key === 'terms' ? t.meta.terms : key === 'privacy' ? t.meta.privacy : t.meta.cancellation;
  usePageMeta(meta.title, meta.description);

  if (!valid) return <Navigate to="/legal/terms" replace />;

  const copy = t.legal.pages[key];
  const legal = property?.settings.legal;
  const fromApi = legal ? pick(legal[key], locale) : '';
  const paragraphs = fromApi
    ? fromApi.split(/\n{2,}|\r\n\r\n/).map((p) => p.trim()).filter(Boolean)
    : t.legal.fallback[key];
  const email = property?.property.email ?? HOTEL.email;

  return (
    <>
      <PageHero eyebrow={copy.eyebrow} before={copy.title} lead={copy.lead} image="/images/bungalow-sea.svg" size="sm" />

      <section className="bg-sand-50 py-12 sm:py-16">
        <div className="wrap grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
          <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
            <nav aria-label={t.legal.eyebrow} className="rounded-2xl border border-navy-900/8 bg-white p-2">
              {PAGES.map((p) => (
                <Link
                  key={p}
                  to={`/legal/${p}`}
                  aria-current={p === key ? 'page' : undefined}
                  className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-[13.5px] font-bold transition-colors ${p === key ? 'bg-navy-900 text-white' : 'text-ink-600 hover:bg-sand-50 hover:text-navy-900'}`}
                >
                  <FileText size={14} aria-hidden />
                  {t.legal.nav[p]}
                </Link>
              ))}
            </nav>
            <div className="rounded-2xl border border-navy-900/8 bg-white p-4">
              <p className="text-[11.5px] font-semibold text-ink-500">{fill(t.legal.updated, { date: t.legal.updatedDate })}</p>
              <p className="mt-2 flex items-start gap-2 text-[11.5px] leading-relaxed text-ink-500">
                <Info size={13} className="mt-0.5 shrink-0 text-clay-500" aria-hidden />
                {t.legal.disclaimer}
              </p>
            </div>
            <div className="rounded-2xl bg-navy-900 p-4 text-white">
              <h2 className="display text-xl">{t.legal.questionTitle}</h2>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-sand-100/75">{fill(t.legal.questionText, { email })}</p>
              <Link to="/contact" className="link-arrow mt-3 inline-flex text-[12.5px] font-bold text-white">
                {t.legal.contactCta}
                <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
              </Link>
            </div>
          </aside>

          <article className="rounded-[2rem] border border-navy-900/8 bg-white p-6 shadow-[0_30px_70px_-46px_rgba(10,19,41,0.4)] sm:p-10">
            <p className="eyebrow">{t.legal.eyebrow}</p>
            <div className="mt-5 space-y-5 text-[15px] leading-[1.8] text-ink-700">
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            <div className="mt-9 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-sand-50 px-4 py-3.5">
              <p className="flex items-center gap-2 text-[12px] text-ink-500">
                <Mail size={14} className="text-clay-500" aria-hidden />
                {email}
              </p>
              <p className="text-[11.5px] text-ink-500">{t.legal.privacyNote}</p>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
