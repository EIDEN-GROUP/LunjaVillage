import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { GUIDE_UI, TOUR_STEPS, detectGuideLang, guideDir, type GuideLang, type GuideUi, type TourStep } from './i18n';
import { answerQuestion, type GuideReply, type KbEntry } from './knowledge';

export interface HighlightState {
  id: number;
  target?: string;
  title: string;
  text: string;
}

interface GuideContextValue {
  lang: GuideLang;
  dir: 'ltr' | 'rtl';
  t: GuideUi;
  setLang: (lang: GuideLang) => void;

  /** Tutorial (spotlight tour). */
  tourOpen: boolean;
  stepIndex: number;
  step: TourStep | null;
  stepCount: number;
  startTour: () => void;
  stopTour: (skipped?: boolean) => void;
  nextStep: () => void;
  prevStep: () => void;

  /** Single highlight opened from the assistant (“Show me”). */
  highlight: HighlightState | null;
  showMe: (entry: KbEntry) => void;
  clearHighlight: () => void;

  /** Assistant chat panel. */
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  ask: (question: string) => GuideReply;
}

const GuideContext = createContext<GuideContextValue | null>(null);

function persist(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore private-mode storage errors */
  }
}

export function GuideProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { can } = useAuth();

  const [lang, setLangState] = useState<GuideLang>(() => detectGuideLang());
  const [tourOpen, setTourOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [highlight, setHighlight] = useState<HighlightState | null>(null);
  const [chatOpen, setChatOpen] = useState(false);

  // Only tour steps the current user is allowed to open.
  const steps = useMemo(() => TOUR_STEPS.filter((s) => !s.permission || can(s.permission)), [can]);
  const safeIndex = Math.min(stepIndex, Math.max(0, steps.length - 1));
  const step = tourOpen ? (steps[safeIndex] ?? null) : null;

  const setLang = useCallback((next: GuideLang) => {
    setLangState(next);
    persist('lunja.guide.lang', next);
  }, []);

  const startTour = useCallback(() => {
    setChatOpen(false);
    setHighlight(null);
    setStepIndex(0);
    setTourOpen(true);
  }, []);

  const stopTour = useCallback((skipped = false) => {
    setTourOpen(false);
    persist('lunja.guide.tourDone', '1');
    if (skipped) persist('lunja.guide.tourSkipped', '1');
  }, []);

  const nextStep = useCallback(() => {
    setStepIndex((i) => {
      const max = Math.max(0, steps.length - 1);
      if (i >= max) {
        setTourOpen(false);
        persist('lunja.guide.tourDone', '1');
        return max;
      }
      return i + 1;
    });
  }, [steps.length]);

  const prevStep = useCallback(() => setStepIndex((i) => Math.max(0, i - 1)), []);

  const clearHighlight = useCallback(() => setHighlight(null), []);

  const showMe = useCallback(
    (entry: KbEntry) => {
      setChatOpen(false);
      setTourOpen(false);
      const route = entry.route;
      if (route) {
        const current = `${location.pathname}${location.search}`;
        if (current !== route) navigate(route);
      }
      setHighlight({
        id: Date.now(),
        target: route ? (entry.target ?? 'page-content') : undefined,
        title: entry.title[lang],
        text: entry.answer[lang],
      });
    },
    [lang, location.pathname, location.search, navigate],
  );

  // Navigate to the route required by the current tour step.
  useEffect(() => {
    if (!tourOpen || !step?.route) return;
    const current = `${location.pathname}${location.search}`;
    if (current !== step.route) navigate(step.route);
  }, [tourOpen, step?.id, step?.route, location.pathname, location.search, navigate]);

  // Lock page scroll while a spotlight overlay is open so the highlight stays aligned.
  const overlayOpen = tourOpen || highlight !== null;
  useEffect(() => {
    if (!overlayOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [overlayOpen]);

  // Esc closes the chat panel (tour/highlight handle their own Esc).
  useEffect(() => {
    if (!chatOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !tourOpen && !highlight) setChatOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chatOpen, tourOpen, highlight]);

  const ask = useCallback((question: string) => answerQuestion(question, lang), [lang]);

  const value = useMemo<GuideContextValue>(
    () => ({
      lang,
      dir: guideDir(lang),
      t: GUIDE_UI[lang],
      setLang,
      tourOpen,
      stepIndex: safeIndex,
      step,
      stepCount: steps.length,
      startTour,
      stopTour,
      nextStep,
      prevStep,
      highlight,
      showMe,
      clearHighlight,
      chatOpen,
      setChatOpen,
      ask,
    }),
    [lang, setLang, tourOpen, safeIndex, step, steps.length, startTour, stopTour, nextStep, prevStep, highlight, showMe, clearHighlight, chatOpen, ask],
  );

  return <GuideContext.Provider value={value}>{children}</GuideContext.Provider>;
}

export function useGuide(): GuideContextValue {
  const ctx = useContext(GuideContext);
  if (!ctx) throw new Error('useGuide must be used inside GuideProvider');
  return ctx;
}
