import { useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  BedDouble,
  CalendarPlus,
  CalendarX2,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Mail,
  MapPin,
  Phone,
  Printer,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import type { PublicBooking, PublicBookingResult } from '@lunja/contracts';
import { MEAL_PLAN_LABELS } from '@lunja/contracts';
import { pick, useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty } from '../lib/content';
import { api, ApiError } from '../lib/api';
import { useApi } from '../lib/useApi';
import { HOTEL } from '../lib/constants';
import { fill, formatDate, formatMoney, formatTimestamp, plural } from '../lib/format';
import { buildIcs, downloadTextFile } from '../lib/ics';
import { ErrorBlock, Skeleton, Spinner } from '../components/States';

const STATUS_TONE: Record<string, string> = {
  pending: 'bg-warn-100 text-warn-700 border-warn-600/25',
  confirmed: 'bg-success-100 text-success-700 border-success-500/25',
  checked_in: 'bg-info-100 text-info-700 border-info-700/20',
  checked_out: 'bg-ink-100 text-ink-700 border-ink-300',
  cancelled: 'bg-danger-100 text-danger-700 border-danger-600/25',
  no_show: 'bg-clay-100 text-clay-600 border-clay-500/25',
};

export default function BookingViewPage() {
  const { token = '' } = useParams();
  const location = useLocation();
  const { t, locale } = useI18n();
  usePageMeta(t.meta.booking.title, t.meta.booking.description);
  const { data: property } = useProperty();
  const { data: booking, loading, error, reload, setData } = useApi<PublicBooking>((signal) => api<PublicBooking>(`/public/bookings/${encodeURIComponent(token)}`, { signal }), [token]);

  const justBooked = Boolean((location.state as { justBooked?: boolean } | null)?.justBooked);
  const [copied, setCopied] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [refundNote, setRefundNote] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState(false);

  const manageUrl = useMemo(() => (typeof window !== 'undefined' ? `${window.location.origin}/booking/${token}` : ''), [token]);

  if (loading && !booking) {
    return (
      <div className="wrap pt-32 pb-20">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="mt-4 h-16 w-2/3" />
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Skeleton className="h-[460px] w-full rounded-[2rem]" />
          <Skeleton className="h-[360px] w-full rounded-[2rem]" />
        </div>
      </div>
    );
  }

  if (error && !booking) {
    const notFound = error instanceof ApiError && error.status === 404;
    return (
      <section className="bg-sand-50 pt-32 pb-24">
        <div className="wrap max-w-2xl">
          {notFound ? (
            <div className="card px-6 py-12 text-center sm:px-10">
              <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-clay-100 text-clay-600"><CalendarX2 size={24} aria-hidden /></span>
              <h1 className="display mt-5 text-4xl text-navy-900">{t.booking.notFoundTitle}</h1>
              <p className="lead mt-3 text-ink-600">{t.booking.notFoundText}</p>
              <Link to="/manage" className="btn btn-clay mt-7">{t.booking.notFoundCta}</Link>
            </div>
          ) : (
            <ErrorBlock error={error} onRetry={reload} />
          )}
        </div>
      </section>
    );
  }
  if (!booking) return null;

  const b = booking;
  const cancelled = b.status === 'cancelled';
  const checkInTime = b.hotel.checkInTime;
  const checkOutTime = b.hotel.checkOutTime;
  const depositPercent = property?.settings.depositPercent ?? HOTEL.depositPercent;
  const depositAmount = Math.round((b.totalMinor * depositPercent) / 100);
  const isBankPending = b.status === 'pending' && b.paymentMethod === 'bank_transfer';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(manageUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — the link is visible for manual copy */
    }
  };

  const addToCalendar = () => {
    const ics = buildIcs({
      uid: `booking-${b.reference}@lunjavillage.com`,
      startDate: b.checkIn,
      endDate: b.checkOut,
      summary: fill(t.booking.ics.summary, { unit: pick(b.unitType.name, locale) }),
      description: fill(t.booking.ics.description, {
        reference: b.reference,
        ratePlan: pick(b.ratePlan.name, locale),
        checkIn: checkInTime,
        checkOut: checkOutTime,
        phone: b.hotel.phone ?? HOTEL.phone,
      }),
      location: `${b.hotel.name}, ${b.hotel.addressLine ?? HOTEL.addressLine}, ${b.hotel.city ?? HOTEL.city}`,
    });
    downloadTextFile(`lunja-village-${b.reference}.ics`, ics, 'text/calendar;charset=utf-8');
  };

  const submitCancel = async (e?: FormEvent) => {
    e?.preventDefault();
    setCancelling(true);
    setCancelError(null);
    try {
      const result = await api<PublicBookingResult>(`/public/bookings/${encodeURIComponent(token)}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason.trim() || null },
      });
      setData(result.booking);
      setCancelSuccess(true);
      setCancelOpen(false);
      if (result.refund && result.refund.amountMinor > 0) {
        setRefundNote(fill(t.booking.cancel.refundRecorded, { amount: formatMoney(result.refund.amountMinor, b.currency, locale) }));
      } else {
        setRefundNote(t.booking.cancel.refundNone);
      }
    } catch (err) {
      const apiErr = err instanceof ApiError ? err : new ApiError('UNKNOWN', '', 0);
      if (apiErr.code === 'NOT_CANCELLABLE') {
        setCancelOpen(false);
        setCancelError(apiErr.message || t.booking.cancel.blockedFallback);
        reload();
      } else {
        setCancelError(apiErr.code === 'NETWORK_ERROR' ? t.common.errorNetworkText : apiErr.message || t.booking.cancel.errorTitle);
      }
    } finally {
      setCancelling(false);
    }
  };

  const methodLabel = b.paymentMethod ? (t.booking.price.methodLabels as Record<string, string>)[b.paymentMethod] ?? b.paymentMethod : null;
  const policyDate = b.cancellationPolicy.freeCancelBefore ? formatTimestamp(b.cancellationPolicy.freeCancelBefore, locale) : null;

  return (
    <>
      {/* ── Thank-you band ── */}
      <section className="on-dark relative overflow-hidden bg-navy-900 pt-28 pb-16 text-white sm:pt-36 sm:pb-20">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-30" aria-hidden />
        <div className="pointer-events-none absolute -top-32 end-[-8%] h-[360px] w-[360px] rounded-full bg-sky-300/15 blur-3xl" aria-hidden />
        <div className="wrap relative">
          <p className="eyebrow">{cancelled ? t.booking.eyebrow : justBooked ? t.booking.eyebrowNew : t.booking.eyebrow}</p>
          <h1 className="display mt-4 max-w-3xl text-[clamp(2.2rem,5vw,3.8rem)]">
            {cancelled ? t.booking.titleCancelled : b.status === 'pending' ? fill(t.booking.thanksTitlePending, { name: b.guest.firstName }) : fill(t.booking.thanksTitle, { name: b.guest.firstName })}
          </h1>
          <p className="lead mt-4 max-w-2xl text-sand-100/75">
            {cancelled ? t.booking.banners.cancelledText : b.status === 'pending' ? fill(t.booking.thanksLeadPending, { email: b.guest.email }) : fill(t.booking.thanksLead, { email: b.guest.email })}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 font-mono text-[15px] font-bold tracking-wide text-white backdrop-blur">
              <span className="text-[10px] font-sans font-bold tracking-[0.16em] text-sky-300 uppercase">{t.booking.reference}</span>
              {b.reference}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-bold ${STATUS_TONE[b.status] ?? 'bg-white/10 text-white'}`}>
              {t.booking.status[b.status]}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[12px] font-bold ${STATUS_TONE[b.paymentStatus] ?? 'bg-white/10 text-white'}`}>
              {t.booking.paymentStatus[b.paymentStatus]}
            </span>
          </div>
        </div>
      </section>

      <section className="bg-sand-50 py-10 sm:py-14">
        <div className="wrap print-area">
          {/* ── Banners ── */}
          <div className="no-print space-y-3">
            {cancelSuccess ? (
              <div role="status" className="flex items-start gap-3 rounded-2xl border border-success-500/25 bg-success-100 px-5 py-4 text-success-700">
                <CheckCircle2 size={19} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="text-[14px] font-extrabold">{t.booking.cancel.successTitle}</p>
                  <p className="mt-0.5 text-[13px]">{t.booking.cancel.successText}</p>
                  {refundNote ? <p className="mt-1 text-[12.5px] font-semibold">{refundNote}</p> : null}
                </div>
              </div>
            ) : null}

            {!cancelled && cancelError ? (
              <div role="alert" className="flex items-start gap-3 rounded-2xl border border-clay-500/25 bg-clay-100 px-5 py-4 text-clay-600">
                <AlertTriangle size={19} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="text-[14px] font-extrabold">{t.booking.cancel.blockedTitle}</p>
                  <p className="mt-0.5 text-[13px]">{cancelError}</p>
                  <a href={`mailto:${b.hotel.email ?? HOTEL.email}`} className="link-arrow mt-2 inline-flex text-[12.5px] font-bold">
                    {t.booking.cancel.contactHotel}
                    <ArrowRight size={13} aria-hidden className="rtl:rotate-180" />
                  </a>
                </div>
              </div>
            ) : null}

            {isBankPending ? (
              <Banner tone="warn" icon={Clock} title={t.booking.banners.bankPendingTitle}>
                {fill(t.booking.banners.bankPendingText, { amount: formatMoney(depositAmount, b.currency, locale), reference: b.reference })}
              </Banner>
            ) : null}
            {!cancelled && b.status === 'confirmed' && b.paymentStatus === 'unpaid' ? (
              <Banner tone="info" icon={CreditCard} title={t.booking.banners.payAtPropertyTitle}>
                {fill(t.booking.banners.payAtPropertyText, { amount: formatMoney(b.balanceMinor, b.currency, locale) })}
              </Banner>
            ) : null}
            {!cancelled && b.paymentStatus === 'paid' ? (
              <Banner tone="success" icon={CheckCircle2} title={t.booking.banners.paidTitle}>{t.booking.banners.paidText}</Banner>
            ) : null}
            {cancelled ? (
              <Banner tone="danger" icon={Ban} title={t.booking.banners.cancelledTitle}>{t.booking.banners.cancelledText}</Banner>
            ) : null}
          </div>

          {/* ── Actions ── */}
          <div className="no-print mt-5 flex flex-wrap items-center gap-2.5">
            <button type="button" className="btn btn-navy btn-sm" onClick={addToCalendar}>
              <CalendarPlus size={15} aria-hidden />
              {t.booking.actions.addToCalendar}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Printer size={15} aria-hidden />
              {t.booking.actions.print}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void copyLink()}>
              {copied ? <CheckCircle2 size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
              {copied ? t.booking.actions.copied : t.booking.actions.copyLink}
            </button>
          </div>

          <div className="print-only mt-4 text-[11px] text-ink-500">{fill(t.booking.actions.printFootnote, { reference: b.reference })}</div>

          <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.85fr)]">
            {/* ── Left column ── */}
            <div className="space-y-4">
              <Panel title={t.booking.stay.title} icon={BedDouble}>
                <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
                  <Item label={t.booking.stay.unitType}>
                    <span className="font-bold text-navy-900">{pick(b.unitType.name, locale)}</span>
                    <Link to={`/stay/${b.unitType.slug}`} className="no-print ms-2 text-[12px] font-semibold text-clay-600 hover:underline">{t.booking.stay.viewUnit}</Link>
                  </Item>
                  <Item label={t.booking.stay.ratePlan}>
                    {pick(b.ratePlan.name, locale)}
                    <span className="mt-0.5 block text-[11.5px] text-ink-500">{t.booking.stay.mealPlan}: {MEAL_PLAN_LABELS[b.ratePlan.mealPlan]}</span>
                  </Item>
                  <Item label={t.booking.stay.checkIn}>
                    {formatDate(b.checkIn, locale, 'weekday')}
                    <span className="mt-0.5 block text-[11.5px] text-ink-500">{fill(t.booking.stay.checkInValue, { time: checkInTime })}</span>
                  </Item>
                  <Item label={t.booking.stay.checkOut}>
                    {formatDate(b.checkOut, locale, 'weekday')}
                    <span className="mt-0.5 block text-[11.5px] text-ink-500">{fill(t.booking.stay.checkOutValue, { time: checkOutTime })}</span>
                  </Item>
                  <Item label={t.booking.stay.nights}>{plural(locale, b.nights, t.common.nights)}</Item>
                  <Item label={t.booking.stay.guests}>
                    {plural(locale, b.adults, t.common.adultsCount)}{b.children ? ` · ${plural(locale, b.children, t.common.childrenCount)}` : ''}
                  </Item>
                  <Item label={t.booking.stay.requests} className="sm:col-span-2">
                    {b.specialRequests ?? <span className="text-ink-400">{t.booking.stay.none}</span>}
                  </Item>
                </div>
              </Panel>

              <Panel title={t.booking.price.title} icon={CreditCard}>
                <ul className="space-y-1.5 text-[12.5px] text-ink-600">
                  {b.nightly.map((n) => (
                    <li key={n.date} className="flex justify-between gap-3">
                      <span>{fill(t.booking.price.nightOf, { date: formatDate(n.date, locale, 'medium') })}</span>
                      <span className="font-semibold tabular-nums text-navy-900">{formatMoney(n.priceMinor, b.currency, locale)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="mt-3 space-y-2 border-t border-navy-900/8 pt-3 text-[13.5px]">
                  <Row label={t.booking.price.roomTotal} value={formatMoney(b.roomTotalMinor, b.currency, locale)} />
                  {b.discountMinor > 0 ? <Row label={`${t.booking.price.discount}${b.promoCode ? ` · ${b.promoCode}` : ''}`} value={`−${formatMoney(b.discountMinor, b.currency, locale)}`} tone="success" /> : null}
                  <Row label={t.booking.price.vat} value={formatMoney(b.vatMinor, b.currency, locale)} />
                  <Row label={t.booking.price.touristTax} value={formatMoney(b.touristTaxMinor, b.currency, locale)} />
                  {b.extrasMinor > 0 ? <Row label={t.booking.price.extras} value={formatMoney(b.extrasMinor, b.currency, locale)} /> : null}
                  <div className="flex items-end justify-between gap-3 border-t border-navy-900/10 pt-2.5">
                    <dt className="font-display text-lg text-navy-900">{t.booking.price.total}</dt>
                    <dd className="display text-[1.6rem] leading-none text-navy-900">{formatMoney(b.totalMinor, b.currency, locale)}</dd>
                  </div>
                  {b.paidMinor > 0 ? <Row label={t.booking.price.paid} value={formatMoney(b.paidMinor, b.currency, locale)} tone="success" /> : null}
                  {b.balanceMinor > 0 && !cancelled ? <Row label={t.booking.price.balance} value={formatMoney(b.balanceMinor, b.currency, locale)} bold /> : null}
                  {b.promoCode ? <Row label={t.booking.price.promo} value={b.promoCode} /> : null}
                  {methodLabel ? <Row label={t.booking.price.method} value={methodLabel} /> : null}
                </dl>
              </Panel>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Panel title={t.booking.guest.title} icon={UserRound}>
                  <dl className="space-y-2 text-[13px]">
                    <Row label={t.booking.guest.name} value={`${b.guest.firstName} ${b.guest.lastName}`} />
                    <Row label={t.booking.guest.email} value={b.guest.email} />
                    <Row label={t.booking.guest.phone} value={b.guest.phone ?? t.booking.guest.notProvided} />
                    <Row label={t.booking.guest.country} value={b.guest.country ?? t.booking.guest.notProvided} />
                  </dl>
                </Panel>
                <Panel title={t.booking.policy.title} icon={ShieldCheck}>
                  {b.cancellationPolicy.refundable && policyDate ? (
                    <p className="text-[13px] font-semibold leading-relaxed text-success-700">{fill(t.booking.policy.freeCancelUntil, { date: policyDate })}</p>
                  ) : (
                    <p className="text-[13px] font-semibold leading-relaxed text-clay-600">{t.booking.policy.nonRefundable}</p>
                  )}
                  {b.cancellationPolicy.refundable && b.cancellationPolicy.penaltyPercent > 0 ? (
                    <p className="mt-1.5 text-[12.5px] text-ink-600">{fill(t.booking.policy.penaltyAfter, { percent: b.cancellationPolicy.penaltyPercent })}</p>
                  ) : null}
                  <Link to="/legal/cancellation" className="no-print link-arrow mt-3 inline-flex text-[12.5px] font-bold">
                    {t.booking.policy.link}
                  </Link>
                </Panel>
              </div>
            </div>

            {/* ── Right column ── */}
            <div className="space-y-4">
              <Panel title={t.booking.hotel.title} icon={MapPin}>
                <p className="font-display text-[1.3rem] text-navy-900">{b.hotel.name}</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
                  {b.hotel.addressLine ?? HOTEL.addressLine}
                  <br />
                  {b.hotel.city ?? HOTEL.city}
                </p>
                <p className="mt-2 flex items-center gap-2 text-[13px] text-ink-700">
                  <Clock size={14} className="text-clay-500" aria-hidden />
                  {fill(t.booking.hotel.hours, { in: checkInTime, out: checkOutTime })}
                </p>
                <div className="mt-4 space-y-2 text-[13px]">
                  <a href={HOTEL.phoneHref} className="flex items-center gap-2 font-semibold text-navy-900 hover:text-clay-600"><Phone size={14} className="text-clay-500" aria-hidden />{b.hotel.phone ?? HOTEL.phone}</a>
                  <a href={`mailto:${b.hotel.email ?? HOTEL.email}`} className="flex items-center gap-2 font-semibold text-navy-900 hover:text-clay-600"><Mail size={14} className="text-clay-500" aria-hidden />{b.hotel.email ?? HOTEL.email}</a>
                </div>
                <div className="no-print mt-4 flex flex-wrap gap-2">
                  <a href={HOTEL.mapUrl} target="_blank" rel="noreferrer noopener" className="btn btn-outline btn-sm">{t.booking.hotel.directions}</a>
                  <Link to="/contact" className="btn btn-outline btn-sm">{t.booking.hotel.contact}</Link>
                </div>
              </Panel>

              {/* Private manage link */}
              <div className="no-print rounded-[1.6rem] border border-navy-900/8 bg-white p-5">
                <p className="text-[10.5px] font-bold tracking-[0.16em] text-clay-600 uppercase">{t.booking.actions.manageLabel}</p>
                <div className="mt-2 flex items-center gap-2 rounded-xl bg-sand-50 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-600">{manageUrl}</code>
                  <button type="button" onClick={() => void copyLink()} aria-label={t.booking.actions.copyLink} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-sky-300 hover:bg-navy-700">
                    {copied ? <CheckCircle2 size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                  </button>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-ink-500">{t.booking.actions.manageNote}</p>
              </div>

              {/* Cancel booking */}
              {!cancelled ? (
                <div className="no-print rounded-[1.6rem] border border-navy-900/8 bg-white p-5">
                  {b.canCancel ? (
                    cancelOpen ? (
                      <form onSubmit={submitCancel}>
                        <p className="text-[14px] font-extrabold text-navy-900">{t.booking.cancel.confirmTitle}</p>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-600">{t.booking.cancel.confirmText}</p>
                        <label className="mt-3 block">
                          <span className="field-label">{t.booking.cancel.reasonLabel}</span>
                          <textarea className="input mt-1.5 min-h-[72px] resize-y" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder={t.booking.cancel.reasonPh} disabled={cancelling} />
                        </label>
                        {cancelError ? <p className="field-error" role="alert">{cancelError}</p> : null}
                        <div className="mt-3 flex flex-col gap-2">
                          <button type="submit" className="btn btn-clay btn-block" disabled={cancelling}>
                            {cancelling ? <Spinner /> : <Ban size={15} aria-hidden />}
                            {cancelling ? t.booking.cancel.cancelling : t.booking.cancel.confirmYes}
                          </button>
                          <button type="button" className="btn btn-outline btn-block" onClick={() => setCancelOpen(false)} disabled={cancelling}>{t.booking.cancel.confirmNo}</button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="text-[14px] font-extrabold text-navy-900">{t.booking.cancel.title}</p>
                        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-600">{t.booking.cancel.text}</p>
                        <p className="mt-2 text-[12.5px] font-semibold leading-relaxed text-ink-700">
                          {b.paymentStatus === 'unpaid'
                            ? t.booking.cancel.unpaidText
                            : fill(t.booking.cancel.paidText, { amount: formatMoney(b.paidMinor, b.currency, locale) })}
                        </p>
                        <button type="button" className="btn btn-outline btn-sm mt-4" onClick={() => { setCancelOpen(true); setCancelError(null); }}>
                          <Ban size={14} aria-hidden />
                          {t.booking.cancel.button}
                        </button>
                      </>
                    )
                  ) : (
                    <>
                      <p className="text-[14px] font-extrabold text-navy-900">{t.booking.cancel.blockedTitle}</p>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-600">{b.cancelBlockedReason ?? t.booking.cancel.blockedFallback} {t.booking.cancel.blockedText}</p>
                      <a href={`mailto:${b.hotel.email ?? HOTEL.email}?subject=${encodeURIComponent(`Booking ${b.reference}`)}`} className="btn btn-outline btn-sm mt-4">
                        <Mail size={14} aria-hidden />
                        {t.booking.cancel.contactHotel}
                      </a>
                    </>
                  )}
                </div>
              ) : (
                <div className="rounded-[1.6rem] border border-navy-900/8 bg-white p-5 text-[13px] text-ink-600">
                  {t.booking.cancel.alreadyCancelled}
                </div>
              )}
            </div>
          </div>

        </div>
      </section>
    </>
  );
}

function Banner({ tone, icon: Icon, title, children }: { tone: 'warn' | 'info' | 'success' | 'danger'; icon: typeof Clock; title: string; children: React.ReactNode }) {
  const tones: Record<string, string> = {
    warn: 'border-warn-600/25 bg-warn-100 text-warn-700',
    info: 'border-sea-700/20 bg-sky-100 text-sea-700',
    success: 'border-success-500/25 bg-success-100 text-success-700',
    danger: 'border-danger-600/25 bg-danger-100 text-danger-700',
  };
  return (
    <div className={`flex items-start gap-3 rounded-2xl border px-5 py-4 ${tones[tone]}`}>
      <Icon size={19} className="mt-0.5 shrink-0" aria-hidden />
      <div>
        <p className="text-[14px] font-extrabold">{title}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed opacity-90">{children}</p>
      </div>
    </div>
  );
}

function Panel({ title, icon: Icon, children }: { title: string; icon: typeof BedDouble; children: React.ReactNode }) {
  return (
    <section className="rounded-[1.6rem] border border-navy-900/8 bg-white p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.16em] text-ink-500 uppercase">
        <Icon size={14} className="text-clay-500" aria-hidden />
        {title}
      </h2>
      <div className="mt-3.5">{children}</div>
    </section>
  );
}

function Item({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{label}</dt>
      <dd className="mt-1 text-[13.5px] leading-relaxed text-ink-700">{children}</dd>
    </div>
  );
}

function Row({ label, value, tone = 'default', bold = false }: { label: string; value: string; tone?: 'default' | 'success'; bold?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-600">{label}</dt>
      <dd className={`tabular-nums ${bold ? 'font-extrabold text-navy-900' : tone === 'success' ? 'font-semibold text-success-700' : 'font-semibold text-navy-900'}`}>{value}</dd>
    </div>
  );
}
