import React, { useEffect, useState } from 'react';
import { getStoreInitials, normalizeStoreNameSpelling } from '../../data/marketplaceStores';
import { cn } from '../../lib/utils';

export type StoreLogoSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

interface StoreLogoAvatarProps {
  logoUrl?: string | null;
  storeName?: string | null;
  size?: StoreLogoSize;
  rounded?: 'full' | 'squircle';
  className?: string;
}

const SIZE_MAP: Record<StoreLogoSize, { box: string; text: string }> = {
  xs: { box: 'w-7 h-7', text: 'text-[10px]' },
  sm: { box: 'w-9 h-9', text: 'text-xs' },
  md: { box: 'w-12 h-12', text: 'text-sm' },
  lg: { box: 'w-16 h-16', text: 'text-lg' },
  xl: { box: 'w-20 h-20', text: 'text-xl' },
};

function isExternalHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url) && !url.startsWith('/api/');
}

/**
 * Displays a store's own logo ONLY (never falls back to food/product photos).
 * Strategy: direct URL -> SSRF-safe server image proxy -> crisp initials avatar (e.g. "RS").
 */
export const StoreLogoAvatar: React.FC<StoreLogoAvatarProps> = ({
  logoUrl,
  storeName,
  size = 'md',
  rounded = 'squircle',
  className,
}) => {
  const cleanUrl = String(logoUrl || '').trim();
  const displayName = normalizeStoreNameSpelling(storeName || 'Toko');
  const initials = getStoreInitials(displayName);
  const [attemptStage, setAttemptStage] = useState<'direct' | 'proxy' | 'fallback'>(
    cleanUrl ? 'direct' : 'fallback'
  );

  useEffect(() => {
    setAttemptStage(cleanUrl ? 'direct' : 'fallback');
  }, [cleanUrl]);

  const shapeClass = rounded === 'full' ? 'rounded-full' : 'rounded-2xl';
  const dim = SIZE_MAP[size];

  const handleImgError = () => {
    if (attemptStage === 'direct' && cleanUrl && isExternalHttpUrl(cleanUrl)) {
      setAttemptStage('proxy');
    } else {
      setAttemptStage('fallback');
    }
  };

  if (attemptStage === 'fallback' || !cleanUrl) {
    return (
      <div
        role="img"
        aria-label={`Logo ${displayName}`}
        className={cn(
          dim.box,
          shapeClass,
          'shrink-0 flex items-center justify-center font-black tracking-tight text-white select-none',
          'bg-gradient-to-br from-emerald-500 via-teal-600 to-emerald-700',
          'border border-emerald-400/40 shadow-sm',
          dim.text,
          className
        )}
      >
        {initials}
      </div>
    );
  }

  const resolvedSrc =
    attemptStage === 'proxy'
      ? `/api/marketplace/image-proxy?url=${encodeURIComponent(cleanUrl)}`
      : cleanUrl;

  return (
    <div
      className={cn(
        dim.box,
        shapeClass,
        'shrink-0 overflow-hidden bg-white dark:bg-zinc-900 border border-[var(--border-main)] shadow-sm flex items-center justify-center',
        className
      )}
    >
      <img
        src={resolvedSrc}
        alt={`Logo ${displayName}`}
        loading="lazy"
        decoding="async"
        onError={handleImgError}
        className="w-full h-full object-contain p-0.5"
      />
    </div>
  );
};
