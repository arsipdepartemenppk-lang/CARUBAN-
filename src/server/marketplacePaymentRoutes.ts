import crypto from 'crypto';
import type express from 'express';
import type sqlite3 from 'sqlite3';
import { PERMANENT_ADMIN_EMAILS } from './authMiddleware';

export type PaymentMethodId =
  | 'midtrans'
  | 'xendit'
  | 'qris'
  | 'bank_transfer'
  | 'ewallet'
  | 'cod'
  | 'cash_on_pickup';

export type GatewayOrderStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_verifikasi'
  | 'lunas'
  | 'kedaluwarsa'
  | 'dibatalkan';

export type FulfillmentStatus = 'menunggu' | 'diproses' | 'siap_diambil' | 'selesai';
export type UnitTier = 'PC' | 'PAC' | 'PK' | 'PR';
export type GatewayFeePayer = 'buyer' | 'seller';
export type OrderLedgerStatus = 'NONE' | 'HELD' | 'POSTED' | 'REVERSED';

export interface CommissionSettingsRow {
  commission_percent: number;
  commission_cap_rp: number;
  exempt_pc_unit: boolean;
  gateway_fee_payer: GatewayFeePayer;
  updated_by?: string | null;
  updated_at?: string;
}

export const DEFAULT_COMMISSION_SETTINGS_SERVER: CommissionSettingsRow = {
  commission_percent: 2,
  commission_cap_rp: 0,
  exempt_pc_unit: true,
  gateway_fee_payer: 'buyer',
};

export const GATEWAY_FEE_RATE = 0.007; // 0.7% pass-through estimate when payer is buyer

export function normalizeUnitTier(raw: unknown): UnitTier {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PC' || s === 'PAC' || s === 'PK' || s === 'PR') return s;
  return 'PAC';
}

export function calculateGatewayFeeRp(input: {
  method: PaymentMethodId;
  subtotalAmountRp: number;
  shippingAmountRp: number;
  feePayer: GatewayFeePayer;
}): number {
  if (input.feePayer !== 'buyer') return 0;
  if (input.method !== 'xendit' && input.method !== 'midtrans') return 0;
  const base = Math.max(0, Math.round(input.subtotalAmountRp)) + Math.max(0, Math.round(input.shippingAmountRp));
  if (base < XENDIT_MIN_IDR_AMOUNT) return 0;
  return Math.max(0, Math.round(base * GATEWAY_FEE_RATE));
}

export interface OrderCommissionSnapshot {
  unit_tier: UnitTier;
  subtotal_amount_rp: number;
  shipping_amount_rp: number;
  gateway_fee_rp: number;
  unique_code_rp: number;
  gross_amount_rp: number;
  commission_percent_snapshot: number;
  commission_amount_rp: number;
  seller_net_amount_rp: number;
}

/**
 * Pure server-side calculation for Marketplace Pimpinan commission split.
 * Base is strictly `subtotalAmountRp` (never includes shipping or gateway fee).
 */
export function calculateCommissionSnapshot(input: {
  subtotalAmountRp: number;
  shippingAmountRp: number;
  uniqueCodeRp?: number;
  method: PaymentMethodId;
  unitTier: UnitTier;
  settings: Pick<
    CommissionSettingsRow,
    'commission_percent' | 'commission_cap_rp' | 'exempt_pc_unit' | 'gateway_fee_payer'
  >;
}): OrderCommissionSnapshot {
  const subtotal = Math.max(0, Math.round(input.subtotalAmountRp));
  const shipping = Math.max(0, Math.round(input.shippingAmountRp));
  const uniqueCode = Math.max(0, Math.round(input.uniqueCodeRp || 0));
  const tier = normalizeUnitTier(input.unitTier);
  const pct = Math.max(0, Math.min(25, Number(input.settings.commission_percent) || 0));
  const cap = Math.max(0, Math.round(Number(input.settings.commission_cap_rp) || 0));
  const exemptPc = Boolean(input.settings.exempt_pc_unit);
  const feePayer: GatewayFeePayer =
    input.settings.gateway_fee_payer === 'seller' ? 'seller' : 'buyer';

  const gatewayFee = calculateGatewayFeeRp({
    method: input.method,
    subtotalAmountRp: subtotal,
    shippingAmountRp: shipping,
    feePayer,
  });

  let commissionPercentSnapshot = pct;
  let commissionAmountRp = 0;

  if (exemptPc && tier === 'PC') {
    commissionPercentSnapshot = 0;
    commissionAmountRp = 0;
  } else {
    const raw = Math.round((subtotal * pct) / 100);
    const capped = cap > 0 ? Math.min(raw, cap) : raw;
    commissionAmountRp = Math.max(0, Math.min(subtotal, capped));
  }

  const sellerNetAmountRp = Math.max(0, subtotal - commissionAmountRp);
  const grossAmountRp = subtotal + shipping + uniqueCode + gatewayFee;

  return {
    unit_tier: tier,
    subtotal_amount_rp: subtotal,
    shipping_amount_rp: shipping,
    gateway_fee_rp: gatewayFee,
    unique_code_rp: uniqueCode,
    gross_amount_rp: grossAmountRp,
    commission_percent_snapshot: commissionPercentSnapshot,
    commission_amount_rp: commissionAmountRp,
    seller_net_amount_rp: sellerNetAmountRp,
  };
}

interface PaymentRow {
  order_id: string;
  buyer_uid: string;
  seller_uid: string | null;
  seller_unit_id?: string | null;
  unit_tier?: string | null;
  item_id: string;
  item_title: string;
  provider: string;
  method: string;
  subtotal: number;
  shipping_fee: number;
  unique_code: number;
  total_amount: number;
  subtotal_amount_rp?: number | null;
  shipping_amount_rp?: number | null;
  gateway_fee_rp?: number | null;
  gross_amount_rp?: number | null;
  commission_percent_snapshot?: number | null;
  commission_amount_rp?: number | null;
  seller_net_amount_rp?: number | null;
  payment_ref_id?: string | null;
  ledger_status?: string | null;
  status: string;
  payment_url: string | null;
  external_id: string | null;
  snap_token: string | null;
  payment_channel: string | null;
  fulfillment_status: string | null;
  expires_at: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export function canTransitionFulfillmentStatus(
  paymentStatus: string,
  currentFulfillment: string | null | undefined,
  nextFulfillment: 'diproses' | 'siap_diambil' | 'selesai'
): boolean {
  if (paymentStatus !== 'lunas') return false;
  const cur = currentFulfillment || 'menunggu';
  if (nextFulfillment === 'diproses') return cur === 'menunggu';
  if (nextFulfillment === 'siap_diambil') return cur === 'menunggu' || cur === 'diproses';
  if (nextFulfillment === 'selesai') return cur === 'diproses' || cur === 'siap_diambil';
  return false;
}

export function computeEffectiveOrderStatus(
  paymentStatus: string,
  fulfillmentStatus?: string | null
): GatewayOrderStatus | 'diproses' | 'siap_diambil' | 'selesai' {
  if (paymentStatus === 'lunas') {
    if (fulfillmentStatus === 'selesai') return 'selesai';
    if (fulfillmentStatus === 'siap_diambil') return 'siap_diambil';
    if (fulfillmentStatus === 'diproses') return 'diproses';
  }
  return paymentStatus as GatewayOrderStatus;
}

export function extractXenditPaymentChannel(payload: Record<string, any>): string {
  const channel = sanitizeText(payload.payment_channel, 40);
  const method = sanitizeText(payload.payment_method, 40).replace(/_/g, ' ');
  if (channel && method && channel.toUpperCase() !== method.toUpperCase()) {
    return `${channel} · ${method}`.slice(0, 80);
  }
  return (channel || method || '').slice(0, 80);
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const XENDIT_MIN_IDR_AMOUNT = 1000;

/** Strict state-machine rules: terminal statuses can never regress to unpaid/pending. */
const ALLOWED_PAYMENT_TRANSITIONS: Record<GatewayOrderStatus, readonly GatewayOrderStatus[]> = {
  menunggu_pembayaran: ['menunggu_verifikasi', 'lunas', 'kedaluwarsa', 'dibatalkan'],
  menunggu_verifikasi: ['lunas', 'kedaluwarsa', 'dibatalkan'],
  lunas: [],
  kedaluwarsa: [],
  dibatalkan: [],
};

export function canTransitionPaymentStatus(
  current: GatewayOrderStatus,
  next: GatewayOrderStatus
): boolean {
  if (current === next) return false;
  const allowed = ALLOWED_PAYMENT_TRANSITIONS[current] || [];
  return allowed.includes(next);
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isStrictHttpsUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.toString() : '';
  } catch {
    return '';
  }
}

export function isSafeServerProofUrl(raw: unknown): boolean {
  const url = String(raw || '').trim();
  if (url.length < 8 || url.length > 1000) return false;
  if (url.startsWith('/api/media/') || url.startsWith('/uploads/')) {
    return !url.includes('..') && !/[\s"'<>]/.test(url);
  }
  return Boolean(isStrictHttpsUrl(url));
}

export function validateCreateOrderMethodPolicy(input: {
  method: string;
  isPreOrder?: boolean;
}): { ok: true } | { ok: false; error: string } {
  if (input.isPreOrder && (input.method === 'cod' || input.method === 'cash_on_pickup')) {
    return {
      ok: false,
      error:
        'Pesanan Pre-Order (PO) wajib dibayar di muka dan tidak mendukung COD / Bayar Tunai saat Ambil.',
    };
  }
  return { ok: true };
}

export function validateManualVerificationRequest(input: {
  method: string;
  provider: string;
  proofUrl?: string;
  settleOnComplete?: boolean;
}): { ok: true } | { ok: false; status: number; error: string } {
  if (input.provider === 'xendit' || input.provider === 'midtrans') {
    return {
      ok: false,
      status: 409,
      error: 'Pesanan gateway otomatis (Xendit/Midtrans) wajib diverifikasi melalui webhook/API gateway.',
    };
  }
  if (input.method === 'cod' || input.method === 'cash_on_pickup') {
    if (!input.settleOnComplete) {
      return {
        ok: false,
        status: 400,
        error:
          'Pesanan COD / Bayar Tunai saat Ambil dilunaskan bersamaan saat penjual menekan tombol Pesanan Selesai.',
      };
    }
    return { ok: true };
  }
  if (!isSafeServerProofUrl(input.proofUrl)) {
    return {
      ok: false,
      status: 400,
      error:
        'Penjual tidak dapat memverifikasi Lunas sebelum pembeli mengunggah foto bukti pembayaran yang valid.',
    };
  }
  return { ok: true };
}

function isSafeRedirectBaseUrl(raw: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function normalizeEmailOrEmpty(raw: unknown): string {
  const s = sanitizeText(raw, 160).toLowerCase();
  return EMAIL_RE.test(s) ? s : '';
}

function parseStrictNonNegativeInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0) return null;
  return n;
}

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string
): GatewayOrderStatus {
  const tx = (transactionStatus || '').toLowerCase();
  const fraud = (fraudStatus || '').toLowerCase();
  if (tx === 'capture') {
    return fraud === 'challenge' ? 'menunggu_verifikasi' : 'lunas';
  }
  if (tx === 'settlement') return 'lunas';
  if (tx === 'expire') return 'kedaluwarsa';
  if (tx === 'cancel' || tx === 'deny' || tx === 'failure') return 'dibatalkan';
  return 'menunggu_pembayaran';
}

export function mapXenditStatus(status: string): GatewayOrderStatus {
  const s = (status || '').toUpperCase();
  if (s === 'PAID' || s === 'SETTLED') return 'lunas';
  if (s === 'EXPIRED') return 'kedaluwarsa';
  return 'menunggu_pembayaran';
}

export function verifyXenditWebhookMatch(
  stored: {
    order_id: string;
    provider: string;
    external_id: string | null;
    total_amount: number;
  },
  payload: Record<string, any>
):
  | { ok: true; mappedStatus: GatewayOrderStatus; paidAt?: string | null; paymentChannel?: string }
  | { ok: false; reason: string } {
  if (stored.provider !== 'xendit') {
    return { ok: false, reason: 'Transaksi ini tidak menggunakan gateway Xendit.' };
  }
  const externalId = sanitizeText(payload.external_id, 80);
  if (!externalId || externalId !== stored.order_id) {
    return { ok: false, reason: 'External ID tidak cocok dengan transaksi.' };
  }
  const invoiceId = sanitizeText(payload.id, 160);
  if (stored.external_id && invoiceId && invoiceId !== stored.external_id) {
    return { ok: false, reason: 'ID invoice Xendit tidak cocok dengan catatan server.' };
  }
  const currency = sanitizeText(payload.currency || 'IDR', 10).toUpperCase();
  if (currency !== 'IDR') {
    return { ok: false, reason: 'Mata uang transaksi tidak sesuai (harus IDR).' };
  }
  const mappedStatus = mapXenditStatus(String(payload.status || ''));
  if (mappedStatus === 'lunas') {
    const paidRaw = payload.paid_amount ?? payload.amount;
    const paidAmount = Number(paidRaw);
    if (!Number.isFinite(paidAmount) || paidAmount < stored.total_amount) {
      return {
        ok: false,
        reason: 'Nominal pembayaran tidak sesuai dengan total tagihan server.',
      };
    }
  } else if (payload.amount !== undefined && payload.amount !== null) {
    const invoiceAmount = Number(payload.amount);
    if (!Number.isFinite(invoiceAmount) || invoiceAmount !== stored.total_amount) {
      return {
        ok: false,
        reason: 'Nominal invoice tidak sesuai dengan total tagihan server.',
      };
    }
  }
  const paidAtRaw = typeof payload.paid_at === 'string' ? payload.paid_at.trim() : '';
  const paidAt =
    paidAtRaw && Number.isFinite(Date.parse(paidAtRaw)) ? new Date(paidAtRaw).toISOString() : null;
  const paymentChannel = extractXenditPaymentChannel(payload);
  return {
    ok: true,
    mappedStatus,
    ...(paidAt ? { paidAt } : {}),
    ...(paymentChannel ? { paymentChannel } : {}),
  };
}

export function verifyMidtransWebhookMatch(
  stored: {
    order_id: string;
    provider: string;
    total_amount: number;
  },
  payload: Record<string, any>
): { ok: true; mappedStatus: GatewayOrderStatus } | { ok: false; reason: string } {
  if (stored.provider !== 'midtrans') {
    return { ok: false, reason: 'Transaksi ini tidak menggunakan gateway Midtrans.' };
  }
  const orderId = sanitizeText(payload.order_id, 80);
  if (!orderId || orderId !== stored.order_id) {
    return { ok: false, reason: 'Order ID tidak cocok dengan transaksi.' };
  }
  const grossAmount = Number(payload.gross_amount);
  if (!Number.isFinite(grossAmount) || Math.round(grossAmount) !== stored.total_amount) {
    return { ok: false, reason: 'Nominal transaksi tidak sesuai dengan tagihan server.' };
  }
  return {
    ok: true,
    mappedStatus: mapMidtransStatus(
      String(payload.transaction_status || ''),
      payload.fraud_status ? String(payload.fraud_status) : undefined
    ),
  };
}

export function buildXenditInvoicePayload(input: {
  orderId: string;
  itemTitle: string;
  unitPrice: number;
  quantity: number;
  shippingFee: number;
  gatewayFeeRp?: number;
  totalAmount: number;
  buyerName: string;
  buyerEmail?: string;
  buyerPhone?: string;
  appUrl?: string;
}): Record<string, any> {
  const items: Array<{ name: string; quantity: number; price: number }> = [
    {
      name: input.itemTitle.slice(0, 100),
      quantity: input.quantity,
      price: input.unitPrice,
    },
  ];
  if (input.shippingFee > 0) {
    items.push({
      name: 'Ongkos Kirim',
      quantity: 1,
      price: input.shippingFee,
    });
  }
  if (input.gatewayFeeRp && input.gatewayFeeRp > 0) {
    items.push({
      name: 'Biaya Layanan',
      quantity: 1,
      price: Math.round(input.gatewayFeeRp),
    });
  }
  const payload: Record<string, any> = {
    external_id: input.orderId,
    amount: input.totalAmount,
    currency: 'IDR',
    description: `Marketplace Pimpinan - ${input.itemTitle} (x${input.quantity})`,
    invoice_duration: 86400,
    customer: {
      given_names: input.buyerName.slice(0, 80),
      ...(input.buyerEmail ? { email: input.buyerEmail } : {}),
      ...(input.buyerPhone ? { mobile_number: input.buyerPhone } : {}),
    },
    items,
  };
  if (input.appUrl) {
    const cleanBase = input.appUrl.replace(/\/+$/, '');
    const orderEnc = encodeURIComponent(input.orderId);
    payload.success_redirect_url = `${cleanBase}/marketplace?order=${orderEnc}&payment=success`;
    payload.failure_redirect_url = `${cleanBase}/marketplace?order=${orderEnc}&payment=failed`;
  }
  return payload;
}

function isCallerAdmin(user?: express.Request['authUser']): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PERMANENT_ADMIN_EMAILS.has(email)) return true;
  return user.role === 'admin' || user.role === 'developer';
}

function isCallerDeveloper(user?: express.Request['authUser']): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PERMANENT_ADMIN_EMAILS.has(email)) return true;
  return user.role === 'developer';
}

export function isAuthorizedManualVerifier(input: {
  callerUid?: string | null;
  callerIsAdmin: boolean;
  orderSellerUid?: string | null;
}): boolean {
  if (input.callerIsAdmin) return true;
  const caller = String(input.callerUid || '').trim();
  const seller = String(input.orderSellerUid || '').trim();
  return Boolean(caller && seller && caller === seller);
}

export function registerMarketplacePaymentRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler,
  db: sqlite3.Database,
  getFirestore?: () => any
) {
  const dbRun = (sql: string, params: unknown[] = []): Promise<{ changes: number }> =>
    new Promise((resolve, reject) => {
      db.run(sql, params, function (this: sqlite3.RunResult, err) {
        if (err) reject(err);
        else resolve({ changes: Number(this?.changes || 0) });
      });
    });

  const dbGet = <T = any>(sql: string, params: unknown[] = []): Promise<T | null> =>
    new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => {
        if (err) reject(err);
        else resolve((row as T) || null);
      });
    });

  const dbAll = <T = any>(sql: string, params: unknown[] = []): Promise<T[]> =>
    new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => {
        if (err) reject(err);
        else resolve((rows as T[]) || []);
      });
    });

  // Ensure server-side payment ledger & commission tables exist
  db.run(
    `CREATE TABLE IF NOT EXISTS marketplace_payments (
      order_id TEXT PRIMARY KEY,
      buyer_uid TEXT NOT NULL,
      seller_uid TEXT,
      seller_unit_id TEXT,
      unit_tier TEXT,
      item_id TEXT NOT NULL,
      item_title TEXT NOT NULL,
      provider TEXT NOT NULL,
      method TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      shipping_fee INTEGER NOT NULL,
      unique_code INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      subtotal_amount_rp INTEGER,
      shipping_amount_rp INTEGER,
      gateway_fee_rp INTEGER DEFAULT 0,
      gross_amount_rp INTEGER,
      commission_percent_snapshot REAL DEFAULT 0,
      commission_amount_rp INTEGER DEFAULT 0,
      seller_net_amount_rp INTEGER,
      payment_ref_id TEXT,
      ledger_status TEXT DEFAULT 'NONE',
      status TEXT NOT NULL,
      payment_url TEXT,
      external_id TEXT,
      snap_token TEXT,
      payment_channel TEXT,
      fulfillment_status TEXT,
      expires_at TEXT NOT NULL,
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    () => {
      const migrations = [
        `ALTER TABLE marketplace_payments ADD COLUMN seller_uid TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN payment_channel TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN fulfillment_status TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN seller_unit_id TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN unit_tier TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN subtotal_amount_rp INTEGER`,
        `ALTER TABLE marketplace_payments ADD COLUMN shipping_amount_rp INTEGER`,
        `ALTER TABLE marketplace_payments ADD COLUMN gateway_fee_rp INTEGER DEFAULT 0`,
        `ALTER TABLE marketplace_payments ADD COLUMN gross_amount_rp INTEGER`,
        `ALTER TABLE marketplace_payments ADD COLUMN commission_percent_snapshot REAL DEFAULT 0`,
        `ALTER TABLE marketplace_payments ADD COLUMN commission_amount_rp INTEGER DEFAULT 0`,
        `ALTER TABLE marketplace_payments ADD COLUMN seller_net_amount_rp INTEGER`,
        `ALTER TABLE marketplace_payments ADD COLUMN payment_ref_id TEXT`,
        `ALTER TABLE marketplace_payments ADD COLUMN ledger_status TEXT DEFAULT 'NONE'`,
      ];
      for (const sql of migrations) {
        db.run(sql, () => {});
      }
      db.run(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_mp_payment_ref_id ON marketplace_payments(payment_ref_id) WHERE payment_ref_id IS NOT NULL AND payment_ref_id != ''`,
        () => {}
      );
    }
  );

  // 1. marketplace_payment_settings (singleton 'official')
  db.run(
    `CREATE TABLE IF NOT EXISTS marketplace_payment_settings (
      id TEXT PRIMARY KEY,
      commission_percent REAL NOT NULL DEFAULT 2,
      commission_cap_rp INTEGER NOT NULL DEFAULT 0,
      exempt_pc_unit INTEGER NOT NULL DEFAULT 1,
      gateway_fee_payer TEXT NOT NULL DEFAULT 'buyer',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    )`,
    () => {
      const now = new Date().toISOString();
      db.run(
        `INSERT OR IGNORE INTO marketplace_payment_settings (
          id, commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
        ) VALUES ('official', 2, 0, 1, 'buyer', 'system', ?)`,
        [now],
        () => {}
      );
    }
  );

  // 2. platform_cash_ledger (append-only)
  db.run(
    `CREATE TABLE IF NOT EXISTS platform_cash_ledger (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      payment_ref_id TEXT,
      entry_type TEXT NOT NULL,
      amount_rp INTEGER NOT NULL,
      status TEXT NOT NULL,
      source_unit_id TEXT,
      source_unit_tier TEXT,
      description TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL
    )`
  );

  // 3. seller_wallets
  db.run(
    `CREATE TABLE IF NOT EXISTS seller_wallets (
      unit_id TEXT PRIMARY KEY,
      unit_tier TEXT NOT NULL,
      pending_balance_rp INTEGER NOT NULL DEFAULT 0,
      available_balance_rp INTEGER NOT NULL DEFAULT 0,
      total_withdrawn_rp INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    )`
  );

  // 4. seller_wallet_mutations (append-only)
  db.run(
    `CREATE TABLE IF NOT EXISTS seller_wallet_mutations (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL,
      order_id TEXT,
      bucket TEXT NOT NULL,
      direction TEXT NOT NULL,
      amount_rp INTEGER NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    )`
  );

  // 5. seller_payouts
  db.run(
    `CREATE TABLE IF NOT EXISTS seller_payouts (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL,
      amount_rp INTEGER NOT NULL,
      bank_name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      account_holder TEXT NOT NULL,
      status TEXT NOT NULL,
      transfer_proof_url TEXT,
      processed_by TEXT,
      processed_at TEXT,
      created_at TEXT NOT NULL
    )`
  );

  const getGatewayEnv = () => {
    const xenditSecretKey = (process.env.XENDIT_SECRET_KEY || '').trim();
    const xenditCallbackToken = (process.env.XENDIT_CALLBACK_TOKEN || '').trim();
    const midtransServerKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
    const midtransClientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
    const midtransIsProd =
      String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';

    const xenditConfigured = Boolean(xenditSecretKey);
    const xenditIsProd = xenditSecretKey.startsWith('xnd_production_');
    const midtransConfigured = Boolean(midtransServerKey);

    // Xendit is intentionally prioritized as the temporary primary automated gateway
    const activeProvider: 'xendit' | 'midtrans' | 'manual' = xenditConfigured
      ? 'xendit'
      : midtransConfigured
        ? 'midtrans'
        : 'manual';

    return {
      xenditSecretKey,
      xenditCallbackToken,
      xenditConfigured,
      xenditIsProd,
      midtransServerKey,
      midtransClientKey,
      midtransIsProd,
      midtransConfigured,
      activeProvider,
    };
  };

  const getPaymentRow = (orderId: string): Promise<PaymentRow | null> =>
    new Promise((resolve, reject) => {
      db.get(`SELECT * FROM marketplace_payments WHERE order_id = ?`, [orderId], (err, row) => {
        if (err) reject(err);
        else resolve((row as PaymentRow) || null);
      });
    });

  const getCommissionSettings = async (): Promise<CommissionSettingsRow> => {
    const row = await dbGet<any>(
      `SELECT commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
       FROM marketplace_payment_settings WHERE id = 'official'`
    ).catch(() => null);
    if (!row) return { ...DEFAULT_COMMISSION_SETTINGS_SERVER };
    return {
      commission_percent: Math.max(0, Math.min(25, Number(row.commission_percent ?? 2))),
      commission_cap_rp: Math.max(0, Math.round(Number(row.commission_cap_rp ?? 0))),
      exempt_pc_unit: Boolean(row.exempt_pc_unit),
      gateway_fee_payer: row.gateway_fee_payer === 'seller' ? 'seller' : 'buyer',
      updated_by: row.updated_by || null,
      updated_at: row.updated_at || undefined,
    };
  };

  const insertPaymentRow = (row: PaymentRow): Promise<void> =>
    dbRun(
      `INSERT INTO marketplace_payments (
        order_id, buyer_uid, seller_uid, seller_unit_id, unit_tier, item_id, item_title, provider, method,
        subtotal, shipping_fee, unique_code, total_amount,
        subtotal_amount_rp, shipping_amount_rp, gateway_fee_rp, gross_amount_rp,
        commission_percent_snapshot, commission_amount_rp, seller_net_amount_rp,
        payment_ref_id, ledger_status, status,
        payment_url, external_id, snap_token, payment_channel, fulfillment_status,
        expires_at, paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        row.order_id,
        row.buyer_uid,
        row.seller_uid,
        row.seller_unit_id || row.seller_uid || null,
        normalizeUnitTier(row.unit_tier),
        row.item_id,
        row.item_title,
        row.provider,
        row.method,
        row.subtotal,
        row.shipping_fee,
        row.unique_code,
        row.total_amount,
        row.subtotal_amount_rp ?? row.subtotal,
        row.shipping_amount_rp ?? row.shipping_fee,
        row.gateway_fee_rp ?? 0,
        row.gross_amount_rp ?? row.total_amount,
        row.commission_percent_snapshot ?? 0,
        row.commission_amount_rp ?? 0,
        row.seller_net_amount_rp ?? row.subtotal,
        row.payment_ref_id || null,
        row.ledger_status || 'NONE',
        row.status,
        row.payment_url,
        row.external_id,
        row.snap_token,
        row.payment_channel,
        row.fulfillment_status,
        row.expires_at,
        row.paid_at,
        row.created_at,
        row.updated_at,
      ]
    ).then(() => {});

  const ensureSellerWalletRow = async (unitId: string, unitTier: string, nowIso: string) => {
    await dbRun(
      `INSERT OR IGNORE INTO seller_wallets (
        unit_id, unit_tier, pending_balance_rp, available_balance_rp, total_withdrawn_rp, updated_at
      ) VALUES (?, ?, 0, 0, 0, ?)`,
      [unitId, normalizeUnitTier(unitTier), nowIso]
    );
  };

  /**
   * 1. Atomic & Idempotent: finalizeOrderPaid
   * Called by Xendit webhook, Midtrans webhook, gateway status refresh, and Admin manual verify.
   */
  const finalizeOrderPaid = async (
    orderId: string,
    channel: string | null | undefined,
    paymentRefId: string | null | undefined,
    actorId: string,
    paidAt?: string | null
  ): Promise<{
    ok: boolean;
    idempotent: boolean;
    ledgerStatus: OrderLedgerStatus;
    status: GatewayOrderStatus;
    paidAt: string | null;
    paymentChannel: string | null;
  }> => {
    const row = await getPaymentRow(orderId);
    if (!row) {
      throw new Error('ORDER_NOT_FOUND');
    }
    const existingLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
    const cleanChannel = channel ? sanitizeText(channel, 80) : null;
    const cleanRef = paymentRefId ? sanitizeText(paymentRefId, 160) : row.payment_ref_id || row.external_id || row.order_id;
    const nowIso = new Date().toISOString();
    const resolvedPaidAt = paidAt || row.paid_at || nowIso;

    // Idempotency guard: if already processed into HELD / POSTED / REVERSED, do NOT double credit
    if (existingLedger !== 'NONE') {
      if (cleanChannel && !row.payment_channel) {
        await dbRun(
          `UPDATE marketplace_payments SET payment_channel = ?, updated_at = ? WHERE order_id = ?`,
          [cleanChannel, nowIso, orderId]
        );
      }
      return {
        ok: true,
        idempotent: true,
        ledgerStatus: existingLedger,
        status: row.status as GatewayOrderStatus,
        paidAt: row.paid_at || resolvedPaidAt,
        paymentChannel: cleanChannel || row.payment_channel || null,
      };
    }

    // Backfill snapshot safely for legacy orders created prior to commission schema
    const settings = await getCommissionSettings();
    const unitTier = normalizeUnitTier(row.unit_tier);
    const subtotalRp =
      row.subtotal_amount_rp !== null && row.subtotal_amount_rp !== undefined
        ? Number(row.subtotal_amount_rp)
        : Number(row.subtotal || 0);
    let commissionPct = Number(row.commission_percent_snapshot ?? 0);
    let commissionRp = Number(row.commission_amount_rp ?? 0);
    let sellerNetRp =
      row.seller_net_amount_rp !== null && row.seller_net_amount_rp !== undefined
        ? Number(row.seller_net_amount_rp)
        : subtotalRp;

    if (row.seller_net_amount_rp === null || row.seller_net_amount_rp === undefined) {
      const snap = calculateCommissionSnapshot({
        subtotalAmountRp: subtotalRp,
        shippingAmountRp: Number(row.shipping_amount_rp ?? row.shipping_fee ?? 0),
        uniqueCodeRp: Number(row.unique_code || 0),
        method: (row.method || 'qris') as PaymentMethodId,
        unitTier,
        settings,
      });
      commissionPct = snap.commission_percent_snapshot;
      commissionRp = snap.commission_amount_rp;
      sellerNetRp = snap.seller_net_amount_rp;
    }

    const upd = await dbRun(
      `UPDATE marketplace_payments
       SET status = 'lunas',
           ledger_status = 'HELD',
           paid_at = COALESCE(?, paid_at),
           payment_channel = COALESCE(?, payment_channel),
           payment_ref_id = COALESCE(NULLIF(payment_ref_id, ''), ?),
           commission_percent_snapshot = ?,
           commission_amount_rp = ?,
           seller_net_amount_rp = ?,
           subtotal_amount_rp = COALESCE(subtotal_amount_rp, ?),
           shipping_amount_rp = COALESCE(shipping_amount_rp, ?),
           gross_amount_rp = COALESCE(gross_amount_rp, ?),
           updated_at = ?
       WHERE order_id = ? AND COALESCE(ledger_status, 'NONE') = 'NONE'`,
      [
        resolvedPaidAt,
        cleanChannel,
        cleanRef,
        commissionPct,
        commissionRp,
        sellerNetRp,
        subtotalRp,
        Number(row.shipping_amount_rp ?? row.shipping_fee ?? 0),
        Number(row.gross_amount_rp ?? row.total_amount ?? subtotalRp),
        nowIso,
        orderId,
      ]
    );

    if (upd.changes === 0) {
      const latest = await getPaymentRow(orderId);
      return {
        ok: true,
        idempotent: true,
        ledgerStatus: ((latest?.ledger_status || 'HELD') as OrderLedgerStatus),
        status: ((latest?.status || 'lunas') as GatewayOrderStatus),
        paidAt: latest?.paid_at || resolvedPaidAt,
        paymentChannel: latest?.payment_channel || cleanChannel || null,
      };
    }

    const unitId = row.seller_unit_id || row.seller_uid || 'unknown_unit';

    // Append commission credit entry to platform_cash_ledger (status PENDING until order SELESAI)
    if (commissionRp > 0) {
      const ledgerId = `pcl_${crypto.randomBytes(10).toString('hex')}`;
      await dbRun(
        `INSERT INTO platform_cash_ledger (
          id, order_id, payment_ref_id, entry_type, amount_rp, status,
          source_unit_id, source_unit_tier, description, created_by, created_at
        ) VALUES (?, ?, ?, 'COMMISSION_CREDIT', ?, 'PENDING', ?, ?, ?, ?, ?)`,
        [
          ledgerId,
          orderId,
          cleanRef,
          commissionRp,
          unitId,
          unitTier,
          `Komisi ${commissionPct}% pesanan ${orderId} (${row.item_title})`,
          sanitizeText(actorId, 160),
          nowIso,
        ]
      );
    }

    // Credit seller wallet pending_balance_rp + mutation
    if (unitId && unitId !== 'unknown_unit' && sellerNetRp > 0) {
      await ensureSellerWalletRow(unitId, unitTier, nowIso);
      await dbRun(
        `UPDATE seller_wallets
         SET pending_balance_rp = pending_balance_rp + ?,
             unit_tier = ?,
             updated_at = ?
         WHERE unit_id = ?`,
        [sellerNetRp, unitTier, nowIso, unitId]
      );
      const mutId = `wm_${crypto.randomBytes(10).toString('hex')}`;
      await dbRun(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'CREDIT', ?, ?, ?)`,
        [
          mutId,
          unitId,
          orderId,
          sellerNetRp,
          `Dana tertahan pesanan ${orderId} (bersih setelah komisi ${commissionPct}%)`,
          nowIso,
        ]
      );
    }

    return {
      ok: true,
      idempotent: false,
      ledgerStatus: 'HELD',
      status: 'lunas',
      paidAt: resolvedPaidAt,
      paymentChannel: cleanChannel || row.payment_channel || null,
    };
  };

  /**
   * 2. Atomic & Idempotent: releaseOrderFunds
   * Called when order is marked SELESAI (buyer confirmation / fulfillment complete).
   */
  const releaseOrderFunds = async (
    orderId: string,
    actorId: string
  ): Promise<{ ok: boolean; idempotent: boolean; ledgerStatus: OrderLedgerStatus }> => {
    const row = await getPaymentRow(orderId);
    if (!row) throw new Error('ORDER_NOT_FOUND');

    const currentLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
    if (currentLedger !== 'HELD') {
      return { ok: true, idempotent: true, ledgerStatus: currentLedger };
    }

    const nowIso = new Date().toISOString();
    const upd = await dbRun(
      `UPDATE marketplace_payments
       SET fulfillment_status = 'selesai',
           ledger_status = 'POSTED',
           updated_at = ?
       WHERE order_id = ? AND ledger_status = 'HELD'`,
      [nowIso, orderId]
    );

    if (upd.changes === 0) {
      const latest = await getPaymentRow(orderId);
      return {
        ok: true,
        idempotent: true,
        ledgerStatus: ((latest?.ledger_status || currentLedger) as OrderLedgerStatus),
      };
    }

    // Move platform_cash_ledger PENDING -> POSTED
    await dbRun(
      `UPDATE platform_cash_ledger
       SET status = 'POSTED'
       WHERE order_id = ? AND entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING'`,
      [orderId]
    );

    // Move seller_wallets pending -> available + paired mutations
    const unitId = row.seller_unit_id || row.seller_uid || '';
    const unitTier = normalizeUnitTier(row.unit_tier);
    const sellerNetRp = Math.max(
      0,
      Number(row.seller_net_amount_rp ?? row.subtotal_amount_rp ?? row.subtotal ?? 0)
    );
    if (unitId && sellerNetRp > 0) {
      await ensureSellerWalletRow(unitId, unitTier, nowIso);
      await dbRun(
        `UPDATE seller_wallets
         SET pending_balance_rp = MAX(0, pending_balance_rp - ?),
             available_balance_rp = available_balance_rp + ?,
             updated_at = ?
         WHERE unit_id = ?`,
        [sellerNetRp, sellerNetRp, nowIso, unitId]
      );
      await dbRun(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'DEBIT', ?, ?, ?)`,
        [
          `wm_${crypto.randomBytes(10).toString('hex')}`,
          unitId,
          orderId,
          sellerNetRp,
          `Pelepasan dana tertahan pesanan ${orderId} (oleh ${sanitizeText(actorId, 60)})`,
          nowIso,
        ]
      );
      await dbRun(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'AVAILABLE', 'CREDIT', ?, ?, ?)`,
        [
          `wm_${crypto.randomBytes(10).toString('hex')}`,
          unitId,
          orderId,
          sellerNetRp,
          `Saldo siap cair dari pesanan selesai ${orderId}`,
          nowIso,
        ]
      );
    }

    return { ok: true, idempotent: false, ledgerStatus: 'POSTED' };
  };

  /**
   * 3. Atomic & Idempotent: reverseOrderFunds
   * Called when a HELD paid order is CANCELLED / REFUNDED before completion.
   */
  const reverseOrderFunds = async (
    orderId: string,
    reason: string,
    actorId: string
  ): Promise<{ ok: boolean; idempotent: boolean; ledgerStatus: OrderLedgerStatus }> => {
    const row = await getPaymentRow(orderId);
    if (!row) throw new Error('ORDER_NOT_FOUND');

    const currentLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
    if (currentLedger !== 'HELD') {
      return { ok: true, idempotent: true, ledgerStatus: currentLedger };
    }

    const nowIso = new Date().toISOString();
    const cleanReason = sanitizeText(reason || 'Pesanan dibatalkan / direfund sebelum selesai', 240);
    const upd = await dbRun(
      `UPDATE marketplace_payments
       SET ledger_status = 'REVERSED',
           status = 'dibatalkan',
           updated_at = ?
       WHERE order_id = ? AND ledger_status = 'HELD'`,
      [nowIso, orderId]
    );

    if (upd.changes === 0) {
      const latest = await getPaymentRow(orderId);
      return {
        ok: true,
        idempotent: true,
        ledgerStatus: ((latest?.ledger_status || currentLedger) as OrderLedgerStatus),
      };
    }

    // Mark original COMMISSION_CREDIT entries VOID (never delete!) & append COMMISSION_REVERSAL
    await dbRun(
      `UPDATE platform_cash_ledger
       SET status = 'VOID'
       WHERE order_id = ? AND entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING'`,
      [orderId]
    );

    const unitId = row.seller_unit_id || row.seller_uid || 'unknown_unit';
    const unitTier = normalizeUnitTier(row.unit_tier);
    const commissionRp = Math.max(0, Number(row.commission_amount_rp || 0));
    if (commissionRp > 0) {
      await dbRun(
        `INSERT INTO platform_cash_ledger (
          id, order_id, payment_ref_id, entry_type, amount_rp, status,
          source_unit_id, source_unit_tier, description, created_by, created_at
        ) VALUES (?, ?, ?, 'COMMISSION_REVERSAL', ?, 'VOID', ?, ?, ?, ?, ?)`,
        [
          `pcl_${crypto.randomBytes(10).toString('hex')}`,
          orderId,
          row.payment_ref_id || row.external_id || orderId,
          commissionRp,
          unitId,
          unitTier,
          `Reversal komisi pesanan ${orderId}: ${cleanReason}`,
          sanitizeText(actorId, 160),
          nowIso,
        ]
      );
    }

    // Deduct pending balance from unit wallet + append DEBIT mutation
    const sellerNetRp = Math.max(
      0,
      Number(row.seller_net_amount_rp ?? row.subtotal_amount_rp ?? row.subtotal ?? 0)
    );
    if (unitId && unitId !== 'unknown_unit' && sellerNetRp > 0) {
      await ensureSellerWalletRow(unitId, unitTier, nowIso);
      await dbRun(
        `UPDATE seller_wallets
         SET pending_balance_rp = MAX(0, pending_balance_rp - ?),
             updated_at = ?
         WHERE unit_id = ?`,
        [sellerNetRp, nowIso, unitId]
      );
      await dbRun(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'DEBIT', ?, ?, ?)`,
        [
          `wm_${crypto.randomBytes(10).toString('hex')}`,
          unitId,
          orderId,
          sellerNetRp,
          `Pembatalan/refund dana tertahan pesanan ${orderId}: ${cleanReason}`,
          nowIso,
        ]
      );
    }

    return { ok: true, idempotent: false, ledgerStatus: 'REVERSED' };
  };

  const updatePaymentStatusStrict = async (
    row: PaymentRow,
    nextStatus: GatewayOrderStatus,
    paidAt?: string | null,
    paymentChannel?: string | null,
    paymentRefId?: string | null,
    actorId = 'system'
  ): Promise<{
    changed: boolean;
    status: GatewayOrderStatus;
    paidAt: string | null;
    paymentChannel: string | null;
    ledgerStatus: OrderLedgerStatus;
  }> => {
    // Delegate all transitions to 'lunas' through atomic idempotent finalizeOrderPaid
    if (nextStatus === 'lunas') {
      const fin = await finalizeOrderPaid(
        row.order_id,
        paymentChannel,
        paymentRefId || row.external_id || row.order_id,
        actorId,
        paidAt
      );
      return {
        changed: !fin.idempotent,
        status: fin.status,
        paidAt: fin.paidAt,
        paymentChannel: fin.paymentChannel,
        ledgerStatus: fin.ledgerStatus,
      };
    }

    const currentStatus = row.status as GatewayOrderStatus;
    const cleanChannel = paymentChannel ? sanitizeText(paymentChannel, 80) : null;
    if (!canTransitionPaymentStatus(currentStatus, nextStatus)) {
      return {
        changed: false,
        status: currentStatus,
        paidAt: row.paid_at,
        paymentChannel: row.payment_channel || null,
        ledgerStatus: ((row.ledger_status || 'NONE') as OrderLedgerStatus),
      };
    }
    const now = new Date().toISOString();
    const resolvedChannel = cleanChannel || row.payment_channel || null;
    await dbRun(
      `UPDATE marketplace_payments
       SET status = ?,
           payment_channel = COALESCE(?, payment_channel),
           updated_at = ?
       WHERE order_id = ? AND status = ?`,
      [nextStatus, cleanChannel, now, row.order_id, currentStatus]
    );
    return {
      changed: true,
      status: nextStatus,
      paidAt: row.paid_at,
      paymentChannel: resolvedChannel,
      ledgerStatus: ((row.ledger_status || 'NONE') as OrderLedgerStatus),
    };
  };

  const refreshRowFromGateway = async (
    row: PaymentRow,
    env: ReturnType<typeof getGatewayEnv>
  ): Promise<{
    status: GatewayOrderStatus;
    paidAt: string | null;
    paymentChannel: string | null;
    ledgerStatus: OrderLedgerStatus;
  }> => {
    let currentStatus = row.status as GatewayOrderStatus;
    let paidAt = row.paid_at;
    let paymentChannel = row.payment_channel || null;
    let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;

    if (row.provider === 'xendit' && env.xenditConfigured && row.external_id) {
      const authHeader =
        'Basic ' + Buffer.from(`${env.xenditSecretKey}:`, 'utf8').toString('base64');
      try {
        const gwRes = await fetch(
          `https://api.xendit.co/v2/invoices/${encodeURIComponent(row.external_id)}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json', Authorization: authHeader },
            signal: AbortSignal.timeout(10000),
          }
        );
        if (gwRes.ok) {
          const gwJson: any = await gwRes.json();
          const match = verifyXenditWebhookMatch(row, gwJson);
          if (match.ok) {
            const refId = sanitizeText(gwJson.payment_id || gwJson.id || row.external_id, 160);
            const updated = await updatePaymentStatusStrict(
              row,
              match.mappedStatus,
              'paidAt' in match ? match.paidAt : null,
              'paymentChannel' in match ? match.paymentChannel : null,
              refId,
              'xendit_status_sync'
            );
            currentStatus = updated.status;
            paidAt = updated.paidAt;
            paymentChannel = updated.paymentChannel;
            ledgerStatus = updated.ledgerStatus;
          }
        }
      } catch {
        // Keep verified server state if upstream unreachable
      }
    } else if (row.provider === 'midtrans' && env.midtransConfigured) {
      const baseApi = env.midtransIsProd
        ? `https://api.midtrans.com/v2/${encodeURIComponent(row.order_id)}/status`
        : `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(row.order_id)}/status`;
      const authHeader =
        'Basic ' + Buffer.from(`${env.midtransServerKey}:`, 'utf8').toString('base64');
      try {
        const gwRes = await fetch(baseApi, {
          method: 'GET',
          headers: { Accept: 'application/json', Authorization: authHeader },
          signal: AbortSignal.timeout(10000),
        });
        if (gwRes.ok) {
          const gwJson: any = await gwRes.json();
          const match = verifyMidtransWebhookMatch(row, gwJson);
          if (match.ok) {
            const paymentType = sanitizeText(gwJson.payment_type || '', 40).replace(/_/g, ' ');
            const refId = sanitizeText(gwJson.transaction_id || row.order_id, 160);
            const updated = await updatePaymentStatusStrict(
              row,
              match.mappedStatus,
              null,
              paymentType || null,
              refId,
              'midtrans_status_sync'
            );
            currentStatus = updated.status;
            paidAt = updated.paidAt;
            paymentChannel = updated.paymentChannel;
            ledgerStatus = updated.ledgerStatus;
          }
        }
      } catch {
        // Keep verified server state if upstream unreachable
      }
    }

    // Auto-expire overdue unpaid orders
    if (
      currentStatus === 'menunggu_pembayaran' &&
      Number.isFinite(new Date(row.expires_at).getTime()) &&
      new Date(row.expires_at).getTime() <= Date.now()
    ) {
      const updated = await updatePaymentStatusStrict(
        { ...row, status: currentStatus },
        'kedaluwarsa'
      );
      currentStatus = updated.status;
      ledgerStatus = updated.ledgerStatus;
    }

    return { status: currentStatus, paidAt, paymentChannel, ledgerStatus };
  };

  const serializeOrderSnapshot = (row: PaymentRow, overrides?: Partial<{
    paymentStatus: GatewayOrderStatus;
    fulfillmentStatus: FulfillmentStatus;
    ledgerStatus: OrderLedgerStatus;
    paidAt: string | null;
    paymentChannel: string | null;
  }>) => {
    const paymentStatus = overrides?.paymentStatus ?? (row.status as GatewayOrderStatus);
    const fulfillmentStatus = overrides?.fulfillmentStatus ?? ((row.fulfillment_status as FulfillmentStatus) || 'menunggu');
    const ledgerStatus = overrides?.ledgerStatus ?? ((row.ledger_status || 'NONE') as OrderLedgerStatus);
    const subtotalAmountRp = Number(row.subtotal_amount_rp ?? row.subtotal ?? 0);
    const shippingAmountRp = Number(row.shipping_amount_rp ?? row.shipping_fee ?? 0);
    const gatewayFeeRp = Number(row.gateway_fee_rp ?? 0);
    const grossAmountRp = Number(row.gross_amount_rp ?? row.total_amount ?? subtotalAmountRp);
    const commissionPct = Number(row.commission_percent_snapshot ?? 0);
    const commissionAmountRp = Number(row.commission_amount_rp ?? 0);
    const sellerNetAmountRp = Number(row.seller_net_amount_rp ?? subtotalAmountRp - commissionAmountRp);
    return {
      orderId: row.order_id,
      provider: row.provider,
      method: row.method,
      unit_tier: normalizeUnitTier(row.unit_tier),
      subtotal_amount_rp: subtotalAmountRp,
      shipping_amount_rp: shippingAmountRp,
      gateway_fee_rp: gatewayFeeRp,
      gross_amount_rp: grossAmountRp,
      commission_percent_snapshot: commissionPct,
      commission_amount_rp: commissionAmountRp,
      seller_net_amount_rp: sellerNetAmountRp,
      payment_channel: overrides?.paymentChannel ?? row.payment_channel ?? '',
      payment_ref_id: row.payment_ref_id || row.external_id || '',
      ledger_status: ledgerStatus,
      totalAmount: grossAmountRp,
      uniqueCode: row.unique_code,
      paymentStatus,
      fulfillmentStatus,
      status: computeEffectiveOrderStatus(paymentStatus, fulfillmentStatus),
      paymentUrl: row.payment_url || '',
      paymentChannel: overrides?.paymentChannel ?? row.payment_channel ?? '',
      expiresAt: row.expires_at,
      paidAt: overrides?.paidAt ?? row.paid_at ?? null,
      gatewayVerified: true,
    };
  };

  // Public-safe capability endpoint (never exposes secrets; webhook details restricted to developer)
  app.get('/api/marketplace/payment/config-status', requireAuth, async (req, res) => {
    const env = getGatewayEnv();
    const callerIsDev = isCallerAdmin(req.authUser);
    const appBase = isSafeRedirectBaseUrl(process.env.APP_URL).replace(/\/+$/, '');
    const xenditWebhookUrl =
      callerIsDev && appBase ? `${appBase}/api/marketplace/payment/webhook/xendit` : '';
    const commissionSettings = await getCommissionSettings();
    return res.json({
      ok: true,
      activeProvider: env.activeProvider,
      providers: {
        xendit: {
          configured: env.xenditConfigured,
          isProduction: env.xenditIsProd,
          ...(callerIsDev
            ? {
                webhookConfigured: Boolean(env.xenditCallbackToken),
                webhookUrl: xenditWebhookUrl,
              }
            : {}),
        },
        midtrans: {
          configured: env.midtransConfigured,
          isProduction: env.midtransIsProd,
        },
      },
      commissionSettings,
    });
  });

  // Read active commission rules (authenticated)
  app.get('/api/marketplace/payment/settings', requireAuth, async (_req, res) => {
    try {
      const settings = await getCommissionSettings();
      return res.json({ ok: true, settings });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal memuat aturan komisi.' });
    }
  });

  // Update commission rules (Developer / Admin Utama only)
  app.put('/api/marketplace/payment/settings', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      if (!isCallerAdmin(user)) {
        return res.status(403).json({
          ok: false,
          error: 'Hanya Admin atau Developer yang berwenang mengubah aturan komisi dan pembayaran.',
        });
      }
      const body = req.body || {};
      const pctNum = Number(body.commission_percent);
      if (!Number.isFinite(pctNum) || pctNum < 0 || pctNum > 25) {
        return res.status(400).json({
          ok: false,
          error: 'Persentase komisi harus antara 0% sampai 25%.',
        });
      }
      const capNum = Number(body.commission_cap_rp ?? 0);
      if (!Number.isFinite(capNum) || !Number.isInteger(capNum) || capNum < 0 || capNum > 100_000_000) {
        return res.status(400).json({
          ok: false,
          error: 'Batas maksimal komisi harus bilangan bulat >= 0 (0 = tanpa batas).',
        });
      }
      const exemptPc = Boolean(body.exempt_pc_unit);
      const feePayer: GatewayFeePayer =
        body.gateway_fee_payer === 'seller' ? 'seller' : 'buyer';
      const nowIso = new Date().toISOString();

      await dbRun(
        `INSERT INTO marketplace_payment_settings (
          id, commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
        ) VALUES ('official', ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          commission_percent = excluded.commission_percent,
          commission_cap_rp = excluded.commission_cap_rp,
          exempt_pc_unit = excluded.exempt_pc_unit,
          gateway_fee_payer = excluded.gateway_fee_payer,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at`,
        [Math.round(pctNum * 100) / 100, capNum, exemptPc ? 1 : 0, feePayer, user.uid, nowIso]
      );

      return res.json({
        ok: true,
        settings: {
          commission_percent: Math.round(pctNum * 100) / 100,
          commission_cap_rp: capNum,
          exempt_pc_unit: exemptPc,
          gateway_fee_payer: feePayer,
          updated_by: user.uid,
          updated_at: nowIso,
        },
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan aturan komisi.' });
    }
  });

  // Create payment transaction (Xendit Invoice primary temporary gateway / Midtrans secondary / Manual)
  app.post('/api/marketplace/payment/create', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const body = req.body || {};

      const orderId = sanitizeText(body.orderId, 80);
      const itemId = sanitizeText(body.itemId, 160);
      const itemTitle = sanitizeText(body.itemTitle, 160);
      const sellerUid = sanitizeText(body.sellerUid || '', 160) || null;
      const methodRaw = sanitizeText(body.method, 40) as PaymentMethodId;
      const buyerName = sanitizeText(body.buyerName || user.email || 'Pembeli Caruban Core', 120);
      const buyerEmail = normalizeEmailOrEmpty(body.buyerEmail || user.email || '');
      const buyerPhone = sanitizeText(body.buyerPhone || '', 30).replace(/[^\d+]/g, '');

      const allowedMethods: PaymentMethodId[] = [
        'xendit',
        'midtrans',
        'qris',
        'bank_transfer',
        'ewallet',
        'cod',
        'cash_on_pickup',
      ];
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Format Order ID tidak valid.' });
      }
      if (!itemId || !itemTitle) {
        return res.status(400).json({ ok: false, error: 'Data produk tidak lengkap.' });
      }
      if (!allowedMethods.includes(methodRaw)) {
        return res.status(400).json({ ok: false, error: 'Metode pembayaran tidak didukung.' });
      }
      const poPolicyCheck = validateCreateOrderMethodPolicy({
        method: methodRaw,
        isPreOrder: Boolean(body.isPreOrder),
      });
      if ('error' in poPolicyCheck) {
        return res.status(400).json({ ok: false, error: poPolicyCheck.error });
      }
      if (buyerName.length < 2) {
        return res.status(400).json({ ok: false, error: 'Nama pembeli minimal 2 karakter.' });
      }
      if (buyerPhone.replace(/[^\d]/g, '').length < 6) {
        return res.status(400).json({ ok: false, error: 'Nomor WhatsApp pembeli tidak valid.' });
      }

      // Block duplicate / overwrite of existing orderId
      const existing = await getPaymentRow(orderId);
      if (existing) {
        return res.status(409).json({
          ok: false,
          error: 'Order ID sudah terdaftar. Silakan buat ulang tagihan baru.',
        });
      }

      const unitPrice = parseStrictNonNegativeInt(body.unitPrice);
      const quantity = parseStrictNonNegativeInt(body.quantity);
      const shippingFee = parseStrictNonNegativeInt(body.shippingFee ?? 0);

      if (unitPrice === null || unitPrice > 1_000_000_000) {
        return res.status(400).json({ ok: false, error: 'Harga satuan tidak valid (harus bilangan bulat).' });
      }
      if (quantity === null || quantity < 1 || quantity > 1000) {
        return res.status(400).json({ ok: false, error: 'Jumlah pembelian harus 1 - 1000.' });
      }
      if (shippingFee === null || shippingFee > 50_000_000) {
        return res.status(400).json({ ok: false, error: 'Biaya pengiriman tidak valid.' });
      }

      const unitTier = normalizeUnitTier(body.unitTier || body.unit_tier || body.tingkat);
      const sellerUnitId = sanitizeText(body.sellerUnitId || body.seller_unit_id || sellerUid || '', 160) || sellerUid;
      const commissionSettings = await getCommissionSettings();

      const subtotal = unitPrice * quantity;
      const needsUniqueCode =
        subtotal > 0 && (methodRaw === 'bank_transfer' || methodRaw === 'ewallet');
      const uniqueCode = needsUniqueCode ? crypto.randomInt(100, 999) : 0;
      const snapshot = calculateCommissionSnapshot({
        subtotalAmountRp: subtotal,
        shippingAmountRp: shippingFee,
        uniqueCodeRp: uniqueCode,
        method: methodRaw,
        unitTier,
        settings: commissionSettings,
      });
      const totalAmount = snapshot.gross_amount_rp;

      if (methodRaw === 'xendit' && totalAmount < XENDIT_MIN_IDR_AMOUNT) {
        return res.status(400).json({
          ok: false,
          error: `Pembayaran Xendit membutuhkan minimal nominal Rp ${XENDIT_MIN_IDR_AMOUNT.toLocaleString('id-ID')}.`,
        });
      }
      if (methodRaw === 'midtrans' && totalAmount <= 0) {
        return res.status(400).json({
          ok: false,
          error: 'Pembayaran otomatis membutuhkan nominal lebih dari Rp 0.',
        });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

      const env = getGatewayEnv();
      const appUrl = isSafeRedirectBaseUrl(process.env.APP_URL);

      let resolvedExpiresAt = expiresAt;
      let provider: 'xendit' | 'midtrans' | 'manual' = 'manual';
      let paymentUrl = '';
      let snapToken = '';
      let externalId = '';
      let warningMessage = '';

      // 1) Primary Temporary Automated Gateway: Xendit Invoice
      if (methodRaw === 'xendit') {
        if (!env.xenditConfigured) {
          return res.status(503).json({
            ok: false,
            error:
              'Gateway Xendit belum aktif di server. Minta Admin mengatur XENDIT_SECRET_KEY dan XENDIT_CALLBACK_TOKEN terlebih dahulu, atau pilih metode pembayaran manual sementara.',
          });
        }
        const authHeader =
          'Basic ' + Buffer.from(`${env.xenditSecretKey}:`, 'utf8').toString('base64');
        const xenditPayload = buildXenditInvoicePayload({
          orderId,
          itemTitle,
          unitPrice,
          quantity,
          shippingFee,
          gatewayFeeRp: snapshot.gateway_fee_rp,
          totalAmount,
          buyerName,
          buyerEmail,
          buyerPhone,
          appUrl,
        });

        try {
          const gwRes = await fetch('https://api.xendit.co/v2/invoices', {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: authHeader,
              'Idempotency-Key': orderId,
            },
            body: JSON.stringify(xenditPayload),
            signal: AbortSignal.timeout(12000),
          });
          const gwJson: any = await gwRes.json().catch(() => ({}));
          const verifiedUrl = isStrictHttpsUrl(gwJson?.invoice_url);
          if (gwRes.ok && verifiedUrl && gwJson?.id) {
            provider = 'xendit';
            paymentUrl = verifiedUrl;
            externalId = sanitizeText(gwJson.id, 160);
            if (typeof gwJson.expiry_date === 'string' && Number.isFinite(Date.parse(gwJson.expiry_date))) {
              resolvedExpiresAt = new Date(gwJson.expiry_date).toISOString();
            }
          } else {
            return res.status(502).json({
              ok: false,
              error:
                sanitizeText(gwJson?.message, 200) ||
                'Gateway Xendit menolak pembuatan invoice. Periksa data pesanan atau coba lagi.',
            });
          }
        } catch {
          return res.status(502).json({
            ok: false,
            error: 'Koneksi ke Xendit gagal atau timeout. Silakan coba beberapa saat lagi.',
          });
        }
      }

      // 2) Secondary Automated Gateway: Midtrans Snap
      if (methodRaw === 'midtrans') {
        if (!env.midtransConfigured) {
          return res.status(503).json({
            ok: false,
            error:
              'Gateway Midtrans belum aktif di server. Gunakan Xendit sebagai gateway utama sementara atau metode pembayaran manual.',
          });
        }
        const baseApi = env.midtransIsProd
          ? 'https://app.midtrans.com/snap/v1/transactions'
          : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
        const authHeader =
          'Basic ' + Buffer.from(`${env.midtransServerKey}:`, 'utf8').toString('base64');

        const midtransPayload: Record<string, any> = {
          transaction_details: {
            order_id: orderId,
            gross_amount: totalAmount,
          },
          item_details: [
            {
              id: itemId.slice(0, 50),
              price: unitPrice,
              quantity,
              name: itemTitle.slice(0, 50),
            },
          ],
          customer_details: {
            first_name: buyerName.slice(0, 50),
            ...(buyerEmail ? { email: buyerEmail } : {}),
            ...(buyerPhone ? { phone: buyerPhone } : {}),
          },
          expiry: {
            unit: 'hours',
            duration: 24,
          },
        };
        if (shippingFee > 0) {
          midtransPayload.item_details.push({
            id: 'SHIPPING',
            price: shippingFee,
            quantity: 1,
            name: 'Ongkos Kirim',
          });
        }
        if (snapshot.gateway_fee_rp > 0) {
          midtransPayload.item_details.push({
            id: 'GATEWAY_FEE',
            price: snapshot.gateway_fee_rp,
            quantity: 1,
            name: 'Biaya Layanan',
          });
        }
        if (appUrl) {
          midtransPayload.callbacks = {
            finish: `${appUrl.replace(/\/+$/, '')}/marketplace?order=${encodeURIComponent(orderId)}`,
          };
        }

        try {
          const gwRes = await fetch(baseApi, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: authHeader,
            },
            body: JSON.stringify(midtransPayload),
            signal: AbortSignal.timeout(12000),
          });
          const gwJson: any = await gwRes.json().catch(() => ({}));
          const verifiedUrl = isStrictHttpsUrl(gwJson?.redirect_url);
          if (gwRes.ok && verifiedUrl) {
            provider = 'midtrans';
            paymentUrl = verifiedUrl;
            snapToken = String(gwJson.token || '').slice(0, 200);
            externalId = orderId;
          } else {
            return res.status(502).json({
              ok: false,
              error:
                sanitizeText(gwJson?.error_messages?.[0], 200) ||
                'Gateway Midtrans sedang tidak merespons. Silakan gunakan Xendit atau metode manual.',
            });
          }
        } catch {
          return res.status(502).json({
            ok: false,
            error: 'Koneksi ke Midtrans gagal atau timeout. Silakan gunakan Xendit atau coba lagi.',
          });
        }
      }

      if (provider === 'manual' && env.xenditConfigured && methodRaw !== 'cod') {
        warningMessage =
          'Pembayaran manual memerlukan unggah bukti bayar dan verifikasi penjual. Untuk verifikasi otomatis, pilih Xendit.';
      }

      const initialStatus: GatewayOrderStatus = 'menunggu_pembayaran';

      await insertPaymentRow({
        order_id: orderId,
        buyer_uid: user.uid,
        seller_uid: sellerUid,
        seller_unit_id: sellerUnitId,
        unit_tier: snapshot.unit_tier,
        item_id: itemId,
        item_title: itemTitle,
        provider,
        method: methodRaw,
        subtotal,
        shipping_fee: shippingFee,
        unique_code: uniqueCode,
        total_amount: totalAmount,
        subtotal_amount_rp: snapshot.subtotal_amount_rp,
        shipping_amount_rp: snapshot.shipping_amount_rp,
        gateway_fee_rp: snapshot.gateway_fee_rp,
        gross_amount_rp: snapshot.gross_amount_rp,
        commission_percent_snapshot: snapshot.commission_percent_snapshot,
        commission_amount_rp: snapshot.commission_amount_rp,
        seller_net_amount_rp: snapshot.seller_net_amount_rp,
        payment_ref_id: externalId || null,
        ledger_status: 'NONE',
        status: initialStatus,
        payment_url: paymentUrl || null,
        external_id: externalId || null,
        snap_token: snapToken || null,
        payment_channel: methodRaw,
        fulfillment_status: 'menunggu',
        expires_at: resolvedExpiresAt,
        paid_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      return res.status(201).json({
        ok: true,
        orderId,
        provider,
        method: methodRaw,
        unit_tier: snapshot.unit_tier,
        subtotal,
        shippingFee,
        uniqueCode,
        totalAmount,
        subtotal_amount_rp: snapshot.subtotal_amount_rp,
        shipping_amount_rp: snapshot.shipping_amount_rp,
        gateway_fee_rp: snapshot.gateway_fee_rp,
        gross_amount_rp: snapshot.gross_amount_rp,
        commission_percent_snapshot: snapshot.commission_percent_snapshot,
        commission_amount_rp: snapshot.commission_amount_rp,
        seller_net_amount_rp: snapshot.seller_net_amount_rp,
        payment_channel: methodRaw,
        payment_ref_id: externalId || '',
        ledger_status: 'NONE',
        status: initialStatus,
        paymentUrl: paymentUrl || '',
        snapToken: snapToken || '',
        externalId: externalId || '',
        expiresAt: resolvedExpiresAt,
        warning: warningMessage || undefined,
      });
    } catch (err: any) {
      if (String(err?.message || '').includes('UNIQUE constraint')) {
        return res.status(409).json({
          ok: false,
          error: 'Order ID sudah digunakan. Silakan buat ulang pesanan.',
        });
      }
      console.error('Marketplace payment create error:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: 'Gagal membuat transaksi pembayaran. Silakan coba kembali.',
      });
    }
  });

  // Check payment status (verifies buyer, seller, or admin; queries Xendit/Midtrans securely)
  app.get('/api/marketplace/payment/status/:orderId', requireAuth, async (req, res) => {
    try {
      const orderId = sanitizeText(req.params.orderId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Order ID tidak valid.' });
      }

      const row = await getPaymentRow(orderId);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan di server.' });
      }

      const user = req.authUser!;
      const isBuyer = row.buyer_uid === user.uid;
      const isSeller = Boolean(row.seller_uid && row.seller_uid === user.uid);
      if (!isBuyer && !isSeller && !isCallerDeveloper(user)) {
        return res
          .status(403)
          .json({ ok: false, error: 'Anda tidak berwenang melihat transaksi ini.' });
      }

      const env = getGatewayEnv();
      const refreshed = await refreshRowFromGateway(row, env);
      const serialized = serializeOrderSnapshot(row, {
        paymentStatus: refreshed.status,
        ledgerStatus: refreshed.ledgerStatus,
        paidAt: refreshed.paidAt,
        paymentChannel: refreshed.paymentChannel,
      });

      return res.json({
        ok: true,
        ...serialized,
        updatedAt: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error('Marketplace payment status error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memeriksa status pembayaran.' });
    }
  });

  // Cancel unpaid order (expires Xendit invoice when active; blocks canceling paid orders)
  app.post('/api/marketplace/payment/cancel/:orderId', requireAuth, async (req, res) => {
    try {
      const orderId = sanitizeText(req.params.orderId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Order ID tidak valid.' });
      }

      const row = await getPaymentRow(orderId);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan di server.' });
      }

      const user = req.authUser!;
      const isBuyer = row.buyer_uid === user.uid;
      const isSeller = Boolean(row.seller_uid && row.seller_uid === user.uid);
      if (!isBuyer && !isSeller && !isCallerDeveloper(user)) {
        return res
          .status(403)
          .json({ ok: false, error: 'Anda tidak berwenang membatalkan transaksi ini.' });
      }

      if (row.status === 'dibatalkan') {
        return res.json({ ok: true, orderId, status: 'dibatalkan' });
      }
      if (!canTransitionPaymentStatus(row.status as GatewayOrderStatus, 'dibatalkan')) {
        return res.status(409).json({
          ok: false,
          error: `Transaksi dengan status "${row.status}" tidak dapat dibatalkan.`,
        });
      }

      const env = getGatewayEnv();
      if (row.provider === 'xendit' && env.xenditConfigured && row.external_id) {
        const authHeader =
          'Basic ' + Buffer.from(`${env.xenditSecretKey}:`, 'utf8').toString('base64');
        try {
          // Verify latest invoice status first so a freshly-paid invoice is never canceled
          const checkRes = await fetch(
            `https://api.xendit.co/v2/invoices/${encodeURIComponent(row.external_id)}`,
            {
              method: 'GET',
              headers: { Accept: 'application/json', Authorization: authHeader },
              signal: AbortSignal.timeout(10000),
            }
          );
          if (checkRes.ok) {
            const checkJson: any = await checkRes.json();
            const match = verifyXenditWebhookMatch(row, checkJson);
            if (match.ok && match.mappedStatus === 'lunas') {
              await updatePaymentStatusStrict(row, 'lunas');
              return res.status(409).json({
                ok: false,
                status: 'lunas',
                error: 'Invoice Xendit sudah dibayar LUNAS dan tidak dapat dibatalkan.',
              });
            }
          }
          await fetch(
            `https://api.xendit.co/invoices/${encodeURIComponent(row.external_id)}/expire!`,
            {
              method: 'POST',
              headers: { Accept: 'application/json', Authorization: authHeader },
              signal: AbortSignal.timeout(10000),
            }
          );
        } catch {
          // Proceed with local cancel only if upstream could not be reached
        }
      }

      const updated = await updatePaymentStatusStrict(row, 'dibatalkan');
      return res.json({
        ok: true,
        orderId,
        status: updated.status,
      });
    } catch (err: any) {
      console.error('Marketplace payment cancel error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal membatalkan transaksi.' });
    }
  });

  // Xendit webhook callback (timing-safe callback token + row/amount/currency/id/state verified)
  app.post('/api/marketplace/payment/webhook/xendit', async (req, res) => {
    try {
      const env = getGatewayEnv();
      if (!env.xenditCallbackToken) {
        return res.status(503).json({ ok: false, error: 'Xendit webhook belum dikonfigurasi.' });
      }
      const receivedToken = String(req.headers['x-callback-token'] || '');
      if (!receivedToken || !safeEqual(receivedToken, env.xenditCallbackToken)) {
        return res.status(403).json({ ok: false, error: 'Callback token tidak valid.' });
      }
      const body = req.body || {};
      const orderId = sanitizeText(body.external_id, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'External ID tidak valid.' });
      }

      const row = await getPaymentRow(orderId);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan.' });
      }

      const match = verifyXenditWebhookMatch(row, body);
      if (match.ok === false || 'reason' in match) {
        return res.status(422).json({ ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' });
      }

      const paymentRefId = sanitizeText(body.payment_id || body.id || row.external_id || orderId, 160);
      const updated = await updatePaymentStatusStrict(
        row,
        match.mappedStatus,
        'paidAt' in match ? match.paidAt : null,
        'paymentChannel' in match ? match.paymentChannel : null,
        paymentRefId,
        'xendit_webhook'
      );
      return res.json({
        ok: true,
        orderId,
        status: updated.status,
        ledger_status: updated.ledgerStatus,
        paymentChannel: updated.paymentChannel || '',
        paidAt: updated.paidAt || null,
        changed: updated.changed,
      });
    } catch (err: any) {
      console.error('Xendit webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Xendit.' });
    }
  });

  // Batch reconcile authoritative server payment ledger statuses for buyer/seller/admin
  app.post('/api/marketplace/payment/reconcile', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const rawIds: unknown[] = Array.isArray(req.body?.orderIds) ? req.body.orderIds : [];
      const orderIds = Array.from(
        new Set(
          rawIds
            .map((id) => sanitizeText(id, 80))
            .filter((id) => VALID_ID_RE.test(id))
        )
      ).slice(0, 50);
      if (orderIds.length === 0) {
        return res.json({ ok: true, orders: {} });
      }

      const placeholders = orderIds.map(() => '?').join(',');
      const rows: PaymentRow[] = await new Promise((resolve, reject) => {
        db.all(
          `SELECT * FROM marketplace_payments WHERE order_id IN (${placeholders})`,
          orderIds,
          (err, result) => (err ? reject(err) : resolve((result as PaymentRow[]) || []))
        );
      });

      const env = getGatewayEnv();
      const callerIsAdmin = isCallerDeveloper(user);
      const refreshGateway = Boolean(req.body?.refreshGateway);
      let gatewayChecksRemaining = refreshGateway ? 5 : 0;

      const orders: Record<string, any> = {};
      for (const row of rows) {
        const isBuyer = row.buyer_uid === user.uid;
        const isSeller = Boolean(row.seller_uid && row.seller_uid === user.uid);
        if (!isBuyer && !isSeller && !callerIsAdmin) continue;

        let paymentStatus = row.status as GatewayOrderStatus;
        let paidAt = row.paid_at;
        let paymentChannel = row.payment_channel || null;
        let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;

        const isAutomatedPending =
          (row.provider === 'xendit' || row.provider === 'midtrans') &&
          paymentStatus === 'menunggu_pembayaran';

        if (isAutomatedPending && gatewayChecksRemaining > 0) {
          gatewayChecksRemaining--;
          const refreshed = await refreshRowFromGateway(row, env);
          paymentStatus = refreshed.status;
          paidAt = refreshed.paidAt;
          paymentChannel = refreshed.paymentChannel;
          ledgerStatus = refreshed.ledgerStatus;
        } else if (
          paymentStatus === 'menunggu_pembayaran' &&
          Number.isFinite(new Date(row.expires_at).getTime()) &&
          new Date(row.expires_at).getTime() <= Date.now()
        ) {
          const expired = await updatePaymentStatusStrict(row, 'kedaluwarsa');
          paymentStatus = expired.status;
          ledgerStatus = expired.ledgerStatus;
        }

        orders[row.order_id] = serializeOrderSnapshot(row, {
          paymentStatus,
          ledgerStatus,
          paidAt,
          paymentChannel,
        });
      }

      return res.json({ ok: true, orders });
    } catch (err: any) {
      console.error('Marketplace payment reconcile error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal menyinkronkan status pembayaran.' });
    }
  });

  // Seller/Admin fulfillment progression strictly guarded by server-verified lunas payment
  app.post('/api/marketplace/payment/fulfill/:orderId', requireAuth, async (req, res) => {
    try {
      const orderId = sanitizeText(req.params.orderId, 80);
      const nextFulfillment = sanitizeText(req.body?.status, 30) as
        | 'diproses'
        | 'siap_diambil'
        | 'selesai';
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Order ID tidak valid.' });
      }
      if (
        nextFulfillment !== 'diproses' &&
        nextFulfillment !== 'siap_diambil' &&
        nextFulfillment !== 'selesai'
      ) {
        return res.status(400).json({ ok: false, error: 'Status pemrosesan tidak valid.' });
      }

      const row = await getPaymentRow(orderId);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan di server.' });
      }

      const user = req.authUser!;
      const isBuyer = row.buyer_uid === user.uid;
      const isSeller = Boolean(row.seller_uid && row.seller_uid === user.uid);
      const allowActor =
        nextFulfillment === 'selesai'
          ? isBuyer || isSeller || isCallerDeveloper(user)
          : isSeller || isCallerDeveloper(user);
      if (!allowActor) {
        return res.status(403).json({
          ok: false,
          error: 'Anda tidak berwenang memproses status pesanan ini.',
        });
      }

      if (row.status !== 'lunas') {
        return res.status(409).json({
          ok: false,
          error: 'Pesanan belum terverifikasi LUNAS di server sehingga belum dapat diproses.',
        });
      }

      // Allow buyer/admin to confirm 'selesai' directly from 'diproses', 'siap_diambil', or 'lunas'
      const curFulfill = row.fulfillment_status || 'menunggu';
      const canBuyerFinish =
        nextFulfillment === 'selesai' &&
        isBuyer &&
        (curFulfill === 'diproses' || curFulfill === 'siap_diambil' || curFulfill === 'menunggu');
      if (!canBuyerFinish && !canTransitionFulfillmentStatus(row.status, row.fulfillment_status, nextFulfillment)) {
        return res.status(409).json({
          ok: false,
          error: `Perubahan status ke "${nextFulfillment}" tidak sesuai urutan.`,
        });
      }

      const now = new Date().toISOString();
      await dbRun(
        `UPDATE marketplace_payments
         SET fulfillment_status = ?, updated_at = ?
         WHERE order_id = ? AND status = 'lunas'`,
        [nextFulfillment, now, orderId]
      );

      let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;
      if (nextFulfillment === 'selesai') {
        const released = await releaseOrderFunds(orderId, user.uid);
        ledgerStatus = released.ledgerStatus;
      }

      return res.json({
        ok: true,
        orderId,
        status: nextFulfillment,
        fulfillmentStatus: nextFulfillment,
        paymentStatus: 'lunas',
        ledger_status: ledgerStatus,
        updatedAt: now,
      });
    } catch (err: any) {
      console.error('Marketplace payment fulfill error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memperbarui status pemrosesan.' });
    }
  });

  // Midtrans webhook notification (SHA-512 signature + row/amount/state verified)
  app.post('/api/marketplace/payment/webhook/midtrans', async (req, res) => {
    try {
      const env = getGatewayEnv();
      if (!env.midtransServerKey) {
        return res.status(503).json({ ok: false, error: 'Midtrans webhook belum dikonfigurasi.' });
      }
      const body = req.body || {};
      const orderId = sanitizeText(body.order_id, 80);
      const statusCode = String(body.status_code ?? '');
      const grossAmount = String(body.gross_amount ?? '');
      const signatureKey = String(body.signature_key ?? '');

      if (!orderId || !statusCode || !grossAmount || !signatureKey) {
        return res.status(400).json({ ok: false, error: 'Payload webhook tidak lengkap.' });
      }

      const expectedSig = crypto
        .createHash('sha512')
        .update(`${orderId}${statusCode}${grossAmount}${env.midtransServerKey}`)
        .digest('hex');

      if (!safeEqual(expectedSig.toLowerCase(), signatureKey.toLowerCase())) {
        return res.status(403).json({ ok: false, error: 'Signature webhook tidak valid.' });
      }

      const row = await getPaymentRow(orderId);
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan.' });
      }

      const match = verifyMidtransWebhookMatch(row, body);
      if (match.ok === false || 'reason' in match) {
        return res.status(422).json({ ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' });
      }

      const paymentType = sanitizeText(body.payment_type || '', 40).replace(/_/g, ' ');
      const refId = sanitizeText(body.transaction_id || orderId, 160);
      const updated = await updatePaymentStatusStrict(
        row,
        match.mappedStatus,
        null,
        paymentType || null,
        refId,
        'midtrans_webhook'
      );
      return res.json({
        ok: true,
        orderId,
        status: updated.status,
        ledger_status: updated.ledgerStatus,
        paymentChannel: updated.paymentChannel || '',
        changed: updated.changed,
      });
    } catch (err: any) {
      console.error('Midtrans webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Midtrans.' });
    }
  });

  // Seller / Admin / Developer manual payment verification (QRIS / Bank Transfer / E-Wallet / COD)
  app.post('/api/marketplace/payment/verify-manual/:orderId', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const callerIsAdmin = isCallerDeveloper(user);
      const orderId = sanitizeText(req.params.orderId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Order ID tidak valid.' });
      }
      const body = req.body || {};
      let row = await getPaymentRow(orderId);
      let authoritativeProofUrl: string | null = null;
      const fsDb = getFirestore ? getFirestore() : null;
      const loadFirestoreOrder = async (): Promise<{ status: 'found'; data: any } | { status: 'missing' } | { status: 'unavailable' }> => {
        if (!fsDb) return { status: 'unavailable' };
        try {
          const snap = await fsDb.collection('marketplace_orders').doc(orderId).get();
          if (!snap?.exists) return { status: 'missing' };
          return { status: 'found', data: snap.data() || {} };
        } catch (fsErr: any) {
          console.warn('Firestore order lookup unavailable during manual verify:', fsErr?.message || fsErr);
          return { status: 'unavailable' };
        }
      };

      if (row) {
        if (
          !isAuthorizedManualVerifier({
            callerUid: user.uid,
            callerIsAdmin,
            orderSellerUid: row.seller_uid,
          })
        ) {
          return res.status(403).json({
            ok: false,
            error:
              'Hanya penjual terkait atau Developer yang berwenang memverifikasi pembayaran manual.',
          });
        }
        const fsOrder = await loadFirestoreOrder();
        if (fsOrder.status === 'found') {
          authoritativeProofUrl = sanitizeText(fsOrder.data.proofUrl || '', 1000);
        }
      } else {
        // Legacy fallback: only accept missing ledger rows verified directly from Firestore or synced by Developer
        const fsOrder = await loadFirestoreOrder();
        if (fsOrder.status === 'missing') {
          return res.status(404).json({ ok: false, error: 'Pesanan tidak ditemukan di database.' });
        }
        if (fsOrder.status === 'unavailable' && !callerIsAdmin) {
          return res.status(403).json({
            ok: false,
            error:
              'Transaksi belum tercatat di buku besar server. Hubungi Developer untuk sinkronisasi pesanan lama.',
          });
        }

        const sourceData = fsOrder.status === 'found' ? fsOrder.data : body;
        if (fsOrder.status === 'found') {
          const fsProvider = String(sourceData.paymentProvider || '').toLowerCase();
          if (fsProvider === 'xendit' || fsProvider === 'midtrans') {
            return res.status(409).json({
              ok: false,
              error: 'Pesanan gateway otomatis (Xendit/Midtrans) wajib diverifikasi melalui webhook/API gateway.',
            });
          }
          authoritativeProofUrl = sanitizeText(sourceData.proofUrl || '', 1000);
        }

        const subtotal = parseStrictNonNegativeInt(sourceData.subtotal);
        const sellerUid = sanitizeText(sourceData.sellerUid || '', 160);
        if (subtotal === null || !sellerUid) {
          return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan di server.' });
        }
        if (
          !isAuthorizedManualVerifier({
            callerUid: user.uid,
            callerIsAdmin,
            orderSellerUid: sellerUid,
          })
        ) {
          return res.status(403).json({
            ok: false,
            error:
              'Hanya penjual terkait atau Developer yang berwenang memverifikasi pembayaran manual.',
          });
        }
        const shippingFee = parseStrictNonNegativeInt(sourceData.shippingFee ?? 0) ?? 0;
        const uniqueCode = parseStrictNonNegativeInt(sourceData.uniqueCode ?? 0) ?? 0;
        const method = sanitizeText(sourceData.paymentMethod || sourceData.method || 'qris', 40) as PaymentMethodId;
        const unitTier = normalizeUnitTier(sourceData.unitTier || sourceData.unit_tier || 'PAC');
        const settings = await getCommissionSettings();
        const snap = calculateCommissionSnapshot({
          subtotalAmountRp: subtotal,
          shippingAmountRp: shippingFee,
          uniqueCodeRp: uniqueCode,
          method,
          unitTier,
          settings,
        });
        const nowIso = new Date().toISOString();
        await insertPaymentRow({
          order_id: orderId,
          buyer_uid: sanitizeText(sourceData.buyerUid || user.uid, 160),
          seller_uid: sellerUid,
          seller_unit_id: sanitizeText(sourceData.sellerUnitId || sellerUid, 160),
          unit_tier: unitTier,
          item_id: sanitizeText(sourceData.itemId || 'manual', 160),
          item_title: sanitizeText(sourceData.itemTitle || orderId, 160),
          provider: 'manual',
          method,
          subtotal,
          shipping_fee: shippingFee,
          unique_code: uniqueCode,
          total_amount: snap.gross_amount_rp,
          subtotal_amount_rp: snap.subtotal_amount_rp,
          shipping_amount_rp: snap.shipping_amount_rp,
          gateway_fee_rp: snap.gateway_fee_rp,
          gross_amount_rp: snap.gross_amount_rp,
          commission_percent_snapshot: snap.commission_percent_snapshot,
          commission_amount_rp: snap.commission_amount_rp,
          seller_net_amount_rp: snap.seller_net_amount_rp,
          payment_ref_id: null,
          ledger_status: 'NONE',
          status: 'menunggu_verifikasi',
          payment_url: null,
          external_id: null,
          snap_token: null,
          payment_channel: null,
          fulfillment_status: null,
          expires_at: new Date(Date.now() + 86400000).toISOString(),
          paid_at: null,
          created_at: nowIso,
          updated_at: nowIso,
        });
        row = await getPaymentRow(orderId);
      }
      if (!row) {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan.' });
      }
      if (row.provider === 'xendit' || row.provider === 'midtrans') {
        return res.status(409).json({
          ok: false,
          error: 'Pesanan gateway otomatis (Xendit/Midtrans) wajib diverifikasi melalui webhook/API gateway.',
        });
      }
      if (row.status !== 'lunas') {
        const verifyCheck = validateManualVerificationRequest({
          method: row.method,
          provider: row.provider,
          proofUrl: authoritativeProofUrl !== null ? authoritativeProofUrl : sanitizeText(body.proofUrl || '', 1000),
          settleOnComplete: Boolean(body.settleOnComplete),
        });
        if ('error' in verifyCheck) {
          return res.status(verifyCheck.status).json({ ok: false, error: verifyCheck.error });
        }
      }

      const channel = sanitizeText(body.paymentChannel || row.method || 'MANUAL', 80);
      const refId = sanitizeText(body.paymentRef || `MANUAL-${orderId}`, 160);
      const requestedFulfill = sanitizeText(body.fulfillmentStatus || '', 30);
      const fin = await finalizeOrderPaid(orderId, channel, refId, user.uid);
      if (
        (requestedFulfill === 'diproses' || requestedFulfill === 'siap_diambil') &&
        row.fulfillment_status !== 'selesai'
      ) {
        await dbRun(
          `UPDATE marketplace_payments SET fulfillment_status = 'diproses', updated_at = ? WHERE order_id = ? AND status = 'lunas'`,
          [new Date().toISOString(), orderId]
        );
      }
      const latest = await getPaymentRow(orderId);
      return res.json({
        ok: true,
        idempotent: fin.idempotent,
        ...(latest ? serializeOrderSnapshot(latest) : { orderId, status: fin.status, ledger_status: fin.ledgerStatus }),
      });
    } catch (err: any) {
      console.error('Manual verify error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memverifikasi pembayaran manual.' });
    }
  });

  // Reverse HELD order funds (Admin / Developer only)
  app.post('/api/marketplace/payment/reverse/:orderId', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      if (!isCallerAdmin(user)) {
        return res.status(403).json({
          ok: false,
          error: 'Hanya Admin atau Developer yang berwenang membatalkan/merefund dana tertahan.',
        });
      }
      const orderId = sanitizeText(req.params.orderId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return res.status(400).json({ ok: false, error: 'Order ID tidak valid.' });
      }
      const reason = sanitizeText(req.body?.reason || 'Dibatalkan/direfund oleh admin', 240);
      const rev = await reverseOrderFunds(orderId, reason, user.uid);
      return res.json({
        ok: true,
        orderId,
        idempotent: rev.idempotent,
        status: 'dibatalkan',
        ledger_status: rev.ledgerStatus,
      });
    } catch (err: any) {
      if (err?.message === 'ORDER_NOT_FOUND') {
        return res.status(404).json({ ok: false, error: 'Transaksi tidak ditemukan.' });
      }
      return res.status(500).json({ ok: false, error: 'Gagal membalikkan dana pesanan.' });
    }
  });

  // Admin/Developer: Platform Cash Ledger (Kas Masuk Caruban CORE)
  app.get('/api/marketplace/cash-ledger', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      if (!isCallerAdmin(user)) {
        return res.status(403).json({
          ok: false,
          error: 'Hanya Admin atau Developer yang dapat melihat Kas Caruban CORE.',
        });
      }
      const entries = await dbAll<any>(
        `SELECT * FROM platform_cash_ledger ORDER BY created_at DESC LIMIT 300`
      );
      const summaryRow = await dbGet<any>(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING' THEN amount_rp ELSE 0 END), 0) AS pending_rp,
           COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'POSTED' THEN amount_rp ELSE 0 END), 0) AS posted_rp,
           COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'VOID' THEN amount_rp ELSE 0 END), 0) AS void_rp,
           COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_REVERSAL' THEN amount_rp ELSE 0 END), 0) AS reversed_rp,
           COUNT(*) AS entries_count
         FROM platform_cash_ledger`
      );
      return res.json({
        ok: true,
        summary: {
          pending_rp: Number(summaryRow?.pending_rp || 0),
          posted_rp: Number(summaryRow?.posted_rp || 0),
          void_rp: Number(summaryRow?.void_rp || 0),
          reversed_rp: Number(summaryRow?.reversed_rp || 0),
          entries_count: Number(summaryRow?.entries_count || 0),
        },
        entries,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal memuat buku besar kas aplikasi.' });
    }
  });

  // Unit Wallet (unit pimpinan only sees own wallet; admin/dev can inspect any unitId)
  app.get('/api/marketplace/wallet', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const requestedUnitId = sanitizeText(req.query.unitId || '', 160);
      const targetUnitId =
        requestedUnitId && isCallerAdmin(user) ? requestedUnitId : user.uid;

      const wallet = await dbGet<any>(
        `SELECT * FROM seller_wallets WHERE unit_id = ?`,
        [targetUnitId]
      );
      const mutations = await dbAll<any>(
        `SELECT * FROM seller_wallet_mutations WHERE unit_id = ? ORDER BY created_at DESC LIMIT 100`,
        [targetUnitId]
      );
      const payouts = await dbAll<any>(
        `SELECT * FROM seller_payouts WHERE unit_id = ? ORDER BY created_at DESC LIMIT 50`,
        [targetUnitId]
      );
      return res.json({
        ok: true,
        wallet: wallet || {
          unit_id: targetUnitId,
          unit_tier: 'PAC',
          pending_balance_rp: 0,
          available_balance_rp: 0,
          total_withdrawn_rp: 0,
          updated_at: new Date().toISOString(),
        },
        mutations,
        payouts,
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal memuat data dompet unit.' });
    }
  });

  // Request unit balance withdrawal (seller_payouts)
  app.post('/api/marketplace/wallet/payouts', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const body = req.body || {};
      const amountRp = parseStrictNonNegativeInt(body.amount_rp);
      const bankName = sanitizeText(body.bank_name, 60);
      const accountNumber = sanitizeText(body.account_number, 60).replace(/[^\dA-Za-z-]/g, '');
      const accountHolder = sanitizeText(body.account_holder, 120);

      if (amountRp === null || amountRp < 10_000) {
        return res.status(400).json({
          ok: false,
          error: 'Minimal pengajuan tarik saldo adalah Rp 10.000.',
        });
      }
      if (bankName.length < 2 || accountNumber.length < 5 || accountHolder.length < 2) {
        return res.status(400).json({
          ok: false,
          error: 'Nama bank, nomor rekening, dan nama pemilik rekening wajib diisi lengkap.',
        });
      }

      const wallet = await dbGet<any>(
        `SELECT * FROM seller_wallets WHERE unit_id = ?`,
        [user.uid]
      );
      const available = Number(wallet?.available_balance_rp || 0);
      const reservedRow = await dbGet<any>(
        `SELECT COALESCE(SUM(amount_rp), 0) AS reserved_rp
         FROM seller_payouts
         WHERE unit_id = ? AND status IN ('REQUESTED', 'APPROVED')`,
        [user.uid]
      );
      const reserved = Number(reservedRow?.reserved_rp || 0);
      if (amountRp > available - reserved) {
        return res.status(409).json({
          ok: false,
          error: 'Saldo siap cair tidak mencukupi (memperhitungkan pengajuan yang sedang diproses).',
        });
      }

      const payoutId = `pay_${crypto.randomBytes(10).toString('hex')}`;
      const nowIso = new Date().toISOString();
      await dbRun(
        `INSERT INTO seller_payouts (
          id, unit_id, amount_rp, bank_name, account_number, account_holder,
          status, transfer_proof_url, processed_by, processed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'REQUESTED', NULL, NULL, NULL, ?)`,
        [payoutId, user.uid, amountRp, bankName, accountNumber, accountHolder, nowIso]
      );

      return res.status(201).json({
        ok: true,
        payout: {
          id: payoutId,
          unit_id: user.uid,
          amount_rp: amountRp,
          bank_name: bankName,
          account_number: accountNumber,
          account_holder: accountHolder,
          status: 'REQUESTED',
          transfer_proof_url: null,
          processed_by: null,
          processed_at: null,
          created_at: nowIso,
        },
      });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal mengajukan penarikan saldo.' });
    }
  });

  // Admin/Developer: list all payout requests
  app.get('/api/marketplace/payouts', requireAuth, async (req, res) => {
    try {
      if (!isCallerAdmin(req.authUser)) {
        return res.status(403).json({
          ok: false,
          error: 'Hanya Admin atau Developer yang berwenang melihat daftar penarikan saldo.',
        });
      }
      const payouts = await dbAll<any>(
        `SELECT * FROM seller_payouts ORDER BY created_at DESC LIMIT 200`
      );
      return res.json({ ok: true, payouts });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal memuat daftar penarikan saldo.' });
    }
  });

  // Admin/Developer: approve / mark PAID / reject payout request
  app.post('/api/marketplace/payouts/:id/process', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      if (!isCallerAdmin(user)) {
        return res.status(403).json({
          ok: false,
          error: 'Hanya Admin atau Developer yang berwenang memverifikasi penarikan saldo.',
        });
      }
      const payoutId = sanitizeText(req.params.id, 80);
      if (!VALID_ID_RE.test(payoutId)) {
        return res.status(400).json({ ok: false, error: 'ID penarikan tidak valid.' });
      }
      const nextStatus = sanitizeText(req.body?.status, 20).toUpperCase();
      if (nextStatus !== 'APPROVED' && nextStatus !== 'PAID' && nextStatus !== 'REJECTED') {
        return res.status(400).json({ ok: false, error: 'Status verifikasi tidak valid.' });
      }
      const rawProof = String(req.body?.transfer_proof_url || '').trim();
      const transferProofUrl = rawProof ? isStrictHttpsUrl(rawProof) : '';
      if (rawProof && !transferProofUrl) {
        return res.status(400).json({
          ok: false,
          error: 'Tautan bukti transfer harus menggunakan https://.',
        });
      }

      const payout = await dbGet<any>(`SELECT * FROM seller_payouts WHERE id = ?`, [payoutId]);
      if (!payout) {
        return res.status(404).json({ ok: false, error: 'Pengajuan penarikan tidak ditemukan.' });
      }
      if (payout.status === 'PAID' || payout.status === 'REJECTED') {
        return res.status(409).json({ ok: false, error: `Pengajuan sudah berstatus ${payout.status}.` });
      }

      const nowIso = new Date().toISOString();
      if (nextStatus === 'PAID') {
        const wallet = await dbGet<any>(
          `SELECT * FROM seller_wallets WHERE unit_id = ?`,
          [payout.unit_id]
        );
        if (!wallet || Number(wallet.available_balance_rp) < Number(payout.amount_rp)) {
          return res.status(409).json({
            ok: false,
            error: 'Saldo siap cair unit tidak mencukupi untuk mencairkan penarikan ini.',
          });
        }
        const updPayout = await dbRun(
          `UPDATE seller_payouts
           SET status = 'PAID',
               transfer_proof_url = COALESCE(NULLIF(?, ''), transfer_proof_url),
               processed_by = ?,
               processed_at = ?
           WHERE id = ? AND status IN ('REQUESTED', 'APPROVED')`,
          [transferProofUrl, user.uid, nowIso, payoutId]
        );
        if (updPayout.changes === 0) {
          return res.status(409).json({ ok: false, error: 'Pengajuan sudah diproses sebelumnya.' });
        }
        await dbRun(
          `UPDATE seller_wallets
           SET available_balance_rp = MAX(0, available_balance_rp - ?),
               total_withdrawn_rp = total_withdrawn_rp + ?,
               updated_at = ?
           WHERE unit_id = ?`,
          [payout.amount_rp, payout.amount_rp, nowIso, payout.unit_id]
        );
        await dbRun(
          `INSERT INTO seller_wallet_mutations (
            id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
          ) VALUES (?, ?, ?, 'AVAILABLE', 'DEBIT', ?, ?, ?)`,
          [
            `wm_${crypto.randomBytes(10).toString('hex')}`,
            payout.unit_id,
            payoutId,
            payout.amount_rp,
            `Pencairan saldo ke ${payout.bank_name} ${payout.account_number}`,
            nowIso,
          ]
        );
      } else {
        await dbRun(
          `UPDATE seller_payouts
           SET status = ?,
               transfer_proof_url = COALESCE(NULLIF(?, ''), transfer_proof_url),
               processed_by = ?,
               processed_at = ?
           WHERE id = ? AND status IN ('REQUESTED', 'APPROVED')`,
          [nextStatus, transferProofUrl, user.uid, nowIso, payoutId]
        );
      }

      const latest = await dbGet<any>(`SELECT * FROM seller_payouts WHERE id = ?`, [payoutId]);
      return res.json({ ok: true, payout: latest });
    } catch {
      return res.status(500).json({ ok: false, error: 'Gagal memproses pengajuan penarikan.' });
    }
  });
}
