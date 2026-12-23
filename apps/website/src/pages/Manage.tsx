import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarSearch, Mail, Phone, Search } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { api, ApiError } from '../lib/api';
import { HOTEL } from '../lib/constants';
import { lastBookingToken } from '../lib/booking';
import { PageHero } from '../components/PageHero';
import { Spinner } from '../components/States';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function ManagePage() {
  const { t } = useI18n();
  usePageMeta(t.meta.manage.title, t.meta.manage.description);
  const navigate = useNavigate();
  const [reference, setReference] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<{ reference?: string; email?: string; global?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const recentToken = lastBookingToken();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    const err = t.manage.errors;
    if (!reference.trim()) next.reference = err.reference;
    if (!email.trim()) next.email = err.email;
    else if (!EMAIL_RE.test(email.trim())) next.email = err.emailInvalid;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSubmitting(true);
    try {
      const res = await api<{ publicToken: string }>('/public/bookings/lookup', {
        method: 'POST',
        body: { reference: reference.trim().toUpperCase(), email: email.trim().toLowerCase() },
      });
      navigate(`/booking/${res.publicToken}`);
    } catch (errUnknown) {
      const apiErr = errUnknown instanceof ApiError ? errUnknown : new ApiError('UNKNOWN', '', 0);
      setErrors({ global: apiErr.code === 'NETWORK_ERROR' ? err.network : err.notFound });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHero
        eyebrow={t.manage.hero.eyebrow}
        before={t.manage.hero.title}
        lead={t.manage.hero.lead}
        image="/images/nomad.svg"
        size="sm"
      />

      <section className="bg-sand-50 py-14 sm:py-20">
        <div className="wrap grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)]">
          <div className="rounded-[2rem] border border-navy-900/8 bg-white p-6 shadow-[0_30px_70px_-44px_rgba(10,19,41,0.45)] sm:p-8">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-sky-300">
              <CalendarSearch size={22} aria-hidden />
            </span>
            <form onSubmit={submit} noValidate className="mt-5">
              {errors.global ? (
                <div role="alert" className="mb-4 rounded-xl border border-danger-600/25 bg-danger-100 px-4 py-3 text-[13px] font-semibold text-danger-700">
                  {errors.global}
                </div>
              ) : null}
              <label className="block">
                <span className="field-label">{t.manage.reference} *</span>
                <input
                  className="input mt-1.5 font-mono uppercase"
                  value={reference}
                  onChange={(e) => { setReference(e.target.value.toUpperCase()); setErrors((x) => ({ ...x, reference: undefined, global: undefined })); }}
                  placeholder={t.manage.referencePh}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.reference)}
                  required
                />
                {errors.reference ? <span className="field-error" role="alert">{errors.reference}</span> : null}
              </label>
              <label className="mt-4 block">
                <span className="field-label">{t.manage.email} *</span>
                <input
                  className="input mt-1.5"
                  type="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setErrors((x) => ({ ...x, email: undefined, global: undefined })); }}
                  placeholder={t.manage.emailPh}
                  autoComplete="email"
                  aria-invalid={Boolean(errors.email)}
                  required
                />
                {errors.email ? <span className="field-error" role="alert">{errors.email}</span> : null}
              </label>
              <p className="field-hint mt-3">{t.manage.hint}</p>
              <button type="submit" className="btn btn-clay btn-block mt-5" disabled={submitting}>
                {submitting ? <Spinner /> : <Search size={16} aria-hidden />}
                {submitting ? t.manage.submitting : t.manage.submit}
              </button>
            </form>

            {recentToken ? (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sand-50 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase">{t.booking.actions.manageLabel}</p>
                  <p className="mt-0.5 truncate text-[12.5px] font-semibold text-navy-900">{t.nav.manage} — {t.common.bookNow}</p>
                </div>
                <Link to={`/booking/${recentToken}`} className="btn btn-outline btn-sm shrink-0">
                  {t.contact.info.manageCta}
                  <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
                </Link>
              </div>
            ) : null}
          </div>

          <aside className="rounded-[2rem] bg-navy-900 p-6 text-white sm:p-7">
            <h2 className="display text-2xl">{t.manage.helpTitle}</h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-sand-100/75">{t.manage.helpText}</p>
            <div className="mt-5 space-y-2.5">
              <a href={HOTEL.phoneHref} className="flex items-center gap-2.5 rounded-xl bg-white/5 px-3.5 py-3 text-[13px] font-bold text-white hover:bg-white/10">
                <Phone size={15} className="text-sky-300" aria-hidden />
                {t.manage.call} · {HOTEL.phone}
              </a>
              <a href={`mailto:${HOTEL.email}`} className="flex items-center gap-2.5 rounded-xl bg-white/5 px-3.5 py-3 text-[13px] font-bold text-white hover:bg-white/10">
                <Mail size={15} className="text-sky-300" aria-hidden />
                {t.manage.emailAction} · {HOTEL.email}
              </a>
            </div>
            <Link to="/book" className="link-arrow mt-6 inline-flex text-[13px] font-bold text-white">
              {t.nav.bookNow}
              <ArrowRight size={14} aria-hidden className="rtl:rotate-180" />
            </Link>
          </aside>
        </div>
      </section>
    </>
  );
}
