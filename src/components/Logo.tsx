import React from 'react';
import { cn } from '../lib/utils';
import { useTheme } from './ThemeProvider';

interface LogoProps {
  className?: string;
  size?: number;
  variant?: 'auto' | 'mark' | 'full';
  tone?: 'auto' | 'light' | 'dark';
}

export function Logo({
  className,
  size = 40,
  variant = 'auto',
  tone = 'auto',
}: LogoProps) {
  const { resolvedTheme } = useTheme();
  const isDarkTone = tone === 'dark' || (tone === 'auto' && resolvedTheme === 'dark');
  const resolvedVariant = variant === 'auto' ? (size >= 96 ? 'full' : 'mark') : variant;

  const src =
    resolvedVariant === 'full'
      ? isDarkTone
        ? '/assets/caruban-logo-full-dark.png'
        : '/assets/caruban-logo-full.png'
      : isDarkTone
        ? '/assets/caruban-logo-mark-dark.png'
        : '/assets/caruban-logo-mark.png';

  return (
    <div
      className={cn('relative flex items-center justify-center transition-all duration-300', className)}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt="Caruban Core Logo"
        className="w-full h-full object-contain select-none"
        draggable={false}
        loading="eager"
        decoding="async"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

