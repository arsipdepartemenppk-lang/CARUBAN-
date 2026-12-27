// @ts-ignore JSON import resolved by Wrangler/esbuild bundler
import firebaseConfig from '../firebase-applet-config.json';
import {
  attachSpHintsAndDeduplicate,
  DEFAULT_PK_DRIVE_FOLDER_ID,
  DRIVE_ID_REGEX,
  type DriveFolderEntry,
  extractBufferAndParseWithSpHint,
  extractBufferForSpUpload,
  extractCleanDriveFolderId,
  type ParsedDrivePkRecord as ParsedDrivePkRecordWorker,
  parseDriveFolderEntriesHtml,
  selectUniqueSkFiles,
  type SpOnlyHint,
} from './utils/skDocumentParser';
import { handleWorkerBiometricRoute } from './workerBiometric';
import { handleWorkerMediaRoute } from './workerMedia';
import { fetchAndParseLinktreeProfile } from './utils/linktreeParser';
import {
  handleWorkerSecurityRoute,
  inspectWorkerApiRequest,
  type SecurityIntegrationsEnv,
} from './workerSecurity';

interface AssetsFetcher {
  fetch(input: Request | string | URL, init?: RequestInit): Promise<Response>;
}

interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface Env extends SecurityIntegrationsEnv {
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
  | 'cod'
  | 'cash_on_pickup';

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

type UnitTier = 'PC' | 'PAC' | 'PK' | 'PR';
type GatewayFeePayer = 'buyer' | 'seller';
type OrderLedgerStatus = 'NONE' | 'HELD' | 'POSTED' | 'REVERSED';

interface CommissionSettingsRow {
  commission_percent: number;
  commission_cap_rp: number;
  exempt_pc_unit: boolean;
  gateway_fee_payer: GatewayFeePayer;
  updated_by?: string | null;
  updated_at?: string;
}

const DEFAULT_COMMISSION_SETTINGS_SERVER: CommissionSettingsRow = {
  commission_percent: 2,
  commission_cap_rp: 0,
  exempt_pc_unit: true,
  gateway_fee_payer: 'buyer',
};

const GATEWAY_FEE_RATE = 0.007;

interface OrderCommissionSnapshot {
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
  payment_channel?: string | null;
  fulfillment_status?: string | null;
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
const MAX_REDIRECTS = 6;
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
  'm.shopee.co.id',
  'shopee.sg',
  'shopee.com.my',
  's.shopee.co.id',
  'shp.ee',
  'tokopedia.com',
  'm.tokopedia.com',
  'tokopedia.link',
  'vt.tokopedia.com',
  'tk.tokopedia.com',
  'shop-id.tokopedia.com',
  'lazada.co.id',
  'm.lazada.co.id',
  's.lazada.co.id',
  'lazada.com',
  'bukalapak.com',
  'm.bukalapak.com',
  'bukalapak.id',
  'bl.id',
  'blibli.com',
  'm.blibli.com',
  's.blibli.com',
  'blib.li',
  'tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'shop.tiktok.com',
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
const memoryDriveScanCache = new Map<
  string,
  {
    timestamp: number;
    folderName: string;
    totalFilesScanned: number;
    skippedWithoutStrukturCount: number;
    records: ParsedDrivePkRecordWorker[];
  }
>();

async function listDriveFolderEntriesWorker(folderId: string): Promise<{
  folderName: string;
  entries: DriveFolderEntry[];
}> {
  const viewRes = await fetchWithTimeout(
    `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`,
    {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
    },
    12000
  );
  if (!viewRes.ok) {
    throw new Error(`Google Drive folder HTTP ${viewRes.status}`);
  }
  const html = await viewRes.text();
  return parseDriveFolderEntriesHtml(html);
}

async function fetchDriveFileBytesWorker(fileId: string, isGoogleDoc = false): Promise<Uint8Array> {
  const downloadUrls = isGoogleDoc
    ? [`https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=docx`]
    : [
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      ];

  let lastErr: Error | null = null;
  for (const url of downloadUrls) {
    try {
      const dlRes = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          redirect: 'follow',
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
        },
        14000
      );
      if (!dlRes.ok) {
        dlRes.body?.cancel?.().catch(() => {});
        lastErr = new Error(`Download failed HTTP ${dlRes.status}`);
        continue;
      }
      const ct = (dlRes.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        dlRes.body?.cancel?.().catch(() => {});
        lastErr = new Error('Drive returned HTML instead of binary');
        continue;
      }
      const bytes = new Uint8Array(await dlRes.arrayBuffer());
      if (bytes.byteLength > 15 * 1024 * 1024) {
        throw new Error('File too large');
      }
      return bytes;
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr || new Error('Download failed');
}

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

function randomHexId(prefix: string, byteLen = 10): string {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  let hex = '';
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${hex}`;
}

function normalizeUnitTier(raw: unknown): UnitTier {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'PC' || s === 'PAC' || s === 'PK' || s === 'PR') return s;
  return 'PAC';
}

function calculateGatewayFeeRp(input: {
  method: PaymentMethodId;
  subtotalAmountRp: number;
  shippingAmountRp: number;
  feePayer: GatewayFeePayer;
}): number {
  if (input.feePayer !== 'buyer') return 0;
  if (input.method !== 'xendit' && input.method !== 'midtrans') return 0;
  const base =
    Math.max(0, Math.round(input.subtotalAmountRp)) +
    Math.max(0, Math.round(input.shippingAmountRp));
  if (base < XENDIT_MIN_IDR_AMOUNT) return 0;
  return Math.max(0, Math.round(base * GATEWAY_FEE_RATE));
}

function calculateCommissionSnapshot(input: {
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

function canTransitionFulfillmentStatus(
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

function computeEffectiveOrderStatus(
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

function extractXenditPaymentChannel(payload: Record<string, any>): string {
  const channel = sanitizeText(payload.payment_channel, 40);
  const method = sanitizeText(payload.payment_method, 40).replace(/_/g, ' ');
  if (channel && method && channel.toUpperCase() !== method.toUpperCase()) {
    return `${channel} · ${method}`.slice(0, 80);
  }
  return (channel || method || '').slice(0, 80);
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
  gatewayFeeRp?: number;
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
  if (input.gatewayFeeRp && input.gatewayFeeRp > 0) {
    items.push({ name: 'Biaya Layanan', quantity: 1, price: Math.round(input.gatewayFeeRp) });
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

function serializeOrderSnapshot(
  row: PaymentRow,
  overrides?: {
    paymentStatus?: GatewayOrderStatus;
    ledgerStatus?: OrderLedgerStatus;
    paidAt?: string | null;
    paymentChannel?: string | null;
  }
) {
  const paymentStatus = (overrides?.paymentStatus ?? row.status) as GatewayOrderStatus;
  const ledgerStatus = (overrides?.ledgerStatus ?? row.ledger_status ?? 'NONE') as OrderLedgerStatus;
  const paidAt = overrides?.paidAt !== undefined ? overrides.paidAt : row.paid_at;
  const paymentChannel =
    overrides?.paymentChannel !== undefined ? overrides.paymentChannel : row.payment_channel || null;
  const effectiveStatus = computeEffectiveOrderStatus(paymentStatus, row.fulfillment_status);
  return {
    orderId: row.order_id,
    provider: row.provider,
    method: row.method,
    status: effectiveStatus,
    paymentStatus,
    fulfillmentStatus: row.fulfillment_status || 'menunggu',
    totalAmount: row.total_amount,
    uniqueCode: row.unique_code,
    paymentUrl: row.payment_url || '',
    paymentChannel,
    expiresAt: row.expires_at,
    paidAt: paidAt || null,
    updatedAt: row.updated_at || new Date().toISOString(),
    gatewayVerified: paymentStatus === 'lunas' && (row.provider === 'xendit' || row.provider === 'midtrans'),
    unit_tier: normalizeUnitTier(row.unit_tier),
    subtotal_amount_rp: Number(row.subtotal_amount_rp ?? row.subtotal ?? 0),
    shipping_amount_rp: Number(row.shipping_amount_rp ?? row.shipping_fee ?? 0),
    gateway_fee_rp: Number(row.gateway_fee_rp ?? 0),
    gross_amount_rp: Number(row.gross_amount_rp ?? row.total_amount ?? 0),
    commission_percent_snapshot: Number(row.commission_percent_snapshot ?? 0),
    commission_amount_rp: Number(row.commission_amount_rp ?? 0),
    seller_net_amount_rp: Number(row.seller_net_amount_rp ?? row.subtotal ?? 0),
    payment_channel: paymentChannel || row.method,
    payment_ref_id: row.payment_ref_id || row.external_id || null,
    ledger_status: ledgerStatus,
  };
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
        )`
      )
      .run();

    const migrations = [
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
      `ALTER TABLE marketplace_payments ADD COLUMN payment_channel TEXT`,
      `ALTER TABLE marketplace_payments ADD COLUMN fulfillment_status TEXT`,
    ];
    for (const sql of migrations) {
      await db.prepare(sql).run().catch(() => {});
    }
    await db
      .prepare(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_mp_payment_ref_id ON marketplace_payments(payment_ref_id) WHERE payment_ref_id IS NOT NULL AND payment_ref_id != ''`
      )
      .run()
      .catch(() => {});

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS marketplace_payment_settings (
          id TEXT PRIMARY KEY,
          commission_percent REAL NOT NULL DEFAULT 2,
          commission_cap_rp INTEGER NOT NULL DEFAULT 0,
          exempt_pc_unit INTEGER NOT NULL DEFAULT 1,
          gateway_fee_payer TEXT NOT NULL DEFAULT 'buyer',
          updated_by TEXT,
          updated_at TEXT NOT NULL
        )`
      )
      .run();

    await db
      .prepare(
        `INSERT OR IGNORE INTO marketplace_payment_settings (
          id, commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
        ) VALUES ('official', 2, 0, 1, 'buyer', 'system', ?)`
      )
      .bind(new Date().toISOString())
      .run()
      .catch(() => {});

    await db
      .prepare(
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
      )
      .run();

    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS seller_wallets (
          unit_id TEXT PRIMARY KEY,
          unit_tier TEXT NOT NULL,
          pending_balance_rp INTEGER NOT NULL DEFAULT 0,
          available_balance_rp INTEGER NOT NULL DEFAULT 0,
          total_withdrawn_rp INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        )`
      )
      .run();

    await db
      .prepare(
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
      )
      .run();

    await db
      .prepare(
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
      )
      .run();

    tableReady = true;
  } catch (err) {
    tableReady = false;
    throw err;
  }
}

async function getCommissionSettings(db: D1DatabaseLike): Promise<CommissionSettingsRow> {
  await ensurePaymentsTable(db);
  const row = await db
    .prepare(
      `SELECT commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
       FROM marketplace_payment_settings WHERE id = 'official'`
    )
    .first<Record<string, any>>()
    .catch(() => null);
  if (!row) return { ...DEFAULT_COMMISSION_SETTINGS_SERVER };
  return {
    commission_percent: Math.max(0, Math.min(25, Number(row.commission_percent ?? 2))),
    commission_cap_rp: Math.max(0, Math.round(Number(row.commission_cap_rp ?? 0))),
    exempt_pc_unit: Boolean(row.exempt_pc_unit),
    gateway_fee_payer: row.gateway_fee_payer === 'seller' ? 'seller' : 'buyer',
    updated_by: row.updated_by || null,
    updated_at: row.updated_at || undefined,
  };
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
        order_id, buyer_uid, seller_uid, seller_unit_id, unit_tier, item_id, item_title, provider, method,
        subtotal, shipping_fee, unique_code, total_amount,
        subtotal_amount_rp, shipping_amount_rp, gateway_fee_rp, gross_amount_rp,
        commission_percent_snapshot, commission_amount_rp, seller_net_amount_rp,
        payment_ref_id, ledger_status, status,
        payment_url, external_id, snap_token, payment_channel, fulfillment_status,
        expires_at, paid_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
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
      row.payment_channel || null,
      row.fulfillment_status || null,
      row.expires_at,
      row.paid_at,
      row.created_at,
      row.updated_at
    )
    .run();
}

async function ensureSellerWalletRow(
  db: D1DatabaseLike,
  unitId: string,
  unitTier: string,
  nowIso: string
): Promise<void> {
  await db
    .prepare(
      `INSERT OR IGNORE INTO seller_wallets (
        unit_id, unit_tier, pending_balance_rp, available_balance_rp, total_withdrawn_rp, updated_at
      ) VALUES (?, ?, 0, 0, 0, ?)`
    )
    .bind(unitId, normalizeUnitTier(unitTier), nowIso)
    .run();
}

async function finalizeOrderPaid(
  db: D1DatabaseLike,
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
}> {
  const row = await getPaymentRow(db, orderId);
  if (!row) throw new Error('ORDER_NOT_FOUND');

  const existingLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
  const cleanChannel = channel ? sanitizeText(channel, 80) : null;
  const cleanRef = paymentRefId
    ? sanitizeText(paymentRefId, 160)
    : row.payment_ref_id || row.external_id || row.order_id;
  const nowIso = new Date().toISOString();
  const resolvedPaidAt = paidAt || row.paid_at || nowIso;

  if (existingLedger !== 'NONE') {
    if (cleanChannel && !row.payment_channel) {
      await db
        .prepare(`UPDATE marketplace_payments SET payment_channel = ?, updated_at = ? WHERE order_id = ?`)
        .bind(cleanChannel, nowIso, orderId)
        .run();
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

  const settings = await getCommissionSettings(db);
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

  const upd = await db
    .prepare(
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
       WHERE order_id = ? AND COALESCE(ledger_status, 'NONE') = 'NONE'`
    )
    .bind(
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
      orderId
    )
    .run();

  if (upd.meta?.changes === 0) {
    const latest = await getPaymentRow(db, orderId);
    return {
      ok: true,
      idempotent: true,
      ledgerStatus: (latest?.ledger_status || 'HELD') as OrderLedgerStatus,
      status: (latest?.status || 'lunas') as GatewayOrderStatus,
      paidAt: latest?.paid_at || resolvedPaidAt,
      paymentChannel: latest?.payment_channel || cleanChannel || null,
    };
  }

  const unitId = row.seller_unit_id || row.seller_uid || 'unknown_unit';
  if (commissionRp > 0) {
    await db
      .prepare(
        `INSERT INTO platform_cash_ledger (
          id, order_id, payment_ref_id, entry_type, amount_rp, status,
          source_unit_id, source_unit_tier, description, created_by, created_at
        ) VALUES (?, ?, ?, 'COMMISSION_CREDIT', ?, 'PENDING', ?, ?, ?, ?, ?)`
      )
      .bind(
        randomHexId('pcl'),
        orderId,
        cleanRef,
        commissionRp,
        unitId,
        unitTier,
        `Komisi ${commissionPct}% pesanan ${orderId} (${row.item_title})`,
        sanitizeText(actorId, 160),
        nowIso
      )
      .run();
  }

  if (unitId && unitId !== 'unknown_unit' && sellerNetRp > 0) {
    await ensureSellerWalletRow(db, unitId, unitTier, nowIso);
    await db
      .prepare(
        `UPDATE seller_wallets
         SET pending_balance_rp = pending_balance_rp + ?,
             unit_tier = ?,
             updated_at = ?
         WHERE unit_id = ?`
      )
      .bind(sellerNetRp, unitTier, nowIso, unitId)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'CREDIT', ?, ?, ?)`
      )
      .bind(
        randomHexId('wm'),
        unitId,
        orderId,
        sellerNetRp,
        `Dana tertahan pesanan ${orderId} (bersih setelah komisi ${commissionPct}%)`,
        nowIso
      )
      .run();
  }

  return {
    ok: true,
    idempotent: false,
    ledgerStatus: 'HELD',
    status: 'lunas',
    paidAt: resolvedPaidAt,
    paymentChannel: cleanChannel || row.payment_channel || null,
  };
}

async function releaseOrderFunds(
  db: D1DatabaseLike,
  orderId: string,
  actorId: string
): Promise<{ ok: boolean; idempotent: boolean; ledgerStatus: OrderLedgerStatus }> {
  const row = await getPaymentRow(db, orderId);
  if (!row) throw new Error('ORDER_NOT_FOUND');

  const currentLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
  if (currentLedger !== 'HELD') {
    return { ok: true, idempotent: true, ledgerStatus: currentLedger };
  }

  const nowIso = new Date().toISOString();
  const upd = await db
    .prepare(
      `UPDATE marketplace_payments
       SET fulfillment_status = 'selesai',
           ledger_status = 'POSTED',
           updated_at = ?
       WHERE order_id = ? AND ledger_status = 'HELD'`
    )
    .bind(nowIso, orderId)
    .run();

  if (upd.meta?.changes === 0) {
    const latest = await getPaymentRow(db, orderId);
    return {
      ok: true,
      idempotent: true,
      ledgerStatus: (latest?.ledger_status || currentLedger) as OrderLedgerStatus,
    };
  }

  await db
    .prepare(
      `UPDATE platform_cash_ledger
       SET status = 'POSTED'
       WHERE order_id = ? AND entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING'`
    )
    .bind(orderId)
    .run();

  const unitId = row.seller_unit_id || row.seller_uid || '';
  const unitTier = normalizeUnitTier(row.unit_tier);
  const sellerNetRp = Math.max(
    0,
    Number(row.seller_net_amount_rp ?? row.subtotal_amount_rp ?? row.subtotal ?? 0)
  );
  if (unitId && sellerNetRp > 0) {
    await ensureSellerWalletRow(db, unitId, unitTier, nowIso);
    await db
      .prepare(
        `UPDATE seller_wallets
         SET pending_balance_rp = MAX(0, pending_balance_rp - ?),
             available_balance_rp = available_balance_rp + ?,
             updated_at = ?
         WHERE unit_id = ?`
      )
      .bind(sellerNetRp, sellerNetRp, nowIso, unitId)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'DEBIT', ?, ?, ?)`
      )
      .bind(
        randomHexId('wm'),
        unitId,
        orderId,
        sellerNetRp,
        `Pelepasan dana tertahan pesanan ${orderId} (oleh ${sanitizeText(actorId, 60)})`,
        nowIso
      )
      .run();
    await db
      .prepare(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'AVAILABLE', 'CREDIT', ?, ?, ?)`
      )
      .bind(
        randomHexId('wm'),
        unitId,
        orderId,
        sellerNetRp,
        `Saldo siap cair dari pesanan selesai ${orderId}`,
        nowIso
      )
      .run();
  }

  return { ok: true, idempotent: false, ledgerStatus: 'POSTED' };
}

async function reverseOrderFunds(
  db: D1DatabaseLike,
  orderId: string,
  reason: string,
  actorId: string
): Promise<{ ok: boolean; idempotent: boolean; ledgerStatus: OrderLedgerStatus }> {
  const row = await getPaymentRow(db, orderId);
  if (!row) throw new Error('ORDER_NOT_FOUND');

  const currentLedger = (row.ledger_status || 'NONE') as OrderLedgerStatus;
  if (currentLedger !== 'HELD') {
    return { ok: true, idempotent: true, ledgerStatus: currentLedger };
  }

  const nowIso = new Date().toISOString();
  const cleanReason = sanitizeText(reason || 'Pesanan dibatalkan / direfund sebelum selesai', 240);
  const upd = await db
    .prepare(
      `UPDATE marketplace_payments
       SET ledger_status = 'REVERSED',
           status = 'dibatalkan',
           updated_at = ?
       WHERE order_id = ? AND ledger_status = 'HELD'`
    )
    .bind(nowIso, orderId)
    .run();

  if (upd.meta?.changes === 0) {
    const latest = await getPaymentRow(db, orderId);
    return {
      ok: true,
      idempotent: true,
      ledgerStatus: (latest?.ledger_status || currentLedger) as OrderLedgerStatus,
    };
  }

  await db
    .prepare(
      `UPDATE platform_cash_ledger
       SET status = 'VOID'
       WHERE order_id = ? AND entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING'`
    )
    .bind(orderId)
    .run();

  const unitId = row.seller_unit_id || row.seller_uid || 'unknown_unit';
  const unitTier = normalizeUnitTier(row.unit_tier);
  const commissionRp = Math.max(0, Number(row.commission_amount_rp || 0));
  if (commissionRp > 0) {
    await db
      .prepare(
        `INSERT INTO platform_cash_ledger (
          id, order_id, payment_ref_id, entry_type, amount_rp, status,
          source_unit_id, source_unit_tier, description, created_by, created_at
        ) VALUES (?, ?, ?, 'COMMISSION_REVERSAL', ?, 'VOID', ?, ?, ?, ?, ?)`
      )
      .bind(
        randomHexId('pcl'),
        orderId,
        row.payment_ref_id || row.external_id || orderId,
        commissionRp,
        unitId,
        unitTier,
        `Pembatalan komisi pesanan ${orderId}: ${cleanReason}`,
        sanitizeText(actorId, 160),
        nowIso
      )
      .run();
  }

  const sellerNetRp = Math.max(
    0,
    Number(row.seller_net_amount_rp ?? row.subtotal_amount_rp ?? row.subtotal ?? 0)
  );
  if (unitId && unitId !== 'unknown_unit' && sellerNetRp > 0) {
    await ensureSellerWalletRow(db, unitId, unitTier, nowIso);
    await db
      .prepare(
        `UPDATE seller_wallets
         SET pending_balance_rp = MAX(0, pending_balance_rp - ?),
             updated_at = ?
         WHERE unit_id = ?`
      )
      .bind(sellerNetRp, nowIso, unitId)
      .run();
    await db
      .prepare(
        `INSERT INTO seller_wallet_mutations (
          id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
        ) VALUES (?, ?, ?, 'PENDING', 'DEBIT', ?, ?, ?)`
      )
      .bind(
        randomHexId('wm'),
        unitId,
        orderId,
        sellerNetRp,
        `Reversal dana tertahan (${cleanReason})`,
        nowIso
      )
      .run();
  }

  return { ok: true, idempotent: false, ledgerStatus: 'REVERSED' };
}

async function updatePaymentStatusStrict(
  db: D1DatabaseLike,
  row: PaymentRow,
  nextStatus: GatewayOrderStatus,
  paidAt?: string | null,
  paymentChannel?: string | null,
  actorId = 'gateway_webhook'
): Promise<{
  changed: boolean;
  status: GatewayOrderStatus;
  paidAt: string | null;
  paymentChannel: string | null;
  ledgerStatus: OrderLedgerStatus;
}> {
  if (nextStatus === 'lunas') {
    const fin = await finalizeOrderPaid(
      db,
      row.order_id,
      paymentChannel,
      row.external_id || row.order_id,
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
  if (!canTransitionPaymentStatus(currentStatus, nextStatus)) {
    return {
      changed: false,
      status: currentStatus,
      paidAt: row.paid_at,
      paymentChannel: row.payment_channel || null,
      ledgerStatus: (row.ledger_status || 'NONE') as OrderLedgerStatus,
    };
  }
  const now = new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE marketplace_payments
       SET status = ?, payment_channel = COALESCE(?, payment_channel), updated_at = ?
       WHERE order_id = ? AND status = ?`
    )
    .bind(nextStatus, paymentChannel || null, now, row.order_id, currentStatus)
    .run();

  if (result.meta?.changes === 0) {
    const latest = await getPaymentRow(db, row.order_id);
    if (latest) {
      return {
        changed: false,
        status: latest.status as GatewayOrderStatus,
        paidAt: latest.paid_at,
        paymentChannel: latest.payment_channel || null,
        ledgerStatus: (latest.ledger_status || 'NONE') as OrderLedgerStatus,
      };
    }
  }
  return {
    changed: true,
    status: nextStatus,
    paidAt: row.paid_at,
    paymentChannel: paymentChannel || row.payment_channel || null,
    ledgerStatus: (row.ledger_status || 'NONE') as OrderLedgerStatus,
  };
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
  let cleaned = String(raw || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!cleaned || cleaned.length > 1000) return null;
  if (/^(javascript|data|vbscript|file):/i.test(cleaned)) return null;
  if (!/^https?:\/\//i.test(cleaned)) {
    const embedded = cleaned.match(/https?:\/\/[^\s<>"'`]+/i);
    if (embedded) {
      cleaned = embedded[0];
    }
  }
  cleaned = cleaned.replace(/[.,;:'")\]}>]+$/, '');
  if (!cleaned) return null;
  const withScheme = /^https?:\/\//i.test(cleaned)
    ? cleaned
    : `https://${cleaned.replace(/^\/+/, '')}`;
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
  if (h.includes('tokopedia') || h === 'tokopedia.link') return 'Tokopedia';
  if (h.includes('tiktok')) return 'TikTok Shop';
  if (h.includes('lazada')) return 'Lazada';
  if (h.includes('bukalapak') || h === 'bl.id') return 'Bukalapak';
  if (h.includes('blibli') || h === 'blib.li') return 'Blibli';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('linktr.ee')) return 'Linktree';
  if (h === 'lynk.id' || h === 'desty.page' || h === 'bio.link' || h === 'beacons.ai' || h === 'campsite.bio' || h === 'bento.me') {
    return 'Link Bio Toko';
  }
  if (h === 'wa.me' || h === 'wa.link') return 'WhatsApp Store';
  return 'Website Toko';
}

function humanizeUrlSlug(rawSlug: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(rawSlug);
    } catch {
      return rawSlug;
    }
  })();
  const cleaned = decoded
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 3 || /^\d+$/.test(cleaned)) return '';
  if (
    !cleaned.includes(' ') &&
    cleaned.length >= 6 &&
    /^[a-z0-9]+$/i.test(cleaned) &&
    /[A-Z]/.test(decoded) &&
    /[a-z]/.test(decoded) &&
    /\d/.test(decoded)
  ) {
    return '';
  }
  return cleaned
    .split(' ')
    .slice(0, 14)
    .map((w) => (w.length > 0 ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
    .join(' ')
    .trim()
    .slice(0, 140);
}

function isAntiBotChallengePage(html: string, title = ''): boolean {
  const t = String(title || '').toLowerCase().trim();
  if (
    /^(just a moment|attention required|security check|access denied|verify to continue|robot check|are you a robot|loading\.{0,3}|error\s*\d{3}|login|sign in|masuk ke|captcha)/.test(
      t
    )
  ) {
    return true;
  }
  const sample = String(html || '').slice(0, 25_000).toLowerCase();
  return (
    sample.includes('cf-chl-') ||
    sample.includes('challenge-platform') ||
    sample.includes('enable javascript and cookies to continue') ||
    sample.includes('please verify you are a human') ||
    sample.includes('tiktok-verify-page') ||
    sample.includes('captcha_verify_container') ||
    sample.includes('baxia-dialog') ||
    sample.includes('sec-if-cpt-container')
  );
}

function extractFallbackFromStoreUrl(rawUrl: string): {
  host: string;
  platformName: string;
  storeName: string;
  title: string;
  description: string;
} {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const platformName = detectPlatformName(host);
    const parts = parsed.pathname.split('/').filter(Boolean);
    let storeName = '';
    let title = '';

    const isShortener =
      host === 's.shopee.co.id' ||
      host === 'shp.ee' ||
      host === 'vt.tiktok.com' ||
      host === 'vm.tiktok.com' ||
      host === 'vt.tokopedia.com' ||
      host === 'tk.tokopedia.com' ||
      host === 'tokopedia.link' ||
      host === 's.lazada.co.id' ||
      host === 'bl.id' ||
      host === 's.blibli.com' ||
      host === 'blib.li' ||
      host === 'bit.ly' ||
      host === 'tinyurl.com' ||
      host === 's.id';

    if (!isShortener && parts.length > 0) {
      if (platformName === 'Shopee') {
        const last = parts[parts.length - 1];
        const productMatch = last.match(/^(.+)-i\.\d+\.\d+$/i);
        if (productMatch?.[1]) {
          title = humanizeUrlSlug(productMatch[1]);
          if (parts.length >= 2 && !/^(product|shop|search|mall|m|universal-link)$/i.test(parts[0])) {
            storeName = humanizeUrlSlug(parts[0]);
          }
        } else if (parts[0] === 'product' || parts[0] === 'shop' || parts[0] === 'universal-link') {
          storeName = '';
        } else if (parts.length === 1 && !/^(search|flash_sale|m|mall|buyer|cart|user)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
        } else if (parts.length >= 2 && !/^(product|shop|search|mall|m)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
          const maybeProd = last.replace(/-i\.\d+\.\d+$/i, '');
          if (maybeProd && !/^\d+$/.test(maybeProd)) {
            title = humanizeUrlSlug(maybeProd);
          }
        }
      } else if (platformName === 'Tokopedia') {
        if ((parts[0] === 'p' || parts[0] === 'pdp' || parts[0] === 'view') && parts[1]) {
          const slugCandidate = parts.find(
            (seg, idx) => idx > 0 && !/^(product|pdp|view|id|shop)$/i.test(seg) && !/^\d+$/.test(seg)
          );
          if (slugCandidate) title = humanizeUrlSlug(slugCandidate);
        } else if (!/^(search|discovery|find|promo|cart|help|blog|rekomendasi|product|pdp|view)$/i.test(parts[0])) {
          storeName = humanizeUrlSlug(parts[0]);
          if (parts[1] && !/^(product|etalase|review|info)$/i.test(parts[1])) {
            title = humanizeUrlSlug(parts[1]);
          }
        }
      } else if (platformName === 'TikTok Shop') {
        if (parts[0].startsWith('@')) {
          storeName = humanizeUrlSlug(parts[0].slice(1));
        } else if (parts[0] === 'shop' || parts[0] === 'view') {
          const slugCandidate = parts.find(
            (seg, idx) => idx > 0 && !/^(product|pdp|id|shop|view)$/i.test(seg) && !/^\d+$/.test(seg)
          );
          if (slugCandidate) title = humanizeUrlSlug(slugCandidate);
        }
      } else if (platformName === 'Lazada') {
        if (parts[0] === 'products' && parts[1]) {
          title = humanizeUrlSlug(parts[1].replace(/-i\d+.*$/i, ''));
        } else if (parts[0] === 'shop' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Bukalapak') {
        if (parts[0] === 'p' && parts.length >= 2) {
          title = humanizeUrlSlug(parts[parts.length - 1]);
        } else if (parts[0] === 'u' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Blibli') {
        if (parts[0] === 'p' && parts[1]) {
          title = humanizeUrlSlug(parts[1]);
        } else if (parts[0] === 'merchant' && parts[1]) {
          storeName = humanizeUrlSlug(parts[1]);
        }
      } else if (platformName === 'Instagram') {
        if (parts[0] && !/^(p|reel|reels|stories|explore|tv)$/i.test(parts[0])) {
          storeName = `@${parts[0].replace(/^@/, '')}`.slice(0, 140);
        }
      } else {
        const readable = humanizeUrlSlug(parts[parts.length - 1]);
        if (readable) title = readable;
      }
    }

    const description =
      title && storeName
        ? `Produk "${title}" dari toko ${storeName} di ${platformName}.`
        : title
          ? `Produk "${title}" di ${platformName}.`
          : storeName
            ? `Toko ${storeName} di ${platformName}.`
            : `Tautan toko resmi di ${platformName} (${host}).`;

    return {
      host,
      platformName,
      storeName: storeName || (platformName !== 'Website Toko' ? platformName : host),
      title,
      description,
    };
  } catch {
    return { host: '', platformName: 'Website Toko', storeName: '', title: '', description: '' };
  }
}

function getMarketplaceImageReferer(imageUrl: string): string | undefined {
  try {
    const h = new URL(imageUrl).hostname.toLowerCase();
    if (h.endsWith('susercontent.com') || h.endsWith('shopee.co.id') || h.endsWith('shopee.com')) {
      return 'https://shopee.co.id/';
    }
    if (h.endsWith('tokopedia.net') || h.endsWith('tokopedia.com')) {
      return 'https://www.tokopedia.com/';
    }
    if (h.endsWith('tiktokcdn.com') || h.endsWith('ibyteimg.com')) {
      return 'https://www.tiktok.com/';
    }
    if (h.endsWith('lazcdn.com') || h.endsWith('lazada.co.id')) {
      return 'https://www.lazada.co.id/';
    }
    if (h.endsWith('bukalapak.com')) {
      return 'https://www.bukalapak.com/';
    }
    if (h.endsWith('blibli.com') || h.endsWith('static-src.com')) {
      return 'https://www.blibli.com/';
    }
  } catch {
    // ignore
  }
  return undefined;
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

function parseWorkerIconSizeScore(tag: string): number {
  const sizesMatch = tag.match(/\bsizes\s*=\s*["']([^"']+)["']/i);
  if (!sizesMatch?.[1]) return 0;
  const raw = sizesMatch[1].toLowerCase().trim();
  if (raw === 'any') return 1024;
  let best = 0;
  for (const n of raw.match(/\d+/g) || []) {
    const val = Number(n);
    if (Number.isFinite(val) && val > best) best = val;
  }
  return best;
}

function extractWorkerBestSizedLinkHref(html: string, relPattern: RegExp): string {
  const tags = html.match(/<link\b[^>]*>/gi) || [];
  let bestHref = '';
  let bestScore = -1;
  for (const tag of tags) {
    const relMatch = tag.match(/\brel\s*=\s*["']([^"']+)["']/i);
    const hrefMatch = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i);
    if (!relMatch?.[1] || !hrefMatch?.[1] || !relPattern.test(relMatch[1])) continue;
    const href = decodeHtmlEntities(hrefMatch[1].trim());
    if (!href || /^(javascript|vbscript|file):/i.test(href)) continue;
    let score = parseWorkerIconSizeScore(tag);
    if (/\.svg(\?|#|$)/i.test(href)) score = Math.max(score, 512);
    else if (/\.png(\?|#|$)/i.test(href)) score += 4;
    else if (/\.webp(\?|#|$)/i.test(href)) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestHref = href;
    }
  }
  return bestHref;
}

function extractWorkerImgSrc(tag: string): string {
  const m =
    tag.match(/\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i) ||
    tag.match(/\bdata-src\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const raw = (m?.[1] || m?.[2] || m?.[3] || '').trim();
  if (!raw || /^(data:|blob:|javascript:|vbscript:)/i.test(raw)) return '';
  if (/spacer|pixel|1x1|blank\.gif|transparent|emoji|badge-wa|whatsapp/i.test(raw)) return '';
  return raw;
}

function extractWorkerLogoUrlFromHtml(
  html: string,
  baseUrl: string,
  fallbackOgImage = ''
): { logoUrl: string; logoSource: 'header_img' | 'apple_touch_icon' | 'favicon' | 'og_image' | 'bundle' | 'none' } {
  const headerRegions = [
    ...(html.match(/<header\b[^>]*>[\s\S]*?<\/header>/gi) || []),
    ...(html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi) || []),
  ];
  const logoAttrRe = /\b(logo|brand|emblem|store[-_]?icon|shop[-_]?icon|site[-_]?logo)\b/i;

  for (const region of headerRegions) {
    const imgs = region.match(/<img\b[^>]*>/gi) || [];
    for (const tag of imgs) {
      const candidate = extractWorkerImgSrc(tag);
      if (!candidate) continue;
      if (logoAttrRe.test(tag) || /logo|brand/i.test(candidate)) {
        const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
        if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
      }
    }
    for (const tag of imgs) {
      const candidate = extractWorkerImgSrc(tag);
      if (!candidate) continue;
      if (/banner|hero|cover|slide|menu_|food|ayam|nasi/i.test(candidate)) continue;
      const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
      if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
    }
  }

  for (const tag of (html.match(/<img\b[^>]*>/gi) || []).slice(0, 40)) {
    const candidate = extractWorkerImgSrc(tag);
    if (!candidate) continue;
    if (logoAttrRe.test(tag) || /(?:^|\/)(?:logo|brand)[-_a-z0-9]*\.(?:png|jpe?g|webp|svg|avif)/i.test(candidate)) {
      const resolved = resolveSafeCandidateUrl(candidate, baseUrl);
      if (resolved) return { logoUrl: resolved, logoSource: 'header_img' };
    }
  }

  const appleIcon = extractWorkerBestSizedLinkHref(html, /apple-touch-icon/i);
  if (appleIcon) {
    const resolved = resolveSafeCandidateUrl(appleIcon, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'apple_touch_icon' };
  }

  const favIcon = extractWorkerBestSizedLinkHref(html, /\bicon\b/i);
  if (favIcon) {
    const resolved = resolveSafeCandidateUrl(favIcon, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'favicon' };
  }

  if (fallbackOgImage) {
    const resolved = resolveSafeCandidateUrl(fallbackOgImage, baseUrl);
    if (resolved) return { logoUrl: resolved, logoSource: 'og_image' };
  }

  return { logoUrl: '', logoSource: 'none' };
}

function extractStorePreviewFromHtml(html: string, finalUrl: string) {
  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./i, '');
  } catch {
    host = '';
  }

  const jsonLd = extractJsonLdStoreData(html);
  const explicitOgMeta =
    extractMetaContent(html, 'property', 'og:image:secure_url') ||
    extractMetaContent(html, 'property', 'og:image:url') ||
    extractMetaContent(html, 'property', 'og:image') ||
    extractMetaContent(html, 'name', 'og:image') ||
    extractMetaContent(html, 'name', 'twitter:image') ||
    extractMetaContent(html, 'property', 'twitter:image') ||
    '';
  const ogImage =
    explicitOgMeta ||
    jsonLd.image ||
    extractLinkHref(html, /^image_src$/i) ||
    '';

  const extractedLogo = extractWorkerLogoUrlFromHtml(html, finalUrl, explicitOgMeta);
  const iconHref =
    extractWorkerBestSizedLinkHref(html, /apple-touch-icon/i) ||
    extractWorkerBestSizedLinkHref(html, /\bicon\b/i) ||
    '';

  const titleTagMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = (
    extractMetaContent(html, 'property', 'og:title') ||
    extractMetaContent(html, 'name', 'twitter:title') ||
    jsonLd.title ||
    (titleTagMatch?.[1] ? decodeHtmlEntities(titleTagMatch[1].replace(/\s+/g, ' ').trim()) : '')
  ).replace(/rise\s*bowl\s+syifaudin/gi, 'Rice Bowl Syifaudin');

  const description =
    extractMetaContent(html, 'property', 'og:description') ||
    extractMetaContent(html, 'name', 'description') ||
    jsonLd.description ||
    '';

  const rawSiteName = extractMetaContent(html, 'property', 'og:site_name');
  const titleStorePrefix = rawTitle ? rawTitle.split(/\s*[—|–-]\s*/)[0]?.trim() : '';
  const storeName = (rawSiteName || titleStorePrefix || host)
    .replace(/rise\s*bowl\s+syifaudin/gi, 'Rice Bowl Syifaudin')
    .slice(0, 120);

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
    bannerUrl: imageUrl && imageUrl !== extractedLogo.logoUrl ? imageUrl : '',
    logoUrl: extractedLogo.logoUrl,
    logoSource: extractedLogo.logoSource,
    galleryUrls,
    iconUrl: extractedLogo.logoUrl || extractedIconUrl,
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

    // Lightweight D1-backed WAF request guard for /api/* traffic
    if (pathname.startsWith('/api/')) {
      const wafBlock = await inspectWorkerApiRequest(request, url, env.DB);
      if (wafBlock) return wafBlock;
    }

    // 0. GET /api/marketplace/image-proxy (SSRF-safe image proxy)
    if (pathname === '/api/marketplace/image-proxy' && method === 'GET') {
      const normalized = normalizeExternalUrl(String(url.searchParams.get('url') || ''));
      if (!normalized) {
        return new Response('Invalid image URL', { status: 400 });
      }
      try {
        const referer = getMarketplaceImageReferer(normalized);
        const { response } = await safeFetchWithRedirects(normalized, {
          timeoutMs: PROXY_TIMEOUT_MS,
          accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          ...(referer ? { headers: { Referer: referer } } : {}),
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
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      ];

      const parsedInputUrl = new URL(normalized);
      const originRootUrl = `${parsedInputUrl.origin}/`;
      const candidateFetchUrls =
        normalized !== originRootUrl && (parsedInputUrl.pathname !== '/' || Boolean(parsedInputUrl.search))
          ? [normalized, originRootUrl]
          : [normalized];

      let bestExtracted: ReturnType<typeof extractStorePreviewFromHtml> | null = null;
      let bestHtml = '';
      let bestFinalUrl = normalized;
      let bestResolvedSpecificUrl = '';
      let bestIframeAllowed = false;
      let lastErrorMsg = '';
      let lastStatus = 0;

      for (const targetFetchUrl of candidateFetchUrls) {
        if (bestExtracted) break;
        const isOriginalTarget = targetFetchUrl === normalized;
        for (const ua of attemptAgents) {
          const isBrowserUa = ua.includes('Mozilla/');
          try {
            const { response, finalUrl } = await safeFetchWithRedirects(targetFetchUrl, {
              timeoutMs: PREVIEW_TIMEOUT_MS,
              accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
              userAgent: ua,
              headers: isBrowserUa
                ? {
                    'Sec-Fetch-Dest': 'document',
                    'Sec-Fetch-Mode': 'navigate',
                    'Sec-Fetch-Site': 'none',
                    'Upgrade-Insecure-Requests': '1',
                  }
                : undefined,
            });
            if (isOriginalTarget && finalUrl) {
              bestResolvedSpecificUrl = finalUrl;
            }
            if (isOriginalTarget || !bestResolvedSpecificUrl) {
              bestFinalUrl = finalUrl;
            }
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
              isAntiBotChallengePage(html, extracted.title) &&
              !extracted.imageUrl &&
              extracted.detectedProducts.length === 0
            ) {
              lastStatus = lastStatus || 403;
              continue;
            }
            if (
              !bestExtracted ||
              (!bestExtracted.imageUrl && extracted.imageUrl) ||
              extracted.detectedProducts.length > bestExtracted.detectedProducts.length
            ) {
              bestExtracted = extracted;
              bestHtml = html;
              bestFinalUrl = finalUrl;
              bestIframeAllowed = iframeOk;
            }
            if (extracted.imageUrl && extracted.detectedProducts.length >= 2) {
              bestExtracted = extracted;
              bestHtml = html;
              bestFinalUrl = finalUrl;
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
      }

      if (!bestExtracted) {
        const resolvedFallbackUrl = bestResolvedSpecificUrl || bestFinalUrl || normalized;
        const fallback = extractFallbackFromStoreUrl(resolvedFallbackUrl);
        const resolvedHost = fallback.host || host;
        const resolvedPlatform = fallback.platformName || platformName;
        const isKnownMarketplace = resolvedPlatform !== 'Website Toko';
        const isWorkersSubrequest404 =
          lastStatus === 404 && resolvedHost.toLowerCase().endsWith('.workers.dev');
        return jsonResponse({
          ok: true,
          partial: true,
          partialReason: lastStatus > 0 ? 'upstream_http_error' : 'network_error',
          upstreamStatus: lastStatus || undefined,
          warning: isKnownMarketplace
            ? `Tautan ${resolvedPlatform} terdeteksi. ${resolvedPlatform} membatasi pembacaan otomatis dari luar, sehingga info dasar tautan sudah disiapkan — silakan lengkapi harga, foto, dan detail lainnya.`
            : isWorkersSubrequest404
              ? 'Server pratinjau mendapat HTTP 404 saat mengambil URL toko ini. Silakan cek link atau lengkapi detail produk secara manual di bawah.'
              : lastStatus > 0
                ? `Situs toko menolak akses otomatis (HTTP ${lastStatus}). Anda dapat mengisi detail produk secara manual di bawah.`
                : lastErrorMsg || 'Tidak dapat mengakses situs toko.',
          preview: {
            sourceUrl: resolvedFallbackUrl,
            siteName: fallback.storeName || resolvedHost,
            storeName: fallback.storeName || resolvedHost,
            host: resolvedHost,
            platformName: resolvedPlatform,
            themeColor: '',
            title: fallback.title,
            description: fallback.description,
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
      const resolvedLogoUrl =
        bestExtracted.logoUrl && bestExtracted.logoSource !== 'og_image'
          ? bestExtracted.logoUrl
          : verifiedLogo || bestExtracted.logoUrl || '';
      const resolvedLogoSource =
        bestExtracted.logoUrl && bestExtracted.logoSource !== 'og_image'
          ? bestExtracted.logoSource
          : verifiedLogo
            ? 'bundle'
            : bestExtracted.logoSource;
      const bestIcon = resolvedLogoUrl || bestExtracted.iconUrl || '';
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
          bannerUrl: bestImage && bestImage !== resolvedLogoUrl ? bestImage : '',
          logoUrl: resolvedLogoUrl,
          logoSource: resolvedLogoSource,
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

    // 0c. GET /api/drive-pk/scan (Pindai folder SK Google Drive untuk Master PK)
    if (pathname === '/api/drive-pk/scan' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      try {
        const folderId = extractCleanDriveFolderId(
          url.searchParams.get('folderId') || DEFAULT_PK_DRIVE_FOLDER_ID,
          DEFAULT_PK_DRIVE_FOLDER_ID
        );
        if (!DRIVE_ID_REGEX.test(folderId)) {
          return jsonResponse({ ok: false, error: 'ID Folder Google Drive tidak valid' }, 400);
        }

        const forceRefresh = url.searchParams.get('refresh') === '1';
        const cached = memoryDriveScanCache.get(folderId);
        if (!forceRefresh && cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
          return jsonResponse({
            ok: true,
            folderId,
            folderName: cached.folderName,
            totalFilesScanned: cached.totalFilesScanned,
            skippedWithoutStrukturCount: cached.skippedWithoutStrukturCount,
            hasMore: false,
            records: cached.records,
          });
        }

        let usedSubrequests = 2; // reserve margin for JWKS fetch
        const root = await listDriveFolderEntriesWorker(folderId);
        usedSubrequests += 1;

        const allEntries: DriveFolderEntry[] = root.entries.map((e) => ({
          ...e,
          folderName: root.folderName,
        }));
        const visitedFolders = new Set<string>([folderId]);
        const folderQueue: Array<{ id: string; name: string; depth: number }> = root.entries
          .filter((e) => e.isFolder)
          .map((e) => ({ id: e.id, name: e.name, depth: 1 }));

        while (folderQueue.length > 0 && visitedFolders.size < 20 && usedSubrequests < 18) {
          const sub = folderQueue.shift()!;
          if (visitedFolders.has(sub.id)) continue;
          visitedFolders.add(sub.id);
          usedSubrequests += 1;
          try {
            const subRes = await listDriveFolderEntriesWorker(sub.id);
            const resolvedName = sub.name || subRes.folderName;
            allEntries.push(
              ...subRes.entries.map((e) => ({
                ...e,
                folderName: resolvedName,
              }))
            );
            if (sub.depth < 2) {
              for (const nested of subRes.entries) {
                if (nested.isFolder && !visitedFolders.has(nested.id)) {
                  folderQueue.push({ id: nested.id, name: nested.name, depth: sub.depth + 1 });
                }
              }
            }
          } catch {
            // Ignore inaccessible subfolder
          }
        }

        const uniqueFiles = selectUniqueSkFiles(allEntries);
        // Keep safely under Cloudflare Workers 50 subrequests limit even when some files need 2 hops
        const maxFilesThisCall = Math.max(6, Math.min(20, 40 - usedSubrequests));
        const filesToProcess = uniqueFiles.slice(0, maxFilesThisCall);
        const remainingFiles = uniqueFiles.slice(maxFilesThisCall);

        const rawRecords: ParsedDrivePkRecordWorker[] = [];
        const spHints: SpOnlyHint[] = [];
        let skippedWithoutStrukturCount = 0;

        const BATCH_SIZE = 6;
        for (let i = 0; i < filesToProcess.length; i += BATCH_SIZE) {
          const batch = filesToProcess.slice(i, i + BATCH_SIZE);
          const batchResults = await Promise.all(
            batch.map(async (f) => {
              try {
                const bytes = await fetchDriveFileBytesWorker(f.id, Boolean(f.isGoogleDoc));
                return await extractBufferAndParseWithSpHint(bytes, f.name, {
                  driveFileId: f.id,
                  driveFileUrl: f.webViewLink,
                  folderName: f.folderName,
                  isGoogleDoc: Boolean(f.isGoogleDoc),
                });
              } catch {
                return { record: null, spHint: null };
              }
            })
          );
          for (const resItem of batchResults) {
            const rec = resItem.record;
            const hasValidStruktur =
              rec &&
              Array.isArray(rec.strukturKepengurusan) &&
              rec.strukturKepengurusan.length > 0 &&
              rec.strukturKepengurusan.some(
                (s) =>
                  s.kategori === 'Badan Pengurus Harian' ||
                  s.kategori === 'Departemen' ||
                  s.kategori === 'Lembaga'
              );
            if (rec && hasValidStruktur) {
              rawRecords.push(rec);
            } else {
              if (resItem.spHint) spHints.push(resItem.spHint);
              skippedWithoutStrukturCount++;
            }
          }
        }

        if (remainingFiles.length === 0) {
          const records = attachSpHintsAndDeduplicate(rawRecords, spHints);
          memoryDriveScanCache.set(folderId, {
            timestamp: Date.now(),
            folderName: root.folderName,
            totalFilesScanned: uniqueFiles.length,
            skippedWithoutStrukturCount,
            records,
          });
          return jsonResponse({
            ok: true,
            folderId,
            folderName: root.folderName,
            totalFilesScanned: uniqueFiles.length,
            skippedWithoutStrukturCount,
            hasMore: false,
            records,
          });
        }

        const partialRecords = attachSpHintsAndDeduplicate(rawRecords, spHints);
        return jsonResponse({
          ok: true,
          folderId,
          folderName: root.folderName,
          totalFilesScanned: uniqueFiles.length,
          processedCount: filesToProcess.length,
          skippedWithoutStrukturCount,
          hasMore: true,
          rawRecords,
          spHints,
          remainingFiles,
          records: partialRecords,
        });
      } catch (err: any) {
        return jsonResponse(
          {
            ok: false,
            error: err?.message || 'Gagal membaca dokumen SP dari folder Google Drive',
          },
          502
        );
      }
    }

    // 0d. POST /api/drive-pk/parse-batch (Chunk lanjutan untuk folder Drive besar)
    if (pathname === '/api/drive-pk/parse-batch' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      const body = await readJsonBody(request);
      if (!body || !Array.isArray(body.files)) {
        return jsonResponse({ ok: false, error: 'Payload files tidak valid.' }, 400);
      }

      const files = (body.files as DriveFolderEntry[]).slice(0, 20);
      const rawRecords: ParsedDrivePkRecordWorker[] = [];
      const spHints: SpOnlyHint[] = [];
      let skippedWithoutStrukturCount = 0;

      const BATCH_SIZE = 6;
      for (let i = 0; i < files.length; i += BATCH_SIZE) {
        const batch = files.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (f) => {
            if (!f || !DRIVE_ID_REGEX.test(String(f.id || ''))) {
              return { record: null, spHint: null };
            }
            try {
              const bytes = await fetchDriveFileBytesWorker(f.id, Boolean(f.isGoogleDoc));
              return await extractBufferAndParseWithSpHint(bytes, String(f.name || ''), {
                driveFileId: f.id,
                driveFileUrl: String(
                  f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`
                ),
                folderName: f.folderName ? String(f.folderName) : undefined,
                isGoogleDoc: Boolean(f.isGoogleDoc),
              });
            } catch {
              return { record: null, spHint: null };
            }
          })
        );
        for (const resItem of batchResults) {
          const rec = resItem.record;
          const hasValidStruktur =
            rec &&
            Array.isArray(rec.strukturKepengurusan) &&
            rec.strukturKepengurusan.length > 0 &&
            rec.strukturKepengurusan.some(
              (s) =>
                s.kategori === 'Badan Pengurus Harian' ||
                s.kategori === 'Departemen' ||
                s.kategori === 'Lembaga'
            );
          if (rec && hasValidStruktur) {
            rawRecords.push(rec);
          } else {
            if (resItem.spHint) spHints.push(resItem.spHint);
            skippedWithoutStrukturCount++;
          }
        }
      }

      return jsonResponse({
        ok: true,
        rawRecords,
        spHints,
        skippedWithoutStrukturCount,
      });
    }

    // 0e. POST /api/drive-pk/parse-upload (Upload manual 1 berkas SP .pdf/.docx/.doc/gambar)
    if (pathname === '/api/drive-pk/parse-upload' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      try {
        const formData = await request.formData();
        const fileEntry = formData.get('file');
        if (!fileEntry || typeof fileEntry === 'string') {
          return jsonResponse(
            { ok: false, error: 'Berkas Surat Pengesahan (SP) (.pdf / .docx / .doc / gambar) wajib diunggah' },
            400
          );
        }
        const file = fileEntry as File;
        if (file.size > 15 * 1024 * 1024) {
          return jsonResponse(
            { ok: false, error: 'Ukuran berkas Surat Pengesahan (SP) maksimal 15 MB.' },
            413
          );
        }
        const extractedTextEntry = formData.get('extractedText');
        const overridePlainText =
          typeof extractedTextEntry === 'string' ? extractedTextEntry : undefined;
        const bytes = new Uint8Array(await file.arrayBuffer());
        const result = await extractBufferForSpUpload(bytes, file.name, {
          driveFileId: '',
          driveFileUrl: '',
          overridePlainText,
        });
        return jsonResponse({
          ok: true,
          record: result.record,
          isSpOnly: result.isSpOnly,
          isScanOnly: result.isScanOnly,
        });
      } catch (err: any) {
        const msg = String(err?.message || 'Gagal membaca berkas Surat Pengesahan (SP)');
        return jsonResponse(
          { ok: false, error: msg },
          /Format berkas SP/i.test(msg) ? 400 : 500
        );
      }
    }

    // 1. GET /api/marketplace/payment/config-status
    if (pathname === '/api/marketplace/payment/config-status' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;

      const gw = getGatewayEnv(env);
      const callerIsDev = isCallerAdmin(auth.user);
      const appBase = (isSafeRedirectBaseUrl(env.APP_URL) || url.origin).replace(/\/+$/, '');
      const xenditWebhookUrl =
        callerIsDev && appBase ? `${appBase}/api/marketplace/payment/webhook/xendit` : '';
      const commissionSettings = env.DB
        ? await getCommissionSettings(env.DB).catch(() => ({ ...DEFAULT_COMMISSION_SETTINGS_SERVER }))
        : { ...DEFAULT_COMMISSION_SETTINGS_SERVER };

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
        commissionSettings,
      });
    }

    // 1b. GET /api/marketplace/payment/settings
    if (pathname === '/api/marketplace/payment/settings' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      const settings = env.DB
        ? await getCommissionSettings(env.DB).catch(() => ({ ...DEFAULT_COMMISSION_SETTINGS_SERVER }))
        : { ...DEFAULT_COMMISSION_SETTINGS_SERVER };
      return jsonResponse({ ok: true, settings });
    }

    // 1c. PUT /api/marketplace/payment/settings (Developer / Super Admin only)
    if (pathname === '/api/marketplace/payment/settings' && method === 'PUT') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          {
            ok: false,
            error: 'Hanya akun Admin / Developer yang dapat mengubah aturan komisi dan pembayaran.',
          },
          403
        );
      }
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);

      try {
        await ensurePaymentsTable(env.DB);
        const pct = Number(body.commission_percent);
        const cap = Number(body.commission_cap_rp);
        if (!Number.isFinite(pct) || pct < 0 || pct > 25) {
          return jsonResponse(
            { ok: false, error: 'Persentase komisi harus di antara 0% sampai 25%.' },
            400
          );
        }
        if (!Number.isFinite(cap) || cap < 0 || cap > 50_000_000) {
          return jsonResponse(
            { ok: false, error: 'Batas maksimal komisi tidak valid.' },
            400
          );
        }
        const exemptPc = body.exempt_pc_unit !== false;
        const feePayer: GatewayFeePayer =
          body.gateway_fee_payer === 'seller' ? 'seller' : 'buyer';
        const nowIso = new Date().toISOString();
        const roundedPct = Math.round(pct * 100) / 100;
        const roundedCap = Math.round(cap);

        await env.DB
          .prepare(
            `INSERT INTO marketplace_payment_settings (
              id, commission_percent, commission_cap_rp, exempt_pc_unit, gateway_fee_payer, updated_by, updated_at
            ) VALUES ('official', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              commission_percent = excluded.commission_percent,
              commission_cap_rp = excluded.commission_cap_rp,
              exempt_pc_unit = excluded.exempt_pc_unit,
              gateway_fee_payer = excluded.gateway_fee_payer,
              updated_by = excluded.updated_by,
              updated_at = excluded.updated_at`
          )
          .bind(roundedPct, roundedCap, exemptPc ? 1 : 0, feePayer, auth.user.uid, nowIso)
          .run();

        const saved = await getCommissionSettings(env.DB);
        return jsonResponse({ ok: true, settings: saved });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal menyimpan aturan komisi.' }, 500);
      }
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
        const sellerUnitId = sanitizeText(body.sellerUnitId || body.sellerUid || '', 160) || sellerUid;
        const unitTier = normalizeUnitTier(body.unitTier || body.unit_tier || 'PAC');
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

        const commissionSettings = await getCommissionSettings(env.DB);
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
            gatewayFeeRp: snapshot.gateway_fee_rp,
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
          if (snapshot.gateway_fee_rp > 0) {
            midtransPayload.item_details.push({
              id: 'SERVICE_FEE',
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
            'Pembayaran manual memerlukan unggah bukti bayar dan verifikasi admin. Untuk verifikasi otomatis, pilih Xendit.';
        }

        const initialStatus: GatewayOrderStatus = 'menunggu_pembayaran';
        await insertPaymentRow(env.DB, {
          order_id: orderId,
          buyer_uid: user.uid,
          seller_uid: sellerUid,
          seller_unit_id: sellerUnitId,
          unit_tier: snapshot.unit_tier,
          item_id: itemId,
          item_title: itemTitle,
          provider,
          method: methodRaw,
          subtotal: snapshot.subtotal_amount_rp,
          shipping_fee: snapshot.shipping_amount_rp,
          unique_code: uniqueCode,
          total_amount: snapshot.gross_amount_rp,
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
            subtotal: snapshot.subtotal_amount_rp,
            shippingFee: snapshot.shipping_amount_rp,
            uniqueCode,
            totalAmount: snapshot.gross_amount_rp,
            unit_tier: snapshot.unit_tier,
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
            expiresAt,
            ...(warningMessage ? { warning: warningMessage } : {}),
          },
          201
        );
      } catch (err: any) {
        if (String(err?.message || '').includes('UNIQUE constraint')) {
          return jsonResponse(
            { ok: false, error: 'Order ID atau referensi pembayaran sudah digunakan.' },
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
        let paymentChannel = row.payment_channel || null;
        let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;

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
                const updated = await updatePaymentStatusStrict(
                  env.DB,
                  row,
                  match.mappedStatus,
                  match.paidAt || null,
                  match.paymentChannel || null,
                  'xendit_status_sync'
                );
                currentStatus = updated.status;
                paidAt = updated.paidAt;
                paymentChannel = updated.paymentChannel;
                ledgerStatus = updated.ledgerStatus;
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
                const updated = await updatePaymentStatusStrict(
                  env.DB,
                  row,
                  match.mappedStatus,
                  null,
                  sanitizeText(gwJson.payment_type || 'midtrans', 80),
                  'midtrans_status_sync'
                );
                currentStatus = updated.status;
                paidAt = updated.paidAt;
                paymentChannel = updated.paymentChannel;
                ledgerStatus = updated.ledgerStatus;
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
          ledgerStatus = updated.ledgerStatus;
        }

        return jsonResponse({
          ok: true,
          ...serializeOrderSnapshot(row, {
            paymentStatus: currentStatus,
            ledgerStatus,
            paidAt,
            paymentChannel,
          }),
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memeriksa status pembayaran.' }, 500);
      }
    }

    // 3b. POST /api/marketplace/payment/reconcile
    if (pathname === '/api/marketplace/payment/reconcile' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      const rawIds: unknown[] = Array.isArray(body?.orderIds) ? body.orderIds : [];
      const orderIds = Array.from(
        new Set(rawIds.map((id) => sanitizeText(id, 80)).filter((id) => VALID_ID_RE.test(id)))
      ).slice(0, 50);
      if (orderIds.length === 0) {
        return jsonResponse({ ok: true, orders: {} });
      }

      try {
        await ensurePaymentsTable(env.DB);
        const placeholders = orderIds.map(() => '?').join(',');
        const resRows = await env.DB
          .prepare(`SELECT * FROM marketplace_payments WHERE order_id IN (${placeholders})`)
          .bind(...orderIds)
          .all<PaymentRow>();
        const rows = resRows.results || [];
        const gw = getGatewayEnv(env);
        const callerIsAdmin = isCallerAdmin(auth.user);
        let gatewayChecksRemaining = body?.refreshGateway ? 5 : 0;

        const orders: Record<string, any> = {};
        for (const row of rows) {
          const isBuyer = row.buyer_uid === auth.user.uid;
          const isSeller = Boolean(row.seller_uid && row.seller_uid === auth.user.uid);
          if (!isBuyer && !isSeller && !callerIsAdmin) continue;

          let paymentStatus = row.status as GatewayOrderStatus;
          let paidAt = row.paid_at;
          let paymentChannel = row.payment_channel || null;
          let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;

          if (
            row.provider === 'xendit' &&
            gw.xenditConfigured &&
            row.external_id &&
            paymentStatus === 'menunggu_pembayaran' &&
            gatewayChecksRemaining > 0
          ) {
            gatewayChecksRemaining--;
            try {
              const gwRes = await fetchWithTimeout(
                `https://api.xendit.co/v2/invoices/${encodeURIComponent(row.external_id)}`,
                {
                  method: 'GET',
                  headers: { Accept: 'application/json', Authorization: toBasicAuth(gw.xenditSecretKey) },
                },
                8000
              );
              if (gwRes.ok) {
                const gwJson: any = await gwRes.json();
                const match = verifyXenditWebhookMatch(row, gwJson);
                if (match.ok) {
                  const updated = await updatePaymentStatusStrict(
                    env.DB,
                    row,
                    match.mappedStatus,
                    match.paidAt || null,
                    match.paymentChannel || null,
                    'xendit_reconcile'
                  );
                  paymentStatus = updated.status;
                  paidAt = updated.paidAt;
                  paymentChannel = updated.paymentChannel;
                  ledgerStatus = updated.ledgerStatus;
                }
              }
            } catch {
              // Keep server state
            }
          } else if (
            paymentStatus === 'menunggu_pembayaran' &&
            Number.isFinite(new Date(row.expires_at).getTime()) &&
            new Date(row.expires_at).getTime() <= Date.now()
          ) {
            const expired = await updatePaymentStatusStrict(env.DB, row, 'kedaluwarsa');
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
        return jsonResponse({ ok: true, orders });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal menyinkronkan status pembayaran.' }, 500);
      }
    }

    // 3c. POST /api/marketplace/payment/fulfill/:orderId
    const fulfillMatch = pathname.match(/^\/api\/marketplace\/payment\/fulfill\/([^/]+)$/);
    if (fulfillMatch && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      let rawId: string;
      try {
        rawId = decodeURIComponent(fulfillMatch[1]);
      } catch {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const orderId = sanitizeText(rawId, 80);
      const body = await readJsonBody(request);
      const nextFulfillment = sanitizeText(body?.status, 30) as
        | 'diproses'
        | 'siap_diambil'
        | 'selesai';
      if (!VALID_ID_RE.test(orderId)) {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      if (
        nextFulfillment !== 'diproses' &&
        nextFulfillment !== 'siap_diambil' &&
        nextFulfillment !== 'selesai'
      ) {
        return jsonResponse({ ok: false, error: 'Status pemrosesan tidak valid.' }, 400);
      }

      try {
        const row = await getPaymentRow(env.DB, orderId);
        if (!row) {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan di server.' }, 404);
        }
        const isBuyer = row.buyer_uid === auth.user.uid;
        const isSeller = Boolean(row.seller_uid && row.seller_uid === auth.user.uid);
        const allowActor =
          nextFulfillment === 'selesai'
            ? isBuyer || isSeller || isCallerAdmin(auth.user)
            : isSeller || isCallerAdmin(auth.user);
        if (!allowActor) {
          return jsonResponse(
            { ok: false, error: 'Anda tidak berwenang memproses status pesanan ini.' },
            403
          );
        }
        if (row.status !== 'lunas') {
          return jsonResponse(
            { ok: false, error: 'Pesanan belum terverifikasi LUNAS di server.' },
            409
          );
        }

        const curFulfill = row.fulfillment_status || 'menunggu';
        const canBuyerFinish =
          nextFulfillment === 'selesai' &&
          isBuyer &&
          (curFulfill === 'diproses' || curFulfill === 'siap_diambil' || curFulfill === 'menunggu');
        if (!canBuyerFinish && !canTransitionFulfillmentStatus(row.status, row.fulfillment_status, nextFulfillment)) {
          return jsonResponse(
            { ok: false, error: `Perubahan status ke "${nextFulfillment}" tidak sesuai urutan.` },
            409
          );
        }

        const nowIso = new Date().toISOString();
        await env.DB
          .prepare(
            `UPDATE marketplace_payments SET fulfillment_status = ?, updated_at = ? WHERE order_id = ? AND status = 'lunas'`
          )
          .bind(nextFulfillment, nowIso, orderId)
          .run();

        let ledgerStatus = (row.ledger_status || 'NONE') as OrderLedgerStatus;
        if (nextFulfillment === 'selesai') {
          const released = await releaseOrderFunds(env.DB, orderId, auth.user.uid);
          ledgerStatus = released.ledgerStatus;
        }

        return jsonResponse({
          ok: true,
          orderId,
          status: nextFulfillment,
          fulfillmentStatus: nextFulfillment,
          paymentStatus: 'lunas',
          ledger_status: ledgerStatus,
          updatedAt: nowIso,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memperbarui status pemrosesan.' }, 500);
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
                await finalizeOrderPaid(
                  env.DB,
                  row.order_id,
                  match.paymentChannel || null,
                  row.external_id || row.order_id,
                  'xendit_cancel_guard',
                  match.paidAt || null
                );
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
        const updated = await updatePaymentStatusStrict(
          env.DB,
          row,
          match.mappedStatus,
          match.paidAt || null,
          match.paymentChannel || null,
          'xendit_webhook'
        );
        return jsonResponse({
          ok: true,
          orderId,
          status: updated.status,
          ledger_status: updated.ledgerStatus,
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
        const updated = await updatePaymentStatusStrict(
          env.DB,
          row,
          match.mappedStatus,
          null,
          sanitizeText(body.payment_type || 'midtrans', 80),
          'midtrans_webhook'
        );
        return jsonResponse({
          ok: true,
          orderId,
          status: updated.status,
          ledger_status: updated.ledgerStatus,
          changed: updated.changed,
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memproses webhook Midtrans.' }, 500);
      }
    }

    // 7. POST /api/marketplace/payment/verify-manual/:orderId (Seller / Admin / Dev)
    const verifyManualMatch = pathname.match(/^\/api\/marketplace\/payment\/verify-manual\/([^/]+)$/);
    if (verifyManualMatch && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      const callerIsAdmin = isCallerAdmin(auth.user);
      if (!env.DB) return dbMissingResponse();

      let rawId: string;
      try {
        rawId = decodeURIComponent(verifyManualMatch[1]);
      } catch {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const orderId = sanitizeText(rawId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const body = (await readJsonBody(request)) || {};

      try {
        let row = await getPaymentRow(env.DB, orderId);
        if (row) {
          const isOrderSeller = Boolean(row.seller_uid && row.seller_uid === auth.user.uid);
          if (!callerIsAdmin && !isOrderSeller) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'Hanya penjual terkait, Admin, atau Developer yang berwenang memverifikasi pembayaran manual.',
              },
              403
            );
          }
        } else {
          const subtotal = parseStrictNonNegativeInt(body.subtotal);
          const sellerUid = sanitizeText(body.sellerUid || '', 160);
          if (subtotal === null || !sellerUid) {
            return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan di server.' }, 404);
          }
          if (!callerIsAdmin && sellerUid !== auth.user.uid) {
            return jsonResponse(
              {
                ok: false,
                error:
                  'Hanya penjual terkait, Admin, atau Developer yang berwenang memverifikasi pembayaran manual.',
              },
              403
            );
          }
          const shippingFee = parseStrictNonNegativeInt(body.shippingFee ?? 0) ?? 0;
          const uniqueCode = parseStrictNonNegativeInt(body.uniqueCode ?? 0) ?? 0;
          const payMethod = sanitizeText(body.method || 'qris', 40) as PaymentMethodId;
          const unitTier = normalizeUnitTier(body.unitTier || body.unit_tier || 'PAC');
          const settings = await getCommissionSettings(env.DB);
          const snap = calculateCommissionSnapshot({
            subtotalAmountRp: subtotal,
            shippingAmountRp: shippingFee,
            uniqueCodeRp: uniqueCode,
            method: payMethod,
            unitTier,
            settings,
          });
          const nowIso = new Date().toISOString();
          await insertPaymentRow(env.DB, {
            order_id: orderId,
            buyer_uid: sanitizeText(body.buyerUid || auth.user.uid, 160),
            seller_uid: sellerUid,
            seller_unit_id: sanitizeText(body.sellerUnitId || sellerUid, 160),
            unit_tier: unitTier,
            item_id: sanitizeText(body.itemId || 'manual', 160),
            item_title: sanitizeText(body.itemTitle || orderId, 160),
            provider: 'manual',
            method: payMethod,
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
            fulfillment_status: 'menunggu',
            expires_at: new Date(Date.now() + 86400000).toISOString(),
            paid_at: null,
            created_at: nowIso,
            updated_at: nowIso,
          });
          row = await getPaymentRow(env.DB, orderId);
        }
        if (!row) return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);
        if (row.provider === 'xendit' || row.provider === 'midtrans') {
          return jsonResponse(
            { ok: false, error: 'Pesanan gateway otomatis wajib diverifikasi melalui webhook/API gateway.' },
            409
          );
        }
        const channel = sanitizeText(body.paymentChannel || row.method || 'MANUAL', 80);
        const refId = sanitizeText(body.paymentRef || `MANUAL-${orderId}`, 160);
        const requestedFulfill = sanitizeText(body.fulfillmentStatus || '', 30);
        const fin = await finalizeOrderPaid(env.DB, orderId, channel, refId, auth.user.uid);
        if (
          (requestedFulfill === 'diproses' || requestedFulfill === 'siap_diambil') &&
          row.fulfillment_status !== 'selesai'
        ) {
          await env.DB
            .prepare(
              `UPDATE marketplace_payments SET fulfillment_status = 'diproses', updated_at = ? WHERE order_id = ? AND status = 'lunas'`
            )
            .bind(new Date().toISOString(), orderId)
            .run();
        }
        const latest = await getPaymentRow(env.DB, orderId);
        return jsonResponse({
          ok: true,
          idempotent: fin.idempotent,
          ...(latest ? serializeOrderSnapshot(latest) : { orderId, status: fin.status, ledger_status: fin.ledgerStatus }),
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memverifikasi pembayaran manual.' }, 500);
      }
    }

    // 8. POST /api/marketplace/payment/reverse/:orderId (Admin/Dev only)
    const reverseMatch = pathname.match(/^\/api\/marketplace\/payment\/reverse\/([^/]+)$/);
    if (reverseMatch && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          { ok: false, error: 'Hanya Admin atau Developer yang berwenang membatalkan dana tertahan.' },
          403
        );
      }
      if (!env.DB) return dbMissingResponse();

      let rawId: string;
      try {
        rawId = decodeURIComponent(reverseMatch[1]);
      } catch {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const orderId = sanitizeText(rawId, 80);
      if (!VALID_ID_RE.test(orderId)) {
        return jsonResponse({ ok: false, error: 'Order ID tidak valid.' }, 400);
      }
      const body = (await readJsonBody(request)) || {};
      const reason = sanitizeText(body.reason || 'Dibatalkan/direfund oleh admin', 240);

      try {
        const rev = await reverseOrderFunds(env.DB, orderId, reason, auth.user.uid);
        return jsonResponse({
          ok: true,
          orderId,
          idempotent: rev.idempotent,
          status: 'dibatalkan',
          ledger_status: rev.ledgerStatus,
        });
      } catch (err: any) {
        if (err?.message === 'ORDER_NOT_FOUND') {
          return jsonResponse({ ok: false, error: 'Transaksi tidak ditemukan.' }, 404);
        }
        return jsonResponse({ ok: false, error: 'Gagal membalikkan dana pesanan.' }, 500);
      }
    }

    // 9. GET /api/marketplace/cash-ledger (Admin/Dev only)
    if (pathname === '/api/marketplace/cash-ledger' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          { ok: false, error: 'Hanya Admin atau Developer yang dapat melihat Kas Caruban CORE.' },
          403
        );
      }
      if (!env.DB) return dbMissingResponse();

      try {
        await ensurePaymentsTable(env.DB);
        const entriesRes = await env.DB
          .prepare(`SELECT * FROM platform_cash_ledger ORDER BY created_at DESC LIMIT 300`)
          .all<Record<string, any>>();
        const summaryRow = await env.DB
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'PENDING' THEN amount_rp ELSE 0 END), 0) AS pending_rp,
               COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'POSTED' THEN amount_rp ELSE 0 END), 0) AS posted_rp,
               COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_CREDIT' AND status = 'VOID' THEN amount_rp ELSE 0 END), 0) AS void_rp,
               COALESCE(SUM(CASE WHEN entry_type = 'COMMISSION_REVERSAL' THEN amount_rp ELSE 0 END), 0) AS reversed_rp,
               COUNT(*) AS entries_count
             FROM platform_cash_ledger`
          )
          .first<Record<string, any>>();

        return jsonResponse({
          ok: true,
          summary: {
            pending_rp: Number(summaryRow?.pending_rp || 0),
            posted_rp: Number(summaryRow?.posted_rp || 0),
            void_rp: Number(summaryRow?.void_rp || 0),
            reversed_rp: Number(summaryRow?.reversed_rp || 0),
            entries_count: Number(summaryRow?.entries_count || 0),
          },
          entries: entriesRes.results || [],
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memuat buku besar kas aplikasi.' }, 500);
      }
    }

    // 10. GET /api/marketplace/wallet
    if (pathname === '/api/marketplace/wallet' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      try {
        await ensurePaymentsTable(env.DB);
        const requestedUnitId = sanitizeText(url.searchParams.get('unitId') || '', 160);
        const targetUnitId =
          requestedUnitId && isCallerAdmin(auth.user) ? requestedUnitId : auth.user.uid;

        const wallet = await env.DB
          .prepare(`SELECT * FROM seller_wallets WHERE unit_id = ?`)
          .bind(targetUnitId)
          .first<Record<string, any>>();
        const mutationsRes = await env.DB
          .prepare(`SELECT * FROM seller_wallet_mutations WHERE unit_id = ? ORDER BY created_at DESC LIMIT 100`)
          .bind(targetUnitId)
          .all<Record<string, any>>();
        const payoutsRes = await env.DB
          .prepare(`SELECT * FROM seller_payouts WHERE unit_id = ? ORDER BY created_at DESC LIMIT 50`)
          .bind(targetUnitId)
          .all<Record<string, any>>();

        return jsonResponse({
          ok: true,
          wallet: wallet || {
            unit_id: targetUnitId,
            unit_tier: 'PAC',
            pending_balance_rp: 0,
            available_balance_rp: 0,
            total_withdrawn_rp: 0,
            updated_at: new Date().toISOString(),
          },
          mutations: mutationsRes.results || [],
          payouts: payoutsRes.results || [],
        });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memuat data dompet unit.' }, 500);
      }
    }

    // 11. POST /api/marketplace/wallet/payouts
    if (pathname === '/api/marketplace/wallet/payouts' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!env.DB) return dbMissingResponse();

      const body = await readJsonBody(request);
      if (!body) return jsonResponse({ ok: false, error: 'Payload JSON tidak valid.' }, 400);

      try {
        await ensurePaymentsTable(env.DB);
        const amountRp = parseStrictNonNegativeInt(body.amount_rp);
        const bankName = sanitizeText(body.bank_name, 60);
        const accountNumber = sanitizeText(body.account_number, 60).replace(/[^\dA-Za-z-]/g, '');
        const accountHolder = sanitizeText(body.account_holder, 120);

        if (amountRp === null || amountRp < 10_000) {
          return jsonResponse({ ok: false, error: 'Minimal pengajuan tarik saldo adalah Rp 10.000.' }, 400);
        }
        if (bankName.length < 2 || accountNumber.length < 5 || accountHolder.length < 2) {
          return jsonResponse(
            { ok: false, error: 'Nama bank, nomor rekening, dan nama pemilik rekening wajib diisi lengkap.' },
            400
          );
        }

        const wallet = await env.DB
          .prepare(`SELECT * FROM seller_wallets WHERE unit_id = ?`)
          .bind(auth.user.uid)
          .first<Record<string, any>>();
        const available = Number(wallet?.available_balance_rp || 0);
        const reservedRow = await env.DB
          .prepare(
            `SELECT COALESCE(SUM(amount_rp), 0) AS reserved_rp FROM seller_payouts WHERE unit_id = ? AND status IN ('REQUESTED', 'APPROVED')`
          )
          .bind(auth.user.uid)
          .first<Record<string, any>>();
        const reserved = Number(reservedRow?.reserved_rp || 0);

        if (amountRp > available - reserved) {
          return jsonResponse(
            { ok: false, error: 'Saldo siap cair tidak mencukupi (memperhitungkan pengajuan yang sedang diproses).' },
            409
          );
        }

        const payoutId = randomHexId('pay');
        const nowIso = new Date().toISOString();
        await env.DB
          .prepare(
            `INSERT INTO seller_payouts (
              id, unit_id, amount_rp, bank_name, account_number, account_holder,
              status, transfer_proof_url, processed_by, processed_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'REQUESTED', NULL, NULL, NULL, ?)`
          )
          .bind(payoutId, auth.user.uid, amountRp, bankName, accountNumber, accountHolder, nowIso)
          .run();

        return jsonResponse(
          {
            ok: true,
            payout: {
              id: payoutId,
              unit_id: auth.user.uid,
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
          },
          201
        );
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal mengajukan penarikan saldo.' }, 500);
      }
    }

    // 12. GET /api/marketplace/payouts (Admin/Dev only)
    if (pathname === '/api/marketplace/payouts' && method === 'GET') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          { ok: false, error: 'Hanya Admin atau Developer yang berwenang melihat daftar penarikan saldo.' },
          403
        );
      }
      if (!env.DB) return dbMissingResponse();

      try {
        await ensurePaymentsTable(env.DB);
        const payoutsRes = await env.DB
          .prepare(`SELECT * FROM seller_payouts ORDER BY created_at DESC LIMIT 200`)
          .all<Record<string, any>>();
        return jsonResponse({ ok: true, payouts: payoutsRes.results || [] });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memuat daftar penarikan saldo.' }, 500);
      }
    }

    // 13. POST /api/marketplace/payouts/:id/process (Admin/Dev only)
    const processPayoutMatch = pathname.match(/^\/api\/marketplace\/payouts\/([^/]+)\/process$/);
    if (processPayoutMatch && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          { ok: false, error: 'Hanya Admin atau Developer yang berwenang memverifikasi penarikan saldo.' },
          403
        );
      }
      if (!env.DB) return dbMissingResponse();

      const payoutId = sanitizeText(decodeURIComponent(processPayoutMatch[1]), 80);
      if (!VALID_ID_RE.test(payoutId)) {
        return jsonResponse({ ok: false, error: 'ID penarikan tidak valid.' }, 400);
      }
      const body = (await readJsonBody(request)) || {};
      const nextStatus = sanitizeText(body.status, 20).toUpperCase();
      if (nextStatus !== 'APPROVED' && nextStatus !== 'PAID' && nextStatus !== 'REJECTED') {
        return jsonResponse({ ok: false, error: 'Status verifikasi tidak valid.' }, 400);
      }
      const rawProof = String(body.transfer_proof_url || '').trim();
      const transferProofUrl = rawProof ? isStrictHttpsUrl(rawProof) : '';
      if (rawProof && !transferProofUrl) {
        return jsonResponse({ ok: false, error: 'Tautan bukti transfer harus menggunakan https://.' }, 400);
      }

      try {
        await ensurePaymentsTable(env.DB);
        const payout = await env.DB
          .prepare(`SELECT * FROM seller_payouts WHERE id = ?`)
          .bind(payoutId)
          .first<Record<string, any>>();
        if (!payout) {
          return jsonResponse({ ok: false, error: 'Pengajuan penarikan tidak ditemukan.' }, 404);
        }
        if (payout.status === 'PAID' || payout.status === 'REJECTED') {
          return jsonResponse({ ok: false, error: `Pengajuan sudah berstatus ${payout.status}.` }, 409);
        }

        const nowIso = new Date().toISOString();
        if (nextStatus === 'PAID') {
          const wallet = await env.DB
            .prepare(`SELECT * FROM seller_wallets WHERE unit_id = ?`)
            .bind(payout.unit_id)
            .first<Record<string, any>>();
          if (!wallet || Number(wallet.available_balance_rp) < Number(payout.amount_rp)) {
            return jsonResponse(
              { ok: false, error: 'Saldo siap cair unit tidak mencukupi untuk mencairkan penarikan ini.' },
              409
            );
          }
          const updPayout = await env.DB
            .prepare(
              `UPDATE seller_payouts
               SET status = 'PAID',
                   transfer_proof_url = COALESCE(NULLIF(?, ''), transfer_proof_url),
                   processed_by = ?,
                   processed_at = ?
               WHERE id = ? AND status IN ('REQUESTED', 'APPROVED')`
            )
            .bind(transferProofUrl, auth.user.uid, nowIso, payoutId)
            .run();
          if (updPayout.meta?.changes === 0) {
            return jsonResponse({ ok: false, error: 'Pengajuan sudah diproses sebelumnya.' }, 409);
          }
          await env.DB
            .prepare(
              `UPDATE seller_wallets
               SET available_balance_rp = MAX(0, available_balance_rp - ?),
                   total_withdrawn_rp = total_withdrawn_rp + ?,
                   updated_at = ?
               WHERE unit_id = ?`
            )
            .bind(payout.amount_rp, payout.amount_rp, nowIso, payout.unit_id)
            .run();
          await env.DB
            .prepare(
              `INSERT INTO seller_wallet_mutations (
                id, unit_id, order_id, bucket, direction, amount_rp, note, created_at
              ) VALUES (?, ?, ?, 'AVAILABLE', 'DEBIT', ?, ?, ?)`
            )
            .bind(
              randomHexId('wm'),
              payout.unit_id,
              payoutId,
              payout.amount_rp,
              `Pencairan saldo ke ${payout.bank_name} ${payout.account_number}`,
              nowIso
            )
            .run();
        } else {
          await env.DB
            .prepare(
              `UPDATE seller_payouts
               SET status = ?,
                   transfer_proof_url = COALESCE(NULLIF(?, ''), transfer_proof_url),
                   processed_by = ?,
                   processed_at = ?
               WHERE id = ? AND status IN ('REQUESTED', 'APPROVED')`
            )
            .bind(nextStatus, transferProofUrl, auth.user.uid, nowIso, payoutId)
            .run();
        }

        const latest = await env.DB
          .prepare(`SELECT * FROM seller_payouts WHERE id = ?`)
          .bind(payoutId)
          .first<Record<string, any>>();
        return jsonResponse({ ok: true, payout: latest });
      } catch {
        return jsonResponse({ ok: false, error: 'Gagal memproses pengajuan penarikan.' }, 500);
      }
    }

    // Biometric & Face Recognition API (/api/auth/biometric/*)
    if (pathname.startsWith('/api/auth/biometric/')) {
      const bioRes = await handleWorkerBiometricRoute(request, url, env.DB, (req) =>
        requireAuth(req, env)
      );
      if (bioRes) return bioRes;
    }

    // Security WAF, Deep Audit, System Integrations & Email/SMTP API
    if (
      pathname.startsWith('/api/security/') ||
      pathname === '/api/system/integrations-status' ||
      pathname === '/api/system/smtp-verify' ||
      pathname === '/api/system/smtp-test' ||
      pathname === '/api/notifications/send-email'
    ) {
      const secRes = await handleWorkerSecurityRoute(
        request,
        url,
        env.DB,
        env,
        {
          projectId: (firebaseConfig as any)?.projectId,
          apiKey: (firebaseConfig as any)?.apiKey,
          firestoreDatabaseId: (firebaseConfig as any)?.firestoreDatabaseId,
        },
        (req) => requireAuth(req, env),
        (user) => isCallerAdmin(user as AuthenticatedUser)
      );
      if (secRes) return secRes;
    }

    // Linktree Hub Auto-Importer (/api/linktree/fetch - Admin/Developer only)
    if (pathname === '/api/linktree/fetch' && method === 'POST') {
      const auth = await requireAuth(request, env);
      if ('response' in auth) return auth.response;
      if (!isCallerAdmin(auth.user)) {
        return jsonResponse(
          { ok: false, error: 'Hanya Admin atau Developer yang dapat menarik data Linktree.' },
          403
        );
      }
      const body = (await readJsonBody(request)) || {};
      const result = await fetchAndParseLinktreeProfile(body.url);
      if (result.ok === false) {
        const fail = result as { ok: false; status: number; error: string };
        return jsonResponse({ ok: false, error: fail.error }, fail.status);
      }
      return jsonResponse({ ok: true, profile: result.profile });
    }

    // Media Upload & Delivery API (/api/media/*)
    if (pathname === '/api/media/upload' || pathname.startsWith('/api/media/')) {
      const mediaRes = await handleWorkerMediaRoute(request, url, env, (req) =>
        requireAuth(req, env)
      );
      if (mediaRes) return mediaRes;
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse({ ok: false, error: `API route not found on Worker: ${pathname}` }, 404);
    }

    return env.ASSETS.fetch(request);
  },
};
