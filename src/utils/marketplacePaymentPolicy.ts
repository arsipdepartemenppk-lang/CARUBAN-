import {
  formatRupiah,
  isPickupShippingMethod,
  type MarketplaceCartEntry,
  type MarketplaceOrder,
  type OrderSystemType,
  type PaymentMethodId,
  type ShippingMethod,
} from '../types/marketplacePayment';
import { isSafeProofUrl } from './marketplaceProof';

export const DEFAULT_PO_PAYMENT_TERMS =
  'Pesanan Pre-Order (PO) wajib dibayar di muka via QRIS, Transfer Bank, E-Wallet, atau Pembayaran Otomatis sebelum diproses penjual.';

export function isPayLaterPaymentMethod(
  method?: PaymentMethodId | string | null
): boolean {
  return method === 'cod' || method === 'cash_on_pickup';
}

export function hasValidPaymentProof(
  order?: { proofUrl?: string | null } | null
): boolean {
  const url = String(order?.proofUrl || '').trim();
  return url.length >= 8 && isSafeProofUrl(url);
}

export function resolvePoPaymentTermsText(customTerms?: string | null): string {
  const clean = String(customTerms || '').trim().slice(0, 500);
  return clean || DEFAULT_PO_PAYMENT_TERMS;
}

export function isPreOrderContext(input: {
  orderSystem?: OrderSystemType | string | null;
  cart?: Array<Pick<MarketplaceCartEntry, 'item'>>;
  existingOrder?: Pick<MarketplaceOrder, 'isPreOrder'> | null;
}): boolean {
  if (input.existingOrder?.isPreOrder === true) return true;
  if (input.orderSystem === 'PO') return true;
  if (Array.isArray(input.cart)) {
    return input.cart.some(
      (entry) =>
        entry?.item?.status === 'Pre-Order' || entry?.item?.orderSystem === 'PO'
    );
  }
  return false;
}

export interface PaymentMethodEligibilityInput {
  method: PaymentMethodId;
  isPreOrder: boolean;
  storeSupportsCod?: boolean;
  storeCodMaxAmount?: number;
  subtotalRp?: number;
  shippingMethod?: ShippingMethod;
  globalCodEnabled?: boolean;
  poPaymentTerms?: string;
}

export function evaluatePaymentMethodEligibility(
  input: PaymentMethodEligibilityInput
): { allowed: boolean; badge?: string; reason?: string } {
  const {
    method,
    isPreOrder,
    storeSupportsCod,
    storeCodMaxAmount = 0,
    subtotalRp = 0,
    shippingMethod,
    globalCodEnabled = true,
    poPaymentTerms,
  } = input;

  if (isPayLaterPaymentMethod(method) && isPreOrder) {
    return {
      allowed: false,
      badge: 'Khusus Ready Stock',
      reason: `Pesanan Pre-Order (PO) wajib bayar di muka. ${resolvePoPaymentTermsText(poPaymentTerms)}`,
    };
  }

  if (method === 'cod') {
    if (storeSupportsCod === false || globalCodEnabled === false) {
      return {
        allowed: false,
        badge: 'Nonaktif',
        reason: 'Toko ini belum mengaktifkan layanan COD.',
      };
    }
    const maxCod = Number(storeCodMaxAmount || 0);
    if (maxCod > 0 && subtotalRp > maxCod) {
      return {
        allowed: false,
        badge: 'Melebihi Batas',
        reason: `Nominal melebihi batas maksimal COD toko (${formatRupiah(maxCod)}).`,
      };
    }
    return { allowed: true, badge: 'COD' };
  }

  if (method === 'cash_on_pickup') {
    if (shippingMethod && !isPickupShippingMethod(shippingMethod)) {
      return {
        allowed: false,
        badge: 'Khusus Ambil',
        reason: 'Bayar Tunai saat Ambil hanya berlaku untuk pengambilan di Sekretariat/Toko.',
      };
    }
    return { allowed: true, badge: 'Otomatis Aktif' };
  }

  return { allowed: true };
}

export function canSellerVerifyManualPayment(
  order?: Pick<
    MarketplaceOrder,
    'status' | 'paymentProvider' | 'paymentMethod' | 'proofUrl'
  > | null
): { allowed: boolean; reason?: string } {
  if (!order) {
    return { allowed: false, reason: 'Data pesanan tidak ditemukan.' };
  }
  if (order.paymentProvider === 'xendit' || order.paymentProvider === 'midtrans') {
    return {
      allowed: false,
      reason: 'Pembayaran gateway otomatis diverifikasi oleh sistem.',
    };
  }
  if (isPayLaterPaymentMethod(order.paymentMethod)) {
    return {
      allowed: false,
      reason: 'Pesanan COD / Bayar Tunai dilunaskan bersamaan saat menekan Pesanan Selesai.',
    };
  }
  if (order.status !== 'menunggu_verifikasi') {
    return {
      allowed: false,
      reason: 'Pembeli belum mengunggah foto bukti pembayaran.',
    };
  }
  if (!hasValidPaymentProof(order)) {
    return {
      allowed: false,
      reason: 'Foto bukti transfer/QRIS/e-wallet pembeli wajib diunggah sebelum verifikasi Lunas.',
    };
  }
  return { allowed: true };
}
