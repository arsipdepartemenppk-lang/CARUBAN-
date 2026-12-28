import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  History,
  Image as ImageIcon,
  MapPin,
  Printer,
  Receipt,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  buildTransactionHistoryCsv,
  buildTransactionHistoryRows,
  filterTransactionHistory,
  summarizeTransactionHistory,
  type HistoryPeriodFilter,
  type HistoryStatusFilter,
  type TransactionHistoryFilters,
} from '../../utils/marketplaceHistory';
import { getSafeProofUrl } from '../../utils/marketplaceProof';
import { cn } from '../../lib/utils';
import { useToast } from '../Toast';
import { StoreLogoAvatar } from './StoreLogoAvatar';
import { MarketplaceLpjReceiptModal } from './MarketplaceLpjReceiptModal';
import { MarketplaceOrderFlowTimeline } from './MarketplaceOrderFlowTimeline';
import {
  formatOrderDate,
  formatRupiah,
  getShippingLocationMeta,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type MarketplaceOrder,
  type PaymentMethodId,
} from '../../types/marketplacePayment';

interface MarketplaceTransactionHistoryPanelProps {
  myOrders: MarketplaceOrder[];
  incomingOrders: MarketplaceOrder[];
  loading: boolean;
  currentUid: string | null | undefined;
  canSell: boolean;
  isAdmin: boolean;
  onOpenInvoice: (order: MarketplaceOrder) => void;
  onSwitchToIncoming?: () => void;
}

const DEFAULT_FILTERS: TransactionHistoryFilters = {
  search: '',
  role: 'all',
  status: 'all',
  paymentMethod: 'all',
  period: 'all',
  storeLabel: 'all',
};

export const MarketplaceTransactionHistoryPanel: React.FC<
  MarketplaceTransactionHistoryPanelProps
> = ({
  myOrders,
  incomingOrders,
  loading,
  currentUid,
  canSell,
  isAdmin,
  onOpenInvoice,
  onSwitchToIncoming,
}) => {
  const { showToast } = useToast();
  const [filters, setFilters] = useState<TransactionHistoryFilters>(DEFAULT_FILTERS);
  const [lpjOrder, setLpjOrder] = useState<MarketplaceOrder | null>(null);
  const [lightboxProofUrl, setLightboxProofUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!lightboxProofUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxProofUrl(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxProofUrl]);

  const allRows = useMemo(
    () => buildTransactionHistoryRows(myOrders, incomingOrders, currentUid),
    [myOrders, incomingOrders, currentUid]
  );

  const storeOptions = useMemo(() => {
    const names = Array.from(new Set(allRows.map((r) => r.storeLabel))).filter(Boolean);
    return names.sort((a, b) => a.localeCompare(b, 'id'));
  }, [allRows]);

  const filteredRows = useMemo(
    () => filterTransactionHistory(allRows, filters),
    [allRows, filters]
  );

  const summary = useMemo(
    () => summarizeTransactionHistory(filteredRows),
    [filteredRows]
  );

  const waitingVerificationRows = useMemo(
    () => allRows.filter((r) => r.displayStatus === 'menunggu_verifikasi'),
    [allRows]
  );

  const hasActiveFilters =
    filters.search.trim() !== '' ||
    filters.role !== 'all' ||
    filters.status !== 'all' ||
    filters.paymentMethod !== 'all' ||
    filters.period !== 'all' ||
    filters.storeLabel !== 'all';

  const handleExportCsv = () => {
    if (filteredRows.length === 0) {
      showToast('Tidak ada data transaksi untuk diekspor.', 'info');
      return;
    }
    const csv = buildTransactionHistoryCsv(filteredRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.download = `riwayat-transaksi-marketplace-${dateStamp}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Berhasil mengekspor ${filteredRows.length} transaksi ke CSV.`, 'success');
  };

  if (loading && allRows.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat riwayat transaksi...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header + CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-sm sm:text-base font-black text-[var(--text-main)] flex items-center gap-2">
            <History size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Riwayat Transaksi</span>
          </h2>
          <p className="text-[11px] text-[var(--text-muted)]">
            {canSell || isAdmin
              ? 'Rekap seluruh transaksi pembelian & penjualan Anda secara real-time, lengkap dengan filter, invoice, nota LPJ, dan ekspor CSV.'
              : 'Rekap seluruh transaksi pembelian Anda secara real-time, lengkap dengan filter, invoice, bukti bayar, dan nota LPJ.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredRows.length === 0}
          className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Download size={14} />
          <span>Ekspor CSV</span>
        </button>
      </div>

      {/* Live Highlight Banner for Submitted Payment Proofs */}
      {waitingVerificationRows.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-sky-500/10 border border-sky-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <FileCheck2 size={16} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-black text-sky-700 dark:text-sky-300">
                Notifikasi Alur &amp; Bukti Terbaru ({waitingVerificationRows.length} Menunggu Verifikasi)
              </p>
              <p className="text-[11px] text-[var(--text-main)] truncate">
                Bukti terbaru: {waitingVerificationRows[0].order.orderId} ·{' '}
                {waitingVerificationRows[0].order.itemTitle}
                {waitingVerificationRows[0].order.proofSubmittedAt
                  ? ` (${formatOrderDate(waitingVerificationRows[0].order.proofSubmittedAt)})`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  status: 'pending',
                  search: waitingVerificationRows[0].order.orderId,
                }))
              }
              className="h-8 px-3 rounded-xl bg-[var(--bg-card)] border border-sky-500/35 text-sky-700 dark:text-sky-300 text-[11px] font-bold cursor-pointer hover:bg-sky-500/10"
            >
              Lihat Menunggu Verifikasi
            </button>
            {(canSell || isAdmin) &&
              waitingVerificationRows.some((r) => r.direction === 'seller') &&
              onSwitchToIncoming && (
                <button
                  type="button"
                  onClick={onSwitchToIncoming}
                  className="h-8 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Proses di Pesanan Masuk</span>
                  <ArrowRight size={12} />
                </button>
              )}
          </div>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-3.5 space-y-1">
          <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
            Total Transaksi
          </p>
          <p className="text-xl font-black text-[var(--text-main)] tabular-nums">
            {summary.totalCount}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            {summary.pendingCount} menunggu · {summary.cancelledCount} batal/kedaluwarsa
          </p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-3.5 space-y-1">
          <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
            Berhasil / Aktif
          </p>
          <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
            {summary.successCount}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            Lunas, diproses, siap diambil, atau selesai
          </p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-3.5 space-y-1">
          <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
            Total Belanja Berhasil
          </p>
          <p className="text-lg sm:text-xl font-black text-[var(--text-main)] tabular-nums truncate">
            {formatRupiah(summary.buyerSpentRp)}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">Akumulasi pembelian aktif &amp; selesai</p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-3.5 space-y-1">
          <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
            {canSell || isAdmin ? 'Pendapatan Bersih Toko' : 'Total Nilai Berhasil'}
          </p>
          <p className="text-lg sm:text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums truncate">
            {formatRupiah(
              canSell || isAdmin ? summary.sellerEarnedRp : summary.completedAmountRp
            )}
          </p>
          <p className="text-[10px] text-[var(--text-muted)]">
            {canSell || isAdmin
              ? 'Penjualan lunas/selesai (estimasi bersih)'
              : 'Nilai total pesanan berhasil'}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              placeholder="Cari ID pesanan, produk, toko, nama pembeli, atau no. referensi..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
            />
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <RotateCcw size={13} /> Reset Filter
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {(canSell || isAdmin) && (
            <select
              value={filters.role}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  role: e.target.value as TransactionHistoryFilters['role'],
                }))
              }
              aria-label="Filter peran transaksi"
              className="h-9 px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-main)]"
            >
              <option value="all">Semua Peran</option>
              <option value="buyer">Pembelian Saya</option>
              <option value="seller">Penjualan Toko</option>
            </select>
          )}

          <select
            value={filters.status}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                status: e.target.value as HistoryStatusFilter,
              }))
            }
            aria-label="Filter status transaksi"
            className="h-9 px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-main)]"
          >
            <option value="all">Semua Status</option>
            <option value="pending">Menunggu</option>
            <option value="active">Lunas / Diproses</option>
            <option value="done">Selesai</option>
            <option value="cancelled">Batal / Kedaluwarsa</option>
          </select>

          <select
            value={filters.paymentMethod}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                paymentMethod: e.target.value as 'all' | PaymentMethodId,
              }))
            }
            aria-label="Filter metode pembayaran"
            className="h-9 px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-main)]"
          >
            <option value="all">Semua Metode</option>
            {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethodId[]).map((m) => (
              <option key={m} value={m}>
                {PAYMENT_METHOD_LABELS[m]}
              </option>
            ))}
          </select>

          <select
            value={filters.period}
            onChange={(e) =>
              setFilters((prev) => ({
                ...prev,
                period: e.target.value as HistoryPeriodFilter,
              }))
            }
            aria-label="Filter periode transaksi"
            className="h-9 px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-main)]"
          >
            <option value="all">Semua Waktu</option>
            <option value="today">Hari Ini</option>
            <option value="7d">7 Hari Terakhir</option>
            <option value="30d">30 Hari Terakhir</option>
            <option value="this_month">Bulan Ini</option>
          </select>

          {storeOptions.length > 1 && (
            <select
              value={filters.storeLabel}
              onChange={(e) =>
                setFilters((prev) => ({ ...prev, storeLabel: e.target.value }))
              }
              aria-label="Filter toko"
              className="h-9 px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-main)]"
            >
              <option value="all">Semua Toko ({storeOptions.length})</option>
              {storeOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Transaction List */}
      {filteredRows.length === 0 ? (
        <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border-main)] rounded-3xl py-14 px-6 text-center space-y-2">
          <History size={34} className="mx-auto text-[var(--text-muted)] opacity-60" />
          <p className="text-sm font-bold text-[var(--text-main)]">
            {allRows.length === 0
              ? 'Belum ada riwayat transaksi'
              : 'Tidak ada transaksi sesuai filter'}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {allRows.length === 0
              ? 'Transaksi pembelian maupun penjualan yang Anda lakukan akan otomatis tercatat di sini.'
              : 'Coba ubah kata kunci pencarian atau reset filter untuk melihat transaksi lainnya.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredRows.map((row) => {
            const { order, direction, displayStatus, storeLabel, counterpartyLabel } = row;
            const meta = ORDER_STATUS_META[displayStatus];
            const safeProof = getSafeProofUrl(order.proofUrl);
            const isSellerRow = direction === 'seller';
            const locMeta = getShippingLocationMeta(order.shippingMethod);

            return (
              <div
                key={`${order.orderId}-${direction}`}
                className={cn(
                  'bg-[var(--bg-card)] border rounded-2xl p-3.5 sm:p-4 space-y-3',
                  displayStatus === 'menunggu_verifikasi'
                    ? 'border-sky-500/45 ring-1 ring-sky-500/20'
                    : 'border-[var(--border-main)]'
                )}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <StoreLogoAvatar
                      logoUrl={order.storeLogoUrl}
                      storeName={storeLabel}
                      size="sm"
                      rounded="squircle"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border',
                            isSellerRow
                              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
                              : 'bg-sky-500/10 border-sky-500/25 text-sky-600 dark:text-sky-400'
                          )}
                        >
                          {isSellerRow ? (
                            <ArrowDownLeft size={10} />
                          ) : (
                            <ArrowUpRight size={10} />
                          )}
                          {isSellerRow ? 'Penjualan' : 'Pembelian'}
                        </span>
                        <span className="font-mono text-[11px] font-black text-[var(--text-main)]">
                          {order.orderId}
                        </span>
                        <span
                          className={cn(
                            'px-1.5 py-0.5 rounded-md border text-[10px] font-bold',
                            meta.className
                          )}
                        >
                          {meta.label}
                        </span>
                        {displayStatus === 'menunggu_verifikasi' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/35 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                            <FileCheck2 size={10} /> Bukti Baru Masuk
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm font-bold text-[var(--text-main)] truncate">
                        {order.itemTitle}
                        {order.variantName ? ` (${order.variantName})` : ''}
                        <span className="font-normal text-[var(--text-muted)]">
                          {' '}
                          × {order.quantity}
                        </span>
                      </p>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {formatOrderDate(order.createdAt)}
                        </span>
                        <span>·</span>
                        <span className="truncate max-w-[180px]">
                          {isSellerRow ? `Pembeli: ${counterpartyLabel}` : storeLabel}
                        </span>
                        <span>·</span>
                        <span>
                          {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                          {order.paymentChannel ? ` (${order.paymentChannel})` : ''}
                        </span>
                        {order.paymentRef && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-[10px]">
                              Ref: {order.paymentRef}
                            </span>
                          </>
                        )}
                      </div>

                      {order.shippingAddress && (
                        <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1">
                          <MapPin size={11} className="text-emerald-500 shrink-0 mt-0.5" />
                          <span className="truncate">
                            <strong className="text-[var(--text-main)]">{locMeta.shortTag}:</strong>{' '}
                            {order.shippingAddress}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border-main)] shrink-0">
                    <div className="sm:text-right">
                      <p
                        className={cn(
                          'text-sm sm:text-base font-black tabular-nums',
                          isSellerRow
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[var(--text-main)]'
                        )}
                      >
                        {isSellerRow ? '+' : '-'}
                        {formatRupiah(row.effectiveAmountRp)}
                      </p>
                      {isSellerRow && Number(order.seller_net_amount_rp) > 0 && (
                        <p className="text-[10px] text-[var(--text-muted)] tabular-nums">
                          Bersih: {formatRupiah(Number(order.seller_net_amount_rp))}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {safeProof && (
                        <button
                          type="button"
                          onClick={() => setLightboxProofUrl(safeProof)}
                          className="h-7 px-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-600 dark:text-sky-400 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ImageIcon size={11} /> Bukti
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setLpjOrder(order)}
                        className="h-7 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Printer size={11} /> LPJ
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInvoice(order)}
                        className="h-7 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Receipt size={11} /> Invoice
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Transaction Flow Timeline */}
                <div className="pt-2 border-t border-[var(--border-main)]">
                  <MarketplaceOrderFlowTimeline
                    order={order}
                    displayStatus={displayStatus}
                    compact
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      <MarketplaceLpjReceiptModal
        isOpen={Boolean(lpjOrder)}
        onClose={() => setLpjOrder(null)}
        order={lpjOrder}
        storeLogoUrl={lpjOrder?.storeLogoUrl}
        storeName={lpjOrder?.storeName || lpjOrder?.sellerPimpinan}
        commissionOrigin={lpjOrder?.commissionOrigin}
      />

      {lightboxProofUrl && (
        <div
          className="fixed inset-0 z-[1100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxProofUrl(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-main)]">
              <p className="text-xs font-black text-[var(--text-main)]">Bukti Pembayaran</p>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxProofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                >
                  <ExternalLink size={12} /> Buka Tab Baru
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxProofUrl(null)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-app)] cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  aria-label="Tutup pratinjau bukti"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="p-3 bg-black/90 flex items-center justify-center max-h-[78vh] overflow-auto">
              <img
                src={lightboxProofUrl}
                alt="Bukti pembayaran diperbesar"
                className="max-w-full max-h-[72vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
