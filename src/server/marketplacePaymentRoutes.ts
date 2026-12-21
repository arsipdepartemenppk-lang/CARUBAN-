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

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isSafeHttpsUrl(raw: unknown): string {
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

function mapMidtransStatus(transactionStatus: string, fraudStatus?: string): GatewayOrderStatus {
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

function mapXenditStatus(status: string): GatewayOrderStatus {
  const s = (status || '').toUpperCase();
  if (s === 'PAID' || s === 'SETTLED') return 'lunas';
  if (s === 'EXPIRED') return 'kedaluwarsa';
  return 'menunggu_pembayaran';
}

function isCallerAdmin(user?: express.Request['authUser']): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PERMANENT_ADMIN_EMAILS.has(email)) return true;
  return user.role === 'admin' || user.role === 'developer';
}

export function registerMarketplacePaymentRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler,
  db: sqlite3.Database
) {
  // Ensure server-side payment ledger table exists
  db.run(`
    CREATE TABLE IF NOT EXISTS marketplace_payments (
      order_id TEXT PRIMARY KEY,
      buyer_uid TEXT NOT NULL,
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
    )
  `);

  const getGatewayEnv = () => {
    const midtransServerKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
    const midtransClientKey = (process.env.MIDTRANS_CLIENT_KEY || '').trim();
    const midtransIsProd = String(process.env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';
    const xenditSecretKey = (process.env.XENDIT_SECRET_KEY || '').trim();
    const xenditCallbackToken = (process.env.XENDIT_CALLBACK_TOKEN || '').trim();

    const midtransConfigured = Boolean(midtransServerKey);
    const xenditConfigured = Boolean(xenditSecretKey);
    const activeProvider: 'midtrans' | 'xendit' | 'manual' = midtransConfigured
      ? 'midtrans'
      : xenditConfigured
        ? 'xendit'
        : 'manual';

    return {
      midtransServerKey,
      midtransClientKey,
      midtransIsProd,
      xenditSecretKey,
      xenditCallbackToken,
      midtransConfigured,
      xenditConfigured,
      activeProvider,
    };
  };

  const getPaymentRow = (orderId: string): Promise<PaymentRow | null> =>
    new Promise((resolve, reject) => {
      db.get(
        `SELECT * FROM marketplace_payments WHERE order_id = ?`,
        [orderId],
        (err, row) => {
          if (err) reject(err);
          else resolve((row as PaymentRow) || null);
        }
      );
    });

  const upsertPaymentRow = (row: PaymentRow): Promise<void> =>
    new Promise((resolve, reject) => {
      db.run(
        `INSERT INTO marketplace_payments (
          order_id, buyer_uid, item_id, item_title, provider, method,
          subtotal, shipping_fee, unique_code, total_amount, status,
          payment_url, external_id, snap_token, expires_at, paid_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(order_id) DO UPDATE SET
          provider = excluded.provider,
          status = excluded.status,
          payment_url = COALESCE(excluded.payment_url, marketplace_payments.payment_url),
          external_id = COALESCE(excluded.external_id, marketplace_payments.external_id),
          snap_token = COALESCE(excluded.snap_token, marketplace_payments.snap_token),
          paid_at = COALESCE(excluded.paid_at, marketplace_payments.paid_at),
          updated_at = excluded.updated_at`,
        [
          row.order_id,
          row.buyer_uid,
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

  const updatePaymentStatus = (
    orderId: string,
    status: GatewayOrderStatus,
    paidAt?: string | null
  ): Promise<void> =>
    new Promise((resolve, reject) => {
      const now = new Date().toISOString();
      db.run(
        `UPDATE marketplace_payments
         SET status = ?, paid_at = COALESCE(?, paid_at), updated_at = ?
         WHERE order_id = ?`,
        [status, paidAt || null, now, orderId],
        (err) => (err ? reject(err) : resolve())
      );
    });

  // Public-safe capability endpoint (never exposes secrets)
  app.get('/api/marketplace/payment/config-status', requireAuth, (_req, res) => {
    const env = getGatewayEnv();
    return res.json({
      ok: true,
      activeProvider: env.activeProvider,
      providers: {
        midtrans: {
          configured: env.midtransConfigured,
          isProduction: env.midtransIsProd,
        },
        xendit: {
          configured: env.xenditConfigured,
        },
      },
    });
  });

  // Create payment transaction (Midtrans Snap / Xendit Invoice / Manual Direct Payment)
  app.post('/api/marketplace/payment/create', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const body = req.body || {};

      const orderId = sanitizeText(body.orderId, 80);
      const itemId = sanitizeText(body.itemId, 160);
      const itemTitle = sanitizeText(body.itemTitle, 160);
      const methodRaw = sanitizeText(body.method, 40) as PaymentMethodId;
      const buyerName = sanitizeText(body.buyerName || user.email || 'Pembeli Caruban Core', 120);
      const buyerEmail = sanitizeText(body.buyerEmail || user.email || '', 160);
      const buyerPhone = sanitizeText(body.buyerPhone || '', 30).replace(/[^\d+]/g, '');

      const allowedMethods: PaymentMethodId[] = [
        'midtrans',
        'xendit',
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

      const unitPrice = Math.round(Number(body.unitPrice));
      const quantity = Math.round(Number(body.quantity));
      const shippingFee = Math.round(Number(body.shippingFee || 0));

      if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000) {
        return res.status(400).json({ ok: false, error: 'Harga satuan tidak valid.' });
      }
      if (!Number.isFinite(quantity) || quantity < 1 || quantity > 1000) {
        return res.status(400).json({ ok: false, error: 'Jumlah pembelian harus 1 - 1000.' });
      }
      if (!Number.isFinite(shippingFee) || shippingFee < 0 || shippingFee > 50_000_000) {
        return res.status(400).json({ ok: false, error: 'Biaya pengiriman tidak valid.' });
      }

      const subtotal = unitPrice * quantity;
      const needsUniqueCode =
        subtotal > 0 && (methodRaw === 'bank_transfer' || methodRaw === 'ewallet');
      const uniqueCode = needsUniqueCode ? crypto.randomInt(100, 999) : 0;
      const totalAmount = subtotal + shippingFee + uniqueCode;

      const now = new Date();
      const nowIso = now.toISOString();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

      const env = getGatewayEnv();
      const appUrl = isSafeHttpsUrl(process.env.APP_URL) || '';

      let provider: 'midtrans' | 'xendit' | 'manual' = 'manual';
      let paymentUrl = '';
      let snapToken = '';
      let externalId = '';
      let warningMessage = '';

      // 1) Automated Midtrans Snap Gateway
      if (methodRaw === 'midtrans' && env.midtransConfigured && totalAmount > 0) {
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
          if (gwRes.ok && (gwJson?.redirect_url || gwJson?.token)) {
            provider = 'midtrans';
            paymentUrl = isSafeHttpsUrl(gwJson.redirect_url);
            snapToken = String(gwJson.token || '').slice(0, 200);
            externalId = orderId;
          } else {
            warningMessage =
              gwJson?.error_messages?.[0] ||
              'Gateway Midtrans sedang tidak merespons. Silakan gunakan metode QRIS atau Transfer Manual.';
          }
        } catch {
          warningMessage =
            'Koneksi ke Midtrans gagal. Silakan gunakan metode QRIS atau Transfer Manual.';
        }
      }

      // 2) Automated Xendit Invoice Gateway
      if (methodRaw === 'xendit' && env.xenditConfigured && totalAmount > 0) {
        const authHeader =
          'Basic ' + Buffer.from(`${env.xenditSecretKey}:`, 'utf8').toString('base64');
        const xenditPayload: Record<string, any> = {
          external_id: orderId,
          amount: totalAmount,
          currency: 'IDR',
          description: `Marketplace Pimpinan - ${itemTitle} (x${quantity})`,
          invoice_duration: 86400,
          customer: {
            given_names: buyerName.slice(0, 80),
            ...(buyerEmail ? { email: buyerEmail } : {}),
            ...(buyerPhone ? { mobile_number: buyerPhone } : {}),
          },
          items: [
            {
              name: itemTitle.slice(0, 100),
              quantity,
              price: unitPrice,
            },
          ],
        };
        if (appUrl) {
          xenditPayload.success_redirect_url = `${appUrl.replace(/\/+$/, '')}/marketplace?order=${encodeURIComponent(orderId)}`;
          xenditPayload.failure_redirect_url = `${appUrl.replace(/\/+$/, '')}/marketplace?order=${encodeURIComponent(orderId)}`;
        }

        try {
          const gwRes = await fetch('https://api.xendit.co/v2/invoices', {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              Authorization: authHeader,
            },
            body: JSON.stringify(xenditPayload),
            signal: AbortSignal.timeout(12000),
          });
          const gwJson: any = await gwRes.json().catch(() => ({}));
          if (gwRes.ok && gwJson?.invoice_url) {
            provider = 'xendit';
            paymentUrl = isSafeHttpsUrl(gwJson.invoice_url);
            externalId = String(gwJson.id || orderId).slice(0, 160);
          } else {
            warningMessage =
              gwJson?.message ||
              'Gateway Xendit sedang tidak merespons. Silakan gunakan metode QRIS atau Transfer Manual.';
          }
        } catch {
          warningMessage =
            'Koneksi ke Xendit gagal. Silakan gunakan metode QRIS atau Transfer Manual.';
        }
      }

      if ((methodRaw === 'midtrans' || methodRaw === 'xendit') && provider === 'manual' && !warningMessage) {
        warningMessage =
          'Kunci server gateway otomatis belum dikonfigurasi. Pesanan dicatat untuk pembayaran langsung.';
      }

      const initialStatus: GatewayOrderStatus = 'menunggu_pembayaran';

      await upsertPaymentRow({
        order_id: orderId,
        buyer_uid: user.uid,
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

      return res.json({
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
      console.error('Marketplace payment create error:', err?.message || err);
      return res.status(500).json({
        ok: false,
        error: 'Gagal membuat transaksi pembayaran. Silakan coba kembali.',
      });
    }
  });

  // Check payment status (verifies ownership or admin; queries gateway API when active)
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
      if (row.buyer_uid !== user.uid && !isCallerAdmin(user)) {
        return res.status(403).json({ ok: false, error: 'Anda tidak berwenang melihat transaksi ini.' });
      }

      const env = getGatewayEnv();
      let currentStatus = row.status as GatewayOrderStatus;
      let paidAt = row.paid_at;

      if (row.provider === 'midtrans' && env.midtransConfigured) {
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
            const mapped = mapMidtransStatus(gwJson.transaction_status, gwJson.fraud_status);
            if (mapped !== currentStatus) {
              currentStatus = mapped;
              paidAt = mapped === 'lunas' ? new Date().toISOString() : paidAt;
              await updatePaymentStatus(orderId, mapped, paidAt);
            }
          }
        } catch {
          // Keep cached server state if upstream unreachable
        }
      } else if (row.provider === 'xendit' && env.xenditConfigured && row.external_id) {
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
            const mapped = mapXenditStatus(gwJson.status);
            if (mapped !== currentStatus) {
              currentStatus = mapped;
              paidAt = mapped === 'lunas' ? new Date().toISOString() : paidAt;
              await updatePaymentStatus(orderId, mapped, paidAt);
            }
          }
        } catch {
          // Keep cached server state if upstream unreachable
        }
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

  // Midtrans webhook notification (SHA-512 signature verified)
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

      const mapped = mapMidtransStatus(body.transaction_status, body.fraud_status);
      const paidAt = mapped === 'lunas' ? new Date().toISOString() : null;
      await updatePaymentStatus(orderId, mapped, paidAt);

      return res.json({ ok: true, orderId, status: mapped });
    } catch (err: any) {
      console.error('Midtrans webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Midtrans.' });
    }
  });

  // Xendit webhook callback (timing-safe callback token verified)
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
      const mapped = mapXenditStatus(body.status);
      const paidAt = mapped === 'lunas' ? new Date().toISOString() : null;
      await updatePaymentStatus(orderId, mapped, paidAt);

      return res.json({ ok: true, orderId, status: mapped });
    } catch (err: any) {
      console.error('Xendit webhook error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memproses webhook Xendit.' });
    }
  });
}
