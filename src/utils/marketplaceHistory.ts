import {
  formatOrderDate,
  isOrderExpired,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type MarketplaceOrder,
  type MarketplaceOrderStatus,
  type PaymentMethodId,
} from '../types/marketplacePayment';

export type TransactionDirection = 'buyer' | 'seller';
export type HistoryStatusFilter = 'all' | 'pending' | 'active' | 'done' | 'cancelled';
export type HistoryPeriodFilter = 'all' | 'today' | '7d' | '30d' | 'this_month';

export interface TransactionHistoryRow {
  order: MarketplaceOrder;
  direction: TransactionDirection;
  displayStatus: MarketplaceOrderStatus;
  storeLabel: string;
  counterpartyLabel: string;
  hasProof: boolean;
  effectiveAmountRp: number;
  createdAtMs: number;
}

export interface TransactionHistoryFilters {
  search: string;
  role: 'all' | 'buyer' | 'seller';
  status: HistoryStatusFilter;
  paymentMethod: 'all' | PaymentMethodId;
  period: HistoryPeriodFilter;
  storeLabel: string;
}

export interface TransactionHistorySummary {
  totalCount: number;
  pendingCount: number;
  successCount: number;
  cancelledCount: number;
  completedAmountRp: number;
  buyerSpentRp: number;
  sellerEarnedRp: number;
}

export function buildTransactionHistoryRows(
  myOrders: MarketplaceOrder[],
  incomingOrders: MarketplaceOrder[],
  currentUid: string | null | undefined,
  nowMs: number = Date.now()
): TransactionHistoryRow[] {
  const byOrderId = new Map<string, TransactionHistoryRow>();

  const toDisplayStatus = (order: MarketplaceOrder): MarketplaceOrderStatus => {
    if (order.status === 'menunggu_pembayaran') {
      const ts = new Date(order.expiresAt).getTime();
      if (Number.isFinite(ts) && ts <= nowMs) return 'kedaluwarsa';
    }
    return isOrderExpired(order) && order.status === 'menunggu_pembayaran'
      ? 'kedaluwarsa'
      : order.status;
  };

  const makeRow = (
    order: MarketplaceOrder,
    direction: TransactionDirection
  ): TransactionHistoryRow => {
    const storeLabel = String(
      order.storeName || order.sellerPimpinan || 'Toko Pimpinan'
    ).trim();
    const counterpartyLabel =
      direction === 'buyer'
        ? storeLabel
        : String(order.buyerName || 'Pembeli').trim();
    const createdAtMs = new Date(order.createdAt || order.updatedAt || 0).getTime();
    return {
      order,
      direction,
      displayStatus: toDisplayStatus(order),
      storeLabel,
      counterpartyLabel,
      hasProof: Boolean(String(order.proofUrl || '').trim()),
      effectiveAmountRp: Math.max(0, Math.round(Number(order.totalAmount || 0))),
      createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0,
    };
  };

  // Add buyer orders first
  for (const order of myOrders) {
    if (!order?.orderId) continue;
    byOrderId.set(order.orderId, makeRow(order, 'buyer'));
  }

  // Add seller / admin orders (if order already in buyer list for self-order, keep buyer if user is buyer)
  for (const order of incomingOrders) {
    if (!order?.orderId) continue;
    const isActuallyBuyer = Boolean(currentUid && order.buyerUid === currentUid);
    if (!byOrderId.has(order.orderId)) {
      byOrderId.set(
        order.orderId,
        makeRow(order, isActuallyBuyer ? 'buyer' : 'seller')
      );
    }
  }

  return Array.from(byOrderId.values()).sort((a, b) => {
    if (b.createdAtMs !== a.createdAtMs) return b.createdAtMs - a.createdAtMs;
    return b.order.orderId.localeCompare(a.order.orderId);
  });
}

export function getStatusGroup(
  status: MarketplaceOrderStatus
): Exclude<HistoryStatusFilter, 'all'> {
  if (status === 'menunggu_pembayaran' || status === 'menunggu_verifikasi') {
    return 'pending';
  }
  if (status === 'lunas' || status === 'diproses' || status === 'siap_diambil') {
    return 'active';
  }
  if (status === 'selesai') return 'done';
  return 'cancelled';
}

export function filterTransactionHistory(
  rows: TransactionHistoryRow[],
  filters: TransactionHistoryFilters,
  nowMs: number = Date.now()
): TransactionHistoryRow[] {
  const q = filters.search.trim().toLowerCase();
  const nowDate = new Date(nowMs);
  const startOfToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate()
  ).getTime();
  const startOfMonth = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    1
  ).getTime();

  return rows.filter((row) => {
    if (filters.role !== 'all' && row.direction !== filters.role) return false;
    if (
      filters.status !== 'all' &&
      getStatusGroup(row.displayStatus) !== filters.status
    ) {
      return false;
    }
    if (
      filters.paymentMethod !== 'all' &&
      row.order.paymentMethod !== filters.paymentMethod
    ) {
      return false;
    }
    if (
      filters.storeLabel !== 'all' &&
      row.storeLabel.toLowerCase() !== filters.storeLabel.toLowerCase()
    ) {
      return false;
    }

    if (filters.period !== 'all') {
      const ts = row.createdAtMs;
      if (filters.period === 'today' && ts < startOfToday) return false;
      if (filters.period === '7d' && ts < nowMs - 7 * 24 * 60 * 60 * 1000) {
        return false;
      }
      if (filters.period === '30d' && ts < nowMs - 30 * 24 * 60 * 60 * 1000) {
        return false;
      }
      if (filters.period === 'this_month' && ts < startOfMonth) return false;
    }

    if (q) {
      const hay = [
        row.order.orderId,
        row.order.itemTitle,
        row.order.variantName,
        row.storeLabel,
        row.order.buyerName,
        row.order.sellerName,
        row.order.paymentRef,
        row.order.paymentChannel,
        PAYMENT_METHOD_LABELS[row.order.paymentMethod],
        ORDER_STATUS_META[row.displayStatus]?.label,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });
}

export function summarizeTransactionHistory(
  rows: TransactionHistoryRow[]
): TransactionHistorySummary {
  let pendingCount = 0;
  let successCount = 0;
  let cancelledCount = 0;
  let completedAmountRp = 0;
  let buyerSpentRp = 0;
  let sellerEarnedRp = 0;

  for (const row of rows) {
    const group = getStatusGroup(row.displayStatus);
    if (group === 'pending') {
      pendingCount += 1;
    } else if (group === 'active' || group === 'done') {
      successCount += 1;
      completedAmountRp += row.effectiveAmountRp;
      if (row.direction === 'buyer') {
        buyerSpentRp += row.effectiveAmountRp;
      } else {
        const net = Number(row.order.seller_net_amount_rp);
        sellerEarnedRp +=
          Number.isFinite(net) && net > 0 ? Math.round(net) : row.effectiveAmountRp;
      }
    } else {
      cancelledCount += 1;
    }
  }

  return {
    totalCount: rows.length,
    pendingCount,
    successCount,
    cancelledCount,
    completedAmountRp,
    buyerSpentRp,
    sellerEarnedRp,
  };
}

/**
 * Escapes CSV cells safely, neutralizing spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(raw: unknown): string {
  let text = String(raw ?? '');
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildTransactionHistoryCsv(rows: TransactionHistoryRow[]): string {
  const header = [
    'ID Pesanan',
    'Tanggal',
    'Peran',
    'Status',
    'Toko',
    'Lawan Transaksi',
    'Produk',
    'Qty',
    'Metode Bayar',
    'No Referensi',
    'Total (Rp)',
    'Bersih Penjual (Rp)',
  ];
  const lines = [header.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.order.orderId,
        formatOrderDate(row.order.createdAt),
        row.direction === 'buyer' ? 'Pembelian' : 'Penjualan',
        ORDER_STATUS_META[row.displayStatus]?.label || row.displayStatus,
        row.storeLabel,
        row.counterpartyLabel,
        `${row.order.itemTitle}${row.order.variantName ? ` (${row.order.variantName})` : ''}`,
        row.order.quantity,
        PAYMENT_METHOD_LABELS[row.order.paymentMethod] || row.order.paymentMethod,
        row.order.paymentRef || '',
        row.effectiveAmountRp,
        row.direction === 'seller'
          ? Math.round(Number(row.order.seller_net_amount_rp ?? row.effectiveAmountRp))
          : '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
