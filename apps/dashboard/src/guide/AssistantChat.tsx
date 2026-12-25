import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Compass, Send, ShieldCheck, Sparkles, X } from 'lucide-react';
import { Button } from '../components/ui';
import { useGuide } from './GuideContext';
import { GUIDE_LANGS, type GuideLang } from './i18n';
import { CHIP_IDS, GREETING_TEXT, THANKS_TEXT, entryById } from './knowledge';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text?: string;
  entryId?: string;
  kind?: 'greeting' | 'thanks' | 'fallback';
}

/**
 * Offline how-to assistant. Answers come only from the static manual in `knowledge.ts` — no API calls, no access
 * to hotel data. Supports EN / FR / AR (RTL) / ES and can highlight where a feature lives in the dashboard.
 */
export function AssistantChat() {
  const g = useGuide();
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: 1, role: 'assistant', kind: 'greeting' }]);
  const listRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(2);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, g.lang]);

  const send = (text: string, forcedEntryId?: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const forced = forcedEntryId ? entryById(forcedEntryId) : undefined;
    const reply = forced ? { kind: 'entry' as const, entry: forced } : g.ask(trimmed);
    setMessages((prev) => {
      const userMsg: ChatMessage = { id: nextId.current++, role: 'user', text: forced ? forced.title[g.lang] : trimmed };
      const assistantMsg: ChatMessage =
        reply.kind === 'entry' && reply.entry
          ? { id: nextId.current++, role: 'assistant', entryId: reply.entry.id }
          : { id: nextId.current++, role: 'assistant', kind: reply.kind === 'greeting' || reply.kind === 'thanks' ? reply.kind : 'fallback' };
      return [...prev, userMsg, assistantMsg];
    });
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    send(input);
    setInput('');
  };

  const localized = (m: ChatMessage): string => {
    if (m.kind === 'greeting') return GREETING_TEXT[g.lang];
    if (m.kind === 'thanks') return THANKS_TEXT[g.lang];
    if (m.kind === 'fallback') return g.t.fallback;
    return '';
  };

  return (
    <div
      dir={g.dir}
      data-guide="chat"
      role="dialog"
      aria-modal="false"
      aria-label={g.t.chatTitle}
      className="fixed right-4 bottom-16 z-[85] flex h-[min(610px,calc(100vh-6.5rem))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-ink-200/80 bg-white shadow-2xl sm:right-5 sm:bottom-20"
    >
      <header className="flex items-center gap-2.5 border-b border-ink-200/70 bg-canvas/60 px-3.5 py-3">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-600 text-white" aria-hidden>
          <Sparkles size={15} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] leading-tight font-extrabold tracking-tight text-ink-900">{g.t.chatTitle}</div>
          <div className="truncate text-[10.5px] text-ink-500">{g.t.chatSubtitle}</div>
        </div>
        <select
          aria-label={g.t.language}
          value={g.lang}
          onChange={(e) => g.setLang(e.target.value as GuideLang)}
          className="h-7 rounded-lg border border-ink-200 bg-white px-1 text-[11px] font-semibold text-ink-600 outline-none focus:border-primary-400"
        >
          {GUIDE_LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => g.setChatOpen(false)}
          aria-label={g.t.closeChat}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-ink-100 hover:text-ink-900"
        >
          <X size={15} aria-hidden />
        </button>
      </header>

      <div ref={listRef} role="log" aria-live="polite" className="scroll-thin flex-1 space-y-3 overflow-y-auto bg-canvas/30 p-3.5">
        {messages.map((m) => {
          if (m.role === 'user') {
            return (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary-600 px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-line text-white">{m.text}</div>
              </div>
            );
          }
          const entry = m.entryId ? entryById(m.entryId) : undefined;
          if (entry) {
            return (
              <div key={m.id} className="flex justify-start">
                <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-ink-200/80 bg-white px-3 py-2.5 text-[12.5px] leading-relaxed text-ink-700 shadow-[0_1px_2px_rgba(20,26,41,0.04)]">
                  <div className="mb-1 text-[12.5px] font-extrabold tracking-tight text-ink-900">{entry.title[g.lang]}</div>
                  <div className="whitespace-pre-line">{entry.answer[g.lang]}</div>
                  {entry.route ? (
                    <div className="mt-2.5">
                      <Button size="sm" variant="secondary" icon={Compass} onClick={() => g.showMe(entry)}>
                        {g.t.showMe}
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          }
          return (
            <div key={m.id} className="flex justify-start">
              <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-ink-200/80 bg-white px-3 py-2.5 text-[12.5px] leading-relaxed whitespace-pre-line text-ink-700 shadow-[0_1px_2px_rgba(20,26,41,0.04)]">
                {localized(m)}
              </div>
            </div>
          );
        })}

        {messages.length <= 1 ? (
          <div className="pt-1">
            <div className="mb-1.5 text-[10.5px] font-bold tracking-wide text-ink-400 uppercase">{g.t.suggestionsTitle}</div>
            <div className="flex flex-wrap gap-1.5">
              {CHIP_IDS.map((id) => {
                const e = entryById(id);
                if (!e) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => send(e.title[g.lang], e.id)}
                    className="rounded-full border border-ink-200 bg-white px-2.5 py-1 text-start text-[11.5px] font-semibold text-ink-700 transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700"
                  >
                    {e.title[g.lang]}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="border-t border-ink-200/70 bg-white p-3">
        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={g.t.chatPlaceholder}
            aria-label={g.t.chatPlaceholder}
            maxLength={300}
            autoFocus
            className="h-9 min-w-0 flex-1 rounded-xl border border-ink-200 bg-white px-3 text-[13px] text-ink-800 outline-none placeholder:text-ink-400 focus:border-primary-400"
          />
          <Button type="submit" size="sm" variant="primary" icon={Send} disabled={!input.trim()}>
            {g.t.send}
          </Button>
        </form>
        <p className="mt-2 flex items-start gap-1.5 text-[10.5px] leading-snug text-ink-400">
          <ShieldCheck size={12} className="mt-0.5 shrink-0" aria-hidden />
          <span>{g.t.offlineNote}</span>
        </p>
      </div>
    </div>
  );
}
