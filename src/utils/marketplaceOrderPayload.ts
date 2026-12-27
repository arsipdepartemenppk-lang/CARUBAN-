import {
  isStrictHttpsUrl,
  normalizeWhatsApp,
  type DeliveryScheduleType,
  type MarketplaceOrder,
  type MarketplaceTingkat,
  type OrderLedgerStatus,
  type PaymentMethodId,
  type PaymentProvider,
  type ShippingMethod,
} from '../types/marketplacePayment';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;

const ALLOWED_SHIPPING_METHODS: readonly ShippingMethod[] = [
  'Ambil di Sekretariat',
  'Ambil di Toko / Rumah Penjual',
  'Kurir Lokal (Pesan-Antar)',
  'Kurir Lokal',
  'Kurir Instan / Ojek Online',
  'Ekspedisi',
  'Titip Drop Roadshow',
  'Layanan Digital',
];

const ALLOWED_PAYMENT_METHODS: readonly PaymentMethodId[] = [
  'midtrans',
  'xendit',
  'qris',
  'bank_transfer',
  'ewallet',
  'cod',
  'cash_on_pickup',
];

const ALLOWED_TIERS: readonly MarketplaceTingkat[] = ['PC', 'PAC', 'PK', 'PR'];
const ALLOWED_LEDGER_STATUSES: readonly OrderLedgerStatus[] = [
  'NONE',
  'HELD',
  'POSTED',
  'REVERSED',
];

export interface BuildMarketplaceOrderPayloadInput {
  orderId: string;
  itemId: string;
  itemTitle: string;
  itemImageUrl?: string;
  variantName?: string;
  sellerUid: string;
  sellerName: string;
  sellerPimpinan: string;
  sellerWhatsapp: string;
  storeId?: string;
  storeName?: string;
  storeLogoUrl?: string;
  commissionOrigin?: string;
  poBatchSlot?: string;
  promoCode?: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail?: string;
  buyerPhone: string;
  shippingMethod: ShippingMethod;
  shippingAddress?: string;
  locationLandmark?: string;
  courierNote?: string;
  deliveryScheduleType?: DeliveryScheduleType;
  deliveryDate?: string;
  deliveryTimeSlot?: string;
  notes?: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  shippingFee: number;
  uniqueCode: number;
  gatewayFeeRp?: number;
  paymentMethod: PaymentMethodId;
  paymentProvider: PaymentProvider;
  paymentUrl?: string;
  expiresAt: string;
  unitTier?: string;
  commissionPercentSnapshot?: number;
  commissionAmountRp?: number;
  sellerNetAmountRp?: number;
  paymentChannel?: string;
  paymentRefId?: string;
  ledgerStatus?: string;
  nowIso?: string;
}

export function buildValidatedMarketplaceOrderPayload(
  input: BuildMarketplaceOrderPayloadInput
): Omit<MarketplaceOrder, 'id'> {
  const nowIso = (input.nowIso || new Date().toISOString()).slice(0, 64);
  const expiresAt = String(
    input.expiresAt || new Date(Date.now() + 86400000).toISOString()
  )
    .trim()
    .slice(0, 64);

  const safeOrderId = String(input.orderId || '').trim().slice(0, 80);
  const safeItemId = (String(input.itemId || '').trim() || 'item-marketplace').slice(0, 160);
  const safeItemTitle = (String(input.itemTitle || '').trim() || 'Pesanan Marketplace').slice(0, 160);
  const safeSellerUid = (String(input.sellerUid || '').trim() || 'official-marketplace').slice(0, 160);
  const safeSellerName = (String(input.sellerName || '').trim() || 'Penjual Marketplace').slice(0, 140);
  const safeSellerPimpinan = (
    String(input.sellerPimpinan || '').trim() || 'Pimpinan IPNU IPPNU'
  ).slice(0, 180);

  const cleanSellerWa = normalizeWhatsApp(input.sellerWhatsapp || '');
  const safeSellerWhatsapp = (
    cleanSellerWa.length >= 6 ? cleanSellerWa : '62800000000'
  ).slice(0, 30);

  const cleanBuyerPhone = normalizeWhatsApp(input.buyerPhone || '');
  const safeBuyerUid = String(input.buyerUid || '').trim().slice(0, 160);
  const safeBuyerName = String(input.buyerName || '').trim().slice(0, 140);
  const safeBuyerEmail = String(input.buyerEmail || '').trim().slice(0, 160);

  const safeShippingMethod: ShippingMethod = ALLOWED_SHIPPING_METHODS.includes(
    input.shippingMethod
  )
    ? input.shippingMethod
    : 'Ambil di Sekretariat';

  const safeUnitPrice = Math.max(
    0,
    Math.min(1_000_000_000, Math.trunc(Number(input.unitPrice) || 0))
  );
  const safeQuantity = Math.max(
    1,
    Math.min(1000, Math.trunc(Number(input.quantity) || 1))
  );
  const safeSubtotal = safeUnitPrice * safeQuantity;
  const safeShippingFee = Math.max(
    0,
    Math.min(50_000_000, Math.trunc(Number(input.shippingFee) || 0))
  );
  const safeUniqueCode = Math.max(
    0,
    Math.min(999, Math.trunc(Number(input.uniqueCode) || 0))
  );
  const safeGatewayFee = Math.max(
    0,
    Math.min(50_000_000, Math.trunc(Number(input.gatewayFeeRp) || 0))
  );
  const safeTotalAmount =
    safeSubtotal + safeShippingFee + safeUniqueCode + safeGatewayFee;

  const safeCommissionPct = Math.max(
    0,
    Math.min(25, Number(input.commissionPercentSnapshot ?? 0) || 0)
  );
  const safeCommissionRp = Math.max(
    0,
    Math.min(safeSubtotal, Math.trunc(Number(input.commissionAmountRp) || 0))
  );
  const safeSellerNetRp = Math.max(
    0,
    Math.min(
      safeSubtotal,
      Math.trunc(
        input.sellerNetAmountRp !== undefined
          ? Number(input.sellerNetAmountRp) || 0
          : Math.max(0, safeSubtotal - safeCommissionRp)
      )
    )
  );

  const rawTier = String(input.unitTier || 'PAC').trim().toUpperCase();
  const safeUnitTier: MarketplaceTingkat = (ALLOWED_TIERS as readonly string[]).includes(rawTier)
    ? (rawTier as MarketplaceTingkat)
    : 'PAC';

  const rawLedger = String(input.ledgerStatus || 'NONE').trim().toUpperCase();
  const safeLedgerStatus: OrderLedgerStatus = (
    ALLOWED_LEDGER_STATUSES as readonly string[]
  ).includes(rawLedger)
    ? (rawLedger as OrderLedgerStatus)
    : 'NONE';

  const safePaymentMethod: PaymentMethodId = ALLOWED_PAYMENT_METHODS.includes(
    input.paymentMethod
  )
    ? input.paymentMethod
    : 'qris';

  const safePaymentProvider: PaymentProvider =
    input.paymentProvider === 'xendit' || input.paymentProvider === 'midtrans'
      ? input.paymentProvider
      : 'manual';

  const rawPaymentUrl = String(input.paymentUrl || '').trim().slice(0, 1000);
  const safePaymentUrl =
    rawPaymentUrl && isStrictHttpsUrl(rawPaymentUrl) ? rawPaymentUrl : '';

  const safeItemImageUrl = String(input.itemImageUrl || '').trim().slice(0, 1000);
  const safeVariantName = String(input.variantName || '').trim().slice(0, 80);
  const safeStoreId = String(input.storeId || '').trim().slice(0, 80);
  const safeStoreName = String(input.storeName || '').trim().slice(0, 140);
  const safeStoreLogoUrl =
    input.storeLogoUrl && input.storeLogoUrl.trim().length <= 120000
      ? input.storeLogoUrl.trim()
      : '';
  const safeCommissionOrigin = String(input.commissionOrigin || '').trim().slice(0, 180);
  const safePoBatchSlot = String(input.poBatchSlot || '').trim().slice(0, 120);
  const safePromoCode = String(input.promoCode || '').trim().slice(0, 40);
  const safeShippingAddress = String(input.shippingAddress || '').trim().slice(0, 500);
  const safeLocationLandmark = String(input.locationLandmark || '').trim().slice(0, 400);
  const safeCourierNote = String(input.courierNote || '').trim().slice(0, 400);
  const safeDeliveryDate = String(input.deliveryDate || '').trim().slice(0, 40);
  const safeDeliveryTimeSlot = String(input.deliveryTimeSlot || '').trim().slice(0, 80);
  const safeNotes = String(input.notes || '').trim().slice(0, 600);
  const safePaymentChannel = String(input.paymentChannel || safePaymentMethod)
    .trim()
    .slice(0, 80);
  const safePaymentRefId = String(input.paymentRefId || '').trim().slice(0, 160);

  const payload: Omit<MarketplaceOrder, 'id'> = {
    orderId: safeOrderId,
    itemId: safeItemId,
    itemTitle: safeItemTitle,
    itemImageUrl: safeItemImageUrl,
    ...(safeVariantName ? { variantName: safeVariantName } : {}),
    sellerUid: safeSellerUid,
    sellerName: safeSellerName,
    sellerPimpinan: safeSellerPimpinan,
    sellerWhatsapp: safeSellerWhatsapp,
    ...(safeStoreId ? { storeId: safeStoreId } : {}),
    ...(safeStoreName ? { storeName: safeStoreName } : {}),
    ...(safeStoreLogoUrl ? { storeLogoUrl: safeStoreLogoUrl } : {}),
    ...(safeCommissionOrigin ? { commissionOrigin: safeCommissionOrigin } : {}),
    ...(safePoBatchSlot ? { poBatchSlot: safePoBatchSlot } : {}),
    ...(safePromoCode ? { promoCode: safePromoCode } : {}),
    buyerUid: safeBuyerUid,
    buyerName: safeBuyerName,
    buyerEmail: safeBuyerEmail,
    buyerPhone: cleanBuyerPhone.slice(0, 30),
    shippingMethod: safeShippingMethod,
    shippingAddress: safeShippingAddress,
    ...(safeLocationLandmark ? { locationLandmark: safeLocationLandmark } : {}),
    ...(safeCourierNote ? { courierNote: safeCourierNote } : {}),
    ...(input.deliveryScheduleType === 'now' || input.deliveryScheduleType === 'po_schedule'
      ? {
          deliveryScheduleType: input.deliveryScheduleType,
          ...(input.deliveryScheduleType === 'po_schedule' && safeDeliveryDate
            ? { deliveryDate: safeDeliveryDate }
            : {}),
          ...(input.deliveryScheduleType === 'po_schedule' && safeDeliveryTimeSlot
            ? { deliveryTimeSlot: safeDeliveryTimeSlot }
            : {}),
        }
      : {}),
    notes: safeNotes,
    unitPrice: safeUnitPrice,
    quantity: safeQuantity,
    subtotal: safeSubtotal,
    shippingFee: safeShippingFee,
    uniqueCode: safeUniqueCode,
    totalAmount: safeTotalAmount,
    paymentMethod: safePaymentMethod,
    paymentProvider: safePaymentProvider,
    paymentUrl: safePaymentUrl,
    status: 'menunggu_pembayaran',
    expiresAt,
    unit_tier: safeUnitTier,
    subtotal_amount_rp: safeSubtotal,
    shipping_amount_rp: safeShippingFee,
    gateway_fee_rp: safeGatewayFee,
    gross_amount_rp: safeTotalAmount,
    commission_percent_snapshot: safeCommissionPct,
    commission_amount_rp: safeCommissionRp,
    seller_net_amount_rp: safeSellerNetRp,
    payment_channel: safePaymentChannel,
    ...(safePaymentRefId ? { payment_ref_id: safePaymentRefId } : {}),
    ledger_status: safeLedgerStatus,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return payload;
}

const REQUIRED_KEYS: readonly string[] = [
  'orderId',
  'itemId',
  'itemTitle',
  'sellerUid',
  'sellerName',
  'sellerPimpinan',
  'sellerWhatsapp',
  'buyerUid',
  'buyerName',
  'buyerPhone',
  'shippingMethod',
  'unitPrice',
  'quantity',
  'subtotal',
  'shippingFee',
  'uniqueCode',
  'totalAmount',
  'paymentMethod',
  'paymentProvider',
  'status',
  'expiresAt',
  'createdAt',
  'updatedAt',
];

const ALLOWED_KEYS = new Set<string>([
  'orderId',
  'itemId',
  'itemTitle',
  'itemImageUrl',
  'variantName',
  'sellerUid',
  'sellerName',
  'sellerPimpinan',
  'sellerWhatsapp',
  'buyerUid',
  'buyerName',
  'buyerEmail',
  'buyerPhone',
  'shippingMethod',
  'shippingAddress',
  'locationLandmark',
  'courierNote',
  'deliveryScheduleType',
  'deliveryDate',
  'deliveryTimeSlot',
  'notes',
  'unitPrice',
  'quantity',
  'subtotal',
  'shippingFee',
  'uniqueCode',
  'totalAmount',
  'paymentMethod',
  'paymentProvider',
  'paymentUrl',
  'status',
  'paymentRef',
  'proofUrl',
  'proofNote',
  'sellerNote',
  'expiresAt',
  'paidAt',
  'createdAt',
  'updatedAt',
  'unit_tier',
  'subtotal_amount_rp',
  'shipping_amount_rp',
  'gateway_fee_rp',
  'gross_amount_rp',
  'commission_percent_snapshot',
  'commission_amount_rp',
  'seller_net_amount_rp',
  'payment_channel',
  'payment_ref_id',
  'ledger_status',
  'storeId',
  'storeName',
  'storeLogoUrl',
  'commissionOrigin',
  'poBatchSlot',
  'promoCode',
  'discountAmountRp',
]);

/**
 * Mirrors firestore.rules `isValidMarketplaceOrder` locally so malformed payloads
 * are rejected before hitting network / payment gateway.
 */
export function validateMarketplaceOrderPayload(
  data: Record<string, any>
): { ok: true } | { ok: false; reason: string } {
  const keys = Object.keys(data);
  if (keys.length > 59) {
    return { ok: false, reason: 'Jumlah field pesanan melebihi batas.' };
  }
  for (const reqKey of REQUIRED_KEYS) {
    if (!(reqKey in data) || data[reqKey] === undefined || data[reqKey] === null) {
      return { ok: false, reason: `Field wajib "${reqKey}" tidak lengkap.` };
    }
  }
  for (const k of keys) {
    if (!ALLOWED_KEYS.has(k)) {
      return { ok: false, reason: `Field tidak dikenal: ${k}` };
    }
    if (data[k] === undefined || data[k] === null) {
      return { ok: false, reason: `Field "${k}" bernilai null/undefined.` };
    }
  }

  if (typeof data.orderId !== 'string' || !VALID_ID_RE.test(data.orderId)) {
    return { ok: false, reason: 'Order ID tidak valid.' };
  }
  if (typeof data.buyerUid !== 'string' || !data.buyerUid.length || data.buyerUid.length > 160) {
    return { ok: false, reason: 'UID pembeli tidak valid.' };
  }
  if (typeof data.buyerName !== 'string' || !data.buyerName.length || data.buyerName.length > 140) {
    return { ok: false, reason: 'Nama pembeli tidak valid.' };
  }
  if (
    typeof data.buyerPhone !== 'string' ||
    data.buyerPhone.length < 6 ||
    data.buyerPhone.length > 30
  ) {
    return { ok: false, reason: 'Nomor WhatsApp pembeli harus 6 - 30 digit.' };
  }
  if (
    typeof data.sellerWhatsapp !== 'string' ||
    data.sellerWhatsapp.length < 6 ||
    data.sellerWhatsapp.length > 30
  ) {
    return { ok: false, reason: 'Nomor WhatsApp penjual tidak valid.' };
  }
  if (!ALLOWED_SHIPPING_METHODS.includes(data.shippingMethod)) {
    return { ok: false, reason: 'Metode pengiriman tidak valid.' };
  }
  if (!ALLOWED_PAYMENT_METHODS.includes(data.paymentMethod)) {
    return { ok: false, reason: 'Metode pembayaran tidak valid.' };
  }
  if (!Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 1000) {
    return { ok: false, reason: 'Jumlah pembelian tidak valid.' };
  }
  if (!Number.isInteger(data.uniqueCode) || data.uniqueCode < 0 || data.uniqueCode > 999) {
    return { ok: false, reason: 'Kode unik verifikasi tidak valid.' };
  }
  if (typeof data.subtotal !== 'number' || data.subtotal !== data.unitPrice * data.quantity) {
    return { ok: false, reason: 'Perhitungan subtotal pesanan tidak konsisten.' };
  }
  const gatewayFee = Number(data.gateway_fee_rp || 0);
  const discount = Number(data.discountAmountRp || 0);
  if (
    typeof data.totalAmount !== 'number' ||
    data.totalAmount !== data.subtotal - discount + data.shippingFee + data.uniqueCode + gatewayFee
  ) {
    return { ok: false, reason: 'Perhitungan total tagihan tidak konsisten.' };
  }
  if (
    data.paymentUrl !== undefined &&
    (typeof data.paymentUrl !== 'string' ||
      data.paymentUrl.length > 1000 ||
      (data.paymentUrl !== '' && !data.paymentUrl.startsWith('https://')))
  ) {
    return { ok: false, reason: 'Tautan pembayaran tidak valid.' };
  }

  return { ok: true };
}
