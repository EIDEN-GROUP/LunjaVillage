import { useGuide } from './GuideContext';
import { AssistantChat } from './AssistantChat';
import { HighlightOverlay, TourOverlay } from './GuideOverlays';

/** Bottom-right dock: Tutorial button + Ask Helper button (plus the overlays they open). */
export function GuideDock() {
  const g = useGuide();
  return (
    <>
      {g.chatOpen ? <AssistantChat /> : null}
      <TourOverlay />
      <HighlightOverlay />
    </>
  );
}
