import { Link } from 'react-router-dom';
import { ArrowRight, BedDouble, CalendarCheck, Compass, Home, Mail } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { PageHero } from '../components/PageHero';

export default function NotFoundPage() {
  const { t } = useI18n();
  usePageMeta(t.meta.notFound.title, t.meta.notFound.description);

  const links = [
    { to: '/', label: t.notFound.home, icon: Home },
    { to: '/stay', label: t.notFound.stay, icon: BedDouble },
    { to: '/book', label: t.notFound.book, icon: CalendarCheck },
    { to: '/contact', label: t.notFound.contact, icon: Mail },
  ];

  return (
    <>
      <PageHero
        eyebrow={t.notFound.eyebrow}
        before={`${t.notFound.titleBefore} `}
        accent={t.notFound.titleAccent}
        after={t.notFound.titleAfter}
        lead={t.notFound.text}
        image="/images/surf.svg"
        size="lg"
      />
      <section className="bg-sand-50 py-14 sm:py-20">
        <div className="wrap">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {links.map((l) => (
              <Link key={l.to} to={l.to} className="card group flex items-center justify-between gap-3 p-5 transition-transform hover:-translate-y-1">
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-navy-900 text-sky-300">
                    <l.icon size={18} aria-hidden />
                  </span>
                  <span className="text-[14px] font-extrabold text-navy-900">{l.label}</span>
                </span>
                <ArrowRight size={16} className="text-clay-500 transition-transform group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" aria-hidden />
              </Link>
            ))}
          </div>
          <div className="mt-10 flex items-center gap-2 text-[12.5px] text-ink-500">
            <Compass size={14} aria-hidden />
          </div>
        </div>
      </section>
    </>
  );
}
