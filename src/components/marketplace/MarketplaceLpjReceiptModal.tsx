import React, { useMemo } from 'react';
import {
  X,
  Printer,
  CheckCircle2,
  MapPin,
  Clock,
  Receipt,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import {
  formatIndonesianPhoneDisplay,
  normalizeStoreNameSpelling,
} from '../../data/marketplaceStores';
import {
  formatOrderDate,
  formatRupiah,
  isOrderExpired,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  type MarketplaceOrder,
} from '../../types/marketplacePayment';
import { StoreLogoAvatar } from './StoreLogoAvatar';

interface MarketplaceLpjReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: MarketplaceOrder | null;
  storeLogoUrl?: string | null;
  storeName?: string | null;
  commissionOrigin?: string | null;
}

interface ParsedOrderNotes {
  cartLines: string[];
  originalSubtotalText: string | null;
  promoDetailText: string | null;
  buyerNoteText: string | null;
}

function parseOrderNotes(rawNotes?: string): ParsedOrderNotes {
  const result: ParsedOrderNotes = {
    cartLines: [],
    originalSubtotalText: null,
    promoDetailText: null,
    buyerNoteText: null,
  };
  if (!rawNotes || !rawNotes.trim()) return result;

  const segments = rawNotes
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  const extraBuyerNotes: string[] = [];

  for (const seg of segments) {
    if (seg.startsWith('Keranjang:')) {
      const body = seg.slice('Keranjang:'.length).trim();
      if (body) {
        result.cartLines = body
          .split(/,\s*(?=\d+x\s)/)
          .map((item) => item.trim())
          .filter(Boolean);
      }
    } else if (seg.startsWith('Subtotal awal:')) {
      const parts = seg.split('·').map((p) => p.trim());
      for (const p of parts) {
        if (p.startsWith('Subtotal awal:')) {
          result.originalSubtotalText = p.slice('Subtotal awal:'.length).trim();
        } else if (p.startsWith('Promo ')) {
          result.promoDetailText = p;
        }
      }
    } else if (seg.startsWith('Promo:')) {
      result.promoDetailText = seg;
    } else if (seg.startsWith('Varian:')) {
      extraBuyerNotes.push(seg);
    } else {
      extraBuyerNotes.push(seg);
    }
  }

  if (extraBuyerNotes.length > 0) {
    result.buyerNoteText = extraBuyerNotes.join(' · ');
  }

  return result;
}

export const MarketplaceLpjReceiptModal: React.FC<MarketplaceLpjReceiptModalProps> = ({
  isOpen,
  onClose,
  order,
  storeLogoUrl,
  storeName,
  commissionOrigin,
}) => {
  const parsedNotes = useMemo(() => parseOrderNotes(order?.notes), [order?.notes]);

  if (!isOpen || !order) return null;

  const expired = isOrderExpired(order);
  const displayStatus =
    expired && order.status === 'menunggu_pembayaran' ? 'kedaluwarsa' : order.status;
  const statusMeta = ORDER_STATUS_META[displayStatus];

  const resolvedStoreName = normalizeStoreNameSpelling(
    storeName || order.storeName || order.sellerPimpinan || 'Unit Usaha Pimpinan'
  );
  const resolvedLogoUrl = storeLogoUrl || order.storeLogoUrl || '';
  const resolvedOrigin = commissionOrigin || order.commissionOrigin || '';
  const gatewayFee = Number(order.gateway_fee_rp || 0);
  const isPaid =
    displayStatus === 'lunas' ||
    displayStatus === 'diproses' ||
    displayStatus === 'selesai';

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-[1150] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 print:static print:inset-auto print:bg-white print:p-0 print:backdrop-blur-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[94dvh] flex flex-col overflow-hidden print:max-h-none print:max-w-none print:w-full print:rounded-none print:border-none print:shadow-none print:bg-white"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Controls (hidden on print) */}
        <div className="px-5 py-3.5 border-b border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-between gap-2 shrink-0 print:hidden">
          <div className="flex items-center gap-2 min-w-0">
            <Receipt size={18} className="text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-black text-[var(--text-main)] truncate">
                Nota Digital Siap LPJ
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                {order.orderId}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              className="h-8 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={13} />
              <span>Cetak / Simpan PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Nota LPJ"
              className="w-8 h-8 rounded-xl border border-[var(--border-main)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Printable Receipt Sheet */}
        <div className="p-4 sm:p-6 overflow-y-auto bg-zinc-100 dark:bg-zinc-950/60 print:p-0 print:bg-white print:overflow-visible">
          <article className="bg-white text-zinc-900 rounded-2xl border border-zinc-200 shadow-sm p-5 sm:p-7 space-y-5 print:rounded-none print:border-none print:shadow-none print:p-4">
            {/* Letterhead (Kop Nota) with Store Logo */}
            <header className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b-2 border-emerald-700">
              <div className="flex items-start gap-3.5 min-w-0">
                <StoreLogoAvatar
                  logoUrl={resolvedLogoUrl}
                  storeName={resolvedStoreName}
                  size="lg"
                  rounded="squircle"
                  className="border-zinc-300 bg-white"
                />
                <div className="min-w-0 space-y-1">
                  <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700">
                    Nota Digital Siap LPJ · Marketplace Caruban Core
                  </p>
                  <h1 className="text-lg sm:text-xl font-black text-zinc-900 leading-tight">
                    {resolvedStoreName}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-600">
                    {resolvedOrigin && (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                        <ShieldCheck size={12} className="shrink-0" />
                        {resolvedOrigin}
                      </span>
                    )}
                    {order.sellerWhatsapp && (
                      <span>WA: {formatIndonesianPhoneDisplay(order.sellerWhatsapp)}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="text-left sm:text-right space-y-1 shrink-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  Nomor Nota / Order ID
                </p>
                <p className="font-mono text-sm font-black text-zinc-900">
                  {order.orderId}
                </p>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold',
                    isPaid
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : statusMeta.className
                  )}
                >
                  {isPaid && <CheckCircle2 size={11} />}
                  {statusMeta.label}
                </span>
              </div>
            </header>

            {/* Transaction & Party Details */}
            <section className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  Identitas Pembeli
                </p>
                <p className="font-bold text-sm text-zinc-900">{order.buyerName}</p>
                <p className="text-zinc-600">
                  WA: {formatIndonesianPhoneDisplay(order.buyerPhone)}
                </p>
                {order.buyerEmail && (
                  <p className="text-zinc-600 break-all">{order.buyerEmail}</p>
                )}
              </div>

              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  Waktu &amp; Pengiriman
                </p>
                <p className="text-zinc-700 flex items-center gap-1.5">
                  <Clock size={12} className="text-emerald-700 shrink-0" />
                  <span>Dibuat: {formatOrderDate(order.createdAt)}</span>
                </p>
                {order.paidAt && (
                  <p className="text-emerald-800 font-semibold flex items-center gap-1.5">
                    <CheckCircle2 size={12} className="shrink-0" />
                    <span>Lunas: {formatOrderDate(order.paidAt)}</span>
                  </p>
                )}
                <p className="text-zinc-700 flex items-start gap-1.5">
                  <MapPin size={12} className="text-emerald-700 shrink-0 mt-0.5" />
                  <span>
                    <strong>{order.shippingMethod}</strong>
                    {order.deliveryScheduleType === 'po_schedule'
                      ? ` · Jadwal PO${order.deliveryDate ? ` (${order.deliveryDate})` : ''}${order.deliveryTimeSlot ? ` ${order.deliveryTimeSlot}` : ''}`
                      : order.deliveryScheduleType === 'now'
                        ? ' · Kirim Sekarang / Sesuai Jam Buka'
                        : order.poBatchSlot
                          ? ` · ${order.poBatchSlot}`
                          : ''}
                    {order.shippingAddress ? ` — ${order.shippingAddress}` : ''}
                  </span>
                </p>
                {order.locationLandmark && (
                  <p className="text-[11px] text-zinc-600 pl-4">
                    Patokan / Maps: <span className="text-zinc-800">{order.locationLandmark}</span>
                  </p>
                )}
                {order.courierNote && (
                  <p className="text-[11px] text-zinc-600 pl-4">
                    Catatan Kurir: <span className="text-zinc-800">{order.courierNote}</span>
                  </p>
                )}
                <p className="text-[11px] text-zinc-700 pt-1 border-t border-zinc-200">
                  Metode Bayar:{' '}
                  <strong className="text-emerald-800">
                    {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                  </strong>
                </p>
              </div>
            </section>

            {/* Itemized Table */}
            <section className="space-y-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-zinc-600">
                Rincian Barang / Menu
              </p>
              <div className="overflow-x-auto border border-zinc-200 rounded-xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-zinc-100 text-zinc-600 text-[10px] uppercase tracking-wider">
                      <th className="text-left py-2.5 px-3 font-bold">Item / Uraian</th>
                      <th className="text-center py-2.5 px-2 font-bold w-16">Qty</th>
                      <th className="text-right py-2.5 px-3 font-bold w-28">Harga</th>
                      <th className="text-right py-2.5 px-3 font-bold w-28">Jumlah</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200">
                    {parsedNotes.cartLines.length > 0 ? (
                      parsedNotes.cartLines.map((line, idx) => (
                        <tr key={`${idx}-${line}`}>
                          <td className="py-2.5 px-3 font-medium text-zinc-900" colSpan={4}>
                            {idx + 1}. {line}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="py-2.5 px-3 font-medium text-zinc-900">
                          {order.itemTitle}
                          {order.variantName ? ` (${order.variantName})` : ''}
                        </td>
                        <td className="py-2.5 px-2 text-center tabular-nums text-zinc-700">
                          {order.quantity}×
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-zinc-700">
                          {formatRupiah(order.unitPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold tabular-nums text-zinc-900">
                          {formatRupiah(order.unitPrice * order.quantity)}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {(order.promoCode || parsedNotes.promoDetailText) && (
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                  <Tag size={12} className="shrink-0" />
                  <span>
                    {parsedNotes.promoDetailText || `Kode promo diterapkan: ${order.promoCode}`}
                  </span>
                </div>
              )}

              {parsedNotes.buyerNoteText && (
                <p className="text-[11px] text-zinc-600">
                  <strong className="text-zinc-800">Catatan Pembeli:</strong>{' '}
                  {parsedNotes.buyerNoteText}
                </p>
              )}
              {order.sellerNote && (
                <p className="text-[11px] text-zinc-600">
                  <strong className="text-zinc-800">Catatan Penjual:</strong>{' '}
                  {order.sellerNote}
                </p>
              )}
            </section>

            {/* Totals Breakdown */}
            <section className="grid grid-cols-1 sm:grid-cols-[1fr_1.1fr] gap-4 pt-2 border-t border-zinc-200 text-xs">
              <div className="space-y-1 text-zinc-600">
                <p className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  Informasi Pembayaran
                </p>
                <p>
                  Metode:{' '}
                  <strong className="text-zinc-900">
                    {PAYMENT_METHOD_LABELS[order.paymentMethod]}
                  </strong>
                </p>
                {order.paymentChannel && (
                  <p>
                    Kanal: <strong className="text-zinc-900">{order.paymentChannel}</strong>
                  </p>
                )}
                {(order.paymentRef || order.payment_ref_id) && (
                  <p className="font-mono text-[11px] break-all">
                    Ref: <strong className="text-zinc-900">{order.paymentRef || order.payment_ref_id}</strong>
                  </p>
                )}
                <p className="text-[10px] text-zinc-500 pt-1">
                  Penjual: {order.sellerName}
                </p>
              </div>

              <div className="space-y-1.5">
                {parsedNotes.originalSubtotalText && (
                  <div className="flex justify-between gap-2 text-zinc-600">
                    <span>Subtotal Awal</span>
                    <span className="tabular-nums font-medium">
                      {parsedNotes.originalSubtotalText}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 text-zinc-700">
                  <span>
                    Subtotal {parsedNotes.originalSubtotalText ? 'Setelah Promo' : 'Produk'}
                  </span>
                  <span className="tabular-nums font-semibold">
                    {formatRupiah(order.subtotal)}
                  </span>
                </div>
                {Number(order.discountAmountRp || 0) > 0 && (
                  <div className="flex justify-between gap-2 text-emerald-700">
                    <span>Diskon Promo {order.promoCode ? `(${order.promoCode})` : ''}</span>
                    <span className="tabular-nums font-semibold">
                      -{formatRupiah(Number(order.discountAmountRp))}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 text-zinc-700">
                  <span>Ongkos Kirim</span>
                  <span className="tabular-nums">
                    {order.shippingFee > 0 ? formatRupiah(order.shippingFee) : 'Rp 0'}
                  </span>
                </div>
                {gatewayFee > 0 && (
                  <div className="flex justify-between gap-2 text-zinc-700">
                    <span>Biaya Layanan Gateway</span>
                    <span className="tabular-nums">{formatRupiah(gatewayFee)}</span>
                  </div>
                )}
                {order.uniqueCode > 0 && (
                  <div className="flex justify-between gap-2 text-zinc-700">
                    <span>Kode Unik Verifikasi</span>
                    <span className="tabular-nums">+{formatRupiah(order.uniqueCode)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center gap-2 pt-2 border-t-2 border-zinc-900">
                  <span className="font-black uppercase tracking-wide text-zinc-900">
                    Total Bayar
                  </span>
                  <span className="text-lg font-black text-emerald-700 tabular-nums">
                    {formatRupiah(order.totalAmount)}
                  </span>
                </div>
              </div>
            </section>

            {/* LPJ Verification Signature Block */}
            <footer className="pt-6 border-t border-dashed border-zinc-300 space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center text-[10px] sm:text-[11px] text-zinc-700">
                <div className="space-y-10">
                  <p className="font-bold">Pembeli / Penerima</p>
                  <p className="border-t border-zinc-400 pt-1 font-semibold truncate px-1">
                    {order.buyerName}
                  </p>
                </div>
                <div className="space-y-10">
                  <p className="font-bold">Unit Usaha / Penjual</p>
                  <p className="border-t border-zinc-400 pt-1 font-semibold truncate px-1">
                    {resolvedStoreName}
                  </p>
                </div>
                <div className="space-y-10">
                  <p className="font-bold">Mengetahui Bendahara</p>
                  <p className="border-t border-zinc-400 pt-1 text-zinc-500">
                    ( __________________ )
                  </p>
                </div>
              </div>
              <p className="text-[10px] text-center text-zinc-500">
                Bukti transaksi digital sah ini dihasilkan otomatis oleh Marketplace Caruban Core pada{' '}
                {formatOrderDate(new Date().toISOString())} untuk keperluan arsip &amp; LPJ kegiatan.
              </p>
            </footer>
          </article>
        </div>

        {/* Bottom controls (hidden on print) */}
        <div className="px-5 py-3 border-t border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-end gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer size={14} />
            <span>Cetak Nota LPJ</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
