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

interface DetectedVariant {
  name: string;
  priceDelta: number;
  stock?: number;
}

interface DetectedStoreProduct {
  title: string;
  price?: number;
  unit?: string;
  category?: string;
  status?: 'Tersedia' | 'Pre-Order' | 'Habis';
  description?: string;
  imageUrl?: string;
  promoBadge?: string;
  variants?: DetectedVariant[];
  stock?: number;
  minOrder?: number;
}

interface ServerPreviewCacheEntry {
  expiresAt: number;
  payload: Record<string, unknown>;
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

const PREVIEW_TIMEOUT_MS = 9000;
const PROXY_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_500_000;
const MAX_BUNDLE_BYTES = 2_500_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const MAX_DETECTED_PRODUCTS = 60;
const PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const PREVIEW_PARTIAL_CACHE_TTL_MS = 60 * 1000;
const MAX_PREVIEW_CACHE_ENTRIES = 80;

const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg|bmp|ico)(\?|#|$)/i;
const FOOD_KEYWORDS_RE =
  /\b(rice\s*bowl|ayam|nasi|mie|bakso|soto|sate|geprek|katsu|teriyaki|sambal|kopi|teh|es\s+|jus|minuman|makanan|kuliner|katering|catering|snack|kue|roti|puding|pisang|salad|lauk|bento|prasmanan|warung|resto|cafe|kedai|dapur|cemilan|jajanan|telur|tahu|tempe|beef|sapi|udang|ikan|crispy|paket\s*kenyang|paket\s*hemat|bowl)\b/i;

const BLOCKED_IFRAME_DOMAINS = [
  'shopee.co.id',
  'shopee.com',
  's.shopee.co.id',
  'shp.ee',
  'tokopedia.com',
  'lazada.co.id',
  'bukalapak.com',
  'blibli.com',
  'tiktok.com',
  'vt.tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.com',
  'linktr.ee',
  'wa.me',
  'wa.link',
];

const ALLOWED_PAYMENT_TRANSITIONS: Record<GatewayOrderStatus, readonly GatewayOrderStatus[]> = {
  menunggu_pembayaran: ['menunggu_verifikasi', 'lunas', 'kedaluwarsa', 'dibatalkan'],
  menunggu_verifikasi: ['lunas', 'kedaluwarsa', 'dibatalkan'],
  lunas: [],
  kedaluwarsa: [],
  dibatalkan: [],
};

const JUNK_PRODUCT_TITLE_RE =
  /^(default|primary|secondary|success|error|warning|info|danger|loading|button|modal|header|footer|navbar|sidebar|card|badge|label|title|subtitle|placeholder|anonymous|unknown|undefined|null|true|false|none|auto|center|left|right|flex|grid|block|inline|hidden|visible|ongkos\s*kirim|ongkir|diskon|potongan|voucher|biaya\s*layanan|biaya\s*admin|pajak|ppn|subtotal|total(\s*bayar|\s*harga)?|grand\s*total|login|masuk|daftar|register|home|beranda|menu|kontak|tentang)$/i;

let jwksCache: { keys: JsonWebKey[]; expiresAt: number } | null = null;
let tableReady = false;
const serverPreviewCache = new Map<string, ServerPreviewCacheEntry>();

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
  const limit = 899;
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

/* ============================================================
 * PAYMENT HELPERS & D1
 * ============================================================ */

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

/* ============================================================
 * LINK PREVIEW & DEEP WEBSITE SCRAPER (WORKERS-NATIVE)
 * ============================================================ */

function getCachedPreview(normalizedUrl: string): Record<string, unknown> | null {
  const entry = serverPreviewCache.get(normalizedUrl);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    serverPreviewCache.delete(normalizedUrl);
    return null;
  }
  return entry.payload;
}

function setCachedPreview(
  normalizedUrl: string,
  payload: Record<string, unknown>,
  isPartial: boolean
): void {
  if (serverPreviewCache.size >= MAX_PREVIEW_CACHE_ENTRIES) {
    const oldestKey = serverPreviewCache.keys().next().value;
    if (oldestKey) serverPreviewCache.delete(oldestKey);
  }
  serverPreviewCache.set(normalizedUrl, {
    expiresAt: Date.now() + (isPartial ? PREVIEW_PARTIAL_CACHE_TTL_MS : PREVIEW_CACHE_TTL_MS),
    payload,
  });
}

function isPrivateOrReservedHostLiteral(hostRaw: string): boolean {
  const host = hostRaw.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (host.startsWith('::ffff:')) {
    return isPrivateOrReservedHostLiteral(host.slice(7));
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (host.includes(':')) {
    if (host === '::' || host === '::1') return true;
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('ff')
    ) {
      return true;
    }
  }
  return false;
}

function normalizeExternalUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 1000) return null;
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return null;
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, '')}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    if (isPrivateOrReservedHostLiteral(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

async function safeFetchWithRedirects(
  startUrl: string,
  opts: {
    timeoutMs: number;
    accept: string;
    method?: 'GET' | 'HEAD';
    headers?: Record<string, string>;
    userAgent?: string;
  }
): Promise<{ response: Response; finalUrl: string; clearTimer: () => void }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let checkedUrl: URL;
    try {
      checkedUrl = new URL(currentUrl);
    } catch {
      throw new Error('URL tujuan tidak valid.');
    }
    if (checkedUrl.protocol !== 'http:' && checkedUrl.protocol !== 'https:') {
      throw new Error('Hanya tautan http/https yang diizinkan.');
    }
    if (isPrivateOrReservedHostLiteral(checkedUrl.hostname)) {
      throw new Error('Alamat lokal atau internal tidak diizinkan.');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
    const clearTimer = () => clearTimeout(timer);
    let response: Response;
    try {
      response = await fetch(checkedUrl.toString(), {
        method: opts.method || 'GET',
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            opts.userAgent ||
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: opts.accept,
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
          ...(opts.headers || {}),
        },
      });
    } catch (err) {
      clearTimer();
      throw err;
    }

    if (response.status >= 300 && response.status < 400) {
      response.body?.cancel?.().catch(() => {});
      clearTimer();
      const location = response.headers.get('location');
      if (!location) {
        return { response, finalUrl: checkedUrl.toString(), clearTimer: () => {} };
      }
      currentUrl = new URL(location, checkedUrl).toString();
      continue;
    }
    return { response, finalUrl: checkedUrl.toString(), clearTimer };
  }
  throw new Error('Terlalu banyak pengalihan (redirect) pada tautan toko.');
}

async function readLimitedText(
  resp: Response,
  clearTimer: () => void,
  maxBytes: number,
  stopOnHtmlClose = false
): Promise<string> {
  try {
    const reader = resp.body?.getReader();
    if (!reader) return (await resp.text()).slice(0, maxBytes);
    const decoder = new TextDecoder('utf-8');
    let out = '';
    let bytes = 0;
    while (bytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      out += decoder.decode(value, { stream: true });
      if (stopOnHtmlClose && bytes > 900_000 && /<\/html>/i.test(out)) {
        break;
      }
    }
    out += decoder.decode();
    reader.cancel().catch(() => {});
    return out;
  } finally {
    clearTimer();
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : '';
    });
}

function resolveSafeCandidateUrl(raw: string | null | undefined, baseUrl: string): string {
  if (!raw) return '';
  const cleaned = decodeHtmlEntities(String(raw).trim());
  if (!cleaned || /^(javascript|data|vbscript|file):/i.test(cleaned)) return '';
  if (cleaned.includes('${')) return '';
  try {
    if (/^(?:assets|images|img|media|static|uploads)\//i.test(cleaned)) {
      const origin = new URL(baseUrl).origin;
      return new URL(`/${cleaned}`, origin).toString().slice(0, 1000);
    }
    const abs = new URL(cleaned, baseUrl);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return '';
    return abs.toString().slice(0, 1000);
  } catch {
    return '';
  }
}

function stripScriptsAndStyles(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ');
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
}

function extractMetaContent(html: string, attrName: string, attrValue: string): string {
  const escaped = attrValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reA = new RegExp(
    `<meta\\b[^>]*?\\b${attrName}\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})[^>]*?\\bcontent\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))[^>]*>`,
    'i'
  );
  const reB = new RegExp(
    `<meta\\b[^>]*?\\bcontent\\s*=\\s*(?:"([^"]+)"|'([^']+)'|([^\\s>]+))[^>]*?\\b${attrName}\\s*=\\s*(?:"${escaped}"|'${escaped}'|${escaped})[^>]*>`,
    'i'
  );
  const m = html.match(reA) || html.match(reB);
  const val = m?.[1] || m?.[2] || m?.[3] || '';
  return val ? decodeHtmlEntities(val.trim()) : '';
}

function extractLinkHref(html: string, relPattern: RegExp): string {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const relMatch = tag.match(/rel\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/href\s*=\s*["']([^"']+)["']/i);
    if (relMatch?.[1] && hrefMatch?.[1] && relPattern.test(relMatch[1])) {
      return decodeHtmlEntities(hrefMatch[1].trim());
    }
  }
  return '';
}

function detectPlatformName(host: string): string {
  const h = host.toLowerCase();
  if (h.includes('shopee') || h === 'shp.ee') return 'Shopee';
  if (h.includes('tokopedia')) return 'Tokopedia';
  if (h.includes('tiktok')) return 'TikTok Shop';
  if (h.includes('lazada')) return 'Lazada';
  if (h.includes('bukalapak')) return 'Bukalapak';
  if (h.includes('blibli')) return 'Blibli';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('linktr.ee')) return 'Linktree';
  if (h === 'wa.me' || h === 'wa.link') return 'WhatsApp Store';
  return 'Website Toko';
}

function isIframeAllowedByHeaders(headers: Headers | undefined, finalUrl: string): boolean {
  try {
    const host = new URL(finalUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (BLOCKED_IFRAME_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`))) {
      return false;
    }
  } catch {
    return false;
  }
  if (!headers) return false;
  const xfo = String(headers.get('x-frame-options') || '').toUpperCase().trim();
  if (xfo.includes('DENY') || xfo.includes('SAMEORIGIN')) return false;
  const csp = String(headers.get('content-security-policy') || '');
  const faMatch = csp.match(/frame-ancestors\s+([^;]+)/i);
  if (faMatch?.[1] && faMatch[1].trim() !== '*') return false;
  return true;
}

function detectCategoryFromText(text: string): string {
  const s = text.toLowerCase();
  if (FOOD_KEYWORDS_RE.test(s)) return 'Konsumsi & Katering';
  if (
    /\b(jas|almamater|seragam|batik|baju|kaos|kemeja|peci|kerudung|jilbab|pin|lencana|bendera|bordir|atribut|pdh|pdl)\b/i.test(
      s
    )
  ) {
    return 'Atribut & Seragam';
  }
  if (
    /\b(buku|modul|kitab|pdprt|makesta|lakmud|lakut|panduan|literasi|majalah|buletin|ebook|materi)\b/i.test(
      s
    )
  ) {
    return 'Buku & Modul';
  }
  if (
    /\b(desain|design|video|editing|fotografi|undangan|spanduk|banner|poster|feed|logo|cetak|percetakan|website|aplikasi|jasa)\b/i.test(
      s
    )
  ) {
    return 'Jasa Desain & Media';
  }
  if (
    /\b(gantungan|totebag|tumbler|mug|topi|stiker|merchandise|souvenir|plakat|selempang)\b/i.test(s)
  ) {
    return 'Merchandise';
  }
  return 'Lainnya';
}

function detectUnitFromProduct(title: string, desc: string, category: string): string {
  const t = `${title} ${desc}`.toLowerCase();
  if (/\b(paket|hampers|parcel|combo|bundling)\b/.test(t)) return 'paket';
  if (/\b(box|kotak|dus)\b/.test(t)) return 'box';
  if (/\b(cup|gelas|botol|kopi|teh|jus|jeruk|puding|matcha|latte|boba)\b/.test(t)) return 'cup';
  if (/\b(rice\s*bowl|bowl|porsi|nasi|mie|bakso|soto|sate|ayam|katsu|geprek|bento)\b/.test(t))
    return 'porsi';
  if (category === 'Buku & Modul') return 'eksemplar';
  if (category === 'Jasa Desain & Media') return 'project';
  return 'pcs';
}

function detectStatusFromText(
  text: string,
  fallback: 'Tersedia' | 'Pre-Order' = 'Tersedia'
): 'Tersedia' | 'Pre-Order' | 'Habis' {
  const s = text.toLowerCase();
  if (/\b(habis|sold\s*out|stok\s*kosong|kosong|unavailable|out\s*of\s*stock)\b/.test(s)) {
    return 'Habis';
  }
  if (/\b(pre[\s-]*order|sistem\s*po|\(po\)|\bpo\b|indent)\b/.test(s)) {
    return 'Pre-Order';
  }
  return fallback;
}

function parseFlexibleIdrPrice(raw: unknown, allowLowCurrency = false): number | undefined {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    const rounded = Math.round(raw);
    if (rounded >= (allowLowCurrency ? 100 : 500) && rounded <= 50_000_000) return rounded;
    return undefined;
  }
  const str = String(raw ?? '').trim();
  if (!str) return undefined;

  const hasCurrency = /\b(rp|idr|rb|ribu|k)\b/i.test(str);
  const kMatch = str.match(/(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)\b/i);
  if (kMatch?.[1]) {
    const num = Number(kMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num > 0 && num <= 50000) {
      return Math.round(num * 1000);
    }
  }

  // Handle "Rp 15.000", "15.000", "15000", "15,000.00"
  const numPart = str
    .replace(/rp\.?|idr/gi, '')
    .replace(/\/.*$/, '')
    .replace(/\s+/g, '')
    .trim();
  if (!/^[\d.,]+$/.test(num
