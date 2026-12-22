// @ts-ignore JSON import resolved by Wrangler/esbuild bundler
import firebaseConfig from '../firebase-applet-config.json';

interface AssetsFetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface Env {
  ASSETS: AssetsFetcher;
  DB?: D1DatabaseLike;
  XENDIT_SECRET_KEY?: string;
  XENDIT_CALLBACK_TOKEN?: string;
  MIDTRANS_SERVER_KEY?: string;
  MIDTRANS_CLIENT_KEY?: string;
  MIDTRANS_IS_PRODUCTION?: string;
  APP_URL?: string;
  FIREBASE_PROJECT_ID?: string;
}

type PaymentMethodId =
  | 'midtrans'
  | 'xendit'
  | 'qris'
  | 'bank_transfer'
  | 'ewallet'
  | 'cod';

type GatewayOrderStatus =
  | 'menunggu_pembayaran'
  | 'menunggu_verifikasi'
  | 'lunas'
  | 'kedaluwarsa'
  | 'dibatalkan';

interface AuthenticatedUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role?: string;
}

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

const PERMANENT_ADMIN_EMAILS = new Set([
  'arsipdepartemenppk@gmail.com',
  'syifaudina15@gmail.com',
]);

const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const XENDIT_MIN_IDR_AMOUNT = 1000;
const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const ALLOWED_PAYMENT_TRANSITIONS: Record<GatewayOrderStatus, readonly GatewayOrderStatus[]> = {
  menunggu_pembayaran: ['menunggu_verifikasi', 'lunas', 'kedaluwarsa', 'dibatalkan'],
  menunggu_verifikasi: ['lunas', 'kedaluwarsa', 'dibatalkan'],
  lunas: [],
  kedaluwarsa: [],
  dibatalkan: [],
};

let jwksCache: { keys: JsonWebKey[]; expiresAt: number } | null = null;
let tableReady = false;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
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

function isStrictHttpsUrl(raw: unknown): string {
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

function canTransitionPaymentStatus(
  current: GatewayOrderStatus,
  next: GatewayOrderStatus
): boolean {
  if (current === next) return false;
  const allowed = ALLOWED_PAYMENT_TRANSITIONS[current] || [];
  return allowed.includes(next);
}

function safeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

function toBasicAuth(username: string): string {
  const bytes = new TextEncoder().encode(`${username}:`);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return 'Basic ' + btoa(binary);
}

function randomUniqueCode(): number {
  const limit = 899; // [100, 998]
  const maxValid = Math.floor(0x100000000 / limit) * limit;
  const arr = new Uint32Array(1);
  do {
    crypto.getRandomValues(arr);
  } while (arr[0] >= maxValid);
  return 100 + (arr[0] % limit);
}

async function sha512Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-512', new TextEncoder().encode(input));
  const bytes = new Uint8Array(digest);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function base64UrlToBytes(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(request: Request): Promise<Record<string, any> | null> {
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, any>;
  } catch {
    return null;
  }
}

function getGatewayEnv(env: Env) {
  const xenditSecretKey = (env.XENDIT_SECRET_KEY || '').trim();
  const xenditCallbackToken = (env.XENDIT_CALLBACK_TOKEN || '').trim();
  const midtransServerKey = (env.MIDTRANS_SERVER_KEY || '').trim();
  const midtransClientKey = (env.MIDTRANS_CLIENT_KEY || '').trim();
  const midtransIsProd =
    String(env.MIDTRANS_IS_PRODUCTION || 'false').toLowerCase() === 'true';

  const xenditConfigured = Boolean(xenditSecretKey);
  const xenditIsProd = xenditSecretKey.startsWith('xnd_production_');
  const midtransConfigured = Boolean(midtransServerKey);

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
}

function isCallerAdmin(user?: AuthenticatedUser): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PERMANENT_ADMIN_EMAILS.has(email)) return true;
  return user.role === 'admin' || user.role === 'developer';
}

function isCallerDeveloper(user?: AuthenticatedUser): boolean {
  if (!user) return false;
  const email = (user.email || '').trim().toLowerCase();
  if (email && PERMANENT_ADMIN_EMAILS.has(email)) return true;
  return user.role === 'developer';
}

async function getFirebaseJwks(forceRefresh = false): Promise<JsonWebKey[]> {
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }
  const res = await fetchWithTimeout(FIREBASE_JWKS_URL, { method: 'GET' }, 8000);
  if (!res.ok) {
    throw new Error('Gagal mengambil kunci publik otentikasi Firebase.');
  }
  const json: any = await res.json();
  const keys: JsonWebKey[] = Array.isArray(json?.keys) ? json.keys : [];
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch
    ? Math.min(Math.max(Number(maxAgeMatch[1]), 60), 21600)
    : 3600;
  jwksCache = { keys, expiresAt: Date.now() + maxAgeSec * 1000 };
  return keys;
}

async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<AuthenticatedUser | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: any;
  let payload: any;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch {
    return null;
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid) {
    return null;
  }

  let keys = await getFirebaseJwks(false);
  let jwk = keys.find((k: any) => k.kid === header.kid);
  if (!jwk) {
    keys = await getFirebaseJwks(true);
    jwk = keys.find((k: any) => k.kid === header.kid);
  }
  if (!jwk) return null;

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const signature = base64UrlToBytes(parts[2]);
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    signature,
    signedData
  );
  if (!validSig) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) return null;

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: Boolean(payload.email_verified),
    role: typeof payload.role === 'string' ? payload.role : undefined,
  };
}

async function requireAuth(
  request: Request,
  env: Env
): Promise<{ user: AuthenticatedUser } | { response: Response }> {
  const authHeader = request.headers.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : '';
  if (!token) {
    return {
      response: jsonResponse(
        { error: 'Sesi otentikasi diperlukan. Silakan login terlebih dahulu.' },
        401
      ),
    };
  }

  const projectId =
    (env.FIREBASE_PROJECT_ID || '').trim() ||
    String((firebaseConfig as any)?.projectId || '').trim();
  if (!projectId) {
    return {
      response: jsonResponse({ error: 'Konfigurasi projectId Firebase belum tersedia.' }, 503),
    };
  }

  try {
    const user = await verifyFirebaseIdToken(token, projectId);
    if (!user) {
      return {
        response: jsonResponse(
          { error: 'Token otentikasi tidak valid atau sudah kedaluwarsa.' },
          401
        ),
      };
    }
    return { user };
  } catch {
    return {
      response: jsonResponse(
        { error: 'Token otentikasi tidak valid atau sudah kedaluwarsa.' },
        401
      ),
    };
  }
}

function mapMidtransStatus(transactionStatus: string, fraudStatus?: string): GatewayOrderStatus {
  const tx = (transactionStatus || '').toLowerCase();
  const fraud = (fraudStatus || '').toLowerCase();
  if (tx === 'capture') return fraud === 'challenge' ? 'menunggu_verifikasi' : 'lunas';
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

function verifyXenditWebhookMatch(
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

function verifyMidtransWebhookMatch(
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

function buildXenditInvoicePayload(input: {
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
    items.push({ name: 'Ongkos Kirim', quantity: 1, price: input.shippingFee });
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

async function ensurePaymentsTable(db: D1DatabaseLike): Promise<void> {
  if (tableReady) return;
  try {
    await db
      .prepare(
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
        )`
      )
      .run();
    tableReady = true;
  } catch (err) {
    tableReady = false;
    throw err;
  }
}

async function getPaymentRow(db: D1DatabaseLike, orderId: string): Promise<PaymentRow | null> {
  await ensurePaymentsTable(db);
  return db
    .prepare('SELECT * FROM marketplace_payments WHERE order_id = ?')
    .bind(orderId)
    .first<PaymentRow>();
}

async function insertPaymentRow(db: D1DatabaseLike, row: PaymentRow): Promise<void> {
  await ensurePaymentsTable(db);
  await db
    .prepare(
      `INSERT INTO marketplace_payments (
        order_id, buyer_uid, seller_uid, item_id, item_title, provider, method,
        subtotal, shipping_fee, unique_code, total_amount, status,
        payment_url, external_id, snap_token, expires_at, paid_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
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
      row.updated_at
    )
    .run();
}

async function updatePaymentStatusStrict(
  db: D1DatabaseLike,
  row: PaymentRow,
  nextStatus: GatewayOrderStatus,
  paidAt?: string | null
): Promise<{ changed: boolean; status: GatewayOrderStatus; paidAt: string | null }> {
  const currentStatus = row.status as GatewayOrderStatus;
  if (!canTransitionPaymentStatus(currentStatus, nextStatus)) {
    return { changed: false, status: currentStatus, paidAt: row.paid_at };
  }
  const now = new Date().toISOString();
  const resolvedPaidAt = nextStatus === 'lunas' ? paidAt || now : row.paid_at;
  const result = await db
    .prepare(
      `UPDATE marketplace_payments
       SET status = ?, paid_at = COALESCE(?, paid_at), updated_at = ?
       WHERE order_id = ? AND status = ?`
    )
    .bind(nextStatus, nextStatus === 'lunas' ? resolvedPaidAt : null, now, row.order_id, currentStatus)
    .run();

  if (result.meta?.changes === 0) {
    const latest = await getPaymentRow(db, row.order_id);
    if (latest) {
      return {
        changed: false,
        status: latest.status as GatewayOrderStatus,
        paidAt: latest.paid_at,
      };
    }
  }
  return { changed: true, status: nextStatus, paidAt: resolvedPaidAt };
}

function dbMissingResponse(): Response {
  return jsonResponse(
    {
      ok: false,
      error:
        'Database pembayaran Cloudflare D1 (binding "DB") belum dihubungkan di Settings > Bindings Worker.',
    },
    503
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    // 1. GET /api/marketplace/payment/config-status
    if (pathname === '/api/marketplace/payment/config-status' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      const gw = getGatewayEnv(env);
      const callerIsDev = isCallerDeveloper(auth.user);
      const appBase = (isSafeRedirectBaseUrl(env.APP_URL) || url.origin).replace(/\/+$/, '');
      const xenditWebhookUrl =
        callerIsDev && appBase ? `${appBase}/api/marketplace/payment/webhook/xendit` : '';

      return jsonResponse({
        ok: true,
        activeProvider: gw.activeProvider,
        providers: {
          xendit: {
            configured: gw.xenditConfigured,
            isProduction: gw.xenditIsProd,
            ...(callerIsDev
              ? {
                  webhookConfigured: Boolean(gw.xenditCallbackToken),
                  webhookUrl: xenditWebhookUrl,
                }
              : {}),
          },
          midtrans: {
            configured: gw.midtransConfigured,
            isProduction: gw.midtransIsProd,
          },
        },
      });
    }

    // 2. POST /api/marketplace/payment/create
    if (pathname === '/api/marketplace/payment/create' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
      }

      try {
        const user = auth.user;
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
          return jsonResponse({ ok: false, error: 'Format Order ID tidak valid.' }, 400);
        }
        if (!itemId || !itemTitle) {
          return jsonResponse({ ok: false, error: 'Data produk tidak lengkap.' }, 400);
        }
        if (!allowedMethods.includes(methodRaw)) {
          return jsonResponse({ ok: false, error: 'Metode pembayaran tidak didukung.' }, 400);
        }
        if (buyerName.length < 2) {
          return jsonResponse({ ok: false, error: 'Nama pembeli minimal 2 karakter.' }, 400);
        }
        if (buyerPhone.replace(/[^\d]/g, '').length < 6) {
          return jsonResponse({ ok: false, error: 'Nomor WhatsApp pembeli tidak valid.' }, 400);
        }

        const existing = await getPaymentRow(env.DB, orderId);
        if (existing) {
          return jsonResponse(
            { ok: false, error: 'Order ID sudah terdaftar. Silakan buat ulang tagihan baru.' },
            409
          );
        }

        const unitPrice = parseStrictNonNegativeInt(body.unitPrice);
        const quantity = parseStrictNonNegativeInt(body.quantity);
        const shippingFee = parseStrictNonNegativeInt(body.shippingFee ?? 0);

        if (unitPrice === null || unitPrice > 1_000_000_000) {
          return jsonResponse(
            { ok: false, error: 'Harga satuan tidak valid (harus bilangan bulat).' },
            400
          );
        }
        if (quantity === null || quantity < 1 || quantity > 1000) {
          return jsonResponse({ ok: false, error: 'Jumlah pembelian harus 1 - 1000.' }, 400);
        }
        if (shippingFee === null || shippingFee > 50_000_000) {
          return jsonResponse({ ok: false, error: 'Biaya pengiriman tidak valid.' }, 400);
        }

        const subtotal = unitPrice * quantity;
        const needsUniqueCode =
          subtotal > 0 && (methodRaw === 'bank_transfer' || methodRaw === 'ewallet');
        const uniqueCode = needsUniqueCode ? randomUniqueCode() : 0;
        const totalAmount = subtotal + shippingFee + uniqueCode;

        if (methodRaw === 'xendit' && totalAmount < XENDIT_MIN_IDR_AMOUNT) {
          return jsonResponse(
            {
              ok: false,
              error: `Pembayaran Xendit membutuhkan minimal nominal Rp ${XENDIT_MIN_IDR_AMOUNT.toLocaleString('id-ID')}.`,
            },
            400
          );
        }
        if (methodRaw === 'midtrans' && totalAmount <= 0) {
          return jsonResponse(
            { ok: false, error: 'Pembayaran otomatis membutuhkan nominal lebih dari Rp 0.' },
            400
          );
        }

        const now = new Date();
        const nowIso = now.toISOString();
        const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

        const gw = getGatewayEnv(env);
        const appUrl = isSafeRedirectBaseUrl(env.APP_URL) || url.origin;

        let provider: 'xendit' | 'midtrans' | 'manual' = 'manual';
        let paymentUrl = '';
        let snapToken = '';
        let externalId = '';
        let warningMessage = '';

        if (methodRaw === 'xendit') {
          if (!gw.xenditConfigured) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'Gateway Xendit belum aktif di server. Minta Admin mengatur XENDIT_SECRET_KEY dan XENDIT_CALLBACK_TOKEN terlebih dahulu, atau pilih metode pembayaran manual sementara.',
              },
              503
            );
          }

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
            const gwRes = await fetchWithTimeout(
              'https://api.xendit.co/v2/invoices',
              {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json',
                  Authorization: toBasicAuth(gw.xenditSecretKey),
                  'Idempotency-Key': orderId,
                },
                body: JSON.stringify(xenditPayload),
              },
              12000
            );
            const gwJson: any = await gwRes.json().catch(() => ({}));
            const verifiedUrl = isStrictHttpsUrl(gwJson?.invoice_url);
            if (gwRes.ok && verifiedUrl && gwJson?.id) {
              provider = 'xendit';
              paymentUrl = verifiedUrl;
              externalId = sanitizeText(gwJson.id, 160);
            } else {
              return jsonResponse(
                {
                  ok: false,
                  error:
                    sanitizeText(gwJson?.message, 200) ||
                    'Gateway Xendit menolak pembuatan invoice. Periksa data pesanan atau coba lagi.',
                },
                502
              );
            }
          } catch {
            return jsonResponse(
              {
                ok: false,
                error: 'Koneksi ke Xendit gagal atau timeout. Silakan coba beberapa saat lagi.',
              },
              502
            );
          }
        }

        if (methodRaw === 'midtrans') {
          if (!gw.midtransConfigured) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'Gateway Midtrans belum aktif di server. Gunakan Xendit sebagai gateway utama sementara atau metode pembayaran manual.',
              },
              503
            );
          }
          const baseApi = gw.midtransIsProd
            ? 'https://app.midtrans.com/snap/v1/transactions'
            : 'https://app.sandbox.midtrans.com/snap/v1/transactions';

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
            expiry: { unit: 'hours', duration: 24 },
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
            const gwRes = await fetchWithTimeout(
              baseApi,
              {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  'Content-Type': 'application/json',
                  Authorization: toBasicAuth(gw.midtransServerKey),
                },
                body: JSON.stringify(midtransPayload),
              },
              12000
            );
            const gwJson: any = await gwRes.json().catch(() => ({}));
            const verifiedUrl = isStrictHttpsUrl(gwJson?.redirect_url);
            if (gwRes.ok && verifiedUrl) {
              provider = 'midtrans';
              paymentUrl = verifiedUrl;
              snapToken = String(gwJson.token || '').slice(0, 200);
              externalId = orderId;
            } else {
              return jsonResponse(
                {
                  ok: false,
                  error:
                    sanitizeText(gwJson?.error_messages?.[0], 200) ||
                    'Gateway Midtrans sedang tidak merespons. Silakan gunakan Xendit atau metode manual.',
                },
                502
              );
            }
          } catch {
            return jsonResponse(
              {
                ok: false,
                error: 'Koneksi ke Midtrans gagal atau timeout. Silakan gunakan Xendit atau coba lagi.',
              },
              502
            );
          }
        }

        if (provider === 'manual' && gw.xenditConfigured && methodRaw !== 'cod') {
          warningMessage =
            'Pembayaran manual memerlukan unggah bukti bayar dan verifikasi penjual. Untuk verifikasi otomatis, pilih Xendit.';
        }

        const initialStatus: GatewayOrderStatus = 'menunggu_pembayaran';
        await insertPaymentRow(env.DB, {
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

        return jsonResponse(
          {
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
            ...(warningMessage ? { warning: warningMessage } : {}),
          },
          201
        );
      } catch (err: any) {
        if (String(err?.message || '').includes('UNIQUE constraint')) {
          return jsonResponse(
            { ok: false, error: 'Order ID sudah digunakan. Silakan buat ulang pesanan.' },
            409
          );
        }
        return jsonResponse(
          { ok: false, error: 'Gagal membuat transaksi pembayaran. Silakan coba kembali.' },
          500
        );
      }
    }

    // 3. GET /api/marketplace/payment/status/:orderId
    const statusMatch = pathname.match(/^\/api\/marketplace\/payment\/status\/([^/]+)$/);
    if (statusMatch && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      let rawId: string;
      try {
        rawId = decodeURIComponent(statusMatch[1]);
      } catch {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const orderId = sanitizeText(rawId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }

      try {
        const row = await getPaymentRow(env.DB, orderId);
        if (!row) {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan di server.' }, 404);
        }

        const isBuyer = row.buyer_uid === auth.user.uid;
        const isSeller = Boolean(row.seller_uid && row.seller_uid === auth.user.uid);
        if (!isBuyer && !isSeller && !isCallerAdmin(auth.user)) {
          return jsonResponse(
            { ok: false, error: 'Anda tidak berwenang melihat transaksi ini.' },
            403
          );
        }

        const gw = getGatewayEnv(env);
        let currentStatus = row.status as GatewayOrderStatus;
        let paidAt = row.paid_at;

        if (row.provider === 'xendit' && gw.xenditConfigured && row.external_id) {
          try {
            const gwRes = await fetchWithTimeout(
              `https://api.xendit.co/v2/invoices/${encodeURIComponent(row.external_id)}`,
              {
                method: 'GET',
                headers: {
                  Accept: 'application/json',
                  Authorization: toBasicAuth(gw.xenditSecretKey),
                },
              },
              10000
            );
            if (gwRes.ok) {
              const gwJson: any = await gwRes.json();
              const match = verifyXenditWebhookMatch(row, gwJson);
              if (match.ok) {
                const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
                currentStatus = updated.status;
                paidAt = updated.paidAt;
              }
            }
          } catch {
            // Keep verified server state if upstream unreachable
          }
        } else if (row.provider === 'midtrans' && gw.midtransConfigured) {
          const baseApi = gw.midtransIsProd
            ? `https://api.midtrans.com/v2/${encodeURIComponent(orderId)}/status`
            : `https://api.sandbox.midtrans.com/v2/${encodeURIComponent(orderId)}/status`;
          try {
            const gwRes = await fetchWithTimeout(
              baseApi,
              {
                method: 'GET',
                headers: {
                  Accept: 'application/json',
                  Authorization: toBasicAuth(gw.midtransServerKey),
                },
              },
              10000
            );
            if (gwRes.ok) {
              const gwJson: any = await gwRes.json();
              const match = verifyMidtransWebhookMatch(row, gwJson);
              if (match.ok) {
                const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
                currentStatus = updated.status;
                paidAt = updated.paidAt;
              }
            }
          } catch {
            // Keep verified server state if upstream unreachable
          }
        }

        if (
          currentStatus === 'menunggu_pembayaran' &&
          Number.isFinite(new Date(row.expires_at).getTime()) &&
          new Date(row.expires_at).getTime() <= Date.now()
        ) {
          const updated = await updatePaymentStatusStrict(
            env.DB,
            { ...row, status: currentStatus },
            'kedaluwarsa'
          );
          currentStatus = updated.status;
        }

        return jsonResponse({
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
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memeriksa status pembayaran.' }, 500);
      }
    }

    // 4. POST /api/marketplace/payment/cancel/:orderId
    const cancelMatch = pathname.match(/^\/api\/marketplace\/payment\/cancel\/([^/]+)$/);
    if (cancelMatch && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      let rawId: string;
      try {
        rawId = decodeURIComponent(cancelMatch[1]);
      } catch {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const orderId = sanitizeText(rawId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }

      try {
        const row = await getPaymentRow(env.DB, orderId);
        if (!row) {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan di server.' }, 404);
        }

        const isBuyer = row.buyer_uid === auth.user.uid;
        const isSeller = Boolean(row.seller_uid && row.seller_uid === auth.user.uid);
        if (!isBuyer && !isSeller && !isCallerAdmin(auth.user)) {
          return jsonResponse(
            { ok: false, error: 'Anda tidak berwenang membatalkan transaksi ini.' },
            403
          );
        }

        if (row.status === 'dibatalkan') {
          return jsonResponse({ ok: true, orderId, status: 'dibatalkan' });
        }
        if (!canTransitionPaymentStatus(row.status as GatewayOrderStatus, 'dibatalkan')) {
          return jsonResponse(
            { ok: false, error: `Transaksi dengan status "${row.status}" tidak dapat dibatalkan.` },
            409
          );
        }

        const gw = getGatewayEnv(env);
        if (row.provider === 'xendit' && gw.xenditConfigured && row.external_id) {
          try {
            const checkRes = await fetchWithTimeout(
              `https://api.xendit.co/v2/invoices/${encodeURIComponent(row.external_id)}`,
              {
                method: 'GET',
                headers: {
                  Accept: 'application/json',
                  Authorization: toBasicAuth(gw.xenditSecretKey),
                },
              },
              10000
            );
            if (checkRes.ok) {
              const checkJson: any = await checkRes.json();
              const match = verifyXenditWebhookMatch(row, checkJson);
              if (match.ok && match.mappedStatus === 'lunas') {
                await updatePaymentStatusStrict(env.DB, row, 'lunas');
                return jsonResponse(
                  {
                    ok: false,
                    status: 'lunas',
                    error: 'Invoice Xendit sudah dibayar LUNAS dan tidak dapat dibatalkan.',
                  },
                  409
                );
              }
            }
            await fetchWithTimeout(
              `https://api.xendit.co/invoices/${encodeURIComponent(row.external_id)}/expire!`,
              {
                method: 'POST',
                headers: {
                  Accept: 'application/json',
                  Authorization: toBasicAuth(gw.xenditSecretKey),
                },
              },
              10000
            );
          } catch {
            // Proceed with local cancel only if upstream could not be reached
          }
        }

        const updated = await updatePaymentStatusStrict(env.DB, row, 'dibatalkan');
        return jsonResponse({ ok: true, orderId, status: updated.status });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal membatalkan transaksi.' }, 500);
      }
    }

    // 5. POST /api/marketplace/payment/webhook/xendit
    if (pathname === '/api/marketplace/payment/webhook/xendit' && method === 'POST') {
      const gw = getGatewayEnv(env);
      if (!gw.xenditCallbackToken) {
        return jsonResponse({ ok: false, error: 'Xendit webhook belum dikonfigurasi.' }, 503);
      }
      const receivedToken = request.headers.get('x-callback-token') || '';
      if (!receivedToken || !safeEqual(receivedToken, gw.xenditCallbackToken)) {
        return jsonResponse({ ok: false, error: 'Callback token tidak valid.' }, 403);
      }
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: 'Payload webhook tidak valid.' }, 400);
      }

      try {
        const orderId = sanitizeText(body.external_id, 80);
        if (!VALID_ID_RE.test(orderId)) {
          return jsonResponse({ ok: false, error: 'External ID tidak valid.' }, 400);
        }

        const row = await getPaymentRow(env.DB, orderId);
        if (!row) {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);
        }

        const match = verifyXenditWebhookMatch(row, body);
        if (match.ok === false || 'reason' in match) {
          return jsonResponse(
            { ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' },
            422
          );
        }

        const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
        return jsonResponse({
          ok: true,
          orderId,
          status: updated.status,
          changed: updated.changed,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memproses webhook Xendit.' }, 500);
      }
    }

    // 6. POST /api/marketplace/payment/webhook/midtrans
    if (pathname === '/api/marketplace/payment/webhook/midtrans' && method === 'POST') {
      const gw = getGatewayEnv(env);
      if (!gw.midtransServerKey) {
        return jsonResponse({ ok: false, error: 'Midtrans webhook belum dikonfigurasi.' }, 503);
      }
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: 'Payload webhook tidak valid.' }, 400);
      }

      try {
        const orderId = sanitizeText(body.order_id, 80);
        const statusCode = String(body.status_code ?? '');
        const grossAmount = String(body.gross_amount ?? '');
        const signatureKey = String(body.signature_key ?? '');

        if (!orderId || !statusCode || !grossAmount || !signatureKey) {
          return jsonResponse({ ok: false, error: 'Payload webhook tidak lengkap.' }, 400);
        }

        const expectedSig = await sha512Hex(
          `${orderId}${statusCode}${grossAmount}${gw.midtransServerKey}`
        );
        if (!safeEqual(expectedSig.toLowerCase(), signatureKey.toLowerCase())) {
          return jsonResponse({ ok: false, error: 'Signature webhook tidak valid.' }, 403);
        }

        const row = await getPaymentRow(env.DB, orderId);
        if (!row) {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);
        }

        const match = verifyMidtransWebhookMatch(row, body);
        if (match.ok === false || 'reason' in match) {
          return jsonResponse(
            { ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' },
            422
          );
        }

        const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
        return jsonResponse({
          ok: true,
          orderId,
          status: updated.status,
          changed: updated.changed,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memproses webhook Midtrans.' }, 500);
      }
    }

    // API lain yang belum dipindahkan dari server.ts
    if (pathname.startsWith('/api/')) {
      return jsonResponse(
        { ok: false, error: `API route not found on Worker: ${pathname}` },
        404
      );
    }

    return env.ASSETS.fetch(request);
  },
};
