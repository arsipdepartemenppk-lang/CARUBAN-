import React, { useState } from 'react';
import { Info, X } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';

interface FirstTimeHintProps {
  hintKey: string;
  text: string;
  className?: string;
}

export const FirstTimeHint: React.FC<FirstTimeHintProps> = ({
  hintKey,
  text,
  className,
}) => {
  const storageKey = `caruban_hint_${hintKey}`;
  const [visible, setVisible] = useState<boolean>(() => {
    try {
      return localStorage.getItem(storageKey) !== '1';
    } catch {
      return false;
    }
  });

  const handleDismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className={cn(
            'flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs text-[var(--text-muted)] shadow-sm',
            className
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Info size={14} className="text-[var(--accent-primary)] shrink-0" />
            <span className="truncate sm:whitespace-normal leading-snug">{text}</span>
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Tutup panduan"
            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors cursor-pointer"
          >
            <span>Mengerti</span>
            <X size={12} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default FirstTimeHint;
