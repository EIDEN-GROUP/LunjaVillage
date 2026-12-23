import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Image as ImageIcon,
  Mail,
  MapPin,
  Phone,
  Quote,
  Star,
} from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty, useUnitTypes } from '../lib/content';
import { HOME_GALLERY } from '../lib/gallery';
import { HOTEL } from '../lib/constants';
import { fill } from '../lib/format';
import { BookingBar } from '../components/BookingBar';
import { Lightbox, type LightboxItem } from '../components/Lightbox';
import { Reveal } from '../components/Reveal';
import { SectionHeading } from '../components/SectionHeading';
import { ErrorBlock, Skeleton } from '../components/States';
import { UnitCard } from '../components/UnitCard';

const EXPERIENCE_MEDIA: Record<'weddings' | 'yoga' | 'events' | 'nomads', { image: string; index: number }> = {
  weddings: { image: '/images/wedding.svg', index: 0 },
  yoga: { image: '/images/yoga.svg', index: 1 },
  events: { image: '/images/events.svg', index: 2 },
  nomads: { image: '/images/nomad.svg', index: 3 },
};

const ACTIVITY_MEDIA: Record<'surf' | 'aquapark' | 'pools' | 'dining', { image: string; index: number }> = {
  surf: { image: '/images/surf.svg', index: 0 },
  aquapark: { image: '/images/aquapark.svg', index: 1 },
  pools: { image: '/images/resort-pool.svg', index: 2 },
  dining: { image: '/images/dining.svg', index: 3 },
};

export default function HomePage() {
  const { t, locale } = useI18n();
  usePageMeta(t.meta.home.title, t.meta.home.description);
  const { data: unitTypes, loading: unitsLoading, error: unitsError, reload: reloadUnits } = useUnitTypes();
  const { data: property } = useProperty();
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  const galleryItems: LightboxItem[] = HOME_GALLERY.map((item) => ({
    src: item.src,
    alt: t.gallery.captions[item.id],
  }));
  const hoursValue = fill(t.home.location.hoursValue, {
    in: property?.settings.checkInTime ?? HOTEL.checkInTime,
    out: property?.settings.checkOutTime ?? HOTEL.checkOutTime,
  });

  return (
    <>
      {/* ── HERO ─────────────────────────────────────────────── */}
      <section className="on-dark grain relative flex min-h-[100svh] flex-col justify-end overflow-hidden bg-navy-950 text-white">
        <div className="hero-media" aria-hidden={false}>
          <img src="/images/hero.svg" alt={t.home.hero.imageAlt} fetchPriority="high" />
        </div>
        <div className="absolute inset-0 bg-gradient-to-b from-navy-950/80 via-navy-950/35 to-navy-950/90" aria-hidden />
        <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_15%_20%,rgba(10,19,41,0.65),transparent_60%)]" aria-hidden />

        <div className="wrap relative pt-36 pb-10 sm:pt-44">
          <div className="max-w-3xl">
            <p className="eyebrow animate-rise-in">{t.home.hero.eyebrow}</p>
            <h1 className="display animate-rise-in mt-5 text-[clamp(2.9rem,7vw,5.8rem)] text-white [animation-delay:80ms]">
              {t.home.hero.titleBefore}
              <em className="italic-accent text-sky-300 italic">{t.home.hero.titleAccent}</em>
              {t.home.hero.titleAfter}
            </h1>
            <p className="animate-rise-in mt-6 max-w-2xl text-[1.05rem] leading-relaxed text-sand-100/85 [animation-delay:160ms] sm:text-lg">
              {t.home.hero.lead}
            </p>
            <div className="animate-rise-in mt-8 flex flex-wrap gap-3 [animation-delay:240ms]">
              <Link to="/book" className="btn btn-clay btn-lg">
                {t.home.hero.ctaPrimary}
                <ArrowRight size={17} aria-hidden className="rtl:rotate-180" />
              </Link>
              <Link to="/stay" className="btn btn-ghost-light btn-lg">
                {t.home.hero.ctaSecondary}
              </Link>
            </div>
            <ul className="animate-rise-in mt-7 flex flex-wrap gap-x-6 gap-y-2 text-[13px] font-semibold text-sand-100/80 [animation-delay:300ms]">
              {t.home.hero.trust.map((item) => (
                <li key={item} className="inline-flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-300/20 text-sky-300">
                    <Check size={12} aria-hidden />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative z-10 mt-10 max-w-5xl sm:mt-14">
            <BookingBar title={t.home.search.title} idPrefix="home" />
          </div>
        </div>
      </section>

      {/* ── STATS ────────────────────────────────────────────── */}
      <section className="border-b border-navy-900/8 bg-sand-50" aria-label={t.home.intro.eyebrow}>
        <div className="wrap grid grid-cols-2 gap-y-8 py-10 sm:py-12 lg:grid-cols-4">
          {t.home.stats.map((s, i) => (
            <Reveal key={s.label} delay={i * 70} className="flex flex-col px-2 text-center sm:px-6 lg:border-s lg:border-navy-900/10 lg:first:border-s-0">
              <span className="display text-[clamp(2.2rem,4vw,3.2rem)] leading-none text-navy-900">{s.value}</span>
              <span className="mt-2 text-[13px] font-bold text-clay-600">{s.label}</span>
              <span className="mt-1 text-xs leading-relaxed text-ink-500">{s.sub}</span>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── INTRO ────────────────────────────────────────────── */}
      <section className="bg-sand-50 py-20 sm:py-28">
        <div className="wrap grid grid-cols-1 items-center gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:gap-20">
          <Reveal>
            <SectionHeading eyebrow={t.home.intro.eyebrow} before={t.home.intro.titleBefore} accent={t.home.intro.titleAccent} after={t.home.intro.titleAfter} />
            <div className="mt-6 max-w-xl space-y-4 text-[1.02rem] leading-relaxed text-ink-600">
              <p>{t.home.intro.p1}</p>
              <p>{t.home.intro.p2}</p>
            </div>
            <Link to="/stay" className="link-arrow mt-7 inline-flex text-[14px] font-bold">
              {t.home.intro.cta}
              <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </Reveal>
          <Reveal delay={140} className="relative">
            <div className="relative overflow-hidden rounded-[2rem] shadow-[0_40px_80px_-40px_rgba(10,19,41,0.55)]">
              <img src="/images/resort-pool.svg" alt={t.home.intro.imageAlt} loading="lazy" className="aspect-[4/3] w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-navy-950/35 via-transparent to-transparent" aria-hidden />
            </div>
            <div className="absolute -bottom-6 start-4 flex max-w-[260px] items-center gap-3 rounded-2xl border border-navy-900/8 bg-white p-4 shadow-[0_24px_50px_-24px_rgba(10,19,41,0.45)] sm:start-8">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-sky-300">
                <MapPin size={19} aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-extrabold text-navy-900">{t.home.intro.badgeTitle}</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-500">{t.home.intro.badgeText}</span>
              </span>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── STAY ─────────────────────────────────────────────── */}
      <section className="bg-white py-20 sm:py-28" aria-labelledby="home-stay-title">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div id="home-stay-title">
              <SectionHeading
                eyebrow={t.home.stay.eyebrow}
                before={t.home.stay.titleBefore}
                accent={t.home.stay.titleAccent}
                after={t.home.stay.titleAfter}
                lead={t.home.stay.lead}
              />
            </div>
            <Link to="/stay" className="link-arrow hidden text-[14px] font-bold sm:inline-flex">
              {t.home.stay.viewAll}
              <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>

          {unitsError && !unitTypes ? (
            <ErrorBlock error={unitsError} title={t.home.stay.errorText} onRetry={reloadUnits} className="mt-10" />
          ) : unitsLoading && !unitTypes ? (
            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="card overflow-hidden">
                  <Skeleton className="aspect-[4/3] rounded-none" />
                  <div className="space-y-3 p-6">
                    <Skeleton className="h-7 w-2/3" />
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-4/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {(unitTypes ?? []).slice(0, 5).map((u, i) => (
                <UnitCard key={u.id} unit={u} index={i} />
              ))}
              <Reveal delay={180} className="h-full">
                <Link
                  to="/stay"
                  className="group flex h-full min-h-[280px] flex-col justify-between rounded-[1.75rem] bg-navy-900 p-7 text-white transition-transform duration-500 hover:-translate-y-1"
                >
                  <span className="eyebrow text-sky-300">{t.home.stay.eyebrow}</span>
                  <span>
                    <span className="display block text-[1.9rem] leading-tight">
                      {t.stay.hero.titleBefore}
                      <em className="italic-accent text-sky-300 italic">{t.stay.hero.titleAccent}</em>
                    </span>
                    <span className="link-arrow mt-5 inline-flex text-[13px] font-bold text-white">
                      {t.home.stay.viewAll}
                      <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
                    </span>
                  </span>
                </Link>
              </Reveal>
            </div>
          )}
        </div>
      </section>

      {/* ── EXPERIENCES ──────────────────────────────────────── */}
      <section className="on-dark relative overflow-hidden bg-navy-900 py-20 text-white sm:py-28">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-25" aria-hidden />
        <div className="wrap relative">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading
              onDark
              eyebrow={t.home.experiences.eyebrow}
              before={t.home.experiences.titleBefore}
              accent={t.home.experiences.titleAccent}
              after={t.home.experiences.titleAfter}
              lead={t.home.experiences.lead}
            />
            <Link to="/experiences" className="link-arrow hidden text-[14px] font-bold sm:inline-flex">
              {t.home.experiences.viewAll}
              <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
          <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(EXPERIENCE_MEDIA) as (keyof typeof EXPERIENCE_MEDIA)[]).map((key, i) => {
              const item = t.home.experiences.items[key];
              const media = EXPERIENCE_MEDIA[key];
              return (
                <Reveal key={key} delay={i * 80} className="h-full">
                  <Link
                    to={`/experiences#${key}`}
                    className="group flex h-full flex-col overflow-hidden rounded-[1.6rem] border border-white/10 bg-white/[0.04] transition-colors hover:bg-white/[0.09]"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden">
                      <img src={media.image} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-[1100ms] group-hover:scale-[1.06]" />
                      <div className="absolute inset-0 bg-gradient-to-t from-navy-950/60 to-transparent" aria-hidden />
                      <span className="absolute start-4 top-4 rounded-full bg-navy-950/70 px-3 py-1 text-[10.5px] font-bold tracking-[0.14em] text-sky-300 uppercase backdrop-blur">{item.tag}</span>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="display text-[1.42rem] leading-tight text-white">{item.title}</h3>
                      <p className="mt-2 text-[13px] leading-relaxed text-sand-100/70">{item.text}</p>
                      <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[12px] font-bold text-sky-300">
                        {t.common.learnMore}
                        <ArrowRight size={14} aria-hidden className="transition-transform group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1" />
                      </span>
                    </div>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── ACTIVITIES ───────────────────────────────────────── */}
      <section className="bg-sand-50 py-20 sm:py-28">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading
              eyebrow={t.home.activities.eyebrow}
              before={t.home.activities.titleBefore}
              accent={t.home.activities.titleAccent}
              after={t.home.activities.titleAfter}
              lead={t.home.activities.lead}
            />
            <Link to="/activities" className="link-arrow hidden text-[14px] font-bold sm:inline-flex">
              {t.home.activities.viewAll}
              <ArrowRight size={16} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
          <div className="mt-11 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(ACTIVITY_MEDIA) as (keyof typeof ACTIVITY_MEDIA)[]).map((key, i) => {
              const item = t.home.activities.items[key];
              const media = ACTIVITY_MEDIA[key];
              return (
                <Reveal key={key} delay={i * 80}>
                  <Link to={`/activities#${key}`} className="group relative block overflow-hidden rounded-[1.6rem]">
                    <img
                      src={media.image}
                      alt={item.title}
                      loading="lazy"
                      className={`w-full object-cover transition-transform duration-[1200ms] group-hover:scale-[1.06] ${i === 2 ? 'aspect-[16/10]' : 'aspect-[4/3]'}`}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-navy-950/90 via-navy-950/25 to-transparent" aria-hidden />
                    <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                      <h3 className="display text-[1.35rem] leading-tight">{item.title}</h3>
                      <p className="mt-1 text-[12.5px] leading-snug text-sand-100/80">{item.text}</p>
                    </div>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── GALLERY ──────────────────────────────────────────── */}
      <section className="bg-white py-20 sm:py-28">
        <div className="wrap">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading eyebrow={t.home.gallery.eyebrow} before={t.home.gallery.titleBefore} accent={t.home.gallery.titleAccent} after={t.home.gallery.titleAfter} lead={t.home.gallery.lead} />
            <Link to="/gallery" className="btn btn-outline hidden sm:inline-flex">
              <ImageIcon size={16} aria-hidden />
              {t.home.gallery.cta}
            </Link>
          </div>
          <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 lg:gap-4">
            {HOME_GALLERY.map((item, i) => (
              <Reveal key={item.id} delay={(i % 5) * 60}>
                <button
                  type="button"
                  onClick={() => setGalleryIndex(i)}
                  className="group relative block w-full overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-500"
                  aria-label={fill(t.common.openImage, { caption: t.gallery.captions[item.id] })}
                >
                  <img
                    src={item.src}
                    alt={t.gallery.captions[item.id]}
                    loading="lazy"
                    className={`w-full object-cover transition-transform duration-[1100ms] group-hover:scale-[1.06] ${i === 0 || i === 1 ? 'aspect-[4/3] sm:aspect-[16/11]' : 'aspect-square'}`}
                  />
                  <span className="absolute inset-0 bg-gradient-to-t from-navy-950/70 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  <span className="absolute inset-x-3 bottom-3 translate-y-2 text-start text-[12px] font-semibold text-white opacity-0 transition-all group-hover:translate-y-0 group-hover:opacity-100">
                    {t.gallery.captions[item.id]}
                  </span>
                </button>
              </Reveal>
            ))}
          </div>
          <div className="mt-8 text-center sm:hidden">
            <Link to="/gallery" className="btn btn-outline w-full">{t.home.gallery.cta}</Link>
          </div>
        </div>
      </section>

      {/* ── TESTIMONIALS ─────────────────────────────────────── */}
      <section className="bg-sand-100 py-20 sm:py-24">
        <div className="wrap">
          <SectionHeading align="center" eyebrow={t.home.testimonials.eyebrow} before={t.home.testimonials.titleBefore} accent={t.home.testimonials.titleAccent} after={t.home.testimonials.titleAfter} />
          <div className="mt-11 grid grid-cols-1 gap-5 md:grid-cols-3">
            {t.home.testimonials.items.map((item, i) => (
              <Reveal key={i} delay={i * 90} className="h-full">
                <figure className="card-soft flex h-full flex-col p-6 sm:p-7">
                  <Quote size={26} className="text-clay-500" aria-hidden />
                  <div className="mt-3 flex gap-0.5 text-clay-500" aria-hidden>
                    {[0, 1, 2, 3, 4].map((s) => (
                      <Star key={s} size={13} fill="currentColor" strokeWidth={0} />
                    ))}
                  </div>
                  <blockquote className="mt-3 flex-1 font-display text-[1.25rem] leading-snug text-navy-900" lang={item.lang} dir={item.lang === 'ar' ? 'rtl' : 'ltr'}>
                    “{item.quote}”
                  </blockquote>
                  <figcaption className="mt-5 flex items-center justify-between border-t border-navy-900/8 pt-4 text-[12px] font-semibold text-ink-500">
                    <span>{t.home.testimonials.attribution}</span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold tracking-widest text-ink-500 uppercase">{item.lang}</span>
                  </figcaption>
                </figure>
              </Reveal>
            ))}
          </div>
          <p className="mt-6 text-center text-xs text-ink-500">{t.home.testimonials.note}</p>
        </div>
      </section>

      {/* ── LOCATION ─────────────────────────────────────────── */}
      <section className="bg-white py-20 sm:py-28">
        <div className="wrap grid grid-cols-1 items-center gap-12 lg:grid-cols-2 lg:gap-20">
          <Reveal>
            <SectionHeading eyebrow={t.home.location.eyebrow} before={t.home.location.titleBefore} accent={t.home.location.titleAccent} after={t.home.location.titleAfter} />
            <p className="mt-6 max-w-xl text-[1.02rem] leading-relaxed text-ink-600">{t.home.location.text}</p>
            <dl className="mt-8 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
              <div className="flex gap-3">
                <MapPin size={18} className="mt-1 shrink-0 text-clay-500" aria-hidden />
                <div>
                  <dt className="text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.home.location.addressLabel}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-navy-900">{property?.property.addressLine ?? HOTEL.addressLine}<br />{property?.property.city ?? HOTEL.city} · {property?.property.country ?? 'MA'}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Clock size={18} className="mt-1 shrink-0 text-clay-500" aria-hidden />
                <div>
                  <dt className="text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.home.location.hoursLabel}</dt>
                  <dd className="mt-1 text-sm leading-relaxed text-navy-900">{hoursValue}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Phone size={18} className="mt-1 shrink-0 text-clay-500" aria-hidden />
                <div>
                  <dt className="text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.home.location.phoneLabel}</dt>
                  <dd className="mt-1 text-sm text-navy-900">
                    <a href={HOTEL.phoneHref} className="hover:text-clay-600">{property?.property.phone ?? HOTEL.phone}</a>
                    <span className="mx-1.5 text-ink-300">·</span>
                    <a href={HOTEL.phone2Href} className="hover:text-clay-600">{HOTEL.phone2}</a>
                  </dd>
                </div>
              </div>
              <div className="flex gap-3">
                <Mail size={18} className="mt-1 shrink-0 text-clay-500" aria-hidden />
                <div>
                  <dt className="text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.home.location.emailLabel}</dt>
                  <dd className="mt-1 text-sm text-navy-900">
                    <a href={`mailto:${property?.property.email ?? HOTEL.email}`} className="hover:text-clay-600">{property?.property.email ?? HOTEL.email}</a>
                  </dd>
                </div>
              </div>
            </dl>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href={HOTEL.mapUrl} target="_blank" rel="noreferrer noopener" className="btn btn-navy">
                <MapPin size={16} aria-hidden />
                {t.home.location.mapCta}
              </a>
              <Link to="/contact" className="btn btn-outline">
                {t.home.location.contactCta}
              </Link>
            </div>
          </Reveal>

          <Reveal delay={140}>
            <a
              href={HOTEL.mapUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="group relative block overflow-hidden rounded-[2rem] bg-navy-900 shadow-[0_40px_80px_-40px_rgba(10,19,41,0.55)]"
              aria-label={t.home.location.mapCta}
            >
              <svg viewBox="0 0 640 520" className="h-auto w-full" role="img" aria-label={t.home.location.mapTitle}>
                <defs>
                  <linearGradient id="mapsea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#1d5f80" />
                    <stop offset="1" stopColor="#0e3350" />
                  </linearGradient>
                </defs>
                <rect width="640" height="520" fill="#1a2c4d" />
                <path d="M0 0 H640 V300 C540 320 470 280 380 300 C290 320 210 360 120 340 C70 330 30 300 0 300 Z" fill="#22406b" />
                <path d="M0 300 C60 310 90 336 150 346 C230 360 300 330 390 312 C470 296 540 326 640 306 V520 H0 Z" fill="url(#mapsea)" />
                <path d="M0 300 C60 310 90 336 150 346 C230 360 300 330 390 312 C470 296 540 326 640 306" fill="none" stroke="#c2deef" strokeWidth="3" strokeDasharray="2 8" opacity="0.6" />
                {/* coastal road N1 */}
                <path d="M40 470 C160 420 260 400 380 372 C470 352 560 330 630 322" fill="none" stroke="#f4e7d0" strokeWidth="5" strokeLinecap="round" opacity="0.85" />
                <path d="M40 470 C160 420 260 400 380 372 C470 352 560 330 630 322" fill="none" stroke="#b45a46" strokeWidth="2" strokeDasharray="10 10" strokeLinecap="round" />
                {/* Taghazout & Agadir direction labels */}
                <text x="62" y="452" fill="#f4e7d0" fontSize="13" fontWeight="700" fontFamily="Manrope, sans-serif" opacity="0.85">Imi Ouaddar</text>
                <text x="520" y="356" fill="#c2deef" fontSize="12" fontWeight="700" fontFamily="Manrope, sans-serif" opacity="0.8">Taghazout</text>
                <text x="556" y="448" fill="#c2deef" fontSize="12" fontWeight="700" fontFamily="Manrope, sans-serif" opacity="0.7">→ Agadir 30 km</text>
                {/* Pin */}
                <circle cx="330" cy="318" r="58" fill="#c2deef" opacity="0.12" />
                <circle cx="330" cy="318" r="34" fill="#c2deef" opacity="0.2" />
                <path d="M330 262 c-26 0 -44 19 -44 43 c0 32 44 74 44 74 s44 -42 44 -74 c0 -24 -18 -43 -44 -43 z" fill="#b45a46" />
                <circle cx="330" cy="305" r="15" fill="#fbf9f5" />
                <text x="330" y="214" textAnchor="middle" fill="#ffffff" fontSize="20" fontWeight="700" fontFamily="Fraunces, Georgia, serif">Lunja Village</text>
                <text x="330" y="236" textAnchor="middle" fill="#c2deef" fontSize="12" fontWeight="600" fontFamily="Manrope, sans-serif">30.59006° N · 9.75344° W</text>
              </svg>
              <div className="flex items-center justify-between gap-3 bg-navy-950/80 px-5 py-4 text-white backdrop-blur">
                <div>
                  <p className="text-[13px] font-extrabold">{t.home.location.mapTitle}</p>
                  <p className="mt-0.5 text-[11.5px] text-sand-100/65">{t.home.location.coords}</p>
                </div>
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-clay-500 transition-transform group-hover:scale-110">
                  <ArrowUpRight size={17} aria-hidden />
                </span>
              </div>
            </a>
          </Reveal>
        </div>
      </section>

      {/* ── CTA BAND ─────────────────────────────────────────── */}
      <section className="on-dark relative overflow-hidden bg-clay-600 py-20 text-white sm:py-24">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-20" aria-hidden />
        <div className="wrap relative flex flex-col items-center text-center">
          <p className="eyebrow text-sand-100/90">{t.home.cta.eyebrow}</p>
          <h2 className="display mt-4 max-w-3xl text-[clamp(2.1rem,4.6vw,3.7rem)]">
            {t.home.cta.titleBefore}
            <em className="italic-accent text-sky-300 italic">{t.home.cta.titleAccent}</em>
            {t.home.cta.titleAfter}
          </h2>
          <p className="mt-5 max-w-2xl text-[1.02rem] leading-relaxed text-sand-100/85">{t.home.cta.lead}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/book" className="btn btn-light btn-lg">
              {t.home.cta.primary}
              <ArrowRight size={17} aria-hidden className="rtl:rotate-180" />
            </Link>
            <Link to="/contact" className="btn btn-ghost-light btn-lg">{t.home.cta.secondary}</Link>
          </div>
          <p className="mt-5 text-[13px] text-sand-100/75">{fill(t.home.cta.call, { phone: property?.property.phone ?? HOTEL.phone })}</p>
        </div>
      </section>

      <Lightbox items={galleryItems} index={galleryIndex} onIndex={setGalleryIndex} onClose={() => setGalleryIndex(null)} />
    </>
  );
}
