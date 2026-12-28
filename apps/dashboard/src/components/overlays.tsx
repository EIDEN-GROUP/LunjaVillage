import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, TriangleAlert, X } from './icons';
import { cn } from '../lib/cn';
import { Button, IconButton } from './ui';

/* ───────────────────────── Toasts ───────────────────────── */

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  description?: string;
}

interface ToastApi {
  success: (message: string, description?: string) => void;
  error: (message: string, description?: string) => void;
  info: (message: string, description?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/* Alerts take the system's own tile colours: green when it worked, lilac to inform, soft red when it failed. */
const TOAST_STYLES: Record<ToastKind, { icon: typeof CheckCircle2; card: string; iconColor: string; sub: string; close: string }> = {
  success: { icon: CheckCircle2, card: 'bg-[#E2F0CC] text-[#1F3D0C]', iconColor: 'text-[#2F6B12]', sub: 'text-[#1F3D0C]/80', close: 'hover:bg-[#1F3D0C]/10' },
  error: { icon: AlertTriangle, card: 'bg-[#F9D3CB] text-[#6E1A10]', iconColor: 'text-[#B42318]', sub: 'text-[#6E1A10]/85', close: 'hover:bg-[#6E1A10]/10' },
  info: { icon: Info, card: 'bg-[#C9BBF7] text-[#2A1C6B]', iconColor: 'text-[#4B33B8]', sub: 'text-[#2A1C6B]/85', close: 'hover:bg-[#2A1C6B]/10' },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string, description?: string) => {
      const id = ++seq.current;
      setToasts((prev) => [...prev.slice(-3), { id, kind, message, description }]);
      const timer = window.setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4500);
      timers.current.set(id, timer);
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const t of map.values()) window.clearTimeout(t);
      map.clear();
    };
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      success: (m, d) => push('success', m, d),
      error: (m, d) => push('error', m, d),
      info: (m, d) => push('info', m, d),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {createPortal(
        <div className="pointer-events-none fixed top-4 right-4 z-[120] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite" aria-atomic="false">
          {toasts.map((t) => {
            const s = TOAST_STYLES[t.kind];
            const Icon = s.icon;
            return (
              <div
                key={t.id}
                role={t.kind === 'error' ? 'alert' : 'status'}
                className={cn('animate-toast pointer-events-auto flex items-center gap-3 rounded-[22px] py-3 pr-2.5 pl-3 shadow-lg shadow-ink-950/10', s.card)}
              >
                <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white', s.iconColor)}>
                  <Icon size={20} aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-snug font-semibold">{t.message}</p>
                  {t.description ? <p className={cn('mt-0.5 text-[14px] leading-snug break-words', s.sub)}>{t.description}</p> : null}
                </div>
                <button type="button" onClick={() => dismiss(t.id)} className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-full', s.close)} aria-label="Fermer l'alerte">
                  <X size={16} aria-hidden />
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

/* ───────────────────────── Focus-trapped overlay base ───────────────────────── */

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function useOverlayBehaviour(open: boolean, onClose: () => void, panelRef: React.RefObject<HTMLDivElement | null>) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const preferred = panel.querySelector<HTMLElement>('[data-autofocus]');
      if (preferred) {
        preferred.focus();
        return;
      }
      const first = panel.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? panel).focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
        if (nodes.length === 0) {
          e.preventDefault();
          panel.focus();
          return;
        }
        const first = nodes[0]!;
        const last = nodes[nodes.length - 1]!;
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = overflow;
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        window.setTimeout(() => previouslyFocused.focus(), 0);
      }
    };
  }, [open, panelRef]);
}

const MODAL_SIZES = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' } as const;
const DRAWER_SIZES = { md: 'sm:max-w-md', lg: 'sm:max-w-xl', xl: 'sm:max-w-2xl' } as const;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof MODAL_SIZES;
  /** Prevent closing while a submit is in flight. */
  busy?: boolean;
}

export function Modal({ open, onClose, title, description, children, footer, size = 'md', busy }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayBehaviour(open, () => {
    if (!busy) onClose();
  }, panelRef);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4" role="presentation">
      <div className="animate-fade-in absolute inset-0 bg-ink-950/45 backdrop-blur-[2px]" onClick={() => !busy && onClose()} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn('animate-pop relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl outline-none sm:rounded-2xl', MODAL_SIZES[size])}
      >
        <header className="flex items-start justify-between gap-3 px-7 pt-7 pb-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[15px] font-medium tracking-tight text-ink-900">
              {title}
            </h2>
            {description ? <p className="mt-1.5 text-[16px] text-ink-500">{description}</p> : null}
          </div>
          <IconButton label="Fermer" icon={X} variant="subtle" onClick={onClose} disabled={busy} />
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-7 py-4">{children}</div>
        {footer ? <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-200/70 bg-canvas/50 px-5 py-3">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof DRAWER_SIZES;
  busy?: boolean;
}

export function Drawer({ open, onClose, title, description, children, footer, size = 'lg', busy }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlayBehaviour(open, () => {
    if (!busy) onClose();
  }, panelRef);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex justify-end" role="presentation">
      <div className="animate-fade-in absolute inset-0 bg-ink-950/40 backdrop-blur-[2px]" onClick={() => !busy && onClose()} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn('animate-drawer relative flex h-full w-full flex-col bg-white shadow-2xl outline-none', DRAWER_SIZES[size])}
      >
        <header className="flex items-start justify-between gap-3 px-7 pt-7 pb-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[clamp(1.6rem,2.4vw,2rem)] leading-tight tracking-tight text-ink-900">
              {title}
            </h2>
            {description ? <p className="mt-1.5 text-[16px] text-ink-500">{description}</p> : null}
          </div>
          <IconButton label="Fermer" icon={X} variant="subtle" onClick={onClose} disabled={busy} />
        </header>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-7 py-4">{children}</div>
        {footer ? <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-ink-100 px-7 py-5">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  loading,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size="md"
      busy={loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {tone === 'danger' ? (
        <div className="mb-3 flex items-start gap-2 rounded-lg bg-danger-100/60 px-3 py-2 text-xs text-danger-700">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          <span>Cette action est enregistrée dans l'historique.</span>
        </div>
      ) : null}
      {children}
    </Modal>
  );
}
