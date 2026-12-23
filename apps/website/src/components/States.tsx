import { AlertCircle, RotateCw, WifiOff } from 'lucide-react';
import type { ApiError } from '../lib/api';
import { useI18n } from '../i18n';
import { cn } from '../lib/cn';

/** Friendly error block for public API failures (network vs generic), with retry. */
export function ErrorBlock({
  error,
  title,
  text,
  onRetry,
  className,
  dark = false,
}: {
  error?: ApiError | Error | null;
  title?: string;
  text?: string;
  onRetry?: () => void;
  className?: string;
  dark?: boolean;
}) {
  const { t } = useI18n();
  const isNetwork = (error as ApiError | null | undefined)?.code === 'NETWORK_ERROR';
  const Icon = isNetwork ? WifiOff : AlertCircle;
  const heading = title ?? (isNetwork ? t.common.errorNetworkTitle : t.common.errorGenericTitle);
  const body = text ?? (isNetwork ? t.common.errorNetworkText : t.common.errorGenericText);
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center rounded-3xl border px-6 py-10 text-center',
        dark ? 'border-white/15 bg-white/5 text-sand-100' : 'border-navy-900/10 bg-white text-ink-700',
        className,
      )}
    >
      <span className={cn('flex h-12 w-12 items-center justify-center rounded-2xl', dark ? 'bg-white/10 text-sky-300' : 'bg-clay-100 text-clay-600')}>
        <Icon size={22} aria-hidden />
      </span>
      <h3 className={cn('display mt-4 text-2xl', dark ? 'text-white' : 'text-navy-900')}>{heading}</h3>
      <p className={cn('mt-2 max-w-md text-sm leading-relaxed', dark ? 'text-sand-100/70' : 'text-ink-500')}>{body}</p>
      {onRetry ? (
        <button type="button" className="btn btn-clay mt-5" onClick={onRetry}>
          <RotateCw size={15} aria-hidden />
          {t.common.retry}
        </button>
      ) : null}
    </div>
  );
}

/** Skeleton placeholder block. */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-2xl', className)} aria-hidden />;
}

/** Small inline spinner used inside buttons and loading notes. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      className={cn('inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent', className)}
      aria-hidden
    />
  );
}

/** Soft loading state with pulsing dots. */
export function LoadingDots({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-10 text-sm font-semibold text-ink-500" role="status" aria-live="polite">
      <span className="flex gap-1" aria-hidden>
        <span className="animate-pulse-dot h-2 w-2 rounded-full bg-clay-500" />
        <span className="animate-pulse-dot h-2 w-2 rounded-full bg-clay-500 [animation-delay:180ms]" />
        <span className="animate-pulse-dot h-2 w-2 rounded-full bg-clay-500 [animation-delay:360ms]" />
      </span>
      {label}
    </div>
  );
}
