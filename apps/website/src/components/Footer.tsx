import { Link } from 'react-router-dom';
import { ArrowUpRight, Mail, MapPin, Phone } from 'lucide-react';
import { useI18n, pick } from '../i18n';
import { useProperty, useUnitTypes } from '../lib/content';
import { HOTEL } from '../lib/constants';
import { fill } from '../lib/format';
import { LunjaLogo } from './Header';

export function Footer() {
  const { t, locale } = useI18n();
  const { data: property } = useProperty();
  const { data: unitTypes } = useUnitTypes();
  const phone = property?.property.phone ?? HOTEL.phone;
  const email = property?.property.email ?? HOTEL.email;

  return (
    <footer className="site-footer on-dark relative overflow-hidden bg-navy-950 text-sand-100">
      <div className="bg-dots pointer-events-none absolute inset-0 opacity-[0.35]" aria-hidden />
      <div className="wrap relative py-16 sm:py-20">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1.2fr]">
          <div>
            <Link to="/" className="inline-block text-white" aria-label={t.nav.brandHome}>
              <LunjaLogo />
            </Link>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-sand-100/65">{t.footer.tagline}</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="chip chip-sea">{locale === 'ar' ? 'المغرب' : locale === 'en' ? 'Morocco' : 'Maroc'}</span>
              <span className="chip">Imi Ouaddar · 80750</span>
            </div>
          </div>

          <div>
            <h3 className="text-[11px] font-bold tracking-[0.18em] text-sky-300 uppercase">{t.footer.stayTitle}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-sand-100/75">
              {(unitTypes ?? []).slice(0, 6).map((u) => (
                <li key={u.id}>
                  <Link to={`/stay/${u.slug}`} className="transition-colors hover:text-white">
                    {pick(u.name, locale)}
                  </Link>
                </li>
              ))}
              {!unitTypes?.length ? (
                <li>
                  <Link to="/stay" className="transition-colors hover:text-white">{t.nav.stay}</Link>
                </li>
              ) : null}
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] font-bold tracking-[0.18em] text-sky-300 uppercase">{t.footer.experiencesTitle}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-sand-100/75">
              <li><Link className="hover:text-white" to="/experiences">{t.footer.links.experiences}</Link></li>
              <li><Link className="hover:text-white" to="/activities">{t.footer.links.activities}</Link></li>
              <li><Link className="hover:text-white" to="/gallery">{t.footer.links.gallery}</Link></li>
              <li><Link className="hover:text-white" to="/experiences#weddings">{t.footer.experiencesTitle} · {locale === 'en' ? 'Weddings' : locale === 'ar' ? 'الأعراس' : 'Mariages'}</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] font-bold tracking-[0.18em] text-sky-300 uppercase">{t.footer.practicalTitle}</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-sand-100/75">
              <li><Link className="hover:text-white" to="/book">{t.footer.links.book}</Link></li>
              <li><Link className="hover:text-white" to="/manage">{t.footer.links.manage}</Link></li>
              <li><Link className="hover:text-white" to="/contact">{t.footer.links.contact}</Link></li>
              <li><Link className="hover:text-white" to="/legal/terms">{t.footer.links.terms}</Link></li>
              <li><Link className="hover:text-white" to="/legal/privacy">{t.footer.links.privacy}</Link></li>
              <li><Link className="hover:text-white" to="/legal/cancellation">{t.footer.links.cancellation}</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-[11px] font-bold tracking-[0.18em] text-sky-300 uppercase">{t.footer.contactTitle}</h3>
            <ul className="mt-4 space-y-3 text-sm text-sand-100/75">
              <li className="flex gap-2.5">
                <MapPin size={15} className="mt-0.5 shrink-0 text-sky-300" aria-hidden />
                <span>{property?.property.addressLine ?? HOTEL.addressLine}<br />{property?.property.city ?? HOTEL.city}</span>
              </li>
              <li>
                <a href={HOTEL.phoneHref} className="flex items-center gap-2.5 hover:text-white">
                  <Phone size={15} className="shrink-0 text-sky-300" aria-hidden /> {phone}
                </a>
                <a href={HOTEL.phone2Href} className="mt-1.5 flex items-center gap-2.5 hover:text-white">
                  <Phone size={15} className="shrink-0 text-sky-300" aria-hidden /> {HOTEL.phone2}
                </a>
              </li>
              <li>
                <a href={`mailto:${email}`} className="flex items-center gap-2.5 hover:text-white">
                  <Mail size={15} className="shrink-0 text-sky-300" aria-hidden /> {email}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-white/10 pt-6 text-[12px] text-sand-100/50 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{fill(t.footer.rights, { year: new Date().getFullYear() })}</span>
          </div>
          <Link to="/legal/privacy" className="inline-flex items-center gap-1 font-semibold text-sand-100/70 hover:text-white">
            {t.footer.links.privacy}
            <ArrowUpRight size={13} aria-hidden />
          </Link>
        </div>
      </div>
    </footer>
  );
}
