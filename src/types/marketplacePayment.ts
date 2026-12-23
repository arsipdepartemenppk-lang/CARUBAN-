export type MarketplaceCategory =
  | 'Atribut & Seragam'
  | 'Buku & Modul'
  | 'Jasa Desain & Media'
  | 'Merchandise'
  | 'Konsumsi & Katering'
  | 'Lainnya';

export type MarketplaceStatus = 'Tersedia' | 'Pre-Order' | 'Habis';
export type MarketplaceTingkat = 'PC' | 'PAC' | 'PK' | 'PR';
export type MarketplaceBanom = 'IPNU' | 'IPPNU' | 'Bersama';

export type StoreMode = 'link' | 'manual';

export interface MarketplaceProductVariant {
  name: string;
  priceDelta: number;
  stock?: number;
}

export interface DetectedStoreProductItem {
  title: string;
  price?: number;
  unit?: string;
  category?: MarketplaceCategory | string;
  status?: MarketplaceStatus;
  description?: string;
  imageUrl?: string;
  promoBadge?: string;
}

export interface MarketplaceItem {
  id: string;
  title: string;
  category: MarketplaceCategory;
  price: number;
  unit?: string;
  stock?: number;
  minOrder?: number;
  status: MarketplaceStatus;
  description?: string;
  imageUrl?: string;
  galleryUrls?: string[];
  storeUrl?: string;
  storeMode?: StoreMode;
  storeName?: string;
  storeAddress?: string;
  storeHours?: string;
  prepTime?: string;
  deliveryOptions?: string[];
  variants?: MarketplaceProductVariant[];
  promoBadge?: string;
  sellerUid: string;
  sellerName: string;
  pimpinanName: string;
  tingkat: MarketplaceTingkat;
  banom: MarketplaceBanom;
  whatsapp: string;
  createdAt: string;
  updatedAt: string;
}

export type PaymentMethodId =
  | 'midtrans'
  | 'xendit'
  | 'qris'
  | 'bank_transfer'
  | 'ewallet'
  | 'cod';

export type PaymentProvider = 'midtrans' | 'xendit' | 'manual';

export type ShippingMethod =
  | 'Ambil di Sekretariat'
  | 'Kurir Lokal'
  | 'Ekspedisi'
  | 'Layanan Digital';

export type MarketplaceOrderStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_verifikasi'
  | 'lunas'
  | 'diproses'
  | 'selesai'
  | 'kedaluwarsa'
  | 'dibatalkan';

export interface BankAccountEntry {
  bank: string;
  accountNumber: string;
  accountName: string;
}

export interface EWalletEntry {
  provider: string;
  number: string;
  accountName: string;
}

export interface MarketplacePaymentConfig {
  qrisPayload?: string;
  qrisMerchantName?: string;
  bankAccounts: BankAccountEntry[];
  eWallets: EWalletEntry[];
  codEnabled: boolean;
  instructions?: string;
  updatedAt: string;
  updatedBy: string;
}

export type GatewayFeePayer = 'buyer' | 'seller';
export type OrderLedgerStatus = 'NONE' | 'HELD' | 'POSTED' | 'REVERSED';
export type CashLedgerEntryType = 'COMMISSION_CREDIT' | 'COMMISSION_REVERSAL';
export type CashLedgerStatus = 'PENDING' | 'POSTED' | 'VOID';
export type WalletBucket = 'PENDING' | 'AVAILABLE';
export type WalletDirection = 'CREDIT' | 'DEBIT';
export type SellerPayoutStatus = 'REQUESTED' | 'APPROVED' | 'PAID' | 'REJECTED';

export interface MarketplaceCommissionSettings {
  commission_percent: number;
  commission_cap_rp: number;
  exempt_pc_unit: boolean;
  gateway_fee_payer: GatewayFeePayer;
  updated_by?: string;
  updated_at?: string;
}

export const DEFAULT_COMMISSION_SETTINGS: MarketplaceCommissionSettings = {
  commission_percent: 2,
  commission_cap_rp: 0,
  exempt_pc_unit: true,
  gateway_fee_payer: 'buyer',
};

export interface PlatformCashLedgerEntry {
  id: string;
  order_id: string;
  payment_ref_id?: string | null;
  entry_type: CashLedgerEntryType;
  amount_rp: number;
  status: CashLedgerStatus;
  source_unit_id?: string | null;
  source_unit_tier?: string | null;
  description?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface PlatformCashLedgerSummary {
  pending_rp: number;
  posted_rp: number;
  void_rp: number;
  reversed_rp: number;
  entries_count: number;
}

export interface SellerWallet {
  unit_id: string;
  unit_tier: string;
  pending_balance_rp: number;
  available_balance_rp: number;
  total_withdrawn_rp: number;
  updated_at: string;
}

export interface SellerWalletMutation {
  id: string;
  unit_id: string;
  order_id?: string | null;
  bucket: WalletBucket;
  direction: WalletDirection;
  amount_rp: number;
  note?: string | null;
  created_at: string;
}

export interface SellerPayout {
  id: string;
  unit_id: string;
  amount_rp: number;
  bank_name: string;
  account_number: string;
  account_holder: string;
  status: SellerPayoutStatus;
  transfer_proof_url?: string | null;
  processed_by?: string | null;
  processed_at?: string | null;
  created_at: string;
}

export interface GatewayConfigStatus {
  activeProvider: PaymentProvider;
  providers: {
    xendit: {
      configured: boolean;
      isProduction?: boolean;
      webhookConfigured?: boolean;
      webhookUrl?: string;
    };
    midtrans: { configured: boolean; isProduction: boolean };
  };
  commissionSettings?: MarketplaceCommissionSettings;
}

export interface MarketplaceOrder {
  id: string;
  orderId: string;
  itemId: string;
  itemTitle: string;
  itemImageUrl?: string;
  variantName?: string;
  sellerUid: string;
  sellerName: string;
  sellerPimpinan: string;
  sellerWhatsapp: string;
  buyerUid: string;
  buyerName: string;
  buyerEmail?: string;
  buyerPhone: string;
  shippingMethod: ShippingMethod;
  shippingAddress?: string;
  notes?: string;
  unitPrice: number;
  quantity: number;
  subtotal: number;
  shippingFee: number;
  uniqueCode: number;
  totalAmount: number;
  paymentMethod: PaymentMethodId;
  paymentProvider: PaymentProvider;
  paymentUrl?: string;
  status: MarketplaceOrderStatus;
  paymentRef?: string;
  proofUrl?: string;
  proofNote?: string;
  sellerNote?: string;
  expiresAt: string;
  paidAt?: string;
  paymentChannel?: string;
  fulfillmentStatus?: 'menunggu' | 'diproses' | 'selesai';
  gatewayVerified?: boolean;
  unit_tier?: MarketplaceTingkat;
  subtotal_amount_rp?: number;
  shipping_amount_rp?: number;
  gateway_fee_rp?: number;
  gross_amount_rp?: number;
  commission_percent_snapshot?: number;
  commission_amount_rp?: number;
  seller_net_amount_rp?: number;
  payment_channel?: string;
  payment_ref_id?: string;
  ledger_status?: OrderLedgerStatus;
  createdAt: string;
  updatedAt: string;
}

export const MANUAL_DELIVERY_OPTIONS = [
  'Ambil di Toko / Sekretariat',
  'Antar Kurir Lokal',
  'Bayar di Tempat (COD)',
  'Ekspedisi Luar Kota',
  'Pre-Order Acara',
] as const;

export const SHIPPING_OPTIONS: { id: ShippingMethod; desc: string }[] = [
  { id: 'Ambil di Sekretariat', desc: 'Gratis — ambil langsung di sekretariat pimpinan' },
  { id: 'Kurir Lokal', desc: 'Antar area Kabupaten Cirebon (ongkir koordinasi penjual)' },
  { id: 'Ekspedisi', desc: 'JNE / J&T / SiCepat (ongkir koordinasi penjual)' },
  { id: 'Layanan Digital', desc: 'Untuk jasa desain, file, atau dokumen digital' },
];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodId, string> = {
  xendit: 'Xendit (Gateway Utama Sementara)',
  midtrans: 'Gateway Otomatis (Midtrans)',
  qris: 'QRIS',
  bank_transfer: 'Transfer Bank',
  ewallet: 'E-Wallet',
  cod: 'Bayar di Tempat (COD)',
};

export const ORDER_STATUS_META: Record<
  MarketplaceOrderStatus,
  { label: string; className: string }
> = {
  menunggu_pembayaran: {
    label: 'Menunggu Pembayaran',
    className: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
  },
  menunggu_verifikasi: {
    label: 'Menunggu Verifikasi',
    className: 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/25',
  },
  lunas: {
    label: 'Lunas',
    className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
  },
  diproses: {
    label: 'Diproses',
    className: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/25',
  },
  selesai: {
    label: 'Selesai',
    className: 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border-emerald-600/30',
  },
  kedaluwarsa: {
    label: 'Kedaluwarsa',
    className: 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20',
  },
  dibatalkan: {
    label: 'Dibatalkan',
    className: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25',
  },
};

export const DEFAULT_PAYMENT_CONFIG: Omit<MarketplacePaymentConfig, 'updatedAt' | 'updatedBy'> = {
  qrisPayload: '',
  qrisMerchantName: 'Marketplace Pimpinan PC IPNU IPPNU Kab. Cirebon',
  bankAccounts: [],
  eWallets: [],
  codEnabled: true,
  instructions:
    'Transfer tepat sesuai nominal total (termasuk kode unik bila ada), lalu kirim konfirmasi pembayaran agar penjual segera memproses pesanan.',
};

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function normalizeWhatsApp(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function isSafeHttpUrl(url?: string): boolean {
  const s = (url || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isStrictHttpsUrl(url?: string): boolean {
  const s = (url || '').trim();
  if (!s) return false;
  try {
    const parsed = new URL(s);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isOrderExpired(order?: Pick<MarketplaceOrder, 'expiresAt' | 'status'> | null): boolean {
  if (!order) return false;
  if (order.status === 'kedaluwarsa') return true;
  if (order.status !== 'menunggu_pembayaran') return false;
  const ts = new Date(order.expiresAt).getTime();
  return Number.isFinite(ts) && ts <= Date.now();
}

export function generateOrderId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let rand = '';
  for (let i = 0; i < 6; i++) {
    rand += chars[Math.floor(Math.random() * chars.length)];
  }
  return `CC-MKT-${y}${m}${d}-${rand}`;
}

export function formatOrderDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
