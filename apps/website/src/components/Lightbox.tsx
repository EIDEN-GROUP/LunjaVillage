import { useEffect } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useI18n } from '../i18n';
import { fill } from '../lib/format';

export interface LightboxItem {
  src: string;
  alt: string;
}

/** Accessible image lightbox: Esc closes, arrow keys navigate, body scroll is locked. */
export function Lightbox({ items, index, onIndex, onClose }: { items: LightboxItem[]; index: number | null; onIndex: (i: number) => void; onClose: () => void }) {
  const { t } = useI18n();
  const open = index !== null && index >= 0 && index < items.length;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') onIndex(((index as number) + 1) % items.length);
      if (e.key === 'ArrowLeft') onIndex(((index as number) - 1 + items.length) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, index, items.length, onIndex, onClose]);

  if (!open) return null;
  const current = items[index as number];

  return (
    <div className="animate-fade-in fixed inset-0 z-[90] flex flex-col bg-navy-950/95 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={current.alt}>
      <div className="flex items-center justify-between px-4 py-4 text-white sm:px-6">
        <span className="text-[12px] font-bold tracking-[0.16em] text-sky-300 uppercase tabular-nums">
          {fill(t.common.imageOf, { current: (index as number) + 1, total: items.length })}
        </span>
        <button type="button" onClick={onClose} aria-label={t.common.closeImage} className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
          <X size={20} aria-hidden />
        </button>
      </div>
      <div className="relative flex flex-1 items-center justify-center px-2 pb-4 sm:px-16">
        <button
          type="button"
          onClick={() => onIndex(((index as number) - 1 + items.length) % items.length)}
          aria-label={t.common.previousImage}
          className="absolute start-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:start-4"
        >
          <ChevronLeft size={22} aria-hidden className="rtl:rotate-180" />
        </button>
        <figure className="flex max-h-full flex-col items-center">
          <img src={current.src} alt={current.alt} className="max-h-[72vh] w-auto max-w-full rounded-2xl object-contain shadow-2xl" />
          <figcaption className="mt-4 max-w-xl text-center text-sm text-sand-100/80">{current.alt}</figcaption>
        </figure>
        <button
          type="button"
          onClick={() => onIndex(((index as number) + 1) % items.length)}
          aria-label={t.common.nextImage}
          className="absolute end-2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 sm:end-4"
        >
          <ChevronRight size={22} aria-hidden className="rtl:rotate-180" />
        </button>
      </div>
    </div>
  );
}
