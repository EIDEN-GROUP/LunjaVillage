import { useEffect, useState, type ReactNode } from 'react';
import { X } from '../components/icons';
import { Button } from '../components/ui';
import { useGuide } from './GuideContext';
import { GUIDE_LANGS, type GuideLang } from './i18n';

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * Tracks the bounding box of the `[data-tour="<target>"]` element.
 * Retries briefly after a route change (pages can render asynchronously) and clamps the ring to the viewport.
 */
function useTargetRect(target: string | undefined, activeKey: string | number): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let tries = 0;
    if (!target) {
      setRect(null);
      return;
    }
    const measure = (): boolean => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${target}"]`);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return false;
      const pad = 8;
      const left = Math.max(r.left, pad);
      const top = Math.max(r.top, pad);
      const right = Math.min(r.right, window.innerWidth - pad);
      const bottom = Math.min(r.bottom, window.innerHeight - pad);
      if (right - left < 10 || bottom - top < 10) {
        setRect(null);
        return true;
      }
      // Whole-page steps spotlight the top region (page header + first card) so the rest of the screen dims visibly.
      const cap = Math.min(340, Math.max(220, window.innerHeight * 0.42));
      const height = target === 'page-content' ? Math.min(bottom - top, cap) : bottom - top;
      setRect({ top, left, width: right - left, height });
      return true;
    };
    const tick = () => {
      if (cancelled) return;
      if (measure()) return;
      tries += 1;
      if (tries < 32) timer = window.setTimeout(tick, 120);
      else setRect(null);
    };
    timer = window.setTimeout(tick, 80);
    const remeasure = () => measure();
    window.addEventListener('resize', remeasure);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('resize', remeasure);
    };
  }, [target, activeKey]);
  return rect;
}

function Spotlight({ rect, onDismiss, children }: { rect: Rect | null; onDismiss?: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[100]" role="presentation">
      <div className="absolute inset-0" onClick={onDismiss} aria-hidden />
      {rect ? (
        <div
          className="pointer-events-none absolute rounded-xl ring-2 ring-primary-400 transition-all duration-150"
          style={{
            top: Math.max(0, rect.top - 4),
            left: Math.max(0, rect.left - 4),
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: '0 0 0 9999px rgba(8,15,30,0.68)',
          }}
          aria-hidden
        />
      ) : (
        <div className="pointer-events-none absolute inset-0 bg-ink-950/68" aria-hidden />
      )}
      {children}
    </div>
  );
}

function LangSelect() {
  const g = useGuide();
  return (
    <select
      aria-label={g.t.language}
      value={g.lang}
      onChange={(e) => g.setLang(e.target.value as GuideLang)}
      className="h-7 rounded-lg border border-ink-200 bg-white px-1.5 text-[13px] font-semibold text-ink-600 outline-none focus:border-primary-400"
    >
      {GUIDE_LANGS.map((l) => (
        <option key={l.code} value={l.code}>
          {l.label} · {l.native}
        </option>
      ))}
    </select>
  );
}

/** Puts the card right next to the highlighted element, with a small arrow pointing at it. */
function placeCard(rect: Rect | null): { style: React.CSSProperties; arrow?: React.CSSProperties } {
  const W = Math.min(400, window.innerWidth - 24);
  const H = 250;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect) return { style: { left: (vw - W) / 2, top: Math.max(24, (vh - H) / 2) } };
  const gap = 18;
  const clampTop = (t: number) => Math.max(12, Math.min(t, vh - H - 12));
  const clampLeft = (l: number) => Math.max(12, Math.min(l, vw - W - 12));
  // right of the element (sidebar items)
  if (rect.left + rect.width + gap + W < vw - 12) {
    const top = clampTop(rect.top + rect.height / 2 - 60);
    return { style: { left: rect.left + rect.width + gap, top }, arrow: { left: -7, top: Math.max(16, Math.min(rect.top + rect.height / 2 - top - 8, H - 30)) } };
  }
  // below the element (top bar buttons)
  if (rect.top + rect.height + gap + H < vh) {
    const left = clampLeft(rect.left + rect.width / 2 - W / 2);
    return { style: { left, top: rect.top + rect.height + gap }, arrow: { top: -7, left: Math.max(16, Math.min(rect.left + rect.width / 2 - left - 8, W - 30)) } };
  }
  // above
  const left = clampLeft(rect.left + rect.width / 2 - W / 2);
  return { style: { left, top: Math.max(12, rect.top - gap - H) } };
}

/** Guided tutorial: spotlight highlight + skip controls + progress. */
export function TourOverlay() {
  const g = useGuide();
  const step = g.step;
  const target = step ? (step.target ?? (step.route ? 'page-content' : undefined)) : undefined;
  const rect = useTargetRect(target, step?.id ?? 'none');

  useEffect(() => {
    if (!g.tourOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        g.stopTour(true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        g.nextStep();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        g.prevStep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [g]);

  if (!g.tourOpen || !step) return null;
  const total = Math.max(1, g.stepCount);
  const pos = placeCard(target ? rect : null);
  const isLast = g.stepIndex >= total - 1;

  return (
    <Spotlight rect={target ? rect : null}>
      <div
        role="dialog"
        data-guide="tour"
        aria-modal="true"
        aria-label={step.title[g.lang]}
        dir={g.dir}
        className="fixed z-10 w-[min(400px,calc(100vw-1.5rem))] rounded-[24px] bg-white p-5 shadow-2xl transition-all duration-200"
        style={pos.style}
      >
        {pos.arrow ? <span aria-hidden className="absolute h-4 w-4 rotate-45 bg-white" style={pos.arrow} /> : null}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[14px] font-medium text-ink-500">
            {g.t.stepOf.replace('{n}', String(g.stepIndex + 1)).replace('{total}', String(total))}
          </span>
          <div className="flex items-center gap-1.5">
            <LangSelect />
            <button
              type="button"
              onClick={() => g.stopTour(true)}
              aria-label={g.t.close}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-900"
            >
              <X size={15} aria-hidden />
            </button>
          </div>
        </div>
        <h2 className="mt-2 font-display text-[34px] leading-none uppercase text-ink-900">{step.title[g.lang]}</h2>
        <p className="mt-2 text-[16px] leading-relaxed whitespace-pre-line text-ink-700">{step.body[g.lang]}</p>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-ink-100" aria-hidden>
          <div className="h-full rounded-full bg-primary-600 transition-all" style={{ width: `${((g.stepIndex + 1) / total) * 100}%` }} />
        </div>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
          <Button size="sm" variant="ghost" onClick={() => g.stopTour(true)}>
            {g.t.skip}
          </Button>
          <div className="flex items-center gap-2">
            {g.stepIndex > 0 ? (
              <Button size="sm" variant="secondary" onClick={g.prevStep}>
                {g.t.back}
              </Button>
            ) : null}
            <Button size="sm" variant="primary" onClick={g.nextStep}>
              {isLast ? g.t.finish : g.t.next}
            </Button>
          </div>
        </div>
      </div>
    </Spotlight>
  );
}

/** Single highlight opened from an assistant answer (“Show me”). */
export function HighlightOverlay() {
  const g = useGuide();
  const hl = g.highlight;
  const rect = useTargetRect(hl?.target, hl?.id ?? 'none');

  useEffect(() => {
    if (!hl) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') g.clearHighlight();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hl, g]);

  if (!hl) return null;
  const hpos = placeCard(hl.target ? rect : null);
  return (
    <Spotlight rect={hl.target ? rect : null} onDismiss={g.clearHighlight}>
      <div
        role="dialog"
        data-guide="highlight"
        aria-modal="true"
        aria-label={hl.title}
        dir={g.dir}
        className="fixed z-10 w-[min(400px,calc(100vw-1.5rem))] rounded-[24px] bg-white p-5 shadow-2xl"
        style={hpos.style}
      >
        {hpos.arrow ? <span aria-hidden className="absolute h-4 w-4 rotate-45 bg-white" style={hpos.arrow} /> : null}
        <div className="flex items-start justify-between gap-2">
          <h2 className="font-display text-[30px] leading-none uppercase text-ink-900">{hl.title}</h2>
          <button
            type="button"
            onClick={g.clearHighlight}
            aria-label={g.t.close}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-900"
          >
            <X size={15} aria-hidden />
          </button>
        </div>
        <div className="scroll-thin mt-3 max-h-[42vh] overflow-y-auto text-[16px] leading-relaxed whitespace-pre-line text-ink-700">{hl.text}</div>
        <div className="mt-3 flex justify-end">
          <Button size="sm" variant="primary" onClick={g.clearHighlight}>
            {g.t.gotIt}
          </Button>
        </div>
      </div>
    </Spotlight>
  );
}
