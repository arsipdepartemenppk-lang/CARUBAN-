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

interface DetectedStoreProduct {
  title: string;
  price?: number;
  unit?: string;
  category?: string;
  status?: 'Tersedia' | 'Pre-Order' | 'Habis';
  description?: string;
  imageUrl?: string;
  promoBadge?: string;
  variants?: Array<{ name: string; priceDelta: number }>;
}

interface SubrequestBudget {
  remaining: number;
}

interface ParsedFieldEntry {
  raw: string;
  str?: string;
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

const PREVIEW_TIMEOUT_MS = 8500;
const PROXY_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 1_800_000;
const MAX_JS_BUNDLE_BYTES = 2_000_000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_SCRIPT_FETCHES = 8;
const MAX_DETECTED_PRODUCTS = 50;
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|avif|svg|bmp|ico)(\?|#|$)/i;

const ALLOWED_PAYMENT_TRANSITIONS: Record<GatewayOrderStatus, readonly GatewayOrderStatus[]> = {
  menunggu_pembayaran: ['menunggu_verifikasi', 'lunas', 'kedaluwarsa', 'dibatalkan'],
  menunggu_verifikasi: ['lunas', 'kedaluwarsa', 'dibatalkan'],
  lunas: [],
  kedaluwarsa: [],
  dibatalkan: [],
};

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

const FOOD_KEYWORDS_RE =
  /\b(rice\s*bowl|ayam|nasi|mie|bakso|soto|sate|geprek|katsu|teriyaki|sambal|telur|ceplok|kopi|teh|es\s+|jus|minuman|makanan|makan|kuliner|katering|catering|snack|kue|roti|puding|pisang|salad|buah|cokelat|keju|yogurt|lauk|bento|prasmanan|warung|resto|cafe|kedai|dapur|cemilan|camilan|jajanan|dessert|paket\s+(?:kenyang|komplit|makan))\b/i;

const NON_PRODUCT_TITLE_RE =
  /^(?:subtotal|total|ongkir|pajak|admin|delivery\s*fee|service\s*fee|shipping|discount|diskon|gratis|free)$/i;

const SUB_ARRAY_PREFIX_RE =
  /(?:variants|options|toppings|addons|addOns|sizes|levels|choices|extras|modifiers|sauces|crusts)\s*:\s*\[[^[\]]*$/i;

let jwksCache: { keys: JsonWebKey[]; expiresAt: number } | null = null;
let tableReady = false;
const memoryPreviewCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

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
  const padded = input
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(input.length / 4) * 4, '=');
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

// --- Firebase JWT Auth (Workers Web Crypto) ---

async function getFirebaseJwks(forceRefresh = false): Promise<JsonWebKey[]> {
  if (!forceRefresh && jwksCache && jwksCache.expiresAt > Date.now()) {
    return jwksCache.keys;
  }
  const res = await fetchWithTimeout(FIREBASE_JWKS_URL, { method: 'GET' }, 8000);
  if (!res.ok) throw new Error('Gagal mengambil kunci publik otentikasi Firebase.');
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

  const validSig = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    base64UrlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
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

// --- Payment Helpers ---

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
    const paidAmount = Number(payload.paid_amount ?? payload.amount);
    if (!Number.isFinite(paidAmount) || paidAmount < stored.total_amount) {
      return { ok: false, reason: 'Nominal pembayaran tidak sesuai dengan total tagihan server.' };
    }
  } else if (payload.amount !== undefined && payload.amount !== null) {
    const invoiceAmount = Number(payload.amount);
    if (!Number.isFinite(invoiceAmount) || invoiceAmount !== stored.total_amount) {
      return { ok: false, reason: 'Nominal invoice tidak sesuai dengan total tagihan server.' };
    }
  }
  return { ok: true, mappedStatus };
}

function verifyMidtransWebhookMatch(
  stored: { order_id: string; provider: string; total_amount: number },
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
    { name: input.itemTitle.slice(0, 100), quantity: input.quantity, price: input.unitPrice },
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
      return { changed: false, status: latest.status as GatewayOrderStatus, paidAt: latest.paid_at };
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

// --- Workers-Safe SSRF & Storefront Extraction (Vite/SPA-ready) ---

function isPrivateOrReservedIpv4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return true;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !h ||
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === 'metadata.google.internal' ||
    h === '::' ||
    h === '::1'
  ) {
    return true;
  }
  if (h.startsWith('::ffff:')) return isPrivateOrReservedIpv4(h.slice(7));
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return isPrivateOrReservedIpv4(h);
  if (h.includes(':')) {
    if (h.startsWith('fc') || h.startsWith('fd')) return true;
    if (/^fe[89ab]/.test(h)) return true;
    if (h.startsWith('ff')) return true;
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
    if (isPrivateOrReservedHost(parsed.hostname)) return null;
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
    budget?: SubrequestBudget;
  }
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (opts.budget && opts.budget.remaining <= 0) {
      throw new Error('Batas subrequest tercapai.');
    }
    const normalized = normalizeExternalUrl(currentUrl);
    if (!normalized) throw new Error('Alamat tautan toko tidak diizinkan.');
    if (opts.budget) opts.budget.remaining--;
    const response = await fetchWithTimeout(
      normalized,
      {
        method: opts.method || 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent':
            opts.userAgent ||
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: opts.accept,
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
          ...(opts.headers || {}),
        },
      },
      opts.timeoutMs
    );

    if (response.status >= 300 && response.status < 400) {
      response.body?.cancel?.().catch(() => {});
      const location = response.headers.get('location');
      if (!location) return { response, finalUrl: normalized };
      currentUrl = new URL(location, normalized).toString();
      continue;
    }
    return { response, finalUrl: normalized };
  }
  throw new Error('Terlalu banyak pengalihan (redirect) pada tautan toko.');
}

async function isReachableImageUrl(
  candidateUrl: string,
  budget: SubrequestBudget
): Promise<boolean> {
  if (!candidateUrl || budget.remaining <= 1) return false;
  try {
    const headResult = await safeFetchWithRedirects(candidateUrl, {
      method: 'HEAD',
      timeoutMs: 2500,
      accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
      budget,
    });
    const ct = String(headResult.response.headers.get('content-type') || '').toLowerCase();
    if (headResult.response.ok && ct.startsWith('image/')) return true;
    if (
      budget.remaining > 1 &&
      (headResult.response.status === 405 || headResult.response.status === 403)
    ) {
      const getResult = await safeFetchWithRedirects(candidateUrl, {
        method: 'GET',
        timeoutMs: 2500,
        accept: 'image/avif,image/webp,image/*,*/*;q=0.8',
        headers: { Range: 'bytes=0-512' },
        budget,
      });
      const getCt = String(getResult.response.headers.get('content-type') || '').toLowerCase();
      getResult.response.body?.cancel?.().catch(() => {});
      return getResult.response.ok && getCt.startsWith('image/');
    }
    return false;
  } catch {
    return false;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 1114112 ? String.fromCodePoint(code) : '';
    });
}

function unescapeJsString(raw: string): string {
  return raw
    .replace(/\\(u[0-9a-fA-F]{4}|[nrt'"`\\])/g, (_, seq: string) => {
      if (seq.startsWith('u')) {
        const code = parseInt(seq.slice(1), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : '';
      }
      if (seq === 'n' || seq === 'r' || seq === 't') return ' ';
      return seq;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveSafeCandidateUrl(raw: string | null | undefined, baseUrl: string): string {
  if (!raw) return '';
  const cleaned = decodeHtmlEntities(String(raw).trim());
  if (!cleaned || /^(javascript|data|vbscript|file):/i.test(cleaned)) return '';
  try {
    const abs = new URL(cleaned, baseUrl);
    if (abs.protocol !== 'http:' && abs.protocol !== 'https:') return '';
    if (isPrivateOrReservedHost(abs.hostname)) return '';
    return abs.toString().slice(0, 1000);
  } catch {
    return '';
  }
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

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim());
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
    /\b(gantungan|totebag|tumbler|mug|topi|stiker|merchandise|souvenir|plakat|selempang)\b/i.test(
      s
    )
  ) {
    return 'Merchandise';
  }
  return 'Lainnya';
}

function detectUnitFromProduct(title: string, category: string, meta = ''): string {
  const t = title.toLowerCase();
  const combined = `${title} ${meta}`.toLowerCase();
  if (/\b(paket|hampers|parcel)\b/.test(t)) return 'paket';
  if (/\b(per\s+butir|butir)\b/.test(combined)) return 'butir';
  if (/\b(rice\s*bowl|bowl|porsi|nasi|mie|bakso|soto|sate|ayam)\b/.test(t)) return 'porsi';
  if (/\b(cup|gelas|botol|kopi|teh|jus|jeruk|puding|salad)\b/.test(combined)) return 'cup';
  if (/\b(box|kotak)\b/.test(combined)) return 'box';
  if (category === 'Buku & Modul') return 'eksemplar';
  if (category === 'Jasa Desain & Media') return 'project';
  return 'pcs';
}

function extractIndonesianWhatsapp(text: string): string {
  const waLinkMatch =
    text.match(
      /https?:\/\/(?:wa\.me|api\.whatsapp\.com\/send\?[^"'\s>]*?phone=)(\+?\d{8,16})/i
    ) || text.match(/\bwa\.me\/(\+?\d{8,16})/i);
  const raw =
    waLinkMatch?.[1] ||
    text.match(
      /(?:WhatsApp|WA|Telp|HP|Hubungi)[^0-9+]{0,16}((?:\+62|62|08)[0-9\-\s]{7,18})/i
    )?.[1] ||
    text.match(/\b(08\d{2}[\s-]?\d{3,4}[\s-]?\d{3,5})\b/)?.[1] ||
    '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits || digits.length < 9 || digits.length > 16) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

function extractAddressSnippet(text: string): string {
  const streetMatch = text.match(
    /\b((?:gang|gg\.?|jl\.?|jalan|blok|kp\.?|kampung|dusun)\s+[^\n<>"`\\]{8,180}?\b\d{5}\b)/i
  );
  if (streetMatch?.[1]) {
    return decodeHtmlEntities(
      streetMatch[1].replace(/['",]+$/, '').replace(/\s+/g, ' ').trim()
    ).slice(0, 220);
  }
  const m =
    text.match(
      /(?:berlokasi|lokasi|alamat|pesan antar|area|kawasan|kecamatan|kabupaten|kota)\s*(?:di|:)\s*([A-Za-z0-9][^\n<>"`\\]{6,160})/i
    ) ||
    text.match(
      /\bdi\s+((?:[A-Z][a-zA-Z]+(?:\s+[A-Z]?[a-zA-Z]+)*,\s*){1,3}(?:Kabupaten|Kota)?\s*[A-Z][a-zA-Z\s]{2,45})/
    );
  return m?.[1]
    ? decodeHtmlEntities(m[1].replace(/['",]+$/, '').replace(/\s+/g, ' ').trim()).slice(0, 220)
    : '';
}

/** Handles minified JS scientific notation (15e3, 2e4), floats, underscores, k/rb shorthand, and Rp strings. */
function parsePriceFlexible(raw: unknown, allowZero = false): number | undefined {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return undefined;
    const rounded = Math.round(raw);
    if (allowZero && rounded === 0) return 0;
    return rounded >= 500 && rounded <= 1_000_000_000 ? rounded : undefined;
  }
  const s = String(raw ?? '')
    .replace(/rp\.?|idr/gi, '')
    .replace(/,-$/g, '')
    .replace(/_/g, '')
    .trim()
    .replace(/^[^\d]+/, '');
  if (!s) return undefined;

  if (/^\d+(?:\.\d+)?e[+-]?\d+$/i.test(s)) {
    const n = Math.round(Number(s));
    if (!Number.isFinite(n)) return undefined;
    if (allowZero && n === 0) return 0;
    return n >= 500 && n <= 1_000_000_000 ? n : undefined;
  }

  const shorthand = s.match(/^(\d+(?:[.,]\d+)?)\s*(?:k|rb|ribu)$/i);
  if (shorthand) {
    const val = Math.round(parseFloat(shorthand[1].replace(',', '.')) * 1000);
    return val >= 500 && val <= 1_000_000_000 ? val : undefined;
  }

  if (/^\d+\.\d{1,2}$/.test(s)) {
    const n = Math.round(Number(s));
    if (allowZero && n === 0) return 0;
    return n >= 500 && n <= 1_000_000_000 ? n : undefined;
  }

  const digits = s
    .replace(/[.,](?=\d{3}(?:[.,]|$))/g, '')
    .replace(/[.,]\d*$/, '')
    .replace(/[^\d]/g, '');
  if (!digits) return undefined;
  const n = Number(digits);
  if (!Number.isFinite(n)) return undefined;
  if (allowZero && n === 0) return 0;
  return n >= 500 && n <= 1_000_000_000 ? Math.round(n) : undefined;
}

/** Parses only top-level key/value entries inside a `{...}` chunk so nested arrays/objects cannot pollute fields. */
function parseTopLevelObjectFields(chunk: string): Record<string, ParsedFieldEntry> {
  const fields: Record<string, ParsedFieldEntry> = {};
  if (!chunk.startsWith('{') || !chunk.endsWith('}')) return fields;
  const len = chunk.length - 1;
  let i = 1;

  const skipWsAndComma = () => {
    while (i < len && /[\s,]/.test(chunk[i])) i++;
  };

  while (i < len) {
    skipWsAndComma();
    if (i >= len) break;

    let key = '';
    if (chunk[i] === '"' || chunk[i] === "'") {
      const q = chunk[i++];
      const kStart = i;
      while (i < len && chunk[i] !== q) {
        if (chunk[i] === '\\') i++;
        i++;
      }
      key = chunk.slice(kStart, i);
      if (i < len) i++;
    } else if (/[A-Za-z_$]/.test(chunk[i])) {
      const kStart = i;
      while (i < len && /[\w$]/.test(chunk[i])) i++;
      key = chunk.slice(kStart, i);
    } else {
      break;
    }

    while (i < len && /\s/.test(chunk[i])) i++;
    if (chunk[i] !== ':') {
      let d = 0;
      let q: string | null = null;
      while (i < len) {
        const ch = chunk[i];
        if (q) {
          if (ch === '\\') i++;
          else if (ch === q) q = null;
        } else if (ch === '"' || ch === "'" || ch === '`') q = ch;
        else if (ch === '{' || ch === '[' || ch === '(') d++;
        else if (ch === '}' || ch === ']' || ch === ')') d--;
        else if (ch === ',' && d === 0) break;
        i++;
      }
      continue;
    }
    i++;
    while (i < len && /\s/.test(chunk[i])) i++;

    const vStart = i;
    const ch0 = chunk[i];
    if (ch0 === '"' || ch0 === "'" || ch0 === '`') {
      const q = chunk[i++];
      let hasExpr = false;
      while (i < len) {
        const c = chunk[i];
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (q === '`' && c === '$' && chunk[i + 1] === '{') hasExpr = true;
        if (c === q) {
          i++;
          break;
        }
        i++;
      }
      const rawToken = chunk.slice(vStart, i);
      const inner = rawToken.slice(1, -1);
      fields[key] = hasExpr
        ? { raw: rawToken }
        : { raw: rawToken, str: unescapeJsString(inner) };
    } else if (ch0 === '{' || ch0 === '[' || ch0 === '(') {
      let depth = 0;
      let q: string | null = null;
      while (i < len) {
        const c = chunk[i];
        if (q) {
          if (c === '\\') i++;
          else if (c === q) q = null;
        } else if (c === '"' || c === "'" || c === '`') q = c;
        else if (c === '{' || c === '[' || c === '(') depth++;
        else if (c === '}' || c === ']' || c === ')') {
          depth--;
          if (depth === 0) {
            i++;
            break;
          }
        }
        i++;
      }
      fields[key] = { raw: chunk.slice(vStart, i) };
    } else {
      let depth = 0;
      let q: string | null = null;
      while (i < len) {
        const c = chunk[i];
        if (q) {
          if (c === '\\') i++;
          else if (c === q) q = null;
        } else if (c === '"' || c === "'" || c === '`') q = c;
        else if (c === '{' || c === '[' || c === '(') depth++;
        else if (c === '}' || c === ']' || c === ')') {
          if (depth === 0) break;
          depth--;
        } else if (c === ',' && depth === 0) break;
        i++;
      }
      fields[key] = { raw: chunk.slice(vStart, i).trim() };
    }
  }
  return fields;
}

function getFieldStr(fields: Record<string, ParsedFieldEntry>, keys: string[]): string {
  for (const k of keys) {
    const val = fields[k]?.str;
    if (val) return val;
  }
  return '';
}

function extractUniqueImageVarMap(code: string, baseUrl: string): Map<string, string> {
  const counts = new Map<string, number>();
  const rawMap = new Map<string, string>();
  const re =
    /(?:const|let|var|,)\s*([A-Za-z_$][\w$]{1,30})\s*=\s*["'`]((?:https?:\/\/[^"'`\s\\]+|\.?\/(?:src\/)?(?:assets|images|img|media|static|uploads)\/[^"'`\s\\]+)\.(?:jpe?g|png|webp|avif)(?:\?[^"'`\s\\]*)?)["'`]/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = re.exec(code)) !== null && scanned < 150) {
    scanned++;
    const ident = m[1];
    const urlStr = m[2];
    if (!ident || !urlStr || urlStr.includes('${')) continue;
    counts.set(ident, (counts.get(ident) || 0) + 1);
    rawMap.set(ident, resolveSafeCandidateUrl(urlStr, baseUrl));
  }
  const unique = new Map<string, string>();
  for (const [ident, abs] of rawMap.entries()) {
    if (abs && counts.get(ident) === 1) {
      unique.set(ident, abs);
    }
  }
  return unique;
}

function extractVariantsFromRawArray(
  rawArray: string | undefined,
  basePrice: number
): Array<{ name: string; priceDelta: number }> {
  if (!rawArray || !rawArray.startsWith('[')) return [];
  const variants: Array<{ name: string; priceDelta: number }> = [];
  const seen = new Set<string>();
  let i = 1;
  while (i < rawArray.length - 1 && variants.length < 12) {
    if (rawArray[i] !== '{') {
      i++;
      continue;
    }
    const start = i;
    let depth = 0;
    let q: string | null = null;
    while (i < rawArray.length) {
      const c = rawArray[i];
      if (q) {
        if (c === '\\') i++;
        else if (c === q) q = null;
      } else if (c === '"' || c === "'" || c === '`') q = c;
      else if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          i++;
          break;
        }
      }
      i++;
    }
    const vFields = parseTopLevelObjectFields(rawArray.slice(start, i));
    const name = getFieldStr(vFields, ['name', 'label', 'title', 'nama']);
    if (!name || name.length > 60) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;

    let priceDelta = 0;
    const deltaEntry =
      vFields.priceDelta || vFields.extraPrice || vFields.addPrice || vFields.delta;
    if (deltaEntry) {
      const parsed = parsePriceFlexible(deltaEntry.str ?? deltaEntry.raw, true);
      if (parsed !== undefined) priceDelta = parsed;
    } else if (vFields.price || vFields.harga) {
      const pEntry = vFields.price || vFields.harga;
      const parsed = parsePriceFlexible(pEntry.str ?? pEntry.raw, true);
      if (parsed !== undefined) {
        priceDelta = parsed >= basePrice * 0.5 ? parsed - basePrice : parsed;
      }
    }
    priceDelta = Math.max(-100_000_000, Math.min(100_000_000, Math.round(priceDelta)));
    seen.add(key);
    variants.push({ name, priceDelta });
  }
  return variants;
}

function extractProductsFromBundleCode(
  code: string,
  baseUrl: string,
  fallbackStatus: 'Tersedia' | 'Pre-Order'
): DetectedStoreProduct[] {
  const candidates: Array<{ start: number; end: number; product: DetectedStoreProduct }> = [];
  const imageVarMap = extractUniqueImageVarMap(code, baseUrl);
  const keyRe =
    /(?:^|[,{\s])["']?(?:price|harga|price_idr|unitPrice|basePrice|hargaJual|bundlePrice|promoPrice|packagePrice|salePrice|hargaPromo|hargaPaket)["']?\s*:/gi;
  let keyMatch: RegExpExecArray | null;
  let scanned = 0;

  while ((keyMatch = keyRe.exec(code)) !== null && scanned < 3500) {
    scanned++;
    const pivot = keyMatch.index + (/[,{\s]/.test(keyMatch[0][0]) ? 1 : 0);

    let start = -1;
    let depth = 0;
    for (let i = pivot; i >= Math.max(0, pivot - 2200); i--) {
      const ch = code[i];
      if (ch === '}') depth++;
      else if (ch === '{') {
        if (depth === 0) {
          start = i;
          break;
        }
        depth--;
      }
    }
    if (start === -1) continue;

    const prefix = code.slice(Math.max(0, start - 200), start);
    if (SUB_ARRAY_PREFIX_RE.test(prefix)) continue;

    let end = -1;
    depth = 0;
    let q: '"' | "'" | '`' | null = null;
    for (let i = start; i < Math.min(code.length, start + 3500); i++) {
      const ch = code[i];
      if (q) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === q) q = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        q = ch;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end === -1) continue;

    const fields = parseTopLevelObjectFields(code.slice(start, end));
    const priceEntry =
      fields.bundlePrice ||
      fields.promoPrice ||
      fields.packagePrice ||
      fields.salePrice ||
      fields.hargaPromo ||
      fields.hargaPaket ||
      fields.price ||
      fields.harga ||
      fields.price_idr ||
      fields.unitPrice ||
      fields.basePrice ||
      fields.hargaJual;
    const price = priceEntry
      ? parsePriceFlexible(priceEntry.str ?? priceEntry.raw, false)
      : undefined;
    if (price === undefined) continue;

    const metaText = getFieldStr(fields, ['meta', 'packaging', 'kemasan', 'subtitle']);
    let description = getFieldStr(fields, [
      'description',
      'desc',
      'deskripsi',
      'itemsText',
      'subtitle',
      'meta',
    ]);
    if (
      !description &&
      fields.items?.raw &&
      fields.items.raw.startsWith('[') &&
      !fields.items.raw.includes('{')
    ) {
      const strParts: string[] = [];
      const itemStrRe = /["'`]([^"'`\\]{2,120})["'`]/g;
      let im: RegExpExecArray | null;
      while ((im = itemStrRe.exec(fields.items.raw)) !== null && strParts.length < 8) {
        strParts.push(unescapeJsString(im[1]));
      }
      if (strParts.length > 0) description = strParts.join(' + ');
    }

    let rawImage = getFieldStr(fields, ['image', 'imageUrl', 'img', 'photo', 'thumbnail']);
    if (!rawImage) {
      const imgEntry = fields.image || fields.imageUrl || fields.img || fields.photo || fields.thumbnail;
      if (imgEntry && /^[A-Za-z_$][\w$]{1,30}$/.test(imgEntry.raw)) {
        rawImage = imageVarMap.get(imgEntry.raw) || '';
      }
    }

    let title = getFieldStr(fields, [
      'name',
      'title',
      'nama',
      'productName',
      'menuName',
      'itemName',
    ]);
    if (!title && (description || rawImage)) {
      title = getFieldStr(fields, ['label']);
    }
    if (!title || title.length < 2 || title.length > 140) continue;
    if (NON_PRODUCT_TITLE_RE.test(title.trim())) continue;

    const promoBadge = getFieldStr(fields, ['badge', 'promo', 'tag']);
    const rawCat = getFieldStr(fields, ['category', 'kategori']);
    let imageUrl = '';
    if (rawImage && (IMAGE_EXT_RE.test(rawImage) || /^https?:\/\//i.test(rawImage))) {
      imageUrl = resolveSafeCandidateUrl(rawImage, baseUrl);
    }

    const variantsArr = extractVariantsFromRawArray(
      (fields.variants || fields.options || fields.sizes || fields.levels)?.raw,
      price
    );

    const category = detectCategoryFromText(`${title} ${rawCat} ${description} ${metaText}`);
    const unit = detectUnitFromProduct(title, category, `${metaText} ${description}`);

    candidates.push({
      start,
      end,
      product: {
        title: title.slice(0, 140),
        price,
        unit,
        category,
        status: fallbackStatus,
        description: description ? description.slice(0, 500) : undefined,
        imageUrl: imageUrl || undefined,
        promoBadge: promoBadge ? promoBadge.slice(0, 40) : undefined,
        variants: variantsArr.length > 0 ? variantsArr : undefined,
      },
    });
  }

  const results: DetectedStoreProduct[] = [];
  const seenTitles = new Set<string>();
  for (const cand of candidates) {
    const isNested = candidates.some(
      (other) => other !== cand && other.start < cand.start && cand.end < other.end
    );
    if (isNested) continue;
    const key = cand.product.title.toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    results.push(cand.product);
    if (results.length >= MAX_DETECTED_PRODUCTS) break;
  }

  return results;
}

function extractProductsFromHtmlBlocks(
  html: string,
  baseUrl: string,
  fallbackStatus: 'Tersedia' | 'Pre-Order'
): DetectedStoreProduct[] {
  const results: DetectedStoreProduct[] = [];
  const seen = new Set<string>();
  const blocks =
    html.match(/<(?:article|li|tr|div)\b[^>]*>[\s\S]{15,2400}?<\/(?:article|li|tr|div)>/gi) || [];

  for (const block of blocks.slice(0, 350)) {
    if (results.length >= MAX_DETECTED_PRODUCTS) break;
    const priceMatch = block.match(
      /(?:Rp\.?\s*|IDR\s*)(\d{1,3}(?:[.,]\d{3})+|\d{4,9})(?:\s*(?:\/|per)\s*([a-zA-Z]{2,14}))?/i
    );
    if (!priceMatch) continue;
    const price = parsePriceFlexible(priceMatch[1]);
    if (!price) continue;

    const imgMatch =
      block.match(/<img\b[^>]*?\b(?:src|data-src)\s*=\s*(?:"([^"]+)"|'([^']+)')/i) || null;
    const imageUrl =
      imgMatch?.[1] || imgMatch?.[2]
        ? resolveSafeCandidateUrl(imgMatch[1] || imgMatch[2], baseUrl)
        : '';

    const headingMatch = block.match(
      /<(?:h[1-6]|strong|b|a|span)\b[^>]*>([^<]{3,120})<\/(?:h[1-6]|strong|b|a|span)>/i
    );
    let title = headingMatch?.[1] ? decodeHtmlEntities(headingMatch[1].trim()) : '';
    if (!title) {
      const plain = stripTags(block);
      title = plain.split(/(?:Rp\.?|IDR)/i)[0]?.replace(/[-–—:|]+$/, '').trim() || '';
    }
    if (!title || title.length < 3 || title.length > 140) continue;
    if (NON_PRODUCT_TITLE_RE.test(title.trim())) continue;

    const dedupeKey = title.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const descPlain = stripTags(block).replace(title, '').replace(priceMatch[0], '').trim();
    const category = detectCategoryFromText(`${title} ${descPlain}`);
    const unit = (priceMatch[2] || detectUnitFromProduct(title, category, descPlain)).toLowerCase();

    results.push({
      title: title.slice(0, 140),
      price,
      unit: unit.slice(0, 24),
      category,
      status: fallbackStatus,
      description: descPlain ? descPlain.slice(0, 400) : undefined,
      imageUrl: imageUrl || undefined,
    });
  }

  return results;
}

function extractImagesFromBundleCode(
  code: string,
  baseUrl: string
): { heroImageUrl: string; logoUrl: string; galleryUrls: string[] } {
  const candidateRe =
    /["'`]((?:https?:\/\/[^"'`\s\\]+|\.?\/(?:src\/)?(?:assets|images|img|media|static|uploads)\/[^"'`\s\\]+|\/[A-Za-z0-9_\-./]+)\.(?:jpe?g|png|webp|avif)(?:\?[^"'`\s\\]*)?)["'`]/gi;
  const seen = new Set<string>();
  const allCandidates: Array<{ raw: string; abs: string }> = [];
  let match: RegExpExecArray | null;
  let scanned = 0;

  while ((match = candidateRe.exec(code)) !== null && scanned < 320) {
    scanned++;
    const raw = (match[1] || '').trim();
    if (
      !raw ||
      raw.includes('${') ||
      /node_modules|spacer|pixel|1x1|blank|placeholder/i.test(raw)
    ) {
      continue;
    }
    const abs = resolveSafeCandidateUrl(raw, baseUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    allCandidates.push({ raw, abs });
  }

  const logoCandidate = allCandidates.find((c) =>
    /(?:logo|brand|emblem|avatar|apple-touch|favicon|icon)/i.test(c.raw)
  );
  const heroCandidate =
    allCandidates.find((c) => /(?:hero|banner|cover|header|showcase|featured)/i.test(c.raw)) ||
    allCandidates.find(
      (c) =>
        c.abs !== logoCandidate?.abs &&
        /(?:menu|product|produk|bowl|food|makanan|foto|photo)/i.test(c.raw)
    ) ||
    allCandidates.find((c) => c.abs !== logoCandidate?.abs) ||
    allCandidates[0];

  const galleryUrls = allCandidates
    .map((c) => c.abs)
    .filter((u) => u !== logoCandidate?.abs)
    .slice(0, 12);

  return {
    heroImageUrl: heroCandidate?.abs || '',
    logoUrl: logoCandidate?.abs || '',
    galleryUrls,
  };
}

function extractGalleryFromHtml(html: string, baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of imgs.slice(0, 60)) {
    const m =
      tag.match(/\b(?:src|data-src|data-lazy-src)\s*=\s*(?:"([^"]+)"|'([^']+)')/i) || null;
    const raw = (m?.[1] || m?.[2] || '').trim();
    if (!raw || /^(data:|blob:|javascript:)/i.test(raw)) continue;
    if (/favicon|spacer|pixel|1x1|blank\.gif|transparent|emoji/i.test(raw)) continue;
    const abs = resolveSafeCandidateUrl(raw, baseUrl);
    if (!abs || seen.has(abs)) continue;
    seen.add(abs);
    out.push(abs);
    if (out.length >= 12) break;
  }
  return out;
}

function extractContactLinksFromHtml(
  html: string,
  baseUrl: string
): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  const seen = new Set<string>();
  const anchors = html.match(/<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi) || [];
  for (const tag of anchors.slice(0, 120)) {
    const m = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    const href = (m?.[1] || m?.[2] || '').trim();
    if (!href) continue;
    const lower = href.toLowerCase();
    if (
      lower.includes('wa.me') ||
      lower.includes('whatsapp.com') ||
      lower.includes('instagram.com') ||
      lower.includes('tiktok.com') ||
      lower.includes('facebook.com') ||
      lower.startsWith('mailto:') ||
      lower.startsWith('tel:')
    ) {
      const safe =
        lower.startsWith('mailto:') || lower.startsWith('tel:')
          ? href
          : resolveSafeCandidateUrl(href, baseUrl);
      if (!safe || seen.has(safe)) continue;
      seen.add(safe);
      const label =
        lower.includes('wa.me') || lower.includes('whatsapp')
          ? 'WhatsApp'
          : lower.includes('instagram')
            ? 'Instagram'
            : lower.includes('tiktok')
              ? 'TikTok'
              : lower.includes('facebook')
                ? 'Facebook'
                : lower.startsWith('mailto:')
                  ? 'Email'
                  : 'Telepon';
      out.push({ label, url: safe });
      if (out.length >= 8) break;
    }
  }
  return out;
}

function extractDeliveryOptionsFromText(text: string): string[] {
  const opts: string[] = [];
  if (/\b(ambil|pickup|di\s*tempat|sekretariat)\b/i.test(text)) {
    opts.push('Ambil di Toko / Sekretariat');
  }
  if (/\b(antar|kurir|delivery|cod|bayar\s*di\s*tempat)\b/i.test(text)) {
    opts.push('Antar Kurir Lokal');
  }
  if (/\b(gojek|grab|gofood|shopeefood|ojek)\b/i.test(text)) {
    opts.push('Ojek / Delivery Online');
  }
  if (/\b(jne|j&t|jnt|sicepat|anteraja|ekspedisi|kirim\s*luar)\b/i.test(text)) {
    opts.push('Ekspedisi Luar Kota');
  }
  return opts;
}

/** Collects both <script src> and Vite <link rel="modulepreload"> on the same origin. */
function extractSameOriginModuleScriptUrls(html: string, finalUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let originHost = '';
  try {
    originHost = new URL(finalUrl).hostname.toLowerCase();
  } catch {
    return out;
  }

  const pushIfSameOrigin = (rawSrc: string) => {
    if (!rawSrc || out.length >= MAX_SCRIPT_FETCHES) return;
    const abs = resolveSafeCandidateUrl(rawSrc, finalUrl);
    if (!abs || seen.has(abs)) return;
    try {
      const parsed = new URL(abs);
      if (parsed.hostname.toLowerCase() !== originHost) return;
      if (!/\.(?:m?js|json)(?:\?|$)/i.test(parsed.pathname)) return;
      seen.add(abs);
      out.push(abs);
    } catch {
      // skip invalid
    }
  };

  const scriptTags = html.match(/<script\b[^>]*src\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi) || [];
  for (const tag of scriptTags.slice(0, 16)) {
    const srcMatch = tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    pushIfSameOrigin(srcMatch?.[1] || srcMatch?.[2] || '');
  }

  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags.slice(0, 24)) {
    if (!/rel\s*=\s*["'][^"']*modulepreload/i.test(tag)) continue;
    const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]+)"|'([^']+)')/i);
    pushIfSameOrigin(hrefMatch?.[1] || hrefMatch?.[2] || '');
  }

  return out;
}

/** Finds Vite lazy-loaded chunk references inside the entry JS bundle. */
function extractDynamicChunkUrls(
  jsCode: string,
  scriptUrl: string,
  originHost: string,
  seen: Set<string>
): string[] {
  const candidates: Array<{ url: string; priority: number }> = [];
  const re = /["'`]((?:\.\/|\/assets\/|assets\/)[\w\-./]+\.m?js(?:\?[^"'`\s\\]*)?)["'`]/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = re.exec(jsCode)) !== null && scanned < 200) {
    scanned++;
    const raw = (m[1] || '').trim();
    if (!raw || raw.includes('${')) continue;
    const normalizedRel = raw.startsWith('assets/') ? `/${raw}` : raw;
    const abs = resolveSafeCandidateUrl(normalizedRel, scriptUrl);
    if (!abs || seen.has(abs)) continue;
    try {
      const parsed = new URL(abs);
      if (parsed.hostname.toLowerCase() !== originHost) continue;
      if (/vendor|polyfill|react-dom|lucide|firebase/i.test(parsed.pathname)) continue;
      const priority = /menu|data|product|produk|catalog|katalog|store|shop|toko|item|food|bowl|config|content/i.test(
        parsed.pathname
      )
        ? 0
        : 1;
      candidates.push({ url: abs, priority });
    } catch {
      // skip invalid
    }
  }
  return candidates
    .sort((a, b) => a.priority - b.priority)
    .map((c) => c.url)
    .filter((u, idx, arr) => arr.indexOf(u) === idx)
    .slice(0, 4);
}

function normalizeHourRange(raw: string): string {
  return raw
    .replace(/\s*&\s*/g, ' & ')
    .replace(/\s*([-–])\s*/g, '–')
    .replace(/\./g, ':')
    .trim();
}

function extractStoreHoursFromCodeOrHtml(text: string): string {
  const m = text.match(
    /start\s*:\s*['"`](\d{2}:\d{2})['"`][^}]{0,50}end\s*:\s*['"`](\d{2}:\d{2})['"`]/i
  );
  const m2 = text.match(
    /start2\s*:\s*['"`](\d{2}:\d{2})['"`][^}]{0,50}end2\s*:\s*['"`](\d{2}:\d{2})['"`]/i
  );
  const friMatch = text.match(
    /Jumat[^0-9]{0,24}(\d{2}[.:]\d{2}\s*[-–]\s*\d{2}[.:]\d{2}(?:\s*(?:&|,|dan)\s*\d{2}[.:]\d{2}\s*[-–]\s*\d{2}[.:]\d{2})?)/i
  );

  if (m?.[1] && m?.[2]) {
    const baseRange =
      m2?.[1] && m2?.[2] ? `${m[1]}–${m[2]} & ${m2[1]}–${m2[2]}` : `${m[1]}–${m[2]}`;
    const base = `${baseRange} WIB`;
    if (friMatch?.[1]) {
      const normalizedFri = normalizeHourRange(friMatch[1]);
      if (normalizedFri.replace(/\s+/g, '') !== baseRange.replace(/\s+/g, '')) {
        return `${base} (Jumat ${normalizedFri})`;
      }
    }
    return base;
  }

  const monMatch = text.match(
    /Senin[^0-9]{0,24}(\d{2}[.:]\d{2}\s*[-–]\s*\d{2}[.:]\d{2}(?:\s*(?:&|,|dan)\s*\d{2}[.:]\d{2}\s*[-–]\s*\d{2}[.:]\d{2})?)/i
  );
  if (monMatch?.[1]) {
    const normalizedMon = normalizeHourRange(monMatch[1]);
    const base = `${normalizedMon} WIB`;
    if (friMatch?.[1]) {
      const normalizedFri = normalizeHourRange(friMatch[1]);
      if (normalizedFri.replace(/\s+/g, '') !== normalizedMon.replace(/\s+/g, '')) {
        return `${base} (Jumat ${normalizedFri})`;
      }
    }
    return base;
  }

  const hourLine = text.match(
    /(?:Buka|Jam\s*(?:Buka|Operasional))[:\s]*([0-9]{1,2}[.:][0-9]{2}\s*[-–]\s*[0-9]{1,2}[.:][0-9]{2}(?:\s*(?:&|,|dan)\s*[0-9]{1,2}[.:][0-9]{2}\s*[-–]\s*[0-9]{1,2}[.:][0-9]{2})?(?:\s*WIB)?)/i
  );
  return hourLine?.[1] ? hourLine[1].trim() : '';
}

function extractHomepageLinks(
  html: string,
  baseUrl: string,
  jsonLdItems: Array<{ label: string; url: string }>
): Array<{ label: string; url: string }> {
  const out: Array<{ label: string; url: string }> = [];
  const seenUrls = new Set<string>();
  const seenLabels = new Set<string>();

  const pushLink = (rawLabel: string, rawUrl: string) => {
    if (out.length >= 10) return;
    const label = rawLabel.replace(/\s+/g, ' ').trim();
    if (label.length < 3 || label.length > 48) return;
    const safeUrl = resolveSafeCandidateUrl(rawUrl, baseUrl);
    if (!safeUrl) return;
    const key = label.toLowerCase();
    if (seenUrls.has(safeUrl) || seenLabels.has(key)) return;
    seenUrls.add(safeUrl);
    seenLabels.add(key);
    out.push({ label, url: safeUrl });
  };

  for (const item of jsonLdItems) pushLink(item.label, item.url);

  const anchorRe = /<a\b[^>]*?href\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  let scanned = 0;
  while ((m = anchorRe.exec(html)) !== null && scanned < 120 && out.length < 10) {
    scanned++;
    const href = (m[1] || m[2] || '').trim();
    if (!href || href.startsWith('#') || /^(javascript|mailto|tel):/i.test(href)) continue;
    pushLink(stripTags(m[3] || ''), href);
  }
  return out;
}

function collectJsonLdProducts(
  node: any,
  out: DetectedStoreProduct[],
  fallbackImage: string,
  depth = 0
): void {
  if (!node || typeof node !== 'object' || depth > 5 || out.length >= MAX_DETECTED_PRODUCTS) return;
  if (Array.isArray(node)) {
    for (const child of node) collectJsonLdProducts(child, out, fallbackImage, depth + 1);
    return;
  }

  const nodeType = String(node['@type'] || '');
  let nodeImg = fallbackImage;
  const rawImg = node.image || node.logo;
  if (typeof rawImg === 'string') nodeImg = rawImg;
  else if (Array.isArray(rawImg) && typeof rawImg[0] === 'string') nodeImg = rawImg[0];
  else if (rawImg && typeof rawImg.url === 'string') nodeImg = rawImg.url;

  if (
    /Product|MenuItem|Food|Offer/i.test(nodeType) &&
    typeof node.name === 'string' &&
    node.name.trim()
  ) {
    const offer = node.offers
      ? Array.isArray(node.offers)
        ? node.offers[0]
        : node.offers
      : null;
    const price = parsePriceFlexible(offer?.price ?? offer?.lowPrice ?? node.price);
    const title = node.name.trim();
    if (!out.some((p) => p.title.toLowerCase() === title.toLowerCase())) {
      const desc = typeof node.description === 'string' ? node.description.trim() : '';
      const cat = detectCategoryFromText(`${title} ${desc}`);
      out.push({
        title: title.slice(0, 140),
        price,
        unit: detectUnitFromProduct(title, cat, desc),
        category: cat,
        description: desc ? desc.slice(0, 500) : undefined,
        imageUrl: nodeImg || undefined,
      });
    }
  }

  for (const key of ['hasMenu', 'hasMenuSection', 'hasMenuItem', 'itemListElement', '@graph']) {
    if (node[key]) collectJsonLdProducts(node[key], out, nodeImg, depth + 1);
  }
}

function extractJsonLdStoreData(html: string) {
  const result = {
    image: '',
    title: '',
    description: '',
    price: undefined as number | undefined,
    whatsapp: '',
    address: '',
    items: [] as Array<{ label: string; url: string }>,
    products: [] as DetectedStoreProduct[],
  };
  const scripts =
    html.match(/<script[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) ||
    [];
  for (const scriptTag of scripts.slice(0, 12)) {
    const inner = scriptTag
      .replace(/^<script[^>]*>/i, '')
      .replace(/<\/script>$/i, '')
      .trim();
    if (!inner || inner.length > 300_000) continue;
    try {
      const parsed = JSON.parse(inner);
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed?.['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        let nodeImg = '';
        const img = node.image || node.logo;
        if (typeof img === 'string') nodeImg = img;
        else if (Array.isArray(img) && typeof img[0] === 'string') nodeImg = img[0];
        else if (img && typeof img.url === 'string') nodeImg = img.url;
        if (!result.image && nodeImg) result.image = nodeImg;

        if (!result.title && typeof node.name === 'string') result.title = node.name.trim();
        if (!result.description && typeof node.description === 'string') {
          result.description = node.description.trim();
        }
        if (!result.whatsapp && typeof node.telephone === 'string') {
          result.whatsapp = extractIndonesianWhatsapp(node.telephone);
        }
        if (!result.address && node.address) {
          const addr = node.address;
          if (typeof addr === 'string') result.address = addr.trim();
          else if (typeof addr === 'object') {
            const parts = [addr.streetAddress, addr.addressLocality, addr.addressRegion]
              .filter((x) => typeof x === 'string' && x.trim())
              .map((x) => x.trim());
            if (parts.length) result.address = parts.join(', ').slice(0, 220);
          }
        }
        if (node.offers) {
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const rawPrice = parsePriceFlexible(offer?.price ?? offer?.lowPrice);
          if (rawPrice !== undefined && result.price === undefined) result.price = rawPrice;
        }
        collectJsonLdProducts(node, result.products, nodeImg);
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return result;
}

function extractStorePreviewFromHtml(html: string, finalUrl: string) {
  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./i, '');
  } catch {
    host = '';
  }

  const jsonLd = extractJsonLdStoreData(html);
  const ogImage =
    extractMetaContent(html, 'property', 'og:image:secure_url') ||
    extractMetaContent(html, 'property', 'og:image:url') ||
    extractMetaContent(html, 'property', 'og:image') ||
    extractMetaContent(html, 'name', 'og:image') ||
    extractMetaContent(html, 'name', 'twitter:image') ||
    extractMetaContent(html, 'property', 'twitter:image') ||
    jsonLd.image ||
    extractLinkHref(html, /^image_src$/i) ||
    '';

  const iconHref =
    extractLinkHref(html, /apple-touch-icon/i) || extractLinkHref(html, /\bicon\b/i) || '';

  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle =
    extractMetaContent(html, 'property', 'og:title') ||
    extractMetaContent(html, 'name', 'twitter:title') ||
    jsonLd.title ||
    (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1].replace(/\s+/g, ' ').trim()) : '');

  const description =
    extractMetaContent(html, 'property', 'og:description') ||
    extractMetaContent(html, 'name', 'description') ||
    jsonLd.description ||
    '';

  const rawSiteName = extractMetaContent(html, 'property', 'og:site_name');
  const titleStorePrefix = rawTitle ? rawTitle.split(/\s*[—|–-]\s*/)[0]?.trim() : '';
  const storeName = (rawSiteName || titleStorePrefix || host).slice(0, 120);

  const rawThemeColor = extractMetaContent(html, 'name', 'theme-color');
  const themeColor = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawThemeColor) ? rawThemeColor : '';

  const imageUrl = resolveSafeCandidateUrl(ogImage, finalUrl);
  const extractedIconUrl = resolveSafeCandidateUrl(iconHref, finalUrl);
  const homepageLinks = extractHomepageLinks(html, finalUrl, jsonLd.items);
  const contactLinks = extractContactLinksFromHtml(html, finalUrl);
  const galleryUrls = extractGalleryFromHtml(html, finalUrl);
  const platformName = detectPlatformName(host);

  const plainBody = stripTags(html.slice(0, 80_000));
  const combinedText = `${rawTitle} ${description} ${plainBody}`;
  const whatsapp =
    jsonLd.whatsapp ||
    extractIndonesianWhatsapp(
      `${contactLinks.map((c) => c.url).join(' ')} ${description} ${html.slice(0, 80_000)}`
    );
  const storeAddress = jsonLd.address || extractAddressSnippet(combinedText);
  const storeHours = extractStoreHoursFromCodeOrHtml(`${combinedText} ${html.slice(0, 60_000)}`);
  const deliveryOptions = extractDeliveryOptionsFromText(combinedText);
  const suggestedStatus: 'Tersedia' | 'Pre-Order' = /\b(pre[\s-]*order|\(po\)|sistem\s+po)\b/i.test(
    combinedText
  )
    ? 'Pre-Order'
    : 'Tersedia';
  const suggestedCategory = detectCategoryFromText(
    `${rawTitle} ${description} ${plainBody.slice(0, 600)}`
  );
  const suggestedUnit = detectUnitFromProduct(
    `${rawTitle} ${description}`,
    suggestedCategory,
    plainBody.slice(0, 600)
  );

  const htmlBlocksProducts =
    jsonLd.products.length > 0
      ? jsonLd.products
      : extractProductsFromHtmlBlocks(html, finalUrl, suggestedStatus);

  return {
    siteName: storeName.slice(0, 80),
    storeName,
    host,
    platformName,
    themeColor,
    title: rawTitle.slice(0, 160),
    description: description.slice(0, 500),
    price: jsonLd.price ?? htmlBlocksProducts[0]?.price,
    whatsapp,
    storeAddress,
    storeHours,
    deliveryOptions,
    contactLinks,
    suggestedCategory,
    suggestedUnit,
    suggestedStatus,
    imageUrl,
    galleryUrls,
    iconUrl: extractedIconUrl,
    faviconUrl: '',
    homepageLinks,
    detectedProducts: htmlBlocksProducts,
  };
}

function mergeDetectedProducts(
  primary: DetectedStoreProduct[],
  secondary: DetectedStoreProduct[]
): DetectedStoreProduct[] {
  const merged: DetectedStoreProduct[] = [];
  const seen = new Set<string>();
  for (const item of [...primary, ...secondary]) {
    const key = item.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= MAX_DETECTED_PRODUCTS) break;
  }
  return merged;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    // 0. GET /api/marketplace/image-proxy (SSRF-safe image proxy)
    if (pathname === '/api/marketplace/image-proxy' && method === 'GET') {
      const normalized = normalizeExternalUrl(String(url.searchParams.get('url') || ''));
      if (!normalized) {
        return new Response('Invalid image URL', { status: 400 });
      }
      try {
        const { response } = await safeFetchWithRedirects(normalized, {
          timeoutMs: PROXY_TIMEOUT_MS,
          accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        });
        if (!response.ok) return new Response('Upstream image error', { status: 502 });
        const contentType = String(response.headers.get('content-type') || '').toLowerCase();
        if (!contentType.startsWith('image/')) return new Response('Not an image', { status: 415 });
        const contentLength = Number(response.headers.get('content-length') || 0);
        if (contentLength > MAX_IMAGE_BYTES) return new Response('Image too large', { status: 413 });

        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength > MAX_IMAGE_BYTES) return new Response('Image too large', { status: 413 });

        const cleanContentType = contentType.split(';')[0] || 'image/jpeg';
        const headers: Record<string, string> = {
          'Content-Type': cleanContentType,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cache-Control': 'public, max-age=3600',
        };
        if (cleanContentType.includes('svg') || cleanContentType.includes('xml')) {
          headers['Content-Disposition'] = 'attachment';
        }
        return new Response(bytes, { status: 200, headers });
      } catch {
        return new Response('Failed to load image', { status: 502 });
      }
    }

    // 0b. POST /api/marketplace/link-preview (Complete storefront & menu extractor)
    if (pathname === '/api/marketplace/link-preview' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      const body = await readJsonBody(request);
      if (!body) {
        return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);
      }

      const normalized = normalizeExternalUrl(String(body.url || ''));
      if (!normalized) {
        return jsonResponse(
          { ok: false, error: 'Format URL toko/website tidak valid. Gunakan https://...' },
          400
        );
      }

      const forceRefresh = Boolean(body.forceRefresh);
      if (!forceRefresh) {
        const cached = memoryPreviewCache.get(normalized);
        if (cached && cached.expiresAt > Date.now()) {
          return jsonResponse(cached.payload);
        }
      }

      const host = new URL(normalized).hostname.replace(/^www\./i, '');
      const platformName = detectPlatformName(host);

      if (IMAGE_EXT_RE.test(normalized)) {
        return jsonResponse({
          ok: true,
          preview: {
            sourceUrl: normalized,
            siteName: host,
            storeName: host,
            host,
            platformName,
            themeColor: '',
            title: '',
            description: '',
            imageUrl: normalized,
            galleryUrls: [normalized],
            proxiedImageUrl: `/api/marketplace/image-proxy?url=${encodeURIComponent(normalized)}`,
            iconUrl: '',
            faviconUrl: '',
            homepageLinks: [],
            contactLinks: [],
            deliveryOptions: [],
            detectedProducts: [],
            iframeAllowed: false,
            isDirectImage: true,
          },
        });
      }

      const readLimitedText = async (
        resp: Response,
        maxBytes: number,
        stopOnBody: boolean
      ): Promise<string> => {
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
          if (stopOnBody && bytes > 900_000 && /<\/body>/i.test(out)) break;
        }
        reader.cancel().catch(() => {});
        return out;
      };

      const attemptAgents = [
        'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      ];

      let bestExtracted: ReturnType<typeof extractStorePreviewFromHtml> | null = null;
      let bestHtml = '';
      let bestFinalUrl = normalized;
      let bestIframeAllowed = false;
      let lastErrorMsg = '';
      let lastStatus = 0;

      for (const ua of attemptAgents) {
        try {
          const { response, finalUrl } = await safeFetchWithRedirects(normalized, {
            timeoutMs: PREVIEW_TIMEOUT_MS,
            accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
            userAgent: ua,
          });
          bestFinalUrl = finalUrl;
          lastStatus = response.status;
          const ct = String(response.headers.get('content-type') || '').toLowerCase();

          if (ct.startsWith('image/')) {
            response.body?.cancel?.().catch(() => {});
            return jsonResponse({
              ok: true,
              preview: {
                sourceUrl: finalUrl,
                siteName: host,
                storeName: host,
                host,
                platformName,
                themeColor: '',
                title: '',
                description: '',
                imageUrl: finalUrl,
                galleryUrls: [finalUrl],
                proxiedImageUrl: `/api/marketplace/image-proxy?url=${encodeURIComponent(finalUrl)}`,
                iconUrl: '',
                faviconUrl: '',
                homepageLinks: [],
                contactLinks: [],
                deliveryOptions: [],
                detectedProducts: [],
                iframeAllowed: false,
                isDirectImage: true,
              },
            });
          }
          if (!response.ok) {
            response.body?.cancel?.().catch(() => {});
            continue;
          }
          const iframeOk = isIframeAllowedByHeaders(response.headers, finalUrl);
          const html = await readLimitedText(response, MAX_HTML_BYTES, true);
          const extracted = extractStorePreviewFromHtml(html, finalUrl);
          if (
            !bestExtracted ||
            (!bestExtracted.imageUrl && extracted.imageUrl) ||
            extracted.detectedProducts.length > bestExtracted.detectedProducts.length
          ) {
            bestExtracted = extracted;
            bestHtml = html;
            bestIframeAllowed = iframeOk;
          }
          if (extracted.imageUrl && extracted.detectedProducts.length >= 2) {
            bestExtracted = extracted;
            bestHtml = html;
            bestIframeAllowed = iframeOk;
            break;
          }
        } catch (err: any) {
          lastErrorMsg =
            err?.name === 'AbortError'
              ? 'Waktu habis saat mengambil pratinjau toko.'
              : err?.message || 'Tidak dapat mengakses situs toko.';
        }
      }

      if (!bestExtracted) {
        return jsonResponse({
          ok: true,
          partial: true,
          warning:
            lastStatus > 0
              ? `Situs toko menolak akses otomatis (HTTP ${lastStatus}). Anda dapat mengisi detail produk secara manual di bawah.`
              : lastErrorMsg || 'Tidak dapat mengakses situs toko.',
          preview: {
            sourceUrl: bestFinalUrl,
            siteName: host,
            storeName: host,
            host,
            platformName,
            themeColor: '',
            title: '',
            description: '',
            imageUrl: '',
            galleryUrls: [],
            proxiedImageUrl: '',
            iconUrl: '',
            faviconUrl: '',
            homepageLinks: [],
            contactLinks: [],
            deliveryOptions: [],
            detectedProducts: [],
            iframeAllowed: false,
            isDirectImage: false,
          },
        });
      }

      const budget: SubrequestBudget = { remaining: 26 };
      let detectedProducts = [...bestExtracted.detectedProducts];
      let extraHours = bestExtracted.storeHours;
      let extraWhatsapp = bestExtracted.whatsapp;
      let extraAddress = bestExtracted.storeAddress;
      let extraDelivery = [...bestExtracted.deliveryOptions];
      let bundleHeroImage = '';
      let bundleLogoImage = '';
      let bundleGallery: string[] = [];

      if (bestHtml) {
        const originHost = new URL(bestFinalUrl).hostname.toLowerCase();
        const queue = extractSameOriginModuleScriptUrls(bestHtml, bestFinalUrl);
        const visitedScripts = new Set<string>(queue);
        let fetchedCount = 0;

        while (queue.length > 0 && fetchedCount < MAX_SCRIPT_FETCHES && budget.remaining > 8) {
          const scriptUrl = queue.shift()!;
          fetchedCount++;
          try {
            const { response } = await safeFetchWithRedirects(scriptUrl, {
              timeoutMs: 5000,
              accept: 'application/javascript,application/json,text/javascript,*/*',
              budget,
            });
            if (!response.ok) {
              response.body?.cancel?.().catch(() => {});
              continue;
            }
            const code = await readLimitedText(response, MAX_JS_BUNDLE_BYTES, false);
            const bundleProducts = extractProductsFromBundleCode(
              code,
              bestFinalUrl,
              bestExtracted.suggestedStatus
            );
            if (bundleProducts.length > 0) {
              detectedProducts = mergeDetectedProducts(detectedProducts, bundleProducts);
            }
            const imgs = extractImagesFromBundleCode(code, bestFinalUrl);
            if (!bundleHeroImage && imgs.heroImageUrl) bundleHeroImage = imgs.heroImageUrl;
            if (!bundleLogoImage && imgs.logoUrl) bundleLogoImage = imgs.logoUrl;
            bundleGallery = Array.from(new Set([...bundleGallery, ...imgs.galleryUrls])).slice(
              0,
              12
            );

            if (!extraHours) extraHours = extractStoreHoursFromCodeOrHtml(code);
            if (!extraWhatsapp) extraWhatsapp = extractIndonesianWhatsapp(code);
            if (!extraAddress) extraAddress = extractAddressSnippet(code);
            if (extraDelivery.length === 0) {
              extraDelivery = extractDeliveryOptionsFromText(code.slice(0, 120_000));
            }

            if (fetchedCount <= 2) {
              const dynamicChunks = extractDynamicChunkUrls(
                code,
                scriptUrl,
                originHost,
                visitedScripts
              );
              for (const chunkUrl of dynamicChunks) {
                visitedScripts.add(chunkUrl);
                queue.push(chunkUrl);
              }
            }
          } catch {
            // ignore script read errors
          }
        }
      }

      const sampleSrcProduct = detectedProducts.find(
        (p) => p.imageUrl && /\/src\//i.test(p.imageUrl)
      );
      const [heroReachable, logoReachable, srcProductsReachable] = await Promise.all([
        !bestExtracted.imageUrl && bundleHeroImage
          ? isReachableImageUrl(bundleHeroImage, budget)
          : Promise.resolve(false),
        !bestExtracted.iconUrl && bundleLogoImage
          ? isReachableImageUrl(bundleLogoImage, budget)
          : Promise.resolve(false),
        sampleSrcProduct?.imageUrl
          ? isReachableImageUrl(sampleSrcProduct.imageUrl, budget)
          : Promise.resolve(true),
      ]);

      if (!srcProductsReachable) {
        detectedProducts = detectedProducts.map((p) =>
          p.imageUrl && /\/src\//i.test(p.imageUrl) ? { ...p, imageUrl: undefined } : p
        );
      }

      const verifiedHero = heroReachable ? bundleHeroImage : '';
      const verifiedLogo = logoReachable ? bundleLogoImage : '';
      const verifiedBundleGallery = bundleGallery.filter((u) =>
        /\/src\//i.test(u) ? srcProductsReachable : true
      );

      const productImages = detectedProducts
        .map((p) => p.imageUrl)
        .filter((u): u is string => Boolean(u));
      const allGallery = Array.from(
        new Set(
          [
            bestExtracted.imageUrl,
            verifiedHero,
            ...productImages,
            ...bestExtracted.galleryUrls,
            ...verifiedBundleGallery,
          ].filter(Boolean)
        )
      ).slice(0, 12);

      const firstDetected = detectedProducts[0];
      const bestImage = bestExtracted.imageUrl || verifiedHero || productImages[0] || '';
      const bestIcon = bestExtracted.iconUrl || verifiedLogo || '';
      const bestPrice = bestExtracted.price ?? firstDetected?.price;
      const bestCategory =
        firstDetected?.category && firstDetected.category !== 'Lainnya'
          ? firstDetected.category
          : bestExtracted.suggestedCategory;
      const bestUnit = firstDetected?.unit || bestExtracted.suggestedUnit;

      const payload: Record<string, unknown> = {
        ok: true,
        partial: !bestImage && detectedProducts.length === 0,
        warning:
          detectedProducts.length > 0
            ? `Berhasil mendeteksi ${detectedProducts.length} produk/menu, galeri, dan profil toko.`
            : !bestImage
              ? 'Tampilan halaman awal toko dimuat. Data toko sudah diisi otomatis dan siap dilengkapi.'
              : undefined,
        preview: {
          sourceUrl: bestFinalUrl,
          ...bestExtracted,
          whatsapp: extraWhatsapp || bestExtracted.whatsapp,
          storeAddress: extraAddress || bestExtracted.storeAddress,
          storeHours: extraHours || bestExtracted.storeHours,
          deliveryOptions: extraDelivery,
          suggestedCategory: bestCategory,
          suggestedUnit: bestUnit,
          price: bestPrice,
          imageUrl: bestImage,
          galleryUrls: allGallery,
          iconUrl: bestIcon,
          proxiedImageUrl: bestImage
            ? `/api/marketplace/image-proxy?url=${encodeURIComponent(bestImage)}`
            : '',
          detectedProducts,
          iframeAllowed: bestIframeAllowed,
          isDirectImage: false,
        },
      };

      if (memoryPreviewCache.size >= 120) {
        const oldest = memoryPreviewCache.keys().next().value;
        if (oldest) memoryPreviewCache.delete(oldest);
      }
      memoryPreviewCache.set(normalized, {
        expiresAt: Date.now() + (payload.partial ? 60_000 : 900_000),
        payload,
      });
      return jsonResponse(payload);
    }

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
      if (!body) return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);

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
                  'Gateway Xendit belum aktif di server. Minta Admin mengatur XENDIT_SECRET_KEY dan XENDIT_CALLBACK_TOKEN terlebih dahulu.',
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
                    sanitizeText(gwJson?.message, 600) ||
                    'Gateway Xendit menolak pembuatan invoice.',
                },
                502
              );
            }
          } catch {
            return jsonResponse(
              { ok: false, error: 'Koneksi ke Xendit gagal atau timeout.' },
              502
            );
          }
        }

        if (methodRaw === 'midtrans') {
          if (!gw.midtransConfigured) {
            return jsonResponse(
              { ok: false, error: 'Gateway Midtrans belum aktif di server.' },
              503
            );
          }
          const baseApi = gw.midtransIsProd
            ? 'https://app.midtrans.com/snap/v1/transactions'
            : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
          const midtransPayload: Record<string, any> = {
            transaction_details: { order_id: orderId, gross_amount: totalAmount },
            item_details: [
              { id: itemId.slice(0, 50), price: unitPrice, quantity, name: itemTitle.slice(0, 50) },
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
                    sanitizeText(gwJson?.error_messages?.[0], 600) ||
                    'Gateway Midtrans sedang tidak merespons.',
                },
                502
              );
            }
          } catch {
            return jsonResponse(
              { ok: false, error: 'Koneksi ke Midtrans gagal atau timeout.' },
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
            // Keep verified server state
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
            // Keep verified server state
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
            // Keep local cancel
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
      if (!body) return jsonResponse({ ok: false, error: 'Payload webhook tidak valid.' }, 400);

      try {
        const orderId = sanitizeText(body.external_id, 80);
        if (!VALID_ID_RE.test(orderId)) {
          return jsonResponse({ ok: false, error: 'External ID tidak valid.' }, 400);
        }
        const row = await getPaymentRow(env.DB, orderId);
        if (!row) return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);

        const match = verifyXenditWebhookMatch(row, body);
        if (match.ok === false || 'reason' in match) {
          return jsonResponse(
            { ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' },
            422
          );
        }
        const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
        return jsonResponse({ ok: true, orderId, status: updated.status, changed: updated.changed });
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
      if (!body) return jsonResponse({ ok: false, error: 'Payload webhook tidak valid.' }, 400);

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
        if (!row) return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);

        const match = verifyMidtransWebhookMatch(row, body);
        if (match.ok === false || 'reason' in match) {
          return jsonResponse(
            { ok: false, error: 'reason' in match ? match.reason : 'Data webhook tidak cocok.' },
            422
          );
        }
        const updated = await updatePaymentStatusStrict(env.DB, row, match.mappedStatus);
        return jsonResponse({ ok: true, orderId, status: updated.status, changed: updated.changed });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memproses webhook Midtrans.' }, 500);
      }
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({ ok: false, error: `API route not found on Worker: ${pathname}` }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
