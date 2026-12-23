import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BedDouble, CalendarX2, CheckCircle2, ChevronRight, HelpCircle, ShieldCheck, Users } from 'lucide-react';
import type { AvailabilityOffer, AvailabilityResponse, PlanOffer } from '@lunja/contracts';
import { MEAL_PLAN_LABELS } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty } from '../lib/content';
import { api } from '../lib/api';
import { useApi } from '../lib/useApi';
import { HOTEL } from '../lib/constants';
import { addDays, fill, formatDate, formatMoney, nightsBetween, plural } from '../lib/format';
import { readSearch, searchToQuery, type SearchParams } from '../lib/booking';
import { BookingBar } from '../components/BookingBar';
import { PageHero } from '../components/PageHero';
import { ErrorBlock, LoadingDots, Skeleton } from '../components/States';

export default function BookPage() {
  const { t, locale } = useI18n();
  usePageMeta(t.meta.book.title, t.meta.book.description);
  const navigate = useNavigate();
  const { data: property } = useProperty();
  const [params, setParams] = useSearchParams();
  const search = useMemo<SearchParams>(() => readSearch(params), [params]);
  const nights = Math.max(1, nightsBetween(search.checkIn, search.checkOut));

  const { data, loading, error, reload } = useApi<AvailabilityResponse>(
    (signal) =>
      api<AvailabilityResponse>('/public/availability', {
        query: { check_in: search.checkIn, check_out: search.checkOut, adults: search.adults, children: search.children, promo_code: search.promoCode },
        signal,
      }),
    [search.checkIn, search.checkOut, search.adults, search.children, search.promoCode],
  );

  const applySearch = (next: SearchParams) => {
    setParams(new URLSearchParams(searchToQuery(next)), { replace: true });
  };

  const shiftSearch = (days: number) => {
    applySearch({ ...search, checkIn: addDays(search.checkIn, days), checkOut: addDays(search.checkOut, days) });
  };

  const selectPlan = (offer: AvailabilityOffer, plan: PlanOffer) => {
    const qs = new URLSearchParams({
      unitTypeId: offer.unitTypeId,
      ratePlanId: plan.ratePlanId,
      checkIn: search.checkIn,
      checkOut: search.checkOut,
      adults: String(search.adults),
      children: String(search.children),
      ...(search.promoCode ? { promoCode: search.promoCode } : {}),
    });
    navigate(`/book/checkout?${qs.toString()}`);
  };

  const offers = data?.offers ?? [];
  const available = offers.filter((o) => o.available);
  const soldOut = offers.filter((o) => !o.available);
  const currency = data?.currency ?? 'MAD';
  const guestsText = `${plural(locale, search.adults, t.common.adultsCount)}${search.children ? ` · ${plural(locale, search.children, t.common.childrenCount)}` : ''}`;
  const freeCancelHours = property?.settings.freeCancelHours ?? HOTEL.freeCancelHours;

  return (
    <>
      <PageHero
        eyebrow={t.book.hero.eyebrow}
        before={t.book.hero.titleBefore}
        accent={t.book.hero.titleAccent}
        after={t.book.hero.titleAfter}
        lead={t.book.hero.lead}
        size="sm"
      />

      <section className="relative z-10 -mt-8 pb-6">
        <div className="wrap">
          <BookingBar initial={search} onSearch={applySearch} idPrefix="book" />
        </div>
      </section>

      <section className="bg-sand-50 pb-20 sm:pb-28">
        <div className="wrap grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-3 pt-4 pb-5">
              <div>
                <h2 className="display text-[clamp(1.8rem,3.2vw,2.5rem)] text-navy-900">{t.book.resultsTitle}</h2>
                <p className="mt-1 text-[13px] text-ink-500">
                  {fill(t.book.resultsCount, {
                    from: formatDate(search.checkIn, locale, 'medium'),
                    to: formatDate(search.checkOut, locale, 'medium'),
                    nights: plural(locale, nights, t.common.nights),
                  })}
                  {' · '}{guestsText}
                </p>
              </div>
              {loading && data ? (
                <span className="inline-flex items-center gap-2 text-[12px] font-semibold text-ink-500" role="status">
                  <span className="animate-pulse-dot h-2 w-2 rounded-full bg-clay-500" aria-hidden />
                  {t.book.updating}
                </span>
              ) : null}
            </div>

            {error && !data ? (
              <ErrorBlock error={error} title={t.book.errorTitle} text={t.book.errorText} onRetry={reload} />
            ) : !data ? (
              <div className="space-y-4">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="card overflow-hidden lg:grid lg:grid-cols-[280px_1fr]">
                    <Skeleton className="aspect-[4/3] rounded-none lg:aspect-auto lg:h-full" />
                    <div className="space-y-3 p-6">
                      <Skeleton className="h-7 w-1/2" />
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-16 w-full" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  </div>
                ))}
                <LoadingDots label={t.book.loading} />
              </div>
            ) : available.length === 0 ? (
              <div className="card px-6 py-12 text-center sm:px-10">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-clay-100 text-clay-600">
                  <CalendarX2 size={24} aria-hidden />
                </span>
                <h3 className="display mt-5 text-3xl text-navy-900">{t.book.emptyTitle}</h3>
                <p className="mx-auto mt-3 max-w-lg text-[14.5px] leading-relaxed text-ink-600">
                  {fill(t.book.emptyText, { from: formatDate(search.checkIn, locale, 'medium'), to: formatDate(search.checkOut, locale, 'medium') })}
                </p>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  <button type="button" className="btn btn-clay" onClick={() => shiftSearch(1)}>{t.book.tryNextDay}</button>
                  <button type="button" className="btn btn-outline" onClick={() => shiftSearch(7)}>{t.book.tryNextWeek}</button>
                </div>
              </div>
            ) : (
              <div className={loading ? 'space-y-4 opacity-60 transition-opacity' : 'space-y-4 transition-opacity'}>
                {available.map((offer) => (
                  <OfferCard
                    key={offer.unitTypeId}
                    offer={offer}
                    currency={currency}
                    nights={nights}
                    freeCancelHours={freeCancelHours}
                    onSelect={(plan) => selectPlan(offer, plan)}
                  />
                ))}
              </div>
            )}

            {data && soldOut.length > 0 && available.length > 0 ? (
              <div className="mt-8">
                <h3 className="text-[11px] font-bold tracking-[0.16em] text-ink-500 uppercase">{t.book.soldOut}</h3>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {soldOut.map((offer) => (
                    <div key={offer.unitTypeId} className="flex items-center gap-3 rounded-2xl border border-navy-900/8 bg-white/60 p-3">
                      <img src={offer.photos[0] ?? '/images/bungalow-garden.svg'} alt="" className="h-16 w-20 shrink-0 rounded-xl object-cover opacity-60 grayscale" loading="lazy" />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-bold text-navy-900">{pick(offer.name, locale)}</p>
                        <p className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-ink-100 px-2 py-0.5 text-[10.5px] font-bold text-ink-600">{t.book.soldOut}</p>
                        <p className="mt-1 text-[11.5px] leading-snug text-ink-500">{t.book.soldOutText}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* ── Aside ── */}
          <aside className="space-y-4 lg:pt-4">
            <div className="rounded-[1.8rem] border border-navy-900/8 bg-white p-5">
              <h3 className="flex items-center gap-2 text-[13px] font-extrabold text-navy-900">
                <HelpCircle size={15} className="text-clay-500" aria-hidden />
                {t.book.stepsTitle}
              </h3>
              <ol className="mt-4 space-y-4">
                {t.book.steps.map((step, i) => (
                  <li key={step} className="flex gap-3 text-[13px] leading-relaxed text-ink-600">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-900 text-[11px] font-bold text-white">{i + 1}</span>
                    {step}
                  </li>
                ))}
              </ol>
              <p className="mt-4 border-t border-navy-900/8 pt-4 text-[11.5px] leading-relaxed text-ink-500">{t.book.priceNote}</p>
            </div>

            <div className="rounded-[1.8rem] bg-navy-900 p-5 text-white">
              <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.contact.info.phoneLabel}</p>
              <p className="display mt-1.5 text-2xl">{property?.property.phone ?? HOTEL.phone}</p>
              <p className="mt-1 text-[12px] text-sand-100/65">{property?.property.email ?? HOTEL.email}</p>
              <Link to="/contact" className="link-arrow mt-4 inline-flex text-[12.5px] font-bold text-white">
                {t.home.cta.secondary}
                <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
              </Link>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}

function OfferCard({
  offer,
  currency,
  nights,
  freeCancelHours,
  onSelect,
}: {
  offer: AvailabilityOffer;
  currency: string;
  nights: number;
  freeCancelHours: number;
  onSelect: (plan: PlanOffer) => void;
}) {
  const { t, locale } = useI18n();
  const plans = offer.plans.filter((p) => p.available);
  const name = pick(offer.name, locale);
  const low = offer.remaining > 0 && offer.remaining <= 3;

  return (
    <article className="card overflow-hidden lg:grid lg:grid-cols-[280px_minmax(0,1fr)]">
      <div className="relative aspect-[16/10] overflow-hidden bg-sand-100 lg:aspect-auto lg:min-h-full">
        <img src={offer.photos[0] ?? '/images/bungalow-garden.svg'} alt={name} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        {low ? (
          <span className="absolute start-3 top-3 rounded-full bg-clay-500 px-3 py-1 text-[10.5px] font-bold text-white shadow-lg">
            {offer.remaining === 1 ? t.common.onlyLeftOne : fill(t.common.onlyLeftMany, { n: offer.remaining })}
          </span>
        ) : null}
      </div>

      <div className="min-w-0 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="display text-[1.7rem] leading-tight text-navy-900">{name}</h3>
            <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-ink-600">{pick(offer.shortDesc, locale)}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="chip chip-sea"><Users size={12} aria-hidden /> {plural(locale, offer.maxOccupancy, t.common.personsUpTo)}</span>
          </div>
        </div>

        <ul className="mt-4 divide-y divide-navy-900/8 border-t border-navy-900/8">
          {plans.map((plan) => (
            <li key={plan.ratePlanId} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[14px] font-extrabold text-navy-900">{pick(plan.name, locale)}</p>
                  <span className="rounded-full bg-sand-100 px-2.5 py-0.5 text-[10.5px] font-bold text-ink-600">{MEAL_PLAN_LABELS[plan.mealPlan]}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                  {plan.refundable ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-success-700">
                      <ShieldCheck size={13} aria-hidden />
                      {fill(t.common.freeCancellationHours, { hours: plan.cancellationHours || freeCancelHours })}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-semibold text-clay-600">
                      <CalendarX2 size={13} aria-hidden />
                      {t.common.nonRefundable}
                    </span>
                  )}
                  {plan.discountMinor > 0 ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-sea-700">
                      <CheckCircle2 size={13} aria-hidden />
                      {t.checkout.summary.discount}
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex items-end justify-between gap-4 sm:justify-end">
                <div className="text-end">
                  <p className="text-[10px] font-bold tracking-[0.12em] text-ink-500 uppercase">{t.book.totalForStay}</p>
                  <p className="display text-[1.5rem] leading-none text-navy-900">{formatMoney(plan.totalMinor ?? 0, currency, locale)}</p>
                  <p className="mt-0.5 text-[11px] text-ink-500">
                    {fill(t.book.approxPerNight, { price: formatMoney(Math.round((plan.totalMinor ?? 0) / Math.max(1, nights)), currency, locale) })}
                  </p>
                </div>
                <button type="button" className="btn btn-clay btn-sm shrink-0" onClick={() => onSelect(plan)}>
                  {t.book.planSelect}
                  <ChevronRight size={14} aria-hidden className="rtl:rotate-180" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

void BedDouble;
