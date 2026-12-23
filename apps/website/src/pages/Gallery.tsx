import { useState } from 'react';
import { ZoomIn } from 'lucide-react';
import { useI18n } from '../i18n';
import { usePageMeta } from '../lib/seo';
import { GALLERY } from '../lib/gallery';
import { fill } from '../lib/format';
import { Lightbox, type LightboxItem } from '../components/Lightbox';
import { PageHero } from '../components/PageHero';
import { Reveal } from '../components/Reveal';

/** Editorial spans so the grid feels composed rather than uniform. */
const SPANS = ['sm:col-span-2 sm:row-span-2', '', '', 'sm:col-span-2', '', '', 'sm:row-span-2', '', 'sm:col-span-2', '', '', '', 'sm:col-span-2', '', '', ''];

export default function GalleryPage() {
  const { t } = useI18n();
  usePageMeta(t.meta.gallery.title, t.meta.gallery.description);
  const [index, setIndex] = useState<number | null>(null);

  const items: LightboxItem[] = GALLERY.map((item) => ({ src: item.src, alt: t.gallery.captions[item.id] }));

  return (
    <>
      <PageHero
        eyebrow={t.gallery.hero.eyebrow}
        before={t.gallery.hero.titleBefore}
        accent={t.gallery.hero.titleAccent}
        after={t.gallery.hero.titleAfter}
        lead={t.gallery.hero.lead}
        image="/images/resort-pool.svg"
      />

      <section className="bg-sand-50 py-14 sm:py-20">
        <div className="wrap">
          <div className="grid auto-rows-[180px] grid-cols-2 gap-3 sm:auto-rows-[200px] sm:grid-cols-4 sm:gap-4 lg:grid-cols-5 lg:auto-rows-[220px]">
            {GALLERY.map((item, i) => (
              <Reveal key={item.id} delay={(i % 4) * 60} className={`min-h-0 ${SPANS[i] ?? ''}`}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  className="group relative block h-full w-full overflow-hidden rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-clay-500"
                  aria-label={fill(t.common.openImage, { caption: t.gallery.captions[item.id] })}
                >
                  <img src={item.src} alt={t.gallery.captions[item.id]} loading="lazy" className="h-full w-full object-cover transition-transform duration-[1200ms] group-hover:scale-[1.06]" />
                  <span className="absolute inset-0 bg-gradient-to-t from-navy-950/75 via-navy-950/10 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
                  <span className="absolute end-3 top-3 flex h-8 w-8 translate-y-1 items-center justify-center rounded-full bg-white/90 text-navy-900 opacity-0 transition-all group-hover:translate-y-0 group-hover:opacity-100" aria-hidden>
                    <ZoomIn size={15} />
                  </span>
                  <span className="absolute inset-x-4 bottom-3.5 translate-y-2 text-start text-[12.5px] leading-snug font-semibold text-white opacity-0 transition-all group-hover:translate-y-0 group-hover:opacity-100">
                    {t.gallery.captions[item.id]}
                  </span>
                </button>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <Lightbox items={items} index={index} onIndex={setIndex} onClose={() => setIndex(null)} />
    </>
  );
}
