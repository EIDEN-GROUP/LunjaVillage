import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Ban,
  BrushCleaning,
  CalendarCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleDollarSign,
  Clock,
  FlaskConical,
  Hammer,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Minus,
  Moon,
  PowerOff,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TimerOff,
  TriangleAlert,
  User,
  UserX,
  Wrench,
  X,
  type LucideIcon,
} from './icons';
import { type ChannelHealth, type DeclarationStatus, type HousekeepingStatus, type PaymentStatus, type Priority, type ReservationStatus, type TicketStatus, type UnitStatus } from '@lunja/contracts';
import { CHANNEL_HEALTH_LABELS, DECLARATION_STATUS_LABELS, PRIORITY_LABELS, TICKET_STATUS_LABELS } from '../lib/labels-fr';
import { HOUSEKEEPING_STATUS_LABELS, PAYMENT_STATUS_LABELS, RESERVATION_STATUS_LABELS, UNIT_STATUS_LABELS } from '../lib/labels-fr';
import { cn } from '../lib/cn';
import { TASK_STATUS_LABELS } from '../lib/format';
import { ApiError, errorMessage } from '../lib/api';

/* ───────────────────────── Buttons ───────────────────────── */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSoft' | 'subtle';
type ButtonSize = 'xs' | 'sm' | 'md';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-ink-900 text-white hover:bg-ink-800 border border-ink-900 disabled:bg-ink-900/50',
  secondary: 'bg-white text-ink-900 border border-ink-900/80 hover:bg-canvas',
  ghost: 'bg-transparent text-ink-700 hover:bg-canvas hover:text-ink-900 border border-transparent',
  subtle: 'bg-canvas text-ink-900 hover:bg-ink-100 border border-transparent',
  danger: 'bg-danger-600 text-white hover:bg-danger-700 border border-danger-600 disabled:bg-danger-600/50',
  dangerSoft: 'bg-danger-100 text-danger-700 hover:bg-danger-100/70 border border-danger-100',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  xs: 'h-9 px-3.5 text-[14px] gap-1.5 rounded-full',
  sm: 'h-10 px-4 text-[15px] gap-1.5 rounded-full',
  md: 'h-12 px-5 text-[16px] gap-2 rounded-full',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: LucideIcon;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading = false, icon: Icon, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors select-none',
        'disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={14} className="animate-spin" aria-hidden /> : Icon ? <Icon size={17} strokeWidth={1.8} aria-hidden /> : null}
      {children}
    </button>
  );
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: LucideIcon;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
}

export function IconButton({ label, icon: Icon, variant = 'ghost', size = 'md', className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-9 w-9' : 'h-11 w-11',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      <Icon size={size === 'sm' ? 14 : 15} aria-hidden />
    </button>
  );
}

/* ───────────────────────── Form controls ───────────────────────── */

export function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
  htmlFor,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className={cn('min-w-0', className)}>
      {label ? (
        <label className="label" htmlFor={htmlFor}>
          {label}
          {required ? <span className="ml-0.5 text-clay-500">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="mt-1 flex items-start gap-1 text-xs font-medium text-danger-600">
          <CircleAlert size={13} className="mt-0.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-ink-500">{hint}</p>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input(
  { className, invalid, ...rest },
  ref,
) {
  return <input ref={ref} className={cn('input', className)} aria-invalid={invalid || undefined} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea(
  { className, invalid, rows = 3, ...rest },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn('input', className)} aria-invalid={invalid || undefined} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }>(function Select(
  { className, invalid, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={cn('input', className)} aria-invalid={invalid || undefined} {...rest}>
      {children}
    </select>
  );
});

export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2.5">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink-300 accent-[#0f6b78] disabled:opacity-50"
      />
      <label htmlFor={id} className="min-w-0 cursor-pointer select-none text-[15px] text-ink-800">
        {label}
        {hint ? <span className="mt-0.5 block text-xs text-ink-500">{hint}</span> : null}
      </label>
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-primary-600' : 'bg-ink-300',
      )}
    >
      <span className={cn('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-[18px]' : 'translate-x-0.5')} />
    </button>
  );
}

/* ───────────────────────── Cards & layout ───────────────────────── */

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('card', className)} {...rest}>
      {children}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClassName,
  noPadding,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}) {
  return (
    <section className={cn('card overflow-hidden', className)}>
      {title || action ? (
        <header className="flex flex-wrap items-start justify-between gap-3 px-6 pt-6 pb-2">
          <div className="min-w-0">
            {title ? <h2 className="text-[22px] leading-tight tracking-tight text-ink-900">{title}</h2> : null}
            {subtitle ? <p className="mt-1 text-[15px] text-ink-500">{subtitle}</p> : null}
          </div>
          {action ? <div className="flex items-center gap-2">{action}</div> : null}
        </header>
      ) : null}
      <div className={cn(noPadding ? '' : 'px-6 pt-3 pb-6', bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('mb-6 flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h1 className="text-[clamp(2rem,3.4vw,2.8rem)] leading-tight tracking-tight text-ink-900">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-[16px] text-ink-500">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex max-w-full min-w-0 flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = 'default',
  hint,
  loading,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
  tone?: 'default' | 'primary' | 'success' | 'warn' | 'danger' | 'clay';
  hint?: string;
  loading?: boolean;
}) {
  const iconTone: Record<string, string> = {
    default: 'bg-canvas text-ink-900',
    primary: 'bg-canvas text-ink-900',
    success: 'bg-success-100 text-success-700',
    warn: 'bg-warn-100 text-warn-700',
    danger: 'bg-danger-100 text-danger-700',
    clay: 'bg-clay-100 text-clay-600',
  };
  return (
    <div className="card flex min-w-0 flex-col gap-3 p-5" title={hint}>
      <div className="flex items-center gap-3">
        {Icon ? (
          <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-full', iconTone[tone])}>
            <Icon size={19} strokeWidth={1.6} aria-hidden />
          </span>
        ) : null}
        <span className="line-clamp-2 text-[16px] leading-tight text-ink-700">{label}</span>
      </div>
      {loading ? (
        <Skeleton className="h-7 w-24" />
      ) : (
        <div className="overflow-hidden text-[clamp(1.6rem,2.2vw,2.2rem)] leading-tight tracking-tight text-ellipsis whitespace-nowrap text-ink-900 tabular-nums">{value}</div>
      )}
      {sub ? <div className="text-[14px] text-ink-500">{sub}</div> : null}
    </div>
  );
}

/* ───────────────────────── Badges ───────────────────────── */

export type BadgeTone = 'neutral' | 'primary' | 'success' | 'warn' | 'danger' | 'info' | 'clay' | 'violet';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-white text-ink-800 ring-ink-200',
  primary: 'bg-[#EEE9FD] text-[#4B33B8] ring-transparent',
  success: 'bg-[#E2F0CC] text-[#3C5A12] ring-transparent',
  warn: 'bg-[#FCF1D2] text-[#8A6200] ring-transparent',
  danger: 'bg-danger-100 text-danger-700 ring-transparent',
  info: 'bg-[#EEE9FD] text-[#4B33B8] ring-transparent',
  clay: 'bg-clay-100 text-clay-600 ring-clay-100',
  violet: 'bg-[#ece8fb] text-[#4b3a9c] ring-[#ece8fb]',
};

export function Badge({
  tone = 'neutral',
  icon: Icon,
  dot,
  children,
  className,
  title,
}: {
  tone?: BadgeTone;
  icon?: LucideIcon;
  dot?: boolean;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[14px] font-medium whitespace-nowrap ring-1 ring-inset',
        BADGE_TONES[tone],
        className,
      )}
    >
      {Icon ? <Icon size={11} strokeWidth={2.5} aria-hidden /> : dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden /> : null}
      {children}
    </span>
  );
}

function makeStatusBadge<T extends string>(
  labels: Record<T, string>,
  styles: Record<T, { tone: BadgeTone; icon: LucideIcon }>,
) {
  return function StatusBadge({ status, className }: { status: T; className?: string }) {
    const s = styles[status];
    if (!s) return <Badge tone="neutral" className={className}>{labels[status] ?? status}</Badge>;
    return (
      <Badge tone={s.tone} icon={s.icon} className={className}>
        {labels[status] ?? status}
      </Badge>
    );
  };
}

export const ReservationStatusBadge = makeStatusBadge<ReservationStatus>(RESERVATION_STATUS_LABELS, {
  pending: { tone: 'warn', icon: Clock },
  confirmed: { tone: 'info', icon: CalendarCheck },
  checked_in: { tone: 'success', icon: LogIn },
  checked_out: { tone: 'neutral', icon: LogOut },
  cancelled: { tone: 'danger', icon: Ban },
  no_show: { tone: 'clay', icon: UserX },
});

export const PaymentStatusBadge = makeStatusBadge<PaymentStatus>(PAYMENT_STATUS_LABELS, {
  unpaid: { tone: 'danger', icon: CircleAlert },
  partial: { tone: 'warn', icon: CircleDollarSign },
  paid: { tone: 'success', icon: CheckCircle2 },
  partially_refunded: { tone: 'info', icon: RotateCcw },
  refunded: { tone: 'neutral', icon: RotateCcw },
});

export const UnitStatusBadge = makeStatusBadge<UnitStatus>(UNIT_STATUS_LABELS, {
  active: { tone: 'success', icon: CheckCircle2 },
  inactive: { tone: 'neutral', icon: Minus },
  out_of_order: { tone: 'danger', icon: Ban },
  maintenance: { tone: 'warn', icon: Wrench },
  owner_use: { tone: 'violet', icon: User },
  renovation: { tone: 'info', icon: Hammer },
});

export const HousekeepingStatusBadge = makeStatusBadge<HousekeepingStatus>(HOUSEKEEPING_STATUS_LABELS, {
  clean: { tone: 'info', icon: Sparkles },
  dirty: { tone: 'warn', icon: TriangleAlert },
  in_progress: { tone: 'primary', icon: BrushCleaning },
  inspected: { tone: 'success', icon: ShieldCheck },
  do_not_disturb: { tone: 'violet', icon: Moon },
  out_of_service: { tone: 'neutral', icon: Ban },
});

export const PriorityBadge = makeStatusBadge<Priority>(PRIORITY_LABELS, {
  low: { tone: 'neutral', icon: Minus },
  normal: { tone: 'info', icon: Circle },
  high: { tone: 'warn', icon: TriangleAlert },
  urgent: { tone: 'danger', icon: AlertTriangle },
});

export const TicketStatusBadge = makeStatusBadge<TicketStatus>(TICKET_STATUS_LABELS, {
  open: { tone: 'danger', icon: CircleAlert },
  in_progress: { tone: 'warn', icon: Wrench },
  resolved: { tone: 'success', icon: CheckCircle2 },
  closed: { tone: 'neutral', icon: Archive },
});

export const TaskStatusBadge = makeStatusBadge<string>(TASK_STATUS_LABELS, {
  pending: { tone: 'warn', icon: Clock },
  in_progress: { tone: 'primary', icon: BrushCleaning },
  done: { tone: 'info', icon: Check },
  inspected: { tone: 'success', icon: ShieldCheck },
  cancelled: { tone: 'neutral', icon: Ban },
});

export const ChannelHealthBadge = makeStatusBadge<ChannelHealth>(CHANNEL_HEALTH_LABELS, {
  healthy: { tone: 'success', icon: Activity },
  mock: { tone: 'info', icon: FlaskConical },
  pending: { tone: 'warn', icon: Clock },
  disabled: { tone: 'neutral', icon: PowerOff },
  error: { tone: 'danger', icon: AlertTriangle },
  stale: { tone: 'warn', icon: TimerOff },
});

export const DeclarationStatusBadge = makeStatusBadge<DeclarationStatus>(DECLARATION_STATUS_LABELS, {
  pending: { tone: 'warn', icon: Clock },
  exported: { tone: 'info', icon: Check },
  reconciled: { tone: 'success', icon: ShieldCheck },
  not_required: { tone: 'neutral', icon: Minus },
});

/* ───────────────────────── Feedback states ───────────────────────── */

export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={cn('animate-spin text-ink-400', className)} aria-hidden />;
}

export function LoadingBlock({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-[15px] text-ink-500">
      <Spinner />
      {label}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-md bg-ink-100', className)} aria-hidden />;
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-ink-100" aria-label="Chargement" role="status">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 py-3">
          {Array.from({ length: cols }).map((__, c) => (
            <Skeleton key={c} className={cn('h-3.5', c === 0 ? 'w-28' : c === cols - 1 ? 'ml-auto w-16' : 'flex-1')} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function CardsSkeleton({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={cn('grid gap-3 sm:grid-cols-2 xl:grid-cols-4', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card space-y-3 p-4">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon: Icon = Info,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-ink-100 text-ink-500">
        <Icon size={20} aria-hidden />
      </div>
      <p className="text-sm font-medium text-ink-800">{title}</p>
      {description ? <p className="mt-1 max-w-sm text-[15px] text-ink-500">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const isForbidden = error instanceof ApiError && error.status === 403;
  const isNotFound = error instanceof ApiError && error.status === 404;
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 text-center', compact ? 'py-8' : 'py-14')} role="alert">
      <div className={cn('mb-3 flex h-11 w-11 items-center justify-center rounded-full', isForbidden ? 'bg-warn-100 text-warn-700' : 'bg-danger-100 text-danger-700')}>
        {isForbidden ? <ShieldAlert size={20} aria-hidden /> : <AlertTriangle size={20} aria-hidden />}
      </div>
      <p className="text-sm font-medium text-ink-800">
        {isForbidden ? 'Vous n\'avez pas accès à cette page' : isNotFound ? 'Introuvable' : 'Impossible de charger ces données'}
      </p>
      <p className="mt-1 max-w-md text-[15px] text-ink-500">{errorMessage(error)}</p>
      {onRetry && !isForbidden && !isNotFound ? (
        <Button size="sm" className="mt-4" onClick={onRetry}>
          Réessayer
        </Button>
      ) : null}
    </div>
  );
}

export function NoAccess({ title = 'Accès refusé', description }: { title?: string; description?: string }) {
  return (
    <div className="mx-auto mt-10 max-w-md">
      <Card className="p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-warn-100 text-warn-700">
          <ShieldAlert size={22} aria-hidden />
        </div>
        <h1 className="text-lg font-medium tracking-tight text-ink-900">{title}</h1>
        <p className="mt-1.5 text-[15px] text-ink-500">
          {description ?? 'Votre rôle ne donne pas accès à cette page. Demandez à la direction.'}
        </p>
      </Card>
    </div>
  );
}

export function InfoNote({
  tone = 'info',
  children,
  className,
  icon,
}: {
  tone?: 'info' | 'warn' | 'danger' | 'success' | 'neutral';
  children: ReactNode;
  className?: string;
  icon?: LucideIcon;
}) {
  const styles: Record<string, string> = {
    info: 'bg-[#EEE9FD] text-ink-800 border-transparent',
    warn: 'bg-[#FCF1D2] text-ink-800 border-transparent',
    danger: 'bg-danger-100 text-danger-700 border-transparent',
    success: 'bg-[#E2F0CC] text-ink-800 border-transparent',
    neutral: 'bg-canvas text-ink-700 border-transparent',
  };
  const fallbackIcon: Record<string, LucideIcon> = { info: Info, warn: TriangleAlert, danger: CircleAlert, success: CheckCircle2, neutral: Info };
  const Icon = icon ?? fallbackIcon[tone] ?? Info;
  return (
    <div className={cn('flex items-start gap-3 rounded-[20px] border px-5 py-4 text-[15px] leading-relaxed', styles[tone], className)}>
      <Icon size={20} strokeWidth={1.7} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/* ───────────────────────── Tabs & pagination ───────────────────────── */

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  className,
}: {
  tabs: { id: T; label: string; count?: number; icon?: LucideIcon }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={cn('scroll-thin inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1.5', className)} role="tablist">
      {tabs.map((t) => {
        const active = t.id === value;
        const Icon = t.icon;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.id)}
            className={cn(
              'relative inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-[16px] whitespace-nowrap transition-colors',
              active ? 'bg-[#C9BBF7] text-ink-900' : 'text-ink-600 hover:bg-canvas hover:text-ink-900',
            )}
          >
            {Icon ? <Icon size={17} strokeWidth={1.7} aria-hidden /> : null}
            {t.label}
            {t.count !== undefined ? (
              <span className={cn('rounded-full px-2 py-0.5 text-[13px] tabular-nums', active ? 'bg-white text-ink-900' : 'bg-canvas text-ink-600')}>
                {t.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
  className,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={cn('inline-flex rounded-full bg-canvas p-1', className)} role="group">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
          className={cn(
            'rounded-full whitespace-nowrap transition-colors',
            size === 'sm' ? 'px-3.5 py-1.5 text-[14px]' : 'px-5 py-2 text-[15px]',
            o.id === value ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  className?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2 px-6 py-4 text-[15px] text-ink-500', className)}>
      <span className="tabular-nums">
        Affiche <strong className="font-medium text-ink-800">{from}–{to}</strong> sur <strong className="font-medium text-ink-800">{total}</strong>
      </span>
      <div className="flex items-center gap-1">
        <IconButton label="Page précédente" icon={ChevronLeft} size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} />
        <span className="px-2 tabular-nums">
          Page {page} / {totalPages}
        </span>
        <IconButton label="Page suivante" icon={ChevronRight} size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)} />
      </div>
    </div>
  );
}

/* ───────────────────────── Misc ───────────────────────── */

export function Avatar({ name, src, size = 'md', className }: { name: string; src?: string | null; size?: 'sm' | 'md' | 'lg' | 'xl'; className?: string }) {
  const box = size === 'sm' ? 'h-9 w-9 text-[13px]' : size === 'lg' ? 'h-14 w-14 text-[18px]' : size === 'xl' ? 'h-24 w-24 text-[28px]' : 'h-11 w-11 text-[15px]';
  if (src) {
    return <img src={src} alt="" aria-hidden className={cn('shrink-0 rounded-full bg-[#EEE9FD] object-cover', box, className)} />;
  }
  const text = name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-[#EEE9FD] font-medium text-[#4B33B8]',
        box,
        className,
      )}
      aria-hidden
    >
      {text || '?'}
    </span>
  );
}

export function DL({ children, className, cols = 2 }: { children: ReactNode; className?: string; cols?: 1 | 2 | 3 }) {
  return <dl className={cn('grid gap-x-4 gap-y-3', cols === 1 ? 'grid-cols-1' : cols === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-3', className)}>{children}</dl>;
}

export function DLItem({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <dt className="text-[14px] text-ink-500">{label}</dt>
      <dd className="mt-1 text-[16px] break-words text-ink-900">{children}</dd>
    </div>
  );
}

export function ToastCloseIcon() {
  return <X size={14} aria-hidden />;
}

/** Small inline summary strip used above tables. */
export function SummaryTile({ label, value, tone = 'default', icon: Icon }: { label: string; value: ReactNode; tone?: 'default' | 'primary' | 'success' | 'warn' | 'danger' | 'info'; icon?: LucideIcon }) {
  const tones: Record<string, string> = {
    default: 'text-ink-900',
    primary: 'text-primary-700',
    success: 'text-success-700',
    warn: 'text-warn-700',
    danger: 'text-danger-700',
    info: 'text-info-700',
  };
  return (
    <div className="card flex min-w-0 flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-5">
      {Icon ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-canvas text-ink-900">
          <Icon size={19} strokeWidth={1.6} aria-hidden />
        </span>
      ) : null}
      <div className="min-w-0">
        <div className="line-clamp-2 text-[15px] leading-tight text-ink-600">{label}</div>
        <div className={cn('mt-1 text-[24px] leading-tight tracking-tight break-words tabular-nums sm:text-[28px] sm:leading-none', tones[tone])}>{value}</div>
      </div>
    </div>
  );
}
