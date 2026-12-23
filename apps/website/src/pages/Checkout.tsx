import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  Clock,
  Lock,
  ShieldCheck,
  Tag,
  Ticket,
  UserRound,
} from 'lucide-react';
import type { PublicBooking, PublicHold, Quote } from '@lunja/contracts';
import { MEAL_PLAN_LABELS, type OnlinePaymentMethod } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty } from '../lib/content';
import { api, ApiError } from '../lib/api';
import { useApi, type ApiResult } from '../lib/useApi';
import { addDays, fill, formatDate, formatMoney, formatTime, isValidISODate, nightsBetween, plural, sortedCountries, todayISO } from '../lib/format';
import { newIdempotencyKey, readSearch, rememberBookingToken, searchToQuery } from '../lib/booking';
import { PageHero } from '../components/PageHero';
import { ErrorBlock, Skeleton, Spinner } from '../components/States';

interface CheckoutParams {
  unitTypeId: string;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  rooms: number;
  promoCode?: string;
}

function readCheckoutParams(params: URLSearchParams): CheckoutParams | null {
  const unitTypeId = params.get('unitTypeId') ?? '';
  const ratePlanId = params.get('ratePlanId') ?? '';
  const checkIn = params.get('checkIn') ?? '';
  const checkOut = params.get('checkOut') ?? '';
  const adults = Number(params.get('adults') ?? '2');
  const children = Number(params.get('children') ?? '0');
  const rooms = Number(params.get('rooms') ?? '1');
  const promoCode = params.get('promoCode') || params.get('promo_code') || undefined;
  if (!unitTypeId || !ratePlanId || !isValidISODate(checkIn) || !isValidISODate(checkOut) || checkOut <= checkIn) return null;
  if (!Number.isInteger(adults) || adults < 1 || children < 0) return null;
  return { unitTypeId, ratePlanId, checkIn, checkOut, adults, children, rooms: rooms >= 1 ? rooms : 1, ...(promoCode ? { promoCode } : {}) };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface GuestForm {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
  requests: string;
}

export default function CheckoutPage() {
  const { t, locale } = useI18n();
  usePageMeta(t.meta.checkout.title, t.meta.checkout.description);
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { data: property } = useProperty();
  const input = useMemo(() => readCheckoutParams(params), [params]);

  const [appliedPromo, setAppliedPromo] = useState<string | null>(input?.promoCode ?? null);
  const [promoInput, setPromoInput] = useState(input?.promoCode ?? '');
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoAppliedNote, setPromoAppliedNote] = useState(false);

  const quoteState: ApiResult<Quote> = useApi<Quote>(
    (signal) =>
      api<Quote>('/public/quote', {
        method: 'POST',
        body: {
          unitTypeId: input?.unitTypeId,
          ratePlanId: input?.ratePlanId,
          checkIn: input?.checkIn,
          checkOut: input?.checkOut,
          adults: input?.adults ?? 2,
          children: input?.children ?? 0,
          rooms: input?.rooms ?? 1,
          promoCode: appliedPromo ?? null,
        },
        signal,
      }),
    [input?.unitTypeId, input?.ratePlanId, input?.checkIn, input?.checkOut, input?.adults, input?.children, input?.rooms, appliedPromo],
    { enabled: Boolean(input) },
  );
  const quote = quoteState.data;

  // Clear a promo that became invalid after a param change.
  useEffect(() => {
    setAppliedPromo(input?.promoCode ?? null);
    setPromoInput(input?.promoCode ?? '');
    setPromoError(null);
  }, [input?.unitTypeId, input?.ratePlanId, input?.checkIn, input?.checkOut, input?.promoCode]);

  // ── Guest + payment state ──
  const [guest, setGuest] = useState<GuestForm>({ firstName: '', lastName: '', email: '', phone: '', country: '', requests: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof GuestForm | 'terms', string>>>({});
  const [paymentMethod, setPaymentMethod] = useState<OnlinePaymentMethod>('pay_at_property');
  const [terms, setTerms] = useState(false);
  const countries = useMemo(() => sortedCountries(locale), [locale]);

  // ── Hold + confirm state ──
  const [hold, setHold] = useState<PublicHold | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [holding, setHolding] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [flowError, setFlowError] = useState<{ kind: 'sold_out' | 'hold_expired' | 'restriction' | 'occupancy' | 'promo' | 'generic' | 'network'; message: string } | null>(null);
  const holdKeyRef = useRef<string>(newIdempotencyKey('hold'));
  const bookingKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!hold) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hold]);

  const expiresMs = hold ? new Date(hold.expiresAt).getTime() : 0;
  const remainingMs = hold ? Math.max(0, expiresMs - now) : 0;
  const expired = Boolean(hold) && remainingMs <= 0;
  const locked = Boolean(hold) && !expired;

  useEffect(() => {
    if (expired && !flowError) {
      setFlowError({ kind: 'hold_expired', message: t.checkout.errors.holdExpiredText });
    }
  }, [expired, flowError, t.checkout.errors.holdExpiredText]);

  const resetHold = useCallback(() => {
    setHold(null);
    setFlowError(null);
    holdKeyRef.current = newIdempotencyKey('hold');
    bookingKeyRef.current = null;
    quoteState.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteState.reload]);

  const set = <K extends keyof GuestForm>(key: K, value: GuestForm[K]) => setGuest((g) => ({ ...g, [key]: value }));

  const applyPromo = async () => {
    const code = promoInput.trim().toUpperCase();
    setPromoError(null);
    setPromoAppliedNote(false);
    if (!code) {
      setAppliedPromo(null);
      return;
    }
    setAppliedPromo(code);
    setPromoAppliedNote(true);
  };

  // Show the invalid note only when the quote request for that promo failed.
  useEffect(() => {
    if (quoteState.error?.code === 'PROMO_INVALID' && appliedPromo) {
      setPromoError(t.checkout.summary.promoInvalid);
      setAppliedPromo(null);
      setPromoAppliedNote(false);
    }
  }, [quoteState.error, appliedPromo, t.checkout.summary.promoInvalid]);

  const validateGuest = (): boolean => {
    const e: Partial<Record<keyof GuestForm | 'terms', string>> = {};
    const err = t.checkout.guest.errors;
    if (!guest.firstName.trim()) e.firstName = err.firstName;
    if (!guest.lastName.trim()) e.lastName = err.lastName;
    if (!guest.email.trim()) e.email = err.email;
    else if (!EMAIL_RE.test(guest.email.trim())) e.email = err.emailInvalid;
    if (guest.phone.trim() && guest.phone.trim().replace(/\D/g, '').length < 6) e.phone = err.phone;
    if (guest.requests.trim().length > 1000) e.requests = err.requests;
    if (!terms) e.terms = t.checkout.terms.error;
    setErrors(e);
    if (Object.keys(e).length > 0) {
      const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
    return true;
  };

  const createHold = async () => {
    if (!input || !quote) return;
    setFlowError(null);
    if (!validateGuest()) return;
    setHolding(true);
    try {
      const created = await api<PublicHold>('/public/holds', {
        method: 'POST',
        body: {
          unitTypeId: input.unitTypeId,
          ratePlanId: input.ratePlanId,
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          adults: input.adults,
          children: input.children,
          rooms: input.rooms,
          promoCode: quote.promo?.code ?? null,
          guest: {
            firstName: guest.firstName.trim(),
            lastName: guest.lastName.trim(),
            email: guest.email.trim().toLowerCase(),
            phone: guest.phone.trim() || null,
            country: guest.country || null,
            preferredLanguage: locale,
          },
          specialRequests: guest.requests.trim() || null,
          idempotencyKey: holdKeyRef.current,
        },
      });
      bookingKeyRef.current = newIdempotencyKey('booking');
      setNow(Date.now());
      setHold(created);
    } catch (err) {
      handleFlowError(err);
    } finally {
      setHolding(false);
    }
  };

  const confirmBooking = async () => {
    if (!hold || expired) return;
    setFlowError(null);
    setConfirming(true);
    try {
      const booking = await api<PublicBooking>('/public/bookings', {
        method: 'POST',
        body: {
          holdToken: hold.token,
          paymentMethod,
          specialRequests: guest.requests.trim() || null,
          termsAccepted: true,
          idempotencyKey: bookingKeyRef.current ?? newIdempotencyKey('booking'),
        },
      });
      rememberBookingToken(booking.publicToken);
      navigate(`/booking/${booking.publicToken}`, { replace: true, state: { justBooked: !location.state?.justBooked } });
    } catch (err) {
      handleFlowError(err);
    } finally {
      setConfirming(false);
    }
  };

  const handleFlowError = (err: unknown) => {
    const apiErr = err instanceof ApiError ? err : new ApiError('UNKNOWN', 'error', 0);
    switch (apiErr.code) {
      case 'SOLD_OUT':
        setFlowError({ kind: 'sold_out', message: t.checkout.errors.soldOutText });
        break;
      case 'HOLD_EXPIRED':
      case 'GONE':
        setFlowError({ kind: 'hold_expired', message: t.checkout.errors.holdExpiredText });
        break;
      case 'RESTRICTION_FAILED':
        setFlowError({ kind: 'restriction', message: apiErr.message });
        setHold(null);
        quoteState.reload();
        break;
      case 'OCCUPANCY_EXCEEDED':
        setFlowError({ kind: 'occupancy', message: apiErr.message });
        break;
      case 'PROMO_INVALID':
        setFlowError({ kind: 'promo', message: t.checkout.errors.promoText });
        setAppliedPromo(null);
        quoteState.reload();
        break;
      case 'NETWORK_ERROR':
        setFlowError({ kind: 'network', message: apiErr.message });
        break;
      default:
        setFlowError({ kind: 'generic', message: apiErr.message || t.checkout.errors.genericTitle });
    }
  };

  // ── Invalid link ──
  if (!input) {
    return (
      <>
        <PageHero eyebrow={t.checkout.hero.eyebrow} before={t.checkout.hero.title} lead={t.checkout.hero.lead} size="sm" />
        <section className="bg-sand-50 py-16 sm:py-20">
          <div className="wrap max-w-2xl">
            <div className="card px-6 py-12 text-center sm:px-10">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-clay-100 text-clay-600"><AlertCircle size={24} aria-hidden /></span>
              <h2 className="display mt-5 text-3xl text-navy-900">{t.checkout.invalidTitle}</h2>
              <p className="mt-3 text-[14.5px] leading-relaxed text-ink-600">{t.checkout.invalidText}</p>
              <Link to="/book" className="btn btn-clay mt-7">{t.checkout.invalidCta}</Link>
            </div>
          </div>
        </section>
      </>
    );
  }

  const nights = nightsBetween(input.checkIn, input.checkOut);
  const searchQs = new URLSearchParams(
    searchToQuery({ checkIn: input.checkIn, checkOut: input.checkOut, adults: input.adults, children: input.children }),
  ).toString();
  const restrictionText = (reason: unknown): string | null => {
    const table = t.checkout.restrictions as Record<string, string>;
    return typeof reason === 'string' && table[reason] ? table[reason] : null;
  };
  const quoteError = quoteState.error;
  const restrictionMessage = quoteError?.code === 'RESTRICTION_FAILED' ? restrictionText((quoteError.details as { reason?: string } | null)?.reason) : null;
  const minutes = Math.floor(remainingMs / 60000);
  const seconds = Math.floor((remainingMs % 60000) / 1000);
  const checkInTime = property?.settings.checkInTime ?? '15:00';
  const checkOutTime = property?.settings.checkOutTime ?? '11:00';
  const stepIndex = hold ? 3 : 2;

  return (
    <>
      <PageHero eyebrow={t.checkout.hero.eyebrow} before={t.checkout.hero.title} lead={t.checkout.hero.lead} size="sm">
        <ol className="mt-7 flex flex-wrap items-center gap-2 text-[12px] font-bold" aria-label={t.book.stepsTitle}>
          {[t.checkout.steps.search, t.checkout.steps.details, t.checkout.steps.confirm].map((label, i) => (
            <li key={label} className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${i + 1 < stepIndex ? 'bg-sky-300/20 text-sky-300' : i + 1 === stepIndex ? 'bg-clay-500 text-white' : 'bg-white/10 text-white/55'}`}>
                {i + 1 < stepIndex ? <Check size={12} aria-hidden /> : <span>{i + 1}</span>}
                {label}
              </span>
              {i < 2 ? <span className="h-px w-5 bg-white/20" aria-hidden /> : null}
            </li>
          ))}
        </ol>
      </PageHero>

      <section className="bg-sand-50 py-10 sm:py-14">
        <div className="wrap">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <Link to={`/book?${searchQs}`} className="link-arrow inline-flex font-bold">
              <ArrowLeft size={15} aria-hidden className="rtl:rotate-180" />
              {t.checkout.backToResults}
            </Link>
            <Link to={`/book?${searchQs}`} className="text-ink-500 underline-offset-4 hover:text-navy-900 hover:underline">{t.checkout.changeSearch}</Link>
          </div>

          {/* ── Quote loading / error ── */}
          {quoteState.loading && !quote ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(380px,1.05fr)]">
              <Skeleton className="h-[520px] w-full rounded-[2rem]" />
              <Skeleton className="h-[620px] w-full rounded-[2rem]" />
            </div>
          ) : quoteError && !quote ? (
            <div className="mx-auto max-w-2xl">
              {restrictionMessage ? (
                <div className="card px-6 py-10 text-center">
                  <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-clay-100 text-clay-600"><AlertCircle size={24} aria-hidden /></span>
                  <h2 className="display mt-4 text-3xl text-navy-900">{t.checkout.errors.restrictionTitle}</h2>
                  <p className="mt-3 text-[14.5px] leading-relaxed text-ink-600">{restrictionMessage}</p>
                  <Link to={`/book?${searchQs}`} className="btn btn-clay mt-7">{t.checkout.errors.changeSearchCta}</Link>
                </div>
              ) : quoteError.code === 'OCCUPANCY_EXCEEDED' ? (
                <div className="card px-6 py-10 text-center">
                  <h2 className="display text-3xl text-navy-900">{t.checkout.errors.occupancyTitle}</h2>
                  <p className="mt-3 text-[14.5px] text-ink-600">{t.checkout.errors.occupancyText}</p>
                  <Link to={`/book?${searchQs}`} className="btn btn-clay mt-7">{t.checkout.errors.changeSearchCta}</Link>
                </div>
              ) : (
                <ErrorBlock error={quoteError} title={t.checkout.quoteErrorTitle} text={t.checkout.quoteErrorText} onRetry={quoteState.reload} />
              )}
            </div>
          ) : quote ? (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,0.95fr)_minmax(380px,1.05fr)]">
              {/* ── Summary column ── */}
              <div className="space-y-4 lg:sticky lg:top-24">
                <div className="overflow-hidden rounded-[2rem] border border-navy-900/8 bg-white shadow-[0_30px_70px_-44px_rgba(10,19,41,0.45)]">
                  <div className="flex items-center gap-4 bg-navy-900 p-5 text-white">
                    <div className="min-w-0 flex-1">
                      <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.checkout.summary.title}</p>
                      <h2 className="display mt-1 text-[1.6rem] leading-tight">{pick(quote.unitType.name, locale)}</h2>
                      <p className="mt-1 text-[12px] text-sand-100/70">
                        {pick(quote.ratePlan.name, locale)} · {MEAL_PLAN_LABELS[quote.ratePlan.mealPlan]}
                      </p>
                    </div>
                  </div>
                  <div className={quoteState.loading ? 'p-5 opacity-60 transition-opacity' : 'p-5 transition-opacity'}>
                    <dl className="grid grid-cols-2 gap-4 text-[13px]">
                      <div>
                        <dt className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.checkout.summary.dates}</dt>
                        <dd className="mt-1 font-bold text-navy-900">{formatDate(input.checkIn, locale, 'medium')} → {formatDate(input.checkOut, locale, 'medium')}</dd>
                        <dd className="text-[11.5px] text-ink-500">{plural(locale, nights, t.common.nights)}</dd>
                      </div>
                      <div>
                        <dt className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.checkout.summary.guests}</dt>
                        <dd className="mt-1 font-bold text-navy-900">
                          {plural(locale, input.adults, t.common.adultsCount)}{input.children ? ` · ${plural(locale, input.children, t.common.childrenCount)}` : ''}
                        </dd>
                      </div>
                    </dl>

                    <div className="mt-5 rounded-2xl bg-sand-50 p-4">
                      <p className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.checkout.summary.nightlyTitle}</p>
                      <ul className="mt-2.5 space-y-1.5 text-[12.5px] text-ink-600">
                        {quote.nightly.map((n) => (
                          <li key={n.date} className="flex justify-between gap-3">
                            <span>{fill(t.checkout.summary.nightOf, { date: formatDate(n.date, locale, 'short') })}</span>
                            <span className="font-semibold tabular-nums text-navy-900">{formatMoney(n.priceMinor, quote.currency, locale)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <dl className="mt-4 space-y-2 text-[13.5px]">
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-600">{t.checkout.summary.roomTotal}</dt>
                        <dd className="font-semibold tabular-nums text-navy-900">{formatMoney(quote.roomTotalMinor, quote.currency, locale)}</dd>
                      </div>
                      {quote.discountMinor > 0 ? (
                        <div className="flex justify-between gap-3 text-success-700">
                          <dt>{t.checkout.summary.discount}{quote.promo ? ` · ${quote.promo.code}` : ''}</dt>
                          <dd className="font-semibold tabular-nums">−{formatMoney(quote.discountMinor, quote.currency, locale)}</dd>
                        </div>
                      ) : null}
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-600">{t.checkout.summary.vat}</dt>
                        <dd className="font-semibold tabular-nums text-navy-900">{formatMoney(quote.vatMinor, quote.currency, locale)}</dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-ink-600">{t.checkout.summary.touristTax}</dt>
                        <dd className="font-semibold tabular-nums text-navy-900">{formatMoney(quote.touristTaxMinor, quote.currency, locale)}</dd>
                      </div>
                      <div className="mt-2 flex items-end justify-between gap-3 border-t border-navy-900/10 pt-3">
                        <dt className="font-display text-xl text-navy-900">{t.checkout.summary.total}</dt>
                        <dd className="display text-[1.8rem] leading-none text-navy-900">{formatMoney(quote.totalMinor, quote.currency, locale)}</dd>
                      </div>
                      {paymentMethod === 'bank_transfer' ? (
                        <div className="flex justify-between gap-3 rounded-xl bg-sky-100 px-3 py-2 text-[12.5px] text-sea-700">
                          <dt>{t.checkout.summary.deposit}</dt>
                          <dd className="font-bold tabular-nums">{formatMoney(quote.depositMinor, quote.currency, locale)}</dd>
                        </div>
                      ) : null}
                    </dl>

                    {/* Promo code */}
                    <div className="mt-4 border-t border-navy-900/8 pt-4">
                      <label htmlFor="promo" className="field-label flex items-center gap-1.5"><Ticket size={13} aria-hidden /> {t.checkout.summary.promoLabel}</label>
                      <div className="mt-1.5 flex gap-2">
                        <input
                          id="promo"
                          className="input flex-1 uppercase"
                          value={promoInput}
                          onChange={(e) => { setPromoInput(e.target.value.toUpperCase()); setPromoError(null); }}
                          placeholder={t.checkout.summary.promoPlaceholder}
                          disabled={Boolean(hold)}
                          autoComplete="off"
                        />
                        {quote.promo ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={Boolean(hold) || quoteState.loading}
                            onClick={() => { setPromoInput(''); setAppliedPromo(null); setPromoError(null); setPromoAppliedNote(false); }}
                          >
                            {t.checkout.summary.promoRemove}
                          </button>
                        ) : (
                          <button type="button" className="btn btn-navy btn-sm" disabled={Boolean(hold) || quoteState.loading} onClick={() => void applyPromo()}>
                            {quoteState.loading ? t.checkout.summary.promoChecking : t.checkout.summary.promoApply}
                          </button>
                        )}
                      </div>
                      {promoError ? <p className="field-error" role="alert">{promoError}</p> : null}
                      {quote.promo ? (
                        <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-success-700">
                          <Check size={13} aria-hidden />
                          {fill(t.checkout.summary.promoApplied, { code: quote.promo.code, name: quote.promo.name })}
                        </p>
                      ) : promoAppliedNote && !quoteState.loading && appliedPromo === null && !promoError ? (
                        <p className="mt-1.5 text-[12px] text-ink-500">{t.checkout.summary.updated}</p>
                      ) : null}
                    </div>

                    {/* Cancellation policy */}
                    <div className="mt-4 rounded-2xl border border-navy-900/8 p-3.5 text-[12.5px] leading-relaxed">
                      <p className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.checkout.summary.cancellationTitle}</p>
                      {quote.cancellationPolicy.refundable && quote.cancellationPolicy.freeCancelBefore ? (
                        <p className="mt-1.5 font-semibold text-success-700">
                          {fill(t.checkout.summary.freeCancelUntil, { date: formatDate(quote.cancellationPolicy.freeCancelBefore.slice(0, 10), locale, 'medium') })}
                          {quote.cancellationPolicy.penaltyPercent > 0 ? ` · ${fill(t.checkout.summary.penaltyAfter, { percent: quote.cancellationPolicy.penaltyPercent })}` : ''}
                        </p>
                      ) : (
                        <p className="mt-1.5 font-semibold text-clay-600">{t.checkout.summary.nonRefundable}</p>
                      )}
                      <Link to="/legal/cancellation" className="link-arrow mt-2 inline-flex text-[12px] font-bold">
                        {t.checkout.summary.policyLink}
                      </Link>
                    </div>
                  </div>
                </div>

                <p className="flex items-start gap-2 px-1 text-[11.5px] leading-relaxed text-ink-500">
                  <Lock size={13} className="mt-0.5 shrink-0" aria-hidden />
                  {t.checkout.secureNote}
                </p>
              </div>

              {/* ── Guest + payment column ── */}
              <div className="rounded-[2rem] border border-navy-900/8 bg-white p-6 shadow-[0_30px_70px_-44px_rgba(10,19,41,0.45)] sm:p-8">
                {/* Flow banners */}
                {flowError ? (
                  <div role="alert" className="mb-5 rounded-2xl border border-danger-600/25 bg-danger-100 p-4 text-[13px] leading-relaxed text-danger-700">
                    <p className="flex items-center gap-2 font-extrabold">
                      <AlertCircle size={16} aria-hidden />
                      {flowError.kind === 'sold_out' ? t.checkout.errors.soldOutTitle
                        : flowError.kind === 'hold_expired' ? t.checkout.errors.holdExpiredTitle
                        : flowError.kind === 'restriction' ? t.checkout.errors.restrictionTitle
                        : flowError.kind === 'occupancy' ? t.checkout.errors.occupancyTitle
                        : flowError.kind === 'promo' ? t.checkout.errors.promoTitle
                        : t.checkout.errors.genericTitle}
                    </p>
                    <p className="mt-1.5 text-danger-700/90">{flowError.message}</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {flowError.kind === 'sold_out' ? (
                        <Link to={`/book?${searchQs}`} className="btn btn-sm btn-navy">{t.checkout.errors.soldOutCta}</Link>
                      ) : flowError.kind === 'hold_expired' ? (
                        <button type="button" className="btn btn-sm btn-navy" onClick={resetHold}>{t.checkout.errors.refreshCta}</button>
                      ) : flowError.kind === 'restriction' || flowError.kind === 'occupancy' || flowError.kind === 'promo' ? (
                        <Link to={`/book?${searchQs}`} className="btn btn-sm btn-navy">{t.checkout.errors.changeSearchCta}</Link>
                      ) : (
                        <button type="button" className="btn btn-sm btn-navy" onClick={() => setFlowError(null)}>{t.checkout.errors.dismiss}</button>
                      )}
                    </div>
                  </div>
                ) : null}

                <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (locked) void confirmBooking(); else void createHold(); }} noValidate>
                  {/* Guest details */}
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="display flex items-center gap-2 text-[1.6rem] text-navy-900">
                      <UserRound size={20} className="text-clay-500" aria-hidden />
                      {t.checkout.guest.title}
                    </h2>
                  </div>
                  <p className="mt-1.5 text-[12.5px] text-ink-500">{t.checkout.guest.lead}</p>
                  {locked ? <p className="mt-3 flex items-start gap-2 rounded-xl bg-sky-100 px-3 py-2 text-[12px] font-semibold text-sea-700"><Lock size={13} className="mt-0.5 shrink-0" aria-hidden />{t.checkout.submit.lockedNotice}</p> : null}

                  <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="field-label">{t.checkout.guest.firstName} *</span>
                      <input className="input mt-1.5" value={guest.firstName} onChange={(e) => set('firstName', e.target.value)} autoComplete="given-name" disabled={locked} aria-invalid={Boolean(errors.firstName)} required />
                      {errors.firstName ? <span className="field-error" role="alert">{errors.firstName}</span> : null}
                    </label>
                    <label className="block">
                      <span className="field-label">{t.checkout.guest.lastName} *</span>
                      <input className="input mt-1.5" value={guest.lastName} onChange={(e) => set('lastName', e.target.value)} autoComplete="family-name" disabled={locked} aria-invalid={Boolean(errors.lastName)} required />
                      {errors.lastName ? <span className="field-error" role="alert">{errors.lastName}</span> : null}
                    </label>
                    <label className="block">
                      <span className="field-label">{t.checkout.guest.email} *</span>
                      <input className="input mt-1.5" type="email" inputMode="email" value={guest.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" disabled={locked} aria-invalid={Boolean(errors.email)} required />
                      {errors.email ? <span className="field-error" role="alert">{errors.email}</span> : <span className="field-hint">{t.checkout.guest.emailHint}</span>}
                    </label>
                    <label className="block">
                      <span className="field-label">{t.checkout.guest.phone} <span className="font-normal normal-case opacity-60">({t.common.optional})</span></span>
                      <input className="input mt-1.5" type="tel" value={guest.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" disabled={locked} aria-invalid={Boolean(errors.phone)} />
                      {errors.phone ? <span className="field-error" role="alert">{errors.phone}</span> : <span className="field-hint">{t.checkout.guest.phoneHint}</span>}
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="field-label">{t.checkout.guest.country} <span className="font-normal normal-case opacity-60">({t.common.optional})</span></span>
                      <select className="input mt-1.5" value={guest.country} onChange={(e) => set('country', e.target.value)} disabled={locked} autoComplete="country">
                        <option value="">{t.checkout.guest.countryPh}</option>
                        {countries.map((c) => (
                          <option key={c.code} value={c.code}>{c.name}</option>
                        ))}
                      </select>
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="field-label">{t.checkout.guest.requests} <span className="font-normal normal-case opacity-60">({t.common.optional})</span></span>
                      <textarea className="input mt-1.5 min-h-[96px] resize-y" value={guest.requests} onChange={(e) => set('requests', e.target.value)} placeholder={t.checkout.guest.requestsPh} disabled={locked} aria-invalid={Boolean(errors.requests)} />
                      {errors.requests ? <span className="field-error" role="alert">{errors.requests}</span> : <span className="field-hint">{t.checkout.guest.requestsHint}</span>}
                    </label>
                  </div>

                  {/* Payment method */}
                  <h3 className="display mt-8 text-[1.4rem] text-navy-900">{t.checkout.payment.title}</h3>
                  <div className="mt-3 space-y-3">
                    <label className={`flex cursor-pointer gap-3 rounded-2xl border-2 p-4 transition-colors ${paymentMethod === 'pay_at_property' ? 'border-clay-500 bg-clay-100/40' : 'border-navy-900/10 hover:border-navy-900/25'} ${locked ? 'cursor-default opacity-90' : ''}`}>
                      <input type="radio" name="payment" className="mt-1 h-4 w-4 accent-[#b45a46]" checked={paymentMethod === 'pay_at_property'} onChange={() => setPaymentMethod('pay_at_property')} disabled={locked} />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2 text-[14px] font-extrabold text-navy-900">
                          <Banknote size={15} className="text-clay-500" aria-hidden />
                          {t.checkout.payment.payAtProperty.title}
                          <span className="rounded-full bg-success-100 px-2 py-0.5 text-[10px] font-bold text-success-700">{t.checkout.payment.payAtProperty.badge}</span>
                        </span>
                        <span className="mt-1 block text-[12.5px] leading-relaxed text-ink-600">{t.checkout.payment.payAtProperty.text}</span>
                      </span>
                    </label>
                    <label className={`flex cursor-pointer gap-3 rounded-2xl border-2 p-4 transition-colors ${paymentMethod === 'bank_transfer' ? 'border-clay-500 bg-clay-100/40' : 'border-navy-900/10 hover:border-navy-900/25'} ${locked ? 'cursor-default opacity-90' : ''}`}>
                      <input type="radio" name="payment" className="mt-1 h-4 w-4 accent-[#b45a46]" checked={paymentMethod === 'bank_transfer'} onChange={() => setPaymentMethod('bank_transfer')} disabled={locked} />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-2 text-[14px] font-extrabold text-navy-900">
                          <ShieldCheck size={15} className="text-clay-500" aria-hidden />
                          {fill(t.checkout.payment.bankTransfer.title, { percent: property?.settings.depositPercent ?? 20 })}
                        </span>
                        <span className="mt-1 block text-[12.5px] leading-relaxed text-ink-600">{t.checkout.payment.bankTransfer.text}</span>
                        <span className="mt-2 block text-[12.5px] font-bold text-clay-600">{fill(t.checkout.payment.bankTransfer.deposit, { amount: formatMoney(quote.depositMinor, quote.currency, locale) })}</span>
                        <span className="mt-0.5 block text-[12px] text-ink-500">{t.checkout.payment.bankTransfer.balance}</span>
                        {paymentMethod === 'bank_transfer' ? (
                          <span className="mt-3 block rounded-xl bg-white/80 p-3 text-[12px] leading-relaxed text-ink-600">
                            <strong className="block text-[11px] font-bold tracking-wide text-navy-900 uppercase">{t.checkout.payment.bankTransfer.instructionsTitle}</strong>
                            <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                              {t.checkout.payment.bankTransfer.instructions.map((line) => (
                                <li key={line}>{line}</li>
                              ))}
                            </ol>
                          </span>
                        ) : null}
                      </span>
                    </label>
                  </div>

                  {/* Terms */}
                  <div className="mt-5 rounded-2xl bg-sand-50 p-4">
                    <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-relaxed text-ink-600">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#b45a46]"
                        checked={terms}
                        onChange={(e) => { setTerms(e.target.checked); if (e.target.checked) setErrors((x) => ({ ...x, terms: undefined })); }}
                        disabled={locked}
                        aria-invalid={Boolean(errors.terms)}
                      />
                      <span>
                        {t.checkout.terms.labelBefore}{' '}
                        <Link to="/legal/terms" target="_blank" className="font-bold text-navy-900 underline underline-offset-2 hover:text-clay-600">{t.checkout.terms.termsLink}</Link>{' '}
                        {t.checkout.terms.labelMid}{' '}
                        <Link to="/legal/privacy" target="_blank" className="font-bold text-navy-900 underline underline-offset-2 hover:text-clay-600">{t.checkout.terms.privacyLink}</Link>{' '}
                        {t.checkout.terms.labelAfter}
                      </span>
                    </label>
                    {errors.terms ? <p className="field-error" role="alert">{errors.terms}</p> : null}
                  </div>

                  {/* Hold state + submit */}
                  {hold ? (
                    <div className="mt-5 rounded-2xl border border-clay-500/25 bg-clay-100/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="flex items-center gap-1.5 text-[13px] font-extrabold text-navy-900"><Clock size={14} className="text-clay-600" aria-hidden />{expired ? t.checkout.submit.expiredTitle : t.checkout.submit.heldTitle}</p>
                          <p className="mt-1 max-w-md text-[12px] leading-relaxed text-ink-600">{expired ? t.checkout.submit.expiredText : t.checkout.submit.heldText}</p>
                        </div>
                        <div className="text-end">
                          <p className="text-[10px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.checkout.submit.countdown}</p>
                          <p className={`font-mono text-2xl font-bold tabular-nums ${expired ? 'text-danger-600' : remainingMs < 120000 ? 'text-clay-600' : 'text-navy-900'}`} aria-live="polite">
                            {expired ? '00:00' : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`}
                          </p>
                          <p className="mt-0.5 text-[10.5px] text-ink-500">{fill(t.checkout.submit.expiresAt, { time: formatTime(hold.expiresAt, locale) })}</p>
                        </div>
                      </div>
                      {!expired ? (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-clay-500/15 pt-3">
                          <p className="text-[12px] font-semibold text-navy-900">
                            {paymentMethod === 'bank_transfer'
                              ? fill(t.checkout.submit.youPay, { amount: formatMoney(quote.depositMinor, quote.currency, locale) })
                              : t.checkout.submit.youPayNone}
                            {' · '}
                            {fill(t.checkout.submit.dueAtHotel, { amount: formatMoney(Math.max(0, quote.totalMinor - (paymentMethod === 'bank_transfer' ? quote.depositMinor : 0)), quote.currency, locale) })}
                          </p>
                          <button type="button" className="text-[12px] font-bold text-clay-600 underline-offset-2 hover:underline" onClick={resetHold} disabled={confirming}>
                            {t.checkout.submit.cancelHold}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    className="btn btn-clay btn-lg btn-block mt-6"
                    disabled={holding || confirming || expired || quoteState.loading}
                  >
                    {holding || confirming ? <Spinner /> : null}
                    {locked
                      ? confirming ? t.checkout.submit.confirming : t.checkout.submit.confirm
                      : holding ? t.checkout.submit.holding : t.checkout.submit.hold}
                    {!holding && !confirming ? <ArrowRight size={17} aria-hidden className="rtl:rotate-180" /> : null}
                  </button>
                  <p className="mt-3 text-center text-[11.5px] text-ink-500">
                    {locked ? t.checkout.submit.confirmNote : t.common.requiredFields}
                  </p>
                </form>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}
