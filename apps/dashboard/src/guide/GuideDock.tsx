import { GraduationCap, Sparkles } from 'lucide-react';
import { useGuide } from './GuideContext';
import { AssistantChat } from './AssistantChat';
import { HighlightOverlay, TourOverlay } from './GuideOverlays';

/** Bottom-right dock: Tutorial button + Ask Helper button (plus the overlays they open). */
export function GuideDock() {
  const g = useGuide();
  return (
    <>
      <div className="fixed right-4 bottom-4 z-[70] flex items-center gap-2 sm:right-5 sm:bottom-5" dir="ltr">
        <button
          type="button"
          onClick={g.startTour}
          data-guide="tutorial-button"
          className="inline-flex h-10 items-center gap-1.5 rounded-full border border-ink-200 bg-white px-3.5 text-[12.5px] font-bold text-ink-700 shadow-lg transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700"
        >
          <GraduationCap size={15} aria-hidden />
          <span>{g.t.tutorial}</span>
        </button>
        <button
          type="button"
          onClick={() => g.setChatOpen(!g.chatOpen)}
          aria-expanded={g.chatOpen}
          data-guide="ask-button"
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-primary-600 px-3.5 text-[12.5px] font-bold text-white shadow-lg transition-colors hover:bg-primary-700"
        >
          <Sparkles size={15} aria-hidden />
          <span>{g.t.askAi}</span>
        </button>
      </div>
      {g.chatOpen ? <AssistantChat /> : null}
      <TourOverlay />
      <HighlightOverlay />
    </>
  );
}
