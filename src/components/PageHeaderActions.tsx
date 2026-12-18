import React from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { cn } from '../lib/utils';

export type HeaderIconTone =
  | 'neutral'
  | 'emerald'
  | 'teal'
  | 'amber'
  | 'rose'
  | 'blue'
  | 'sky'
  | 'orange'
  | 'primary'
  | 'primary-teal'
  | 'primary-emerald'
  | 'primary-amber'
  | 'primary-rose'
  | 'primary-orange'
  | 'primary-blue'
  | 'active'
  | 'danger';

const TONE_CLASSES: Record<HeaderIconTone, string> = {
  neutral:
    'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]',
  emerald:
    'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/12',
  teal:
    'text-teal-600 dark:text-teal-400 hover:bg-teal-500/12',
  amber:
    'text-amber-600 dark:text-amber-400 hover:bg-amber-500/12',
  rose:
    'text-rose-600 dark:text-rose-400 hover:bg-rose-500/12',
  blue:
    'text-blue-600 dark:text-blue-400 hover:bg-blue-500/12',
  sky:
    'text-sky-600 dark:text-sky-400 hover:bg-sky-500/12',
  orange:
    'text-orange-600 dark:text-orange-400 hover:bg-orange-500/12',
  primary:
    'bg-[var(--accent-primary)] hover:opacity-90 text-white shadow-xs',
  'primary-teal':
    'bg-teal-600 hover:bg-teal-500 text-white shadow-xs',
  'primary-emerald':
    'bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs',
  'primary-amber':
    'bg-amber-600 hover:bg-amber-500 text-white shadow-xs',
  'primary-rose':
    'bg-rose-600 hover:bg-rose-500 text-white shadow-xs',
  'primary-orange':
    'bg-orange-600 hover:bg-orange-500 text-white shadow-xs',
  'primary-blue':
    'bg-blue-600 hover:bg-blue-500 text-white shadow-xs',
  active:
    'bg-[var(--bg-app)] text-[var(--text-main)] ring-1 ring-[var(--border-main)]',
  danger:
    'text-rose-600 dark:text-rose-400 hover:bg-rose-500/12',
};

const BADGE_TONE_CLASSES: Record<HeaderIconTone, string> = {
  neutral: 'bg-[var(--bg-primary)] text-white',
  emerald: 'bg-emerald-600 text-white',
  teal: 'bg-teal-600 text-white',
  amber: 'bg-amber-500 text-slate-950',
  rose: 'bg-rose-600 text-white',
  blue: 'bg-blue-600 text-white',
  sky: 'bg-sky-600 text-white',
  orange: 'bg-orange-600 text-white',
  primary: 'bg-white/20 text-white',
  'primary-teal': 'bg-white/20 text-white',
  'primary-emerald': 'bg-white/20 text-white',
  'primary-amber': 'bg-white/20 text-white',
  'primary-rose': 'bg-white/20 text-white',
  'primary-orange': 'bg-white/20 text-white',
  'primary-blue': 'bg-white/20 text-white',
  active: 'bg-[var(--accent-primary)] text-white',
  danger: 'bg-rose-600 text-white',
};

export function PageHeaderToolbar({
  children,
  className,
  label = 'Toolbar Aksi Halaman',
}: {
  children: React.ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      className={cn(
        'inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-xs shrink-0 self-start md:self-auto',
        className
      )}
    >
      {children}
    </div>
  );
}

export function PageHeaderDivider({ className }: { className?: string }) {
  return (
    <span
      className={cn('w-px h-5 bg-[var(--border-main)] mx-0.5 shrink-0', className)}
      aria-hidden="true"
    />
  );
}

interface SharedIconProps {
  icon: React.ReactNode;
  label: string;
  tone?: HeaderIconTone;
  badge?: number | string;
  loading?: boolean;
  active?: boolean;
  className?: string;
}

function HeaderTooltip({ label }: { label: string }) {
  return (
    <span
      role="tooltip"
      className="hidden sm:block pointer-events-none opacity-0 translate-y-1 group-hover/hdr:opacity-100 group-hover/hdr:translate-y-0 group-focus-visible/hdr:opacity-100 group-focus-visible/hdr:translate-y-0 transition-all duration-150 absolute top-full mt-2 sm:left-0 md:left-auto md:right-0 z-50 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-zinc-800 text-white text-[11px] font-medium whitespace-nowrap shadow-lg border border-white/10"
    >
      {label}
    </span>
  );
}

function renderButtonInner({
  icon,
  loading,
  badge,
  tone,
}: {
  icon: React.ReactNode;
  loading?: boolean;
  badge?: number | string;
  tone: HeaderIconTone;
}) {
  const hasBadge =
    badge !== undefined &&
    badge !== null &&
    badge !== '' &&
    !(typeof badge === 'number' && badge <= 0);

  return (
    <>
      <span className="inline-flex items-center justify-center shrink-0">
        {loading ? <Loader2 size={16} className="animate-spin" /> : icon}
      </span>
      {hasBadge && (
        <span
          className={cn(
            'px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none tabular-nums',
            BADGE_TONE_CLASSES[tone]
          )}
        >
          {typeof badge === 'number' && badge > 99 ? '99+' : badge}
        </span>
      )}
    </>
  );
}

export interface HeaderIconButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>,
    SharedIconProps {}

export function HeaderIconButton({
  icon,
  label,
  tone = 'neutral',
  badge,
  loading = false,
  active = false,
  disabled,
  className,
  type = 'button',
  title,
  ...rest
}: HeaderIconButtonProps) {
  const hasBadge =
    badge !== undefined &&
    badge !== null &&
    badge !== '' &&
    !(typeof badge === 'number' && badge <= 0);

  const effectiveTone = active && tone === 'neutral' ? 'active' : tone;

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-label={label}
      title={title || label}
      className={cn(
        'group/hdr relative h-10 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/60 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.97]',
        hasBadge ? 'min-w-[40px] px-2.5 gap-1.5' : 'w-10',
        TONE_CLASSES[effectiveTone],
        className
      )}
      {...rest}
    >
      {renderButtonInner({ icon, loading, badge, tone: effectiveTone })}
      <HeaderTooltip label={label} />
    </button>
  );
}

export interface HeaderIconLinkProps extends SharedIconProps {
  to: string;
  id?: string;
}

export function HeaderIconLink({
  to,
  id,
  icon,
  label,
  tone = 'neutral',
  badge,
  active = false,
  className,
}: HeaderIconLinkProps) {
  const hasBadge =
    badge !== undefined &&
    badge !== null &&
    badge !== '' &&
    !(typeof badge === 'number' && badge <= 0);

  const effectiveTone = active && tone === 'neutral' ? 'active' : tone;

  return (
    <Link
      id={id}
      to={to}
      aria-label={label}
      title={label}
      className={cn(
        'group/hdr relative h-10 rounded-lg inline-flex items-center justify-center transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]/60 active:scale-[0.97]',
        hasBadge ? 'min-w-[40px] px-2.5 gap-1.5' : 'w-10',
        TONE_CLASSES[effectiveTone],
        className
      )}
    >
      {renderButtonInner({ icon, badge, tone: effectiveTone })}
      <HeaderTooltip label={label} />
    </Link>
  );
}
