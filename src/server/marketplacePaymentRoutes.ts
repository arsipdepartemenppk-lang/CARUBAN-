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
  | 'cod';

export type GatewayOrderStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_verifikasi'
  | 'lunas'
  | 'kedaluwarsa'
  | 'dibatalkan';

interface PaymentRow {
  order_id: string;
  buyer_uid: string;
  seller_uid: string | null;
  item_id: string;
  item_title: string;
  provider: string;
  method: string;
  subtotal: number;
  shipping_fee: number;
  unique_code: number;
  total_amount: number;
  status: string;
  payment_url: string | null;
  external_id: string | null;
  snap_token: string | null;
  expires_at: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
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
): { ok: true; mappedStatus: GatewayOrderStatus } | { ok: false; reason: string } {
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
  return { ok: true, mappedStatus };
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
    payload.success_redirect_url = `${cleanBase}/marketplace?order=${encodeURIComponent(input.orderId)}`;
    payload.failure_redirect_url = `${cleanBase}/marketplace?order=${encodeURIComponent(input.orderId)}`;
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

export function registerMarketplacePaymentRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler,
  db: sqlite3.Database
) {
  // Ensure server-side payment ledger table exists
  db.run(
    `CREATE TABLE IF NOT EXISTS marketplace_payments (
      order_id TEXT PRIMARY KEY,
      buyer_uid TEXT NOT NULL,
      seller_uid TEXT,
      item_id TEXT NOT NULL,
      item_title TEXT NOT NULL,
      provider TEXT NOT NULL,
      method TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      shipping_fee INTEGER NOT NULL,
      unique_code INTEGER NOT NULL,
      total_amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      payment_url TEXT,
      external_id TEXT,
      snap_token TEXT,
      expires_at TEXT NOT NULL,
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    () => {
      // Safe migration for existing databases missing seller_uid
      db.run(`ALTER TABLE marketplace_payments ADD COLUMN seller_uid TEXT`, () => {
        // Ignore duplicate-column error on already migrated DB
      });
    }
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

  const insertPaymentRow = (row: PaymentRow): Promise<void> =>
    new Promise((resolve, reject) => {
      db.run(
        `INSERT INTO marketplace_payments (
          order_id, buyer_uid, seller_uid, item_id, item_title, provider, method,
          subtotal, shipping_fee, unique_code, total_amount, status,
          payment_url, external_id, snap_token, expires_at, paid_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.order_id,
          row.buyer_uid,
          row.seller_uid,
          row.item_id,
          row.item_title,
          row.provider,
          row.method,
          row.subtotal,
          row.shipping_fee,
          row.unique_code,
          row.total_amount,
          row.status,
          row.payment_url,
          row.external_id,
          row.snap_token,
          row.expires_at,
          row.paid_at,
          row.created_at,
          row.updated_at,
        ],
        (err) => (err ? reject(err) : resolve())
      );
    });

  const updatePaymentStatusStrict = async (
    row: PaymentRow,
    nextStatus: GatewayOrderStatus,
    paidAt?: string | null
  ): Promise<{ changed: boolean; status: GatewayOrderStatus; paidAt: string | null }> => {
    const currentStatus = row.status as GatewayOrderStatus;
    if (!canTransitionPaymentStatus(currentStatus, nextStatus)) {
      return { changed: false, status: currentStatus, paidAt: row.paid_at };
    }
    const now = new Date().toISOString();
    const resolvedPaidAt = nextStatus === 'lunas' ? paidAt || now : row.paid_at;
    await new Promise<void>((resolve, reject) => {
      db.run(
        `UPDATE marketplace_payments
         SET status = ?, paid_at = COALESCE(?, paid_at), updated_at = ?
         WHERE order_id = ? AND status = ?`,
        [nextStatus, nextStatus === 'lunas' ? resolvedPaidAt : null, now, row.order_id, currentStatus],
        (err) => (err ? reject(err) : resolve())
      );
    });
    return { changed: true, status: nextStatus, paidAt: resolvedPaidAt };
  };

  // Public-safe capability endpoint (never exposes secrets; webhook details restricted to developer)
  app.get('/api/marketplace/payment/config-status', requireAuth, (req, res) => {
    const env = getGatewayEnv();
    const callerIsDev = isCallerDeveloper(req.authUser);
    const appBase = isSafeRedirectBaseUrl(process.env.APP_URL).replace(/\/+$/, '');
    const xenditWebhookUrl =
      callerIsDev && appBase ? `${appBase}/api/marketplace/payment/webhook/xendit` : '';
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
    });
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

      const subtotal = unitPrice * quantity;
      const needsUniqueCode =
        subtotal > 0 && (methodRaw === 'bank_transfer' || methodRaw === 'ewallet');
      const uniqueCode = needsUniqueCode ? crypto.randomInt(100, 999) : 0;
      const totalAmount = subtotal + shippingFee + uniqueCode;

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
        item_id: itemId,
        item_title: itemTitle,
        provider,
        method: methodRaw,
        subtotal,
        shipping_fee: shippingFee,
        unique_code: uniqueCode,
        total_amount: totalAmount,
        status: initialStatus,
        payment_url: paymentUrl || null,
        external_id: externalId || null,
        snap_token: snapToken || null,
        expires_at: expiresAt,
        paid_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      return res.status(201).json({
        ok: true,
        orderId,
        provider,
        method: methodRaw,
        subtotal,
        shippingFee,
        uniqueCode,
        totalAmount,
        status: initialStatus,
        paymentUrl: paymentUrl || '',
        snapToken: snapToken || '',
        externalId: externalId || '',
        expiresAt,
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
      if (!isBuyer && !isSeller && !isCallerAdmin(user)) {
        return res
          .status(403)
          .json({ ok: false, error: 'Anda tidak berwenang melihat transaksi ini.' });
      }

      const env = getGatewayEnv();
      let currentStatus = row.status as GatewayOrderStatus;
      let paidAt = row.paid_at;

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
              const updated = await updatePaymentStatusStrict(row, match.mappedStatus);
              currentStatus = updated.status;
              paidAt = updated.paidAt;
            }
          }
        } catch {
          // Keep verified server state if upstream unreachable
        }
      } else if (row.provider === 'midtrans' && env.midtransConfigured) {
        const baseApi = env.midtransIsProd
          ? `https://api.midtrans.com/v2/${encodeURIComponent(orderId)}/status`
          : `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderId)}/status`;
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
              const updated = await updatePaymentStatusStrict(row, match.mappedStatus);
              currentStatus = updated.status;
              paidAt = updated.paidAt;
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
      }

      return res.json({
        ok: true,
        orderId: row.order_id,
        provider: row.provider,
        method: row.method,
        totalAmount: row.total_amount,
        uniqueCode: row.unique_code,
        status: currentStatus,
        paymentUrl: row.payment_url || '',
        expiresAt: row.expires_at,
        paidAt: paidAt || null,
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
      if (!isBuyer && !isSeller && !isCallerAdmin(user)) {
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

      const updated = await updatePaymentStatusStrict(row, match.mappedStatus);
      return res.json({
        ok: true,
        orderId,
        status: updated.status,
        changed: updated.changed,
      });
    } catch (err: any) {
      console.error('Xendit webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Xendit.' });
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

      const updated = await updatePaymentStatusStrict(row, match.mappedStatus);
      return res.json({
        ok: true,
        orderId,
        status: updated.status,
        changed: updated.changed,
      });
    } catch (err: any) {
      console.error('Midtrans webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Midtrans.' });
    }
  });
}
