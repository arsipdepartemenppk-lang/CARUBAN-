import React, { useState } from 'react';
import {
  Receipt,
  CheckCircle2,
  Package,
  XCircle,
  ExternalLink,
  MessageCircle,
  Clock,
  CreditCard,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { doc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import {
  formatOrderDate,
  formatRupiah,
  isOrderExpired,
  isSafeHttpUrl,
  normalizeWhatsApp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type MarketplaceOrder,
  type MarketplaceOrderStatus,
} from '../../types/marketplacePayment';

interface MarketplaceOrdersPanelProps {
  mode: 'buyer' | 'seller';
  orders: MarketplaceOrder[];
  loading: boolean;
  onOpenInvoice: (order: MarketplaceOrder) => void;
  onOrderUpdated: (orderId: string, patch: Partial<MarketplaceOrder>) => void;
}

export const MarketplaceOrdersPanel: React.FC<MarketplaceOrdersPanelProps> = ({
  mode,
  orders,
  loading,
  onOpenInvoice,
  onOrderUpdated,
}) => {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);

  const handleUpdateStatus = async (order: MarketplaceOrder, nextStatus: MarketplaceOrderStatus) => {
    if (busyId) return;
    setBusyId(order.orderId);
    try {
      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        status: nextStatus,
        updatedAt: nowIso,
        ...(nextStatus === 'lunas' ? { paidAt: nowIso } : {}),
      };
      await updateDoc(doc(db, 'marketplace_orders', order.orderId), patch);
      onOrderUpdated(order.orderId, patch);
      showToast(`Status pesanan diperbarui ke "${ORDER_STATUS_META[nextStatus].label}".`, 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${order.orderId}`,
          auth
        );
      } catch {
        showToast('Gagal memperbarui status pesanan.', 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (order: MarketplaceOrder) => {
    if (busyId) return;
    setBusyId(order.orderId);
    try {
      // Expire/cancel on server payment ledger first (blocks canceling already-paid Xendit invoices)
      const gwRes = await authFetch(
        `/api/marketplace/payment/cancel/${encodeURIComponent(order.orderId)}`,
        { method: 'POST' }
      );
      const gwData = await gwRes.json().catch(() => ({}));
      if (gwRes.status === 409 && gwData.status === 'lunas') {
        onOrderUpdated(order.orderId, { status: 'lunas', paidAt: new Date().toISOString() });
        showToast('Invoice sudah dibayar LUNAS dan tidak dapat dibatalkan.', 'info');
        return;
      }
      if (!gwRes.ok && gwRes.status !== 404) {
        showToast(gwData.error || 'Pembatalan ditolak oleh server pembayaran.', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        status: 'dibatalkan',
        updatedAt: nowIso,
      };
      await updateDoc(doc(db, 'marketplace_orders', order.orderId), patch);
      onOrderUpdated(order.orderId, patch);
      showToast('Pesanan berhasil dibatalkan.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${order.orderId}`,
          auth
        );
      } catch {
        showToast('Gagal membatalkan pesanan.', 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckGatewayStatus = async (order: MarketplaceOrder) => {
    if (checkingId) return;
    setCheckingId(order.orderId);
    try {
      const res = await authFetch(
        `/api/marketplace/payment/status/${encodeURIComponent(order.orderId)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Status pembayaran belum dapat diperiksa.', 'info');
        return;
      }
      const nextStatus = data.status as MarketplaceOrderStatus;
      if (nextStatus && nextStatus !== order.status) {
        onOrderUpdated(order.orderId, {
          status: nextStatus,
          ...(data.paidAt ? { paidAt: data.paidAt } : {}),
        });
        if (nextStatus === 'lunas') {
          showToast(
            `Pembayaran terverifikasi LUNAS oleh ${order.paymentProvider === 'xendit' ? 'Xendit' : 'gateway'}!`,
            'success'
          );
        } else {
          showToast(`Status pembayaran diperbarui: ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`, 'info');
        }
      } else {
        showToast(
          `Status terverifikasi: ${ORDER_STATUS_META[order.status]?.label || order.status}`,
          'info'
        );
      }
    } catch {
      showToast('Gagal menghubungi server pembayaran.', 'error');
    } finally {
      setCheckingId(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat daftar transaksi...
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border-main)] rounded-3xl py-14 px-6 text-center space-y-2">
        <Receipt size={34} className="mx-auto text-[var(--text-muted)] opacity-60" />
        <p className="text-sm font-bold text-[var(--text-main)]">
          {mode === 'buyer' ? 'Belum ada pesanan Anda' : 'Belum ada pesanan masuk'}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {mode === 'buyer'
            ? 'Pesanan yang Anda buat melalui Marketplace Pimpinan akan tercatat di sini.'
            : 'Pesanan dari pembeli pada produk Anda akan tampil untuk diverifikasi dan diproses.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const expired = isOrderExpired(order);
        const displayStatus: MarketplaceOrderStatus =
          expired && order.status === 'menunggu_pembayaran' ? 'kedaluwarsa' : order.status;
        const meta = ORDER_STATUS_META[displayStatus];
        const isAutomated =
          order.paymentProvider === 'xendit' || order.paymentProvider === 'midtrans';
        const isTerminal =
          displayStatus === 'selesai' ||
          displayStatus === 'kedaluwarsa' ||
          displayStatus === 'dibatalkan';
        const isBusy = busyId === order.orderId;
        const isChecking = checkingId === order.orderId;
        const contactWa = normalizeWhatsApp(
          mode === 'buyer' ? order.sellerWhatsapp : order.buyerPhone
        );
        const waText = encodeURIComponent(
          `Assalamu'alaikum, terkait pesanan Marketplace Pimpinan *${order.orderId}* (${order.itemTitle} x${order.quantity}).`
        );

        return (
          <div
            key={order.orderId}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-main)]">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-black text-[var(--text-main)]">
                    {order.orderId}
                  </span>
                  <span className={cn('px-2 py-0.5 rounded-md border text-[10px] font-bold', meta.className)}>
                    {meta.label}
                  </span>
                  {isAutomated && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                      <ShieldCheck size={10} />
                      {order.paymentProvider === 'xendit' ? 'Terverifikasi Xendit' : 'Terverifikasi Midtrans'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
                  <Clock size={11} />
                  <span>{formatOrderDate(order.createdAt)}</span>
                  <span>·</span>
                  <CreditCard size={11} />
                  <span>{PAYMENT_METHOD_LABELS[order.paymentMethod]}</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-[var(--text-muted)]">Total Tagihan</p>
                <p className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatRupiah(order.totalAmount)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-3 text-xs">
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-sm text-[var(--text-main)] truncate">
                  {order.itemTitle}
                </p>
                <p className="text-[var(--text-muted)]">
                  {order.quantity} × {formatRupiah(order.unitPrice)}
                  {order.uniqueCode > 0 && ` (+ kode unik ${order.uniqueCode})`}
                </p>
                <p className="text-[var(--text-muted)]">
                  Pengiriman: <strong className="text-[var(--text-main)]">{order.shippingMethod}</strong>
                  {order.shippingAddress ? ` — ${order.shippingAddress}` : ''}
                </p>
                {order.notes && (
                  <p className="text-[var(--text-muted)]">Catatan: {order.notes}</p>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                {mode === 'buyer' ? (
                  <>
                    <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Penjual</p>
                    <p className="font-bold truncate">{order.sellerPimpinan}</p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">{order.sellerName}</p>
                  </>
                ) : (
                  <>
                    <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Pembeli</p>
                    <p className="font-bold truncate">{order.buyerName}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{order.buyerPhone}</p>
                  </>
                )}
                {(order.paymentRef || order.proofNote || isSafeHttpUrl(order.proofUrl)) && (
                  <div className="pt-1.5 mt-1.5 border-t border-[var(--border-main)] text-[11px] space-y-0.5">
                    {order.paymentRef && <p>Ref: <strong>{order.paymentRef}</strong></p>}
                    {order.proofNote && <p className="text-[var(--text-muted)]">{order.proofNote}</p>}
                    {isSafeHttpUrl(order.proofUrl) && (
                      <a
                        href={order.proofUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold"
                      >
                        <ExternalLink size={11} /> Lihat Bukti Bayar
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)] text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenInvoice(order)}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                >
                  <Receipt size={13} />
                  <span>
                    {displayStatus === 'menunggu_pembayaran' && mode === 'buyer'
                      ? 'Bayar / Invoice'
                      : 'Detail Invoice'}
                  </span>
                </button>
                {contactWa && (
                  <a
                    href={`https://wa.me/${contactWa}?text=${waText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle size={13} />
                    <span>{mode === 'buyer' ? 'Chat Penjual' : 'Chat Pembeli'}</span>
                  </a>
                )}
              </div>

              {!isTerminal && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {isAutomated && displayStatus === 'menunggu_pembayaran' && (
                    <button
                      type="button"
                      disabled={isChecking}
                      onClick={() => handleCheckGatewayStatus(order)}
                      className="h-8 px-3 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw size={12} className={cn(isChecking && 'animate-spin')} />
                      <span>Cek Status {order.paymentProvider === 'xendit' ? 'Xendit' : 'Gateway'}</span>
                    </button>
                  )}

                  {mode === 'buyer' && displayStatus === 'menunggu_pembayaran' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleCancelOrder(order)}
                      className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <XCircle size={13} /> Batalkan
                    </button>
                  )}

                  {/* Strict manual verification: seller can only confirm LUNAS after buyer submits proof (manual) or cash received (COD) */}
                  {mode === 'seller' &&
                    !isAutomated &&
                    ((order.paymentMethod !== 'cod' && displayStatus === 'menunggu_verifikasi') ||
                      (order.paymentMethod === 'cod' &&
                        (displayStatus === 'menunggu_pembayaran' || displayStatus === 'diproses'))) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(order, 'lunas')}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 size={13} />
                        <span>{order.paymentMethod === 'cod' ? 'Lunas (Tunai)' : 'Konfirmasi Lunas'}</span>
                      </button>
                    )}

                  {mode === 'seller' &&
                    !isAutomated &&
                    order.paymentMethod !== 'cod' &&
                    displayStatus === 'menunggu_pembayaran' && (
                      <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                        Menunggu bukti bayar pembeli
                      </span>
                    )}

                  {mode === 'seller' &&
                    ((displayStatus === 'lunas') ||
                      (order.paymentMethod === 'cod' && displayStatus === 'menunggu_pembayaran')) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(order, 'diproses')}
                        className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Package size={13} /> Proses Pesanan
                      </button>
                    )}

                  {mode === 'seller' && displayStatus === 'diproses' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleUpdateStatus(order, 'selesai')}
                      className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCircle2 size={13} /> Selesai
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};
