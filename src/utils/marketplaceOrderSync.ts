import type {
  GatewayConfigStatus,
  MarketplaceOrder,
  MarketplaceOrderStatus,
} from '../types/marketplacePayment';
import {
  hasValidPaymentProof,
  isPayLaterPaymentMethod,
} from './marketplacePaymentPolicy';

export type OrderActorRole = 'buyer' | 'seller' | 'admin';

export const TERMINAL_ORDER_STATUSES: readonly MarketplaceOrderStatus[] = [
  'selesai',
  'kedaluwarsa',
  'dibatalkan',
];

export function isTerminalOrderStatus(status: MarketplaceOrderStatus): boolean {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

/**
 * Single source of truth for allowed Marketplace order status transitions.
 * Mirrors firestore.rules `match /marketplace_orders/{orderId}` update branches.
 */
export function canTransitionOrderStatus(
  order: Pick<MarketplaceOrder, 'status' | 'paymentProvider' | 'paymentMethod'> & {
    proofUrl?: string | null;
  },
  nextStatus: MarketplaceOrderStatus,
  actor: OrderActorRole
): boolean {
  if (actor === 'admin') return true;
  const from = order.status;
  if (from === nextStatus) return true;
  if (isTerminalOrderStatus(from)) return false;

  const isCodOrPickupCash = isPayLaterPaymentMethod(order.paymentMethod);
  const isManualNonCash = order.paymentProvider === 'manual' && !isCodOrPickupCash;

  if (actor === 'seller') {
    if (
      isManualNonCash &&
      from === 'menunggu_verifikasi' &&
      nextStatus === 'lunas' &&
      hasValidPaymentProof(order)
    ) {
      return true;
    }
    if (isManualNonCash && from === 'menunggu_verifikasi' && nextStatus === 'menunggu_pembayaran') {
      return true;
    }
    if (
      isCodOrPickupCash &&
      from === 'menunggu_pembayaran' &&
      (nextStatus === 'diproses' || nextStatus === 'siap_diambil')
    ) {
      return true;
    }
    if (from === 'lunas' && (nextStatus === 'diproses' || nextStatus === 'siap_diambil' || nextStatus === 'selesai')) {
      return true;
    }
    if (from === 'diproses' && (nextStatus === 'siap_diambil' || nextStatus === 'selesai')) {
      return true;
    }
    if (from === 'siap_diambil' && nextStatus === 'selesai') {
      return true;
    }
    if ((from === 'menunggu_pembayaran' || from === 'menunggu_verifikasi') && nextStatus === 'dibatalkan') {
      return true;
    }
    if (from === 'menunggu_pembayaran' && nextStatus === 'kedaluwarsa') {
      return true;
    }
    return false;
  }

  // actor === 'buyer'
  if (isManualNonCash && (from === 'menunggu_pembayaran' || from === 'menunggu_verifikasi') && nextStatus === 'menunggu_verifikasi') {
    return true;
  }
  if ((from === 'lunas' || from === 'diproses' || from === 'siap_diambil') && nextStatus === 'selesai') {
    return true;
  }
  if (
    (from === 'menunggu_pembayaran' || (order.paymentProvider === 'manual' && from === 'menunggu_verifikasi')) &&
    nextStatus === 'dibatalkan'
  ) {
    return true;
  }
  if (from === 'menunggu_pembayaran' && nextStatus === 'kedaluwarsa') {
    return true;
  }
  return false;
}

export interface GatewayReadinessSummary {
  anyAutoConfigured: boolean;
  anyLive: boolean;
  activeAutoProviderLabel: string;
  xenditConfigured: boolean;
  xenditLive: boolean;
  midtransConfigured: boolean;
  midtransLive: boolean;
  noticeText: string;
  tone: 'live' | 'sandbox' | 'manual_only';
}

/**
 * Summarizes Xendit/Midtrans gateway configuration for clean, non-technical UI messaging.
 */
export function summarizeGatewayReadiness(status: GatewayConfigStatus): GatewayReadinessSummary {
  const xenditConfigured = Boolean(status?.providers?.xendit?.configured);
  const xenditLive = xenditConfigured && Boolean(status?.providers?.xendit?.isProduction);
  const midtransConfigured = Boolean(status?.providers?.midtrans?.configured);
  const midtransLive = midtransConfigured && Boolean(status?.providers?.midtrans?.isProduction);

  const anyAutoConfigured = xenditConfigured || midtransConfigured;
  const anyLive = xenditLive || midtransLive;

  const labels: string[] = [];
  if (xenditConfigured) labels.push(xenditLive ? 'Xendit (Aktif)' : 'Xendit (Sandbox)');
  if (midtransConfigured) labels.push(midtransLive ? 'Midtrans (Aktif)' : 'Midtrans (Sandbox)');
  const activeAutoProviderLabel = labels.join(' · ') || 'Belum aktif';

  if (anyLive) {
    return {
      anyAutoConfigured,
      anyLive,
      activeAutoProviderLabel,
      xenditConfigured,
      xenditLive,
      midtransConfigured,
      midtransLive,
      noticeText: `Pembayaran otomatis aktif (${activeAutoProviderLabel}).`,
      tone: 'live',
    };
  }
  if (anyAutoConfigured) {
    return {
      anyAutoConfigured,
      anyLive,
      activeAutoProviderLabel,
      xenditConfigured,
      xenditLive,
      midtransConfigured,
      midtransLive,
      noticeText: `Gateway otomatis berjalan di mode uji coba (${activeAutoProviderLabel}). Untuk transaksi riil, gunakan QRIS, Transfer Bank, E-Wallet, atau Bayar di Tempat.`,
      tone: 'sandbox',
    };
  }
  return {
    anyAutoConfigured,
    anyLive,
    activeAutoProviderLabel,
    xenditConfigured,
    xenditLive,
    midtransConfigured,
    midtransLive,
    noticeText: 'Gateway otomatis belum dikonfigurasi. Silakan gunakan QRIS, Transfer Bank, E-Wallet, atau COD / Bayar Tunai saat Ambil.',
    tone: 'manual_only',
  };
}

/**
 * Computes persistent commission & seller net totals directly from Firestore orders
 * so ledger summaries remain available even if ephemeral server SQLite resets.
 */
export function summarizeOrdersForLedger(
  orders: Array<
    Pick<
      MarketplaceOrder,
      'status' | 'commission_amount_rp' | 'seller_net_amount_rp' | 'subtotal'
    >
  >
): {
  pendingCommissionRp: number;
  postedCommissionRp: number;
  pendingSellerNetRp: number;
  availableSellerNetRp: number;
  completedCount: number;
  activePaidCount: number;
} {
  let pendingCommissionRp = 0;
  let postedCommissionRp = 0;
  let pendingSellerNetRp = 0;
  let availableSellerNetRp = 0;
  let completedCount = 0;
  let activePaidCount = 0;

  for (const o of orders) {
    const comm = Math.max(0, Math.round(Number(o.commission_amount_rp ?? 0) || 0));
    const net = Math.max(
      0,
      Math.round(
        Number(o.seller_net_amount_rp ?? Math.max(0, (Number(o.subtotal) || 0) - comm)) || 0
      )
    );
    if (o.status === 'selesai') {
      postedCommissionRp += comm;
      availableSellerNetRp += net;
      completedCount += 1;
    } else if (o.status === 'lunas' || o.status === 'diproses' || o.status === 'siap_diambil') {
      pendingCommissionRp += comm;
      pendingSellerNetRp += net;
      activePaidCount += 1;
    }
  }

  return {
    pendingCommissionRp,
    postedCommissionRp,
    pendingSellerNetRp,
    availableSellerNetRp,
    completedCount,
    activePaidCount,
  };
}
