import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BedDouble, CalendarX2, CheckCircle2, ChevronRight, Clock, Info, Maximize, ShieldCheck, Users } from 'lucide-react';
import type { AvailabilityOffer, AvailabilityResponse, PlanOffer } from '@lunja/contracts';
import { MEAL_PLAN_LABELS } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty, useUnitTypes } from '../lib/content';
import { AMENITY_ICONS } from '../lib/amenities';
import { api, type ApiError } from '../lib/api';
import { HOTEL } from '../lib/constants';
import { addDays, fill, formatDate, formatMoney, nightsBetween, plural, todayISO } from '../lib/format';
import { defaultSearch, type SearchParams } from '../lib/booking';
import { Lightbox, type LightboxItem } from '../components/Lightbox';
import { Reveal } from '../components/Reveal';
import { ErrorBlock, Skeleton, Spinner } from '../components/States';
import { UnitCard } from '../components/UnitCard';

export default function StayDetailPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const { data: unitTypes, loading, error, reload } = useUnitTypes();
  const { data: property } = useProperty();
  const unit = useMemo(() => (unitTypes ?? []).find((u) => u.slug === slug), [unitTypes, slug]);

  usePageMeta(
    unit ? `${pick(unit.name, locale)} · Lunja Village` : t.stayDetail.notFoundTitle,
    unit ? pick(unit.shortDesc, locale) : t.stayDetail.notFoundText,
  );

  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);
  const [search, setSearch] = useState<SearchParams>(() => defaultSearch());
  const [form, setForm] = useState<SearchParams>(() => defaultSearch());
  const [result, setResult] = useState<AvailabilityResponse | null>(null);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [availError, setAvailError] = useState<ApiError | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const today = todayISO();

  const runSearch = useCallback(
    async (params: SearchParams, signal?: AbortSignal) => {
      if (!unit) return;
      setLoadingAvail(true);
      setAvailError(null);
      try {
        const data = await api<AvailabilityResponse>('/public/availability', {
          query: { check_in: params.checkIn, check_out: params.checkOut, adults: params.adults, children: params.children },
          signal,
        });
        setSearch(params);
        setResult(data);
      } catch (err) {
        if ((err as ApiError).code === 'ABORTED') return;
        setAvailError(err as ApiError);
      } finally {
        setLoadingAvail(false);
      }
    },
    [unit],
  );

  useEffect(() => {
    if (!unit) return;
    const controller = new AbortController();
    void runSearch(defaultSearch(), controller.signal);
    return () => controller.abort();
  }, [unit, runSearch]);

  if (loading && !unitTypes) {
    return (
      <div className="wrap pt-32 pb-20">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="mt-6 h-14 w-2/3" />
        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1.5fr_1fr]">
          <Skeleton className="aspect-[4/3] w-full rounded-[2rem]" />
          <Skeleton className="h-[560px] w-full rounded-[2rem]" />
        </div>
      </div>
    );
  }

  if (error && !unitTypes) {
    return (
      <div className="wrap pt-32 pb-20">
        <ErrorBlock error={error} onRetry={reload} />
      </div>
    );
  }

  if (!unit) {
    return (
      <section className="bg-sand-50 pt-32 pb-24">
        <div className="wrap max-w-2xl text-center">
          <p className="eyebrow justify-center">{t.stayDetail.eyebrow}</p>
          <h1 className="display mt-4 text-4xl text-navy-900 sm:text-5xl">{t.stayDetail.notFoundTitle}</h1>
          <p className="lead mt-4 text-ink-600">{t.stayDetail.notFoundText}</p>
          <Link to="/stay" className="btn btn-clay mt-8">
            <ArrowLeft size={16} aria-hidden className="rtl:rotate-180" />
            {t.common.allStays}
          </Link>
        </div>
      </section>
    );
  }

  const name = pick(unit.name, locale);
  const nightCount = nightsBetween(search.checkIn, search.checkOut);
  const adultsLabel = plural(locale, search.adults, t.common.adultsCount);
  const childrenLabel = search.children > 0 ? ` · ${plural(locale, search.children, t.common.childrenCount)}` : '';
  const photos: LightboxItem[] = unit.photos.map((src, i) => ({ src, alt: fill(t.stayDetail.galleryAlt, { name, n: i + 1 }) }));
  const offer: AvailabilityOffer | undefined = result?.offers.find((o) => o.unitTypeId === unit.id);
  const availablePlans = (offer?.plans ?? []).filter((p) => p.available);
  const related = (unitTypes ?? []).filter((u) => u.id !== unit.id).slice(0, 3);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    if (form.checkOut <= form.checkIn) {
      setFormError(t.stayDetail.dateError);
      return;
    }
    if (form.adults + form.children > unit.maxOccupancy) {
      setFormError(fill(t.stayDetail.capacityError, { n: unit.maxOccupancy }));
      return;
    }
    setFormError(null);
    void runSearch(form);
  };

  const choosePlan = (plan: PlanOffer) => {
    const qs = new URLSearchParams({
      unitTypeId: unit.id,
      ratePlanId: plan.ratePlanId,
      checkIn: search.checkIn,
      checkOut: search.checkOut,
      adults: String(search.adults),
      children: String(search.children),
    });
    navigate(`/book/checkout?${qs.toString()}`);
  };

  const checkInTime = property?.settings.checkInTime ?? HOTEL.checkInTime;
  const checkOutTime = property?.settings.checkOutTime ?? HOTEL.checkOutTime;
  const depositPercent = property?.settings.depositPercent ?? HOTEL.depositPercent;
  const freeCancelHours = property?.settings.freeCancelHours ?? HOTEL.freeCancelHours;

  return (
    <>
      <section className="bg-sand-50 pt-28 pb-14 sm:pt-32">
        <div className="wrap">
          <Link to="/stay" className="link-arrow inline-flex text-[13px] font-bold">
            <ArrowLeft size={15} aria-hidden className="rtl:rotate-180" />
            {t.stayDetail.back}
          </Link>
          <div className="mt-8"><p className="eyebrow">{t.stayDetail.eyebrow}</p></div>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <h1 className="display max-w-3xl text-[clamp(2.4rem,5vw,4.2rem)] text-navy-900">{name}</h1>
            <div className="flex items-center gap-2 pb-1">
              <span className="chip chip-sea"><Users size={13} aria-hidden /> {plural(locale, unit.maxOccupancy, t.common.personsUpTo)}</span>
              <span className="chip"><BedDouble size={13} aria-hidden /> {plural(locale, unit.bedrooms, t.common.bedroomsCount)}</span>
            </div>
          </div>
          <p className="lead mt-4 max-w-2xl text-ink-600">{pick(unit.shortDesc, locale)}</p>
        </div>
      </section>

      <section className="bg-sand-50 pb-20 sm:pb-28">
        <div className="wrap grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.55fr)_minmax(340px,1fr)] lg:gap-10">
          {/* ── Left column ── */}
          <div className="min-w-0 space-y-10">
            <Reveal>
              <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setGalleryIndex(0)}
                  className="group relative col-span-4 overflow-hidden rounded-[1.8rem] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-500"
                  aria-label={fill(t.common.openImage, { caption: photos[0]?.alt ?? name })}
                >
                  <img src={photos[0]?.src ?? '/images/bungalow-garden.svg'} alt={photos[0]?.alt ?? name} className="aspect-[16/10] w-full object-cover transition-transform duration-[1200ms] group-hover:scale-[1.03]" />
                </button>
                {photos.slice(1, 4).map((photo, i) => (
                  <button
                    key={photo.src + i}
                    type="button"
                    onClick={() => setGalleryIndex(i + 1)}
                    className="group relative overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-500"
                    aria-label={fill(t.common.openImage, { caption: photo.alt })}
                  >
                    <img src={photo.src} alt={photo.alt} loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-[1000ms] group-hover:scale-[1.05]" />
                  </button>
                ))}
                {photos.length < 4 ? (
                  <div className="col-span-3 hidden rounded-2xl bg-navy-900 p-5 text-sand-100/80 sm:flex sm:items-center sm:justify-center">
                    <span className="display text-center text-lg text-white italic">{name}</span>
                  </div>
                ) : null}
              </div>
            </Reveal>

            <Reveal>
              <h2 className="display text-3xl text-navy-900">{t.stayDetail.factsTitle}</h2>
              <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { Icon: Maximize, label: t.stayDetail.factSize, value: fill(t.stayDetail.sqm, { n: unit.sizeSqm ?? 75 }) },
                  { Icon: BedDouble, label: t.stayDetail.factBedrooms, value: plural(locale, unit.bedrooms, t.common.bedroomsCount) },
                  { Icon: Users, label: t.stayDetail.factSleeps, value: plural(locale, unit.maxOccupancy, t.common.personsUpTo) },
                  { Icon: BedDouble, label: t.stayDetail.factBeds, value: unit.beds ?? t.stayDetail.bedsQueenTwin },
                ].map((f) => (
                  <div key={f.label} className="card-soft p-4">
                    <f.Icon size={17} className="text-clay-500" aria-hidden />
                    <dt className="mt-2.5 text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{f.label}</dt>
                    <dd className="mt-1 text-[13.5px] font-bold leading-snug text-navy-900">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </Reveal>

            <Reveal>
              <h2 className="display text-3xl text-navy-900">{t.stayDetail.descriptionTitle}</h2>
              <p className="mt-4 max-w-3xl text-[1.02rem] leading-relaxed text-ink-600">{pick(unit.description, locale)}</p>
            </Reveal>

            <Reveal>
              <h2 className="display text-3xl text-navy-900">{t.stayDetail.amenitiesTitle}</h2>
              <ul className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {unit.amenities.map((key) => {
                  const Icon = AMENITY_ICONS[key] ?? CheckCircle2;
                  const label = (t.amenities as Record<string, string>)[key] ?? key;
                  return (
                    <li key={key} className="flex items-center gap-2.5 rounded-2xl border border-navy-900/8 bg-white px-3.5 py-2.5 text-[13px] font-semibold text-navy-900">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sea-700">
                        <Icon size={15} aria-hidden />
                      </span>
                      {label}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-[12.5px] text-ink-500">{t.stayDetail.childrenNote}</p>
            </Reveal>
          </div>

          {/* ── Booking widget ── */}
          <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
            <div className="overflow-hidden rounded-[1.8rem] border border-navy-900/10 bg-white shadow-[0_30px_70px_-34px_rgba(10,19,41,0.45)]">
              <div className="bg-navy-900 px-5 py-5 text-white">
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.stayDetail.widgetFrom}</p>
                    <p className="display mt-1 text-[2rem] leading-none">
                      {formatMoney(unit.baseRateMinor, unit.currency || 'MAD', locale)}
                      <span className="ms-1.5 font-sans text-[12px] font-semibold text-sand-100/70">{t.stayDetail.widgetPerNight}</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-sky-300">{fill(t.stayDetail.sqm, { n: unit.sizeSqm ?? 75 })}</span>
                </div>
              </div>

              <form onSubmit={submitSearch} className="space-y-3 p-5">
                <h2 className="display text-[1.35rem] text-navy-900">{t.stayDetail.widgetTitle}</h2>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="field-label">{t.common.checkIn}</span>
                    <input
                      type="date"
                      className="input mt-1"
                      value={form.checkIn}
                      min={today}
                      onChange={(e) => {
                        const v = e.target.value;
                        setForm((f) => ({ ...f, checkIn: v, checkOut: v && f.checkOut <= v ? addDays(v, 3) : f.checkOut }));
                      }}
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="field-label">{t.common.checkOut}</span>
                    <input
                      type="date"
                      className="input mt-1"
                      value={form.checkOut}
                      min={addDays(form.checkIn, 1)}
                      onChange={(e) => setForm((f) => ({ ...f, checkOut: e.target.value }))}
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="field-label">{t.common.adults}</span>
                    <select className="input mt-1" value={form.adults} onChange={(e) => setForm((f) => ({ ...f, adults: Number(e.target.value) }))}>
                      {[1, 2, 3, 4].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="field-label">{t.common.children}</span>
                    <select className="input mt-1" value={form.children} onChange={(e) => setForm((f) => ({ ...f, children: Number(e.target.value) }))}>
                      {[0, 1, 2, 3].map((n) => (
                        <option key={n} value={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {formError ? <p className="field-error" role="alert">{formError}</p> : null}
                <button type="submit" className="btn btn-clay w-full" disabled={loadingAvail}>
                  {loadingAvail ? <Spinner /> : null}
                  {loadingAvail ? t.stayDetail.checking : t.stayDetail.checkAvailability}
                </button>
              </form>

              <div className="border-t border-navy-900/8 bg-sand-50/70 p-5" aria-live="polite">
                {availError ? (
                  <div className="rounded-2xl bg-white p-4 text-center">
                    <p className="text-[13px] font-bold text-navy-900">{t.stayDetail.widgetErrorTitle}</p>
                    <p className="mt-1 text-xs text-ink-500">{t.stayDetail.widgetErrorText}</p>
                    <button type="button" className="btn btn-outline btn-sm mt-3" onClick={() => void runSearch(search)}>
                      {t.common.retry}
                    </button>
                  </div>
                ) : loadingAvail && !result ? (
                  <div className="space-y-2.5">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-20 w-full" />
                    <Skeleton className="h-20 w-full" />
                  </div>
                ) : result && offer ? (
                  offer.available && availablePlans.length > 0 ? (
                    <div className={loadingAvail ? 'opacity-60 transition-opacity' : ''}>
                      <p className="text-[12px] font-bold text-clay-600">{t.stayDetail.availableTitle}</p>
                      <p className="mt-0.5 text-[12px] text-ink-500">
                        {fill(t.stayDetail.availableFor, {
                          stay: plural(locale, nightCount, t.common.nights),
                          guests: `${adultsLabel}${childrenLabel}`,
                        })}
                      </p>
                      <ul className="mt-3 space-y-2.5">
                        {availablePlans.map((plan) => (
                          <li key={plan.ratePlanId} className="rounded-2xl border border-navy-900/10 bg-white p-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-extrabold text-navy-900">{pick(plan.name, locale)}</p>
                                <p className="mt-0.5 text-[11.5px] text-ink-500">{MEAL_PLAN_LABELS[plan.mealPlan]}</p>
                              </div>
                              <span className="shrink-0 rounded-full bg-sand-100 px-2 py-0.5 text-[10px] font-bold text-clay-600">
                                {formatMoney(plan.totalMinor ?? 0, result.currency, locale)}
                              </span>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink-600">
                              {plan.refundable ? (
                                <span className="inline-flex items-center gap-1 text-success-700"><ShieldCheck size={12} aria-hidden /> {fill(t.common.freeCancellationHours, { hours: plan.cancellationHours })}</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-clay-600"><CalendarX2 size={12} aria-hidden /> {t.common.nonRefundable}</span>
                              )}
                            </div>
                            <div className="mt-3 flex items-end justify-between gap-3 border-t border-navy-900/8 pt-3">
                              <div>
                                <span className="block text-[10px] font-bold tracking-[0.12em] text-ink-500 uppercase">{t.stayDetail.totalForStay}</span>
                                <span className="display text-[1.45rem] leading-none text-navy-900">{formatMoney(plan.totalMinor ?? 0, result.currency, locale)}</span>
                                <span className="mt-0.5 block text-[11px] text-ink-500">
                                  {fill(t.stayDetail.perNightApprox, { price: formatMoney(Math.round((plan.totalMinor ?? 0) / Math.max(1, nightCount)), result.currency, locale) })}
                                </span>
                              </div>
                              <button type="button" className="btn btn-navy btn-sm" onClick={() => choosePlan(plan)}>
                                {t.stayDetail.selectPlan}
                                <ChevronRight size={14} aria-hidden className="rtl:rotate-180" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-white p-4 text-center">
                      <p className="display text-xl text-navy-900">{t.stayDetail.soldOutTitle}</p>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">{t.stayDetail.soldOutText}</p>
                      <Link to={`/stay/${unit.slug}`} className="btn btn-outline btn-sm mt-3" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
                        {t.stayDetail.otherDates}
                      </Link>
                    </div>
                  )
                ) : result ? (
                  <div className="rounded-2xl bg-white p-4 text-center">
                    <p className="display text-xl text-navy-900">{t.stayDetail.soldOutTitle}</p>
                    <p className="mt-1 text-[12.5px] text-ink-500">{t.stayDetail.soldOutText}</p>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="mt-5 rounded-[1.8rem] border border-navy-900/8 bg-white p-5">
              <h3 className="flex items-center gap-2 text-[13px] font-extrabold text-navy-900">
                <Info size={15} className="text-clay-500" aria-hidden />
                {t.stayDetail.policiesTitle}
              </h3>
              <dl className="mt-3 space-y-2.5 text-[12.5px] leading-relaxed">
                <div className="flex justify-between gap-3">
                  <dt className="inline-flex items-center gap-1.5 text-ink-500"><Clock size={13} aria-hidden />{t.stayDetail.checkInLabel}</dt>
                  <dd className="text-end font-semibold text-navy-900">{fill(t.stayDetail.checkInValue, { time: checkInTime })}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="inline-flex items-center gap-1.5 text-ink-500"><Clock size={13} aria-hidden />{t.stayDetail.checkOutLabel}</dt>
                  <dd className="text-end font-semibold text-navy-900">{fill(t.stayDetail.checkOutValue, { time: checkOutTime })}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.stayDetail.cancellationLabel}</dt>
                  <dd className="max-w-[62%] text-end text-ink-700">{fill(t.stayDetail.cancellationValue, { hours: freeCancelHours })}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-500">{t.stayDetail.paymentLabel}</dt>
                  <dd className="max-w-[62%] text-end text-ink-700">{fill(t.stayDetail.paymentValue, { percent: depositPercent })}</dd>
                </div>
              </dl>
              <Link to="/legal/cancellation" className="link-arrow mt-4 inline-flex text-[12.5px] font-bold">
                {t.stayDetail.cancellationLink}
                <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
              </Link>
            </div>
          </aside>
        </div>
      </section>

      {/* ── Related ── */}
      <section className="bg-white py-16 sm:py-20">
        <div className="wrap">
          <p className="eyebrow">{t.stayDetail.relatedEyebrow}</p>
          <h2 className="display mt-3 text-[clamp(1.9rem,3.4vw,2.7rem)] text-navy-900">{t.stayDetail.relatedTitle}</h2>
          <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {related.map((u, i) => (
              <UnitCard key={u.id} unit={u} index={i} />
            ))}
          </div>
          <div className="mt-8">
            <Link to="/stay" className="btn btn-outline">
              {t.stayDetail.viewAllStays}
              <ArrowRight size={15} aria-hidden className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </section>

      <Lightbox items={photos} index={galleryIndex} onIndex={setGalleryIndex} onClose={() => setGalleryIndex(null)} />
    </>
  );
}
