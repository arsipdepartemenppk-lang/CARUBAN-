import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  FileCheck2,
  XCircle,
} from 'lucide-react';
import {
  formatOrderDate,
  getOrderProgressIndex,
  ORDER_PROGRESS_STEPS,
  type MarketplaceOrder,
  type MarketplaceOrderStatus,
} from '../../types/marketplacePayment';
import { hasValidPaymentProof } from '../../utils/marketplacePaymentPolicy';
import { cn } from '../../lib/utils';

interface MarketplaceOrderFlowTimelineProps {
  order: MarketplaceOrder;
  displayStatus: MarketplaceOrderStatus;
  compact?: boolean;
}

export const MarketplaceOrderFlowTimeline: React.FC<MarketplaceOrderFlowTimelineProps> = ({
  order,
  displayStatus,
  compact = false,
}) => {
  const progressIdx = getOrderProgressIndex(displayStatus);
  const hasProof = hasValidPaymentProof(order);
  const wasRejectedRecently =
    Boolean(order.proofRejectedAt) &&
    displayStatus === 'menunggu_pembayaran' &&
    (!order.proofSubmittedAt || String(order.proofRejectedAt) >= String(order.proofSubmittedAt));

  return (
    <div className="space-y-2">
      {/* 6-step visual transaction progress */}
      {progressIdx >= 0 ? (
        <div
          className={cn(
            'grid grid-cols-3 sm:grid-cols-6 gap-1.5',
            compact ? 'pt-1' : 'pb-2 border-b border-[var(--border-main)]'
          )}
        >
          {ORDER_PROGRESS_STEPS.map((st, idx) => {
            const active = idx <= progressIdx;
            const isCurrent = idx === progressIdx;
            return (
              <div key={st.key} className="space-y-1 min-w-0">
                <div
                  className={cn(
                    'h-1.5 rounded-full transition-colors',
                    active
                      ? isCurrent && displayStatus === 'menunggu_verifikasi'
                        ? 'bg-sky-500'
                        : 'bg-emerald-500'
                      : 'bg-[var(--border-main)]'
                  )}
                />
                <p
                  className={cn(
                    'text-[9px] font-bold leading-tight truncate',
                    active
                      ? isCurrent && displayStatus === 'menunggu_verifikasi'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                      : 'text-[var(--text-muted)]'
                  )}
                  title={st.label}
                >
                  {st.label}
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-[10px] font-bold">
          <XCircle size={12} className="shrink-0" />
          <span>
            {displayStatus === 'kedaluwarsa'
              ? 'Alur Berhenti: Batas Waktu Pembayaran Kedaluwarsa'
              : 'Alur Berhenti: Pesanan Dibatalkan'}
          </span>
        </div>
      )}

      {/* Rejection Notice */}
      {wasRejectedRecently && (
        <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-[10px]">
          <AlertCircle size={12} className="shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="font-bold">Bukti Bayar Ditolak</span>
            {order.proofRejectedAt ? ` (${formatOrderDate(order.proofRejectedAt)})` : ''}
            {order.proofRejectedReason ? ` — ${order.proofRejectedReason}` : ''}
          </div>
        </div>
      )}

      {/* Timestamped milestone trail */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <Clock size={10} className="text-emerald-500 shrink-0" />
          Dibuat: <strong className="text-[var(--text-main)]">{formatOrderDate(order.createdAt)}</strong>
        </span>
        {(order.proofSubmittedAt || (hasProof && order.status === 'menunggu_verifikasi')) && (
          <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 font-semibold">
            <FileCheck2 size={10} className="shrink-0" />
            Bukti Dikirim: {formatOrderDate(order.proofSubmittedAt || order.updatedAt)}
          </span>
        )}
        {order.paidAt && (
          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
            <CheckCircle2 size={10} className="shrink-0" />
            Lunas: {formatOrderDate(order.paidAt)}
          </span>
        )}
      </div>
    </div>
  );
};
