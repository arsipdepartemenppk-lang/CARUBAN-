import React from 'react';
import { Loader2, ChevronDown } from 'lucide-react';

interface PaginationFooterProps {
  loadedCount: number;
  totalCount: number | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  entityLabel?: string;
}

export const PaginationFooter: React.FC<PaginationFooterProps> = ({
  loadedCount,
  totalCount,
  hasMore,
  loadingMore,
  onLoadMore,
  entityLabel = 'data',
}) => {
  if (loadedCount === 0 && !hasMore) return null;

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--border-main)] bg-[var(--bg-app)]/40 text-xs">
      <p className="text-[var(--text-muted)] font-semibold">
        Menampilkan <span className="text-[var(--text-main)] font-black">{loadedCount}</span>
        {totalCount !== null && totalCount >= loadedCount ? (
          <>
            {' '}
            dari <span className="text-[var(--text-main)] font-black">{totalCount}</span>
          </>
        ) : null}{' '}
        {entityLabel}
      </p>

      {hasMore && (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loadingMore}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--bg-card)] hover:bg-emerald-500/10 border border-[var(--border-main)] hover:border-emerald-500/40 text-emerald-600 dark:text-emerald-400 font-bold text-xs transition-all cursor-pointer disabled:opacity-50"
        >
          {loadingMore ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              <span>Memuat...</span>
            </>
          ) : (
            <>
              <ChevronDown size={14} />
              <span>Muat Lebih Banyak</span>
            </>
          )}
        </button>
      )}
    </div>
  );
};
