import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowUpRight, CalendarCheck, CheckCircle2, Clock, Mail, MapPin, Phone, Send } from 'lucide-react';
import { CONTACT_TOPICS, type ContactTopic } from '@lunja/contracts';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { useProperty } from '../lib/content';
import { api, type ApiError } from '../lib/api';
import { HOTEL } from '../lib/constants';
import { fill } from '../lib/format';
import { PageHero } from '../components/PageHero';
import { Spinner } from '../components/States';

interface FormState {
  name: string;
  email: string;
  phone: string;
  topic: ContactTopic;
  preferredDates: string;
  message: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function ContactPage() {
  const { t, locale } = useI18n();
  usePageMeta(t.meta.contact.title, t.meta.contact.description);
  const [params] = useSearchParams();
  const { data: property } = useProperty();
  const initialTopic = (CONTACT_TOPICS as readonly string[]).includes(params.get('topic') ?? '') ? (params.get('topic') as ContactTopic) : 'general';

  const [form, setForm] = useState<FormState>({ name: '', email: '', phone: '', topic: initialTopic, preferredDates: '', message: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sentEmail, setSentEmail] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const validate = (): boolean => {
    const e: Partial<Record<keyof FormState, string>> = {};
    const err = t.contact.form.errors;
    if (!form.name.trim()) e.name = err.name;
    if (!form.email.trim()) e.email = err.email;
    else if (!EMAIL_RE.test(form.email.trim())) e.email = err.emailInvalid;
    if (form.phone.trim() && form.phone.trim().replace(/\D/g, '').length < 6) e.phone = err.phone;
    if (form.message.trim().length < 10) e.message = err.message;
    else if (form.message.trim().length > 4000) e.message = err.messageLong;
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBanner(null);
    if (!validate()) return;
    setSending(true);
    try {
      await api('/public/contact', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim() || null,
          topic: form.topic,
          preferredDates: form.preferredDates.trim() || null,
          message: form.message.trim(),
          locale,
        },
      });
      setSentEmail(form.email.trim());
      setSent(true);
      setForm({ name: '', email: '', phone: '', topic: 'general', preferredDates: '', message: '' });
      setErrors({});
    } catch (err) {
      const apiErr = err as ApiError;
      setBanner(apiErr?.code === 'NETWORK_ERROR' ? t.common.errorNetworkText : t.contact.form.errorBanner);
    } finally {
      setSending(false);
    }
  };

  const checkIn = property?.settings.checkInTime ?? HOTEL.checkInTime;
  const checkOut = property?.settings.checkOutTime ?? HOTEL.checkOutTime;
  const phone = property?.property.phone ?? HOTEL.phone;
  const email = property?.property.email ?? HOTEL.email;

  return (
    <>
      <PageHero
        eyebrow={t.contact.hero.eyebrow}
        before={t.contact.hero.titleBefore}
        accent={t.contact.hero.titleAccent}
        after={t.contact.hero.titleAfter}
        lead={t.contact.hero.lead}
        image="/images/events.svg"
      />

      <section className="bg-sand-50 py-14 sm:py-20">
        <div className="wrap grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(320px,0.85fr)]">
          {/* ── Form ── */}
          <div className="rounded-[2rem] border border-navy-900/8 bg-white p-6 shadow-[0_30px_70px_-40px_rgba(10,19,41,0.45)] sm:p-8">
            {sent ? (
              <div className="py-8 text-center" role="status">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success-100 text-success-700">
                  <CheckCircle2 size={30} aria-hidden />
                </span>
                <h2 className="display mt-5 text-3xl text-navy-900">{t.contact.form.successTitle}</h2>
                <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-600">{fill(t.contact.form.successText, { email: sentEmail })}</p>
                <button
                  type="button"
                  className="btn btn-outline mt-7"
                  onClick={() => {
                    setSent(false);
                    setBanner(null);
                  }}
                >
                  {t.contact.form.successAgain}
                </button>
              </div>
            ) : (
              <form onSubmit={submit} noValidate>
                <h2 className="display text-[2rem] text-navy-900">{t.contact.form.title}</h2>
                <p className="mt-1.5 text-[12.5px] text-ink-500">{t.common.requiredFields}</p>

                {banner ? (
                  <div role="alert" className="mt-4 rounded-xl border border-danger-600/25 bg-danger-100 px-4 py-3 text-[13px] font-semibold text-danger-700">
                    {banner}
                  </div>
                ) : null}

                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="field-label">{t.contact.form.name} *</span>
                    <input
                      className="input mt-1.5"
                      value={form.name}
                      onChange={(e) => set('name', e.target.value)}
                      placeholder={t.contact.form.namePh}
                      autoComplete="name"
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={errors.name ? 'err-name' : undefined}
                      required
                    />
                    {errors.name ? <span id="err-name" className="field-error" role="alert">{errors.name}</span> : null}
                  </label>

                  <label className="block">
                    <span className="field-label">{t.contact.form.email} *</span>
                    <input
                      className="input mt-1.5"
                      type="email"
                      value={form.email}
                      onChange={(e) => set('email', e.target.value)}
                      placeholder={t.contact.form.emailPh}
                      autoComplete="email"
                      inputMode="email"
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'err-email' : undefined}
                      required
                    />
                    {errors.email ? <span id="err-email" className="field-error" role="alert">{errors.email}</span> : null}
                  </label>

                  <label className="block">
                    <span className="field-label">{t.contact.form.phone} <span className="font-normal normal-case opacity-60">({t.common.optional})</span></span>
                    <input
                      className="input mt-1.5"
                      type="tel"
                      value={form.phone}
                      onChange={(e) => set('phone', e.target.value)}
                      placeholder={t.contact.form.phonePh}
                      autoComplete="tel"
                      aria-invalid={Boolean(errors.phone)}
                    />
                    {errors.phone ? <span className="field-error" role="alert">{errors.phone}</span> : <span className="field-hint">{t.contact.form.phoneHint}</span>}
                  </label>

                  <label className="block">
                    <span className="field-label">{t.contact.form.topic} *</span>
                    <select className="input mt-1.5" value={form.topic} onChange={(e) => set('topic', e.target.value as ContactTopic)}>
                      {CONTACT_TOPICS.map((topic) => (
                        <option key={topic} value={topic}>{t.topics[topic]}</option>
                      ))}
                    </select>
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="field-label">{t.contact.form.preferredDates} <span className="font-normal normal-case opacity-60">({t.common.optional})</span></span>
                    <input
                      className="input mt-1.5"
                      value={form.preferredDates}
                      onChange={(e) => set('preferredDates', e.target.value)}
                      placeholder={t.contact.form.preferredDatesPh}
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="field-label">{t.contact.form.message} *</span>
                    <textarea
                      className="input mt-1.5 min-h-[150px] resize-y"
                      value={form.message}
                      onChange={(e) => set('message', e.target.value)}
                      placeholder={t.contact.form.messagePh}
                      aria-invalid={Boolean(errors.message)}
                      aria-describedby={errors.message ? 'err-message' : 'hint-message'}
                      required
                    />
                    {errors.message ? <span id="err-message" className="field-error" role="alert">{errors.message}</span> : <span id="hint-message" className="field-hint">{t.contact.form.messageHint}</span>}
                  </label>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
                  <button type="submit" className="btn btn-clay" disabled={sending}>
                    {sending ? <Spinner /> : <Send size={15} aria-hidden />}
                    {sending ? t.contact.form.sending : t.contact.form.submit}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* ── Info ── */}
          <aside className="space-y-5">
            <div className="rounded-[2rem] bg-navy-900 p-6 text-white sm:p-7">
              <h2 className="display text-2xl">{t.contact.info.title}</h2>
              <ul className="mt-5 space-y-4 text-[13.5px]">
                <li className="flex gap-3">
                  <MapPin size={17} className="mt-0.5 shrink-0 text-sky-300" aria-hidden />
                  <div>
                    <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.contact.info.addressLabel}</p>
                    <p className="mt-1 leading-relaxed text-sand-100/85">{t.contact.info.addressLine1}<br />{t.contact.info.addressLine2}</p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <Phone size={17} className="mt-0.5 shrink-0 text-sky-300" aria-hidden />
                  <div>
                    <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.contact.info.phoneLabel}</p>
                    <p className="mt-1 text-sand-100/85">
                      <a href={HOTEL.phoneHref} className="font-bold hover:text-white">{phone}</a>
                      <span className="mx-1.5 text-white/30">·</span>
                      <a href={HOTEL.phone2Href} className="font-bold hover:text-white">{HOTEL.phone2}</a>
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-sand-100/55">{t.contact.info.phoneNote}</p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <Mail size={17} className="mt-0.5 shrink-0 text-sky-300" aria-hidden />
                  <div>
                    <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.contact.info.emailLabel}</p>
                    <p className="mt-1"><a href={`mailto:${email}`} className="font-bold text-sand-100/90 hover:text-white">{email}</a></p>
                    <p className="mt-0.5 text-[11.5px] text-sand-100/55">{t.contact.info.emailNote}</p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <Clock size={17} className="mt-0.5 shrink-0 text-sky-300" aria-hidden />
                  <div>
                    <p className="text-[10.5px] font-bold tracking-[0.16em] text-sky-300 uppercase">{t.contact.info.hoursLabel}</p>
                    <p className="mt-1 text-sand-100/85">{fill(t.contact.info.hoursValue, { in: checkIn, out: checkOut })}</p>
                  </div>
                </li>
              </ul>
            </div>

            <a
              href={HOTEL.mapUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="group flex items-center justify-between gap-4 rounded-[2rem] border border-navy-900/8 bg-white p-5 transition-colors hover:border-clay-500/40"
            >
              <div>
                <p className="text-[10.5px] font-bold tracking-[0.16em] text-clay-600 uppercase">{t.contact.info.mapTitle}</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">{t.contact.info.mapText}</p>
                <p className="mt-2 text-[12.5px] font-bold text-navy-900 group-hover:text-clay-600">{t.contact.info.mapCta}</p>
              </div>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-navy-900 text-sky-300 transition-transform group-hover:scale-110">
                <ArrowUpRight size={18} aria-hidden />
              </span>
            </a>

            <div className="rounded-[2rem] border border-navy-900/8 bg-white p-5">
              <p className="flex items-center gap-2 text-[10.5px] font-bold tracking-[0.16em] text-clay-600 uppercase">
                <CalendarCheck size={14} aria-hidden /> {t.contact.info.manageTitle}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">{t.contact.info.manageText}</p>
              <Link to="/manage" className="btn btn-outline btn-sm mt-4">{t.contact.info.manageCta}</Link>
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
