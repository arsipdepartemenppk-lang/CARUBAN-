import React, { useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { getRoleDisplayName } from '../utils/rbac';

interface ReadOnlyBannerProps {
  role?: string | null;
  moduleName?: string;
  allowedTiers?: string[];
  actionLabel?: string;
}

const READONLY_DISMISSED_KEY = 'caruban_readonly_hint_dismissed';

export const ReadOnlyBanner: React.FC<ReadOnlyBannerProps> = ({
  role,
  allowedTiers,
  actionLabel,
}) => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(READONLY_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  const isScopedCreator = Array.isArray(allowedTiers) && allowedTiers.length > 0;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(READONLY_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div
      className={
        isScopedCreator
          ? 'bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 text-xs'
          : 'bg-amber-500/10 border border-amber-500/20 rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 text-xs'
      }
    >
      <div
        className={
          isScopedCreator
            ? 'flex items-center gap-2 text-emerald-700 dark:text-emerald-300 min-w-0'
            : 'flex items-center gap-2 text-amber-700 dark:text-amber-300 min-w-0'
        }
      >
        {isScopedCreator ? (
          <ShieldCheck size={14} className="shrink-0" />
        ) : (
          <Lock size={14} className="shrink-0" />
        )}
        <span className="truncate">
          {isScopedCreator
            ? `${getRoleDisplayName(role)}: dapat menambah ${actionLabel || 'data'} (${allowedTiers.join(', ')}).`
            : `Mode lihat (${getRoleDisplayName(role)}) — edit data khusus Admin.`}
        </span>
      </div>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Tutup pemberitahuan"
        className="p-1 rounded-lg opacity-70 hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
      >
        <X size={13} />
      </button>
    </div>
  );
};

export default ReadOnlyBanner;

