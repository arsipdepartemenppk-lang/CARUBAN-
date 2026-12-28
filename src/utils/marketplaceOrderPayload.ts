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
  isPreOrder?: boolean;
  poPaymentTermsSnapshot?: string;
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
  const safeIsPreOrder = Boolean(input.isPreOrder);
  const safePoPaymentTermsSnapshot = String(input.poPaymentTermsSnapshot || '').trim().slice(0, 500);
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
    ...(safeIsPreOrder ? { isPreOrder: true } : {}),
    ...(safePoPaymentTermsSnapshot ? { poPaymentTermsSnapshot: safePoPaymentTermsSnapshot } : {}),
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
  'proofSubmittedAt',
  'proofRejectedAt',
  'proofRejectedReason',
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
  'isPreOrder',
  'poPaymentTermsSnapshot',
  'promoCode',
  'discountAmountRp',
]);

const ALLOWED_PROVIDERS: readonly PaymentProvider[] = ['midtrans', 'xendit', 'manual'];
const ALLOWED_ORDER_STATUSES = [
  'menunggu_pembayaran',
  'menunggu_verifikasi',
  'lunas',
  'diproses',
  'siap_diambil',
  'selesai',
  'kedaluwarsa',
  'dibatalkan',
] as const;

/**
 * Mirrors firestore.rules `isValidMarketplaceOrder` locally so malformed payloads
 * are rejected before hitting network / payment gateway.
 */
export function validateMarketplaceOrderPayload(
  data: Record<string, any>
): { ok: true } | { ok: false; reason: string } {
  const keys = Object.keys(data);
  if (keys.length > 65) {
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
  if (typeof data.itemId !== 'string' || !data.itemId.length || data.itemId.length > 160) {
    return { ok: false, reason: 'ID produk tidak valid.' };
  }
  if (typeof data.itemTitle !== 'string' || !data.itemTitle.length || data.itemTitle.length > 160) {
    return { ok: false, reason: 'Nama produk tidak valid.' };
  }
  if (typeof data.sellerUid !== 'string' || !data.sellerUid.length || data.sellerUid.length > 160) {
    return { ok: false, reason: 'UID penjual tidak valid.' };
  }
  if (typeof data.sellerName !== 'string' || !data.sellerName.length || data.sellerName.length > 140) {
    return { ok: false, reason: 'Nama penjual tidak valid.' };
  }
  if (
    typeof data.sellerPimpinan !== 'string' ||
    !data.sellerPimpinan.length ||
    data.sellerPimpinan.length > 180
  ) {
    return { ok: false, reason: 'Nama pimpinan penjual tidak valid.' };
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
  const trimmedLocation =
    typeof data.shippingAddress === 'string' ? data.shippingAddress.trim() : '';
  if (trimmedLocation.length < 5 || trimmedLocation.length > 500) {
    return {
      ok: false,
      reason: 'Alamat pengiriman atau tempat pengambilan wajib diisi minimal 5 karakter.',
    };
  }
  if (
    !ALLOWED_PAYMENT_METHODS.includes(data.paymentMethod) ||
    (data.isPreOrder === true &&
      (data.paymentMethod === 'cod' || data.paymentMethod === 'cash_on_pickup'))
  ) {
    return {
      ok: false,
      reason:
        data.isPreOrder === true &&
        (data.paymentMethod === 'cod' || data.paymentMethod === 'cash_on_pickup')
          ? 'Pesanan Pre-Order (PO) wajib dibayar di muka dan tidak mendukung COD / Bayar Tunai saat Ambil.'
          : 'Metode pembayaran tidak valid.',
    };
  }
  if (!ALLOWED_PROVIDERS.includes(data.paymentProvider)) {
    return { ok: false, reason: 'Penyedia pembayaran tidak valid.' };
  }
  if (!(ALLOWED_ORDER_STATUSES as readonly string[]).includes(String(data.status))) {
    return { ok: false, reason: 'Status pesanan tidak valid.' };
  }

  const stringMaxLengths: Array<[string, number]> = [
    ['itemImageUrl', 1000],
    ['variantName', 80],
    ['buyerEmail', 160],
    ['shippingAddress', 500],
    ['locationLandmark', 400],
    ['courierNote', 400],
    ['deliveryDate', 40],
    ['deliveryTimeSlot', 80],
    ['notes', 600],
    ['storeId', 80],
    ['storeName', 140],
    ['storeLogoUrl', 120000],
    ['commissionOrigin', 180],
    ['poBatchSlot', 120],
    ['poPaymentTermsSnapshot', 500],
    ['promoCode', 40],
    ['payment_channel', 80],
    ['payment_ref_id', 160],
    ['paymentRef', 160],
    ['proofUrl', 1000],
    ['proofNote', 500],
    ['proofSubmittedAt', 64],
    ['proofRejectedAt', 64],
    ['proofRejectedReason', 400],
    ['sellerNote', 500],
    ['expiresAt', 64],
    ['paidAt', 64],
    ['createdAt', 64],
    ['updatedAt', 64],
  ];
  for (const [field, maxLen] of stringMaxLengths) {
    if (field in data && (typeof data[field] !== 'string' || data[field].length > maxLen)) {
      return { ok: false, reason: `Field "${field}" tidak valid atau melebihi ${maxLen} karakter.` };
    }
  }
  if ('isPreOrder' in data && typeof data.isPreOrder !== 'boolean') {
    return { ok: false, reason: 'Status Pre-Order tidak valid.' };
  }

  if (
    'deliveryScheduleType' in data &&
    data.deliveryScheduleType !== 'now' &&
    data.deliveryScheduleType !== 'po_schedule'
  ) {
    return { ok: false, reason: 'Tipe jadwal pengantaran tidak valid.' };
  }
  if ('unit_tier' in data && !(ALLOWED_TIERS as readonly string[]).includes(String(data.unit_tier))) {
    return { ok: false, reason: 'Tingkatan unit tidak valid.' };
  }
  if (
    'ledger_status' in data &&
    !(ALLOWED_LEDGER_STATUSES as readonly string[]).includes(String(data.ledger_status))
  ) {
    return { ok: false, reason: 'Status buku besar tidak valid.' };
  }

  if (
    typeof data.unitPrice !== 'number' ||
    !Number.isFinite(data.unitPrice) ||
    data.unitPrice < 0 ||
    data.unitPrice > 1_000_000_000
  ) {
    return { ok: false, reason: 'Harga satuan tidak valid.' };
  }
  if (!Number.isInteger(data.quantity) || data.quantity < 1 || data.quantity > 1000) {
    return { ok: false, reason: 'Jumlah pembelian tidak valid.' };
  }
  if (typeof data.subtotal !== 'number' || data.subtotal !== data.unitPrice * data.quantity) {
    return { ok: false, reason: 'Perhitungan subtotal pesanan tidak konsisten.' };
  }
  if (
    typeof data.shippingFee !== 'number' ||
    !Number.isFinite(data.shippingFee) ||
    data.shippingFee < 0 ||
    data.shippingFee > 50_000_000
  ) {
    return { ok: false, reason: 'Biaya pengiriman tidak valid.' };
  }
  if (!Number.isInteger(data.uniqueCode) || data.uniqueCode < 0 || data.uniqueCode > 999) {
    return { ok: false, reason: 'Kode unik verifikasi tidak valid.' };
  }
  if (
    'gateway_fee_rp' in data &&
    (typeof data.gateway_fee_rp !== 'number' ||
      !Number.isFinite(data.gateway_fee_rp) ||
      data.gateway_fee_rp < 0 ||
      data.gateway_fee_rp > 50_000_000)
  ) {
    return { ok: false, reason: 'Biaya layanan gateway tidak valid.' };
  }
  if (
    'discountAmountRp' in data &&
    (typeof data.discountAmountRp !== 'number' ||
      !Number.isFinite(data.discountAmountRp) ||
      data.discountAmountRp < 0 ||
      data.discountAmountRp > data.subtotal)
  ) {
    return { ok: false, reason: 'Potongan diskon melebihi subtotal pesanan.' };
  }

  const gatewayFee = Number(data.gateway_fee_rp || 0);
  const discount = Number(data.discountAmountRp || 0);
  if (
    typeof data.totalAmount !== 'number' ||
    !Number.isFinite(data.totalAmount) ||
    data.totalAmount < 0 ||
    data.totalAmount > 2_000_000_000 ||
    data.totalAmount !== data.subtotal - discount + data.shippingFee + data.uniqueCode + gatewayFee
  ) {
    return { ok: false, reason: 'Perhitungan total tagihan tidak konsisten.' };
  }

  if (
    'subtotal_amount_rp' in data &&
    (typeof data.subtotal_amount_rp !== 'number' || data.subtotal_amount_rp < 0)
  ) {
    return { ok: false, reason: 'Snapshot subtotal tidak valid.' };
  }
  if (
    'shipping_amount_rp' in data &&
    (typeof data.shipping_amount_rp !== 'number' || data.shipping_amount_rp < 0)
  ) {
    return { ok: false, reason: 'Snapshot ongkos kirim tidak valid.' };
  }
  if (
    'gross_amount_rp' in data &&
    (typeof data.gross_amount_rp !== 'number' || data.gross_amount_rp < 0)
  ) {
    return { ok: false, reason: 'Snapshot total tagihan tidak valid.' };
  }
  if (
    'commission_percent_snapshot' in data &&
    (typeof data.commission_percent_snapshot !== 'number' ||
      !Number.isFinite(data.commission_percent_snapshot) ||
      data.commission_percent_snapshot < 0 ||
      data.commission_percent_snapshot > 25)
  ) {
    return { ok: false, reason: 'Persentase komisi melebihi batas (0 - 25%).' };
  }
  if (
    'commission_amount_rp' in data &&
    (typeof data.commission_amount_rp !== 'number' ||
      data.commission_amount_rp < 0 ||
      data.commission_amount_rp > data.subtotal)
  ) {
    return { ok: false, reason: 'Nominal komisi tidak valid.' };
  }
  if (
    'seller_net_amount_rp' in data &&
    (typeof data.seller_net_amount_rp !== 'number' ||
      data.seller_net_amount_rp < 0 ||
      data.seller_net_amount_rp > data.subtotal)
  ) {
    return { ok: false, reason: 'Nominal bersih penjual tidak valid.' };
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
