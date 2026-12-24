import { isValidWebAuthnOrigin } from './server/securityPolicy';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface BiometricWorkerUser {
  uid: string;
  email: string | null;
}

export type RequireAuthFn = (
  request: Request
) => Promise<{ user: BiometricWorkerUser } | { response: Response }>;

interface BiometricCredentialRow {
  credential_id: string;
  uid: string;
  email_lower: string;
  public_key_spki: string;
  algorithm: number;
  sign_count: number;
  label: string;
  rp_id: string;
  created_at: string;
  last_used_at: string | null;
}

interface FaceTemplateRow {
  uid: string;
  email_lower: string;
  descriptor_json: string;
  enrolled_at: string;
  updated_at: string;
}

interface ChallengeRow {
  challenge: string;
  kind: 'register' | 'login';
  uid: string | null;
  email_lower: string | null;
  rp_id: string;
  expires_at: number;
  used: number;
}

interface FaceAttemptRow {
  throttle_key: string;
  count: number;
  locked_until: number;
}

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const FACE_DESCRIPTOR_LENGTH = 128;
const FACE_COSINE_THRESHOLD = 0.78;
const FACE_DISTANCE_THRESHOLD = 0.66;
const MAX_FAILED_FACE_ATTEMPTS = 5;
const FACE_LOCKOUT_MS = 5 * 60 * 1000;

const initializedDbs = new WeakSet<D1DatabaseLike>();

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function normalizeEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase().slice(0, 180);
}

function sanitizeLabel(raw: unknown): string {
  const cleaned = String(raw || 'Perangkat Biometrik')
    .replace(/[\r\n\t<>]/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'Perangkat Biometrik';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function randomChallengeBase64Url(byteLen = 32): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

function stringToBase64Url(value: string): string {
  return bytesToBase64Url(new TextEncoder().encode(value));
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) >>> 0) +
    ((bytes[offset + 1] << 16) >>> 0) +
    ((bytes[offset + 2] << 8) >>> 0) +
    bytes[offset + 3]
  );
}

function normalizeDescriptor(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== FACE_DESCRIPTOR_LENGTH) return null;
  const nums: number[] = [];
  let sumSq = 0;
  for (let i = 0; i < raw.length; i++) {
    const n = Number(raw[i]);
    if (!Number.isFinite(n) || Math.abs(n) > 10) return null;
    nums.push(n);
    sumSq += n * n;
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm < 0.01) return null;
  return nums.map((v) => Number((v / norm).toFixed(6)));
}

function compareDescriptors(a: number[], b: number[]): { cosine: number; distance: number } {
  let dot = 0;
  let distSq = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    const d = a[i] - b[i];
    distSq += d * d;
  }
  return {
    cosine: dot,
    distance: Math.sqrt(distSq),
  };
}

function resolveRpId(request: Request, url: URL, clientRpIdRaw?: unknown): string {
  const candidates: string[] = [];
  const originHeader = (request.headers.get('origin') || '').trim();
  if (originHeader) {
    try {
      candidates.push(new URL(originHeader).hostname.toLowerCase());
    } catch {
      // ignore invalid origin
    }
  }
  const forwardedHost = (request.headers.get('x-forwarded-host') || request.headers.get('host') || '')
    .split(',')[0]
    .trim();
  if (forwardedHost) {
    candidates.push(forwardedHost.split(':')[0].toLowerCase());
  }
  if (url.hostname) {
    candidates.push(url.hostname.toLowerCase());
  }

  const clientRpId = String(clientRpIdRaw || '').trim().toLowerCase();
  if (clientRpId && /^[a-z0-9.-]+$/.test(clientRpId)) {
    const matchesAllowed = candidates.some(
      (host) => host === clientRpId || host.endsWith(`.${clientRpId}`)
    );
    if (matchesAllowed || clientRpId === 'localhost' || clientRpId === '127.0.0.1') {
      return clientRpId;
    }
  }

  return candidates[0] || 'localhost';
}

function getClientIp(request: Request): string {
  const cfIp = (request.headers.get('cf-connecting-ip') || '').trim();
  if (cfIp) return cfIp;
  const xff = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  return xff || 'unknown';
}

async function ensureBiometricTables(db: D1DatabaseLike): Promise<void> {
  if (initializedDbs.has(db)) return;
  const statements = [
    `CREATE TABLE IF NOT EXISTS biometric_credentials (
      credential_id TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email_lower TEXT NOT NULL,
      public_key_spki TEXT NOT NULL,
      algorithm INTEGER NOT NULL,
      sign_count INTEGER NOT NULL DEFAULT 0,
      label TEXT NOT NULL,
      rp_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_biometric_creds_uid ON biometric_credentials (uid)`,
    `CREATE INDEX IF NOT EXISTS idx_biometric_creds_email ON biometric_credentials (email_lower)`,
    `CREATE TABLE IF NOT EXISTS biometric_face_templates (
      uid TEXT PRIMARY KEY,
      email_lower TEXT NOT NULL,
      descriptor_json TEXT NOT NULL,
      enrolled_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_biometric_face_email ON biometric_face_templates (email_lower)`,
    `CREATE TABLE IF NOT EXISTS biometric_challenges (
      challenge TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      uid TEXT,
      email_lower TEXT,
      rp_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS biometric_face_attempts (
      throttle_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0
    )`,
  ];
  for (const sql of statements) {
    await db.prepare(sql).run();
  }
  initializedDbs.add(db);
}

/**
 * Converts an ASN.1 DER ECDSA signature into raw IEEE P1363 format (`r || s`)
 * required by Web Crypto `crypto.subtle.verify`.
 */
export function derEcdsaToP1363(sig: Uint8Array, coordSize: number): Uint8Array | null {
  if (sig.byteLength === coordSize * 2) return sig;
  if (sig.byteLength < 8 || sig[0] !== 0x30) return null;

  let offset = 2;
  // Support long-form DER length byte if present (e.g., 0x81)
  if ((sig[1] & 0x80) !== 0) {
    const lenBytes = sig[1] & 0x7f;
    if (lenBytes === 0 || lenBytes > 2 || offset + lenBytes > sig.byteLength) return null;
    offset += lenBytes;
  }

  if (offset + 2 > sig.byteLength || sig[offset] !== 0x02) return null;
  const rLen = sig[offset + 1];
  offset += 2;
  if (offset + rLen > sig.byteLength) return null;
  let r = sig.subarray(offset, offset + rLen);
  offset += rLen;

  if (offset + 2 > sig.byteLength || sig[offset] !== 0x02) return null;
  const sLen = sig[offset + 1];
  offset += 2;
  if (offset + sLen > sig.byteLength) return null;
  let s = sig.subarray(offset, offset + sLen);

  while (r.byteLength > coordSize && r[0] === 0x00) r = r.subarray(1);
  while (s.byteLength > coordSize && s[0] === 0x00) s = s.subarray(1);
  if (r.byteLength > coordSize || s.byteLength > coordSize) return null;

  const out = new Uint8Array(coordSize * 2);
  out.set(r, coordSize - r.byteLength);
  out.set(s, coordSize * 2 - s.byteLength);
  return out;
}

async function importWebAuthnPublicKey(
  publicKeySpkiBase64Url: string,
  algorithm: number
): Promise<CryptoKey> {
  const spkiBytes = base64UrlToBytes(publicKeySpkiBase64Url);
  if (algorithm === -257) {
    return crypto.subtle.importKey(
      'spki',
      spkiBytes as BufferSource,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
  }
  const namedCurve = algorithm === -35 ? 'P-384' : 'P-256';
  return crypto.subtle.importKey(
    'spki',
    spkiBytes as BufferSource,
    { name: 'ECDSA', namedCurve },
    false,
    ['verify']
  );
}

async function verifyWebAuthnAssertionSignature(params: {
  publicKeySpkiBase64Url: string;
  algorithm: number;
  authenticatorData: Uint8Array;
  clientDataJSON: Uint8Array;
  signature: Uint8Array;
}): Promise<boolean> {
  const key = await importWebAuthnPublicKey(params.publicKeySpkiBase64Url, params.algorithm);
  const clientDataHashBuf = await crypto.subtle.digest('SHA-256', params.clientDataJSON as BufferSource);
  const clientDataHash = new Uint8Array(clientDataHashBuf);
  const signedData = new Uint8Array(params.authenticatorData.byteLength + clientDataHash.byteLength);
  signedData.set(params.authenticatorData, 0);
  signedData.set(clientDataHash, params.authenticatorData.byteLength);

  if (params.algorithm === -257) {
    return crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      params.signature as BufferSource,
      signedData as BufferSource
    );
  }

  const isP384 = params.algorithm === -35;
  const rawSig = derEcdsaToP1363(params.signature, isP384 ? 48 : 32);
  if (!rawSig) return false;
  return crypto.subtle.verify(
    { name: 'ECDSA', hash: isP384 ? 'SHA-384' : 'SHA-256' },
    key,
    rawSig as BufferSource,
    signedData as BufferSource
  );
}

async function readJsonBody(request: Request): Promise<Record<string, any>> {
  try {
    const text = await request.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, any>) : {};
  } catch {
    return {};
  }
}

async function purgeExpiredChallenges(db: D1DatabaseLike): Promise<void> {
  try {
    await db
      .prepare(`DELETE FROM biometric_challenges WHERE expires_at < ? OR used = 1`)
      .bind(Date.now() - 60_000)
      .run();
  } catch {
    // non-fatal cleanup
  }
}

async function checkFaceThrottle(
  db: D1DatabaseLike,
  key: string
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  const row = await db
    .prepare(`SELECT throttle_key, count, locked_until FROM biometric_face_attempts WHERE throttle_key = ?`)
    .bind(key)
    .first<FaceAttemptRow>();
  if (!row) return { allowed: true, retryAfterSec: 0 };
  const now = Date.now();
  if (row.locked_until > now) {
    return { allowed: false, retryAfterSec: Math.ceil((row.locked_until - now) / 1000) };
  }
  if (row.locked_until > 0 && row.locked_until <= now) {
    await db.prepare(`DELETE FROM biometric_face_attempts WHERE throttle_key = ?`).bind(key).run();
  }
  return { allowed: true, retryAfterSec: 0 };
}

async function recordFaceFailure(db: D1DatabaseLike, key: string): Promise<void> {
  const now = Date.now();
  const prev = await db
    .prepare(`SELECT count FROM biometric_face_attempts WHERE throttle_key = ?`)
    .bind(key)
    .first<{ count: number }>();
  const nextCount = Number(prev?.count || 0) + 1;
  const lockedUntil = nextCount >= MAX_FAILED_FACE_ATTEMPTS ? now + FACE_LOCKOUT_MS : 0;
  await db
    .prepare(
      `INSERT INTO biometric_face_attempts (throttle_key, count, locked_until)
       VALUES (?, ?, ?)
       ON CONFLICT(throttle_key) DO UPDATE SET
         count = excluded.count,
         locked_until = excluded.locked_until`
    )
    .bind(key, nextCount, lockedUntil)
    .run();
}

async function clearFaceFailures(db: D1DatabaseLike, key: string): Promise<void> {
  await db.prepare(`DELETE FROM biometric_face_attempts WHERE throttle_key = ?`).bind(key).run();
}

/**
 * Handles all `/api/auth/biometric/*` routes on Cloudflare Workers using D1 and Web Crypto.
 * Returns `null` if the pathname is not a biometric route.
 */
export async function handleWorkerBiometricRoute(
  request: Request,
  url: URL,
  db: D1DatabaseLike | undefined,
  requireAuthFn: RequireAuthFn
): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/auth/biometric/')) {
    return null;
  }

  if (!db) {
    return jsonResponse(
      { ok: false, error: 'Database biometrik (D1) belum terhubung pada server.' },
      503
    );
  }

  const method = request.method.toUpperCase();

  try {
    await ensureBiometricTables(db);
  } catch (err) {
    console.error('Biometric D1 schema init error:', err);
    return jsonResponse(
      { ok: false, error: 'Gagal menyiapkan penyimpanan biometrik di server.' },
      500
    );
  }

  // 1. GET /api/auth/biometric/status (public-safe summary)
  if (pathname === '/api/auth/biometric/status' && method === 'GET') {
    try {
      const emailLower = normalizeEmail(url.searchParams.get('email'));
      if (!emailLower || !emailLower.includes('@')) {
        return jsonResponse({
          ok: true,
          hasPasskey: false,
          hasPasskeyForHost: false,
          hasFace: false,
          passkeyCount: 0,
        });
      }
      const rpId = resolveRpId(request, url, url.searchParams.get('rpId'));
      const [credsRes, face] = await Promise.all([
        db
          .prepare(`SELECT credential_id, rp_id FROM biometric_credentials WHERE email_lower = ?`)
          .bind(emailLower)
          .all<{ credential_id: string; rp_id: string }>(),
        db
          .prepare(`SELECT uid FROM biometric_face_templates WHERE email_lower = ?`)
          .bind(emailLower)
          .first<{ uid: string }>(),
      ]);
      const creds = Array.isArray(credsRes?.results) ? credsRes.results : [];
      const matchingHostCount = creds.filter(
        (c) => !c.rp_id || c.rp_id.toLowerCase() === rpId
      ).length;
      return jsonResponse({
        ok: true,
        hasPasskey: creds.length > 0,
        hasPasskeyForHost: matchingHostCount > 0,
        hasFace: Boolean(face),
        passkeyCount: creds.length,
        rpId,
      });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal memeriksa status biometrik.' }, 500);
    }
  }

  // 2. GET /api/auth/biometric/me (authenticated user's summary)
  if (pathname === '/api/auth/biometric/me' && method === 'GET') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      const uid = auth.user.uid;
      const [passkeysRes, face] = await Promise.all([
        db
          .prepare(
            `SELECT credential_id, label, created_at, last_used_at
             FROM biometric_credentials
             WHERE uid = ?
             ORDER BY created_at DESC`
          )
          .bind(uid)
          .all<{
            credential_id: string;
            label: string;
            created_at: string;
            last_used_at: string | null;
          }>(),
        db
          .prepare(`SELECT enrolled_at, updated_at FROM biometric_face_templates WHERE uid = ?`)
          .bind(uid)
          .first<{ enrolled_at: string; updated_at: string }>(),
      ]);
      const passkeys = Array.isArray(passkeysRes?.results) ? passkeysRes.results : [];
      return jsonResponse({
        ok: true,
        passkeys: passkeys.map((p) => ({
          credentialId: p.credential_id,
          label: p.label,
          createdAt: p.created_at,
          lastUsedAt: p.last_used_at,
        })),
        faceEnabled: Boolean(face),
        faceEnrolledAt: face?.enrolled_at || null,
        faceUpdatedAt: face?.updated_at || null,
      });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal memuat data biometrik akun.' }, 500);
    }
  }

  // 3. POST /api/auth/biometric/register-challenge
  if (pathname === '/api/auth/biometric/register-challenge' && method === 'POST') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      await purgeExpiredChallenges(db);
      const body = await readJsonBody(request);
      const emailLower = normalizeEmail(auth.user.email);
      if (!emailLower) {
        return jsonResponse(
          { ok: false, error: 'Email akun diperlukan untuk aktivasi biometrik.' },
          400
        );
      }
      const rpId = resolveRpId(request, url, body.rpId);
      const challenge = randomChallengeBase64Url(32);
      const expiresAt = Date.now() + CHALLENGE_TTL_MS;

      await db
        .prepare(
          `INSERT INTO biometric_challenges (challenge, kind, uid, email_lower, rp_id, expires_at, used)
           VALUES (?, 'register', ?, ?, ?, ?, 0)`
        )
        .bind(challenge, auth.user.uid, emailLower, rpId, expiresAt)
        .run();

      const existingRes = await db
        .prepare(`SELECT credential_id FROM biometric_credentials WHERE uid = ?`)
        .bind(auth.user.uid)
        .all<{ credential_id: string }>();
      const existing = Array.isArray(existingRes?.results) ? existingRes.results : [];

      return jsonResponse({
        ok: true,
        challenge,
        rpId,
        userId: stringToBase64Url(auth.user.uid),
        email: emailLower,
        excludeCredentialIds: existing.map((r) => r.credential_id),
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal membuat tantangan registrasi biometrik.' },
        500
      );
    }
  }

  // 4. POST /api/auth/biometric/register-verify
  if (pathname === '/api/auth/biometric/register-verify' && method === 'POST') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      const body = await readJsonBody(request);
      const emailLower = normalizeEmail(auth.user.email);
      const { challenge, credentialId, clientDataJSON, publicKeySpki, algorithm, label } = body;

      if (
        typeof challenge !== 'string' ||
        typeof credentialId !== 'string' ||
        typeof clientDataJSON !== 'string' ||
        typeof publicKeySpki !== 'string'
      ) {
        return jsonResponse(
          { ok: false, error: 'Payload registrasi biometrik tidak lengkap.' },
          400
        );
      }

      const row = await db
        .prepare(`SELECT * FROM biometric_challenges WHERE challenge = ? AND kind = 'register'`)
        .bind(challenge)
        .first<ChallengeRow>();

      if (!row || Number(row.used) === 1 || Number(row.expires_at) < Date.now() || row.uid !== auth.user.uid) {
        return jsonResponse(
          { ok: false, error: 'Tantangan registrasi biometrik tidak valid atau kedaluwarsa.' },
          400
        );
      }

      await db
        .prepare(`UPDATE biometric_challenges SET used = 1 WHERE challenge = ?`)
        .bind(challenge)
        .run();

      let clientData: any;
      try {
        const clientDataBytes = base64UrlToBytes(clientDataJSON);
        clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
      } catch {
        return jsonResponse({ ok: false, error: 'Data klien WebAuthn tidak valid.' }, 400);
      }

      if (
        clientData.type !== 'webauthn.create' ||
        clientData.challenge !== challenge ||
        !isValidWebAuthnOrigin(clientData.origin, row.rp_id)
      ) {
        return jsonResponse(
          { ok: false, error: 'Verifikasi tantangan atau origin WebAuthn gagal.' },
          400
        );
      }

      const safeAlg = Number.isFinite(Number(algorithm)) ? Number(algorithm) : -7;
      try {
        await importWebAuthnPublicKey(publicKeySpki, safeAlg);
      } catch {
        return jsonResponse(
          {
            ok: false,
            error: 'Kunci publik biometrik perangkat tidak didukung oleh browser ini.',
          },
          400
        );
      }

      const nowIso = new Date().toISOString();
      const safeLabel = sanitizeLabel(label);
      const safeCredentialId = credentialId.slice(0, 512);

      const existingCred = await db
        .prepare(`SELECT uid FROM biometric_credentials WHERE credential_id = ?`)
        .bind(safeCredentialId)
        .first<{ uid: string }>();
      if (existingCred && existingCred.uid !== auth.user.uid) {
        return jsonResponse(
          { ok: false, error: 'Kredensial biometrik sudah terdaftar pada akun lain.' },
          409
        );
      }

      await db
        .prepare(
          `INSERT INTO biometric_credentials (
            credential_id, uid, email_lower, public_key_spki, algorithm, sign_count, label, rp_id, created_at, last_used_at
          ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, NULL)
          ON CONFLICT(credential_id) DO UPDATE SET
            public_key_spki = excluded.public_key_spki,
            algorithm = excluded.algorithm,
            label = excluded.label,
            rp_id = excluded.rp_id
          WHERE biometric_credentials.uid = excluded.uid`
        )
        .bind(
          safeCredentialId,
          auth.user.uid,
          emailLower,
          publicKeySpki.slice(0, 4096),
          safeAlg,
          safeLabel,
          row.rp_id,
          nowIso
        )
        .run();

      return jsonResponse({
        ok: true,
        credentialId,
        label: safeLabel,
        createdAt: nowIso,
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal memverifikasi pendaftaran biometrik.' },
        500
      );
    }
  }

  // 5. POST /api/auth/biometric/login-challenge (public)
  if (pathname === '/api/auth/biometric/login-challenge' && method === 'POST') {
    try {
      await purgeExpiredChallenges(db);
      const body = await readJsonBody(request);
      const emailLower = normalizeEmail(body.email);
      if (!emailLower || !emailLower.includes('@')) {
        return jsonResponse(
          { ok: false, error: 'Masukkan email akun yang sudah terdaftar terlebih dahulu.' },
          400
        );
      }

      const credsRes = await db
        .prepare(`SELECT credential_id, rp_id FROM biometric_credentials WHERE email_lower = ?`)
        .bind(emailLower)
        .all<{ credential_id: string; rp_id: string }>();
      const creds = Array.isArray(credsRes?.results) ? credsRes.results : [];
      if (creds.length === 0) {
        return jsonResponse(
          { ok: false, error: 'Akun ini belum mengaktifkan login biometrik di perangkat ini.' },
          404
        );
      }

      const rpId = resolveRpId(request, url, body.rpId);
      const hostCreds = creds.filter((c) => !c.rp_id || c.rp_id.toLowerCase() === rpId);
      if (hostCreds.length === 0) {
        return jsonResponse(
          {
            ok: false,
            error: `Kunci biometrik akun ini terdaftar di domain berbeda (${creds[0].rp_id}). Masuk dengan kata sandi lalu aktifkan ulang di domain ${rpId}.`,
          },
          409
        );
      }

      const challenge = randomChallengeBase64Url(32);
      const expiresAt = Date.now() + CHALLENGE_TTL_MS;

      await db
        .prepare(
          `INSERT INTO biometric_challenges (challenge, kind, uid, email_lower, rp_id, expires_at, used)
           VALUES (?, 'login', NULL, ?, ?, ?, 0)`
        )
        .bind(challenge, emailLower, rpId, expiresAt)
        .run();

      return jsonResponse({
        ok: true,
        challenge,
        rpId,
        allowCredentialIds: hostCreds.map((c) => c.credential_id),
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal membuat tantangan login biometrik.' },
        500
      );
    }
  }

  // 6. POST /api/auth/biometric/login-verify (public)
  if (pathname === '/api/auth/biometric/login-verify' && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const { challenge, credentialId, authenticatorData, clientDataJSON, signature } = body;
      if (
        typeof challenge !== 'string' ||
        typeof credentialId !== 'string' ||
        typeof authenticatorData !== 'string' ||
        typeof clientDataJSON !== 'string' ||
        typeof signature !== 'string'
      ) {
        return jsonResponse(
          { ok: false, error: 'Data verifikasi biometrik tidak lengkap.' },
          400
        );
      }

      const challengeRow = await db
        .prepare(`SELECT * FROM biometric_challenges WHERE challenge = ? AND kind = 'login'`)
        .bind(challenge)
        .first<ChallengeRow>();

      if (!challengeRow || Number(challengeRow.used) === 1 || Number(challengeRow.expires_at) < Date.now()) {
        return jsonResponse(
          { ok: false, error: 'Tantangan login biometrik sudah kedaluwarsa.' },
          400
        );
      }

      await db
        .prepare(`UPDATE biometric_challenges SET used = 1 WHERE challenge = ?`)
        .bind(challenge)
        .run();

      const cred = await db
        .prepare(`SELECT * FROM biometric_credentials WHERE credential_id = ?`)
        .bind(credentialId)
        .first<BiometricCredentialRow>();
      if (!cred) {
        return jsonResponse({ ok: false, error: 'Kredensial biometrik tidak terdaftar.' }, 401);
      }

      if (challengeRow.email_lower && cred.email_lower !== challengeRow.email_lower) {
        return jsonResponse(
          { ok: false, error: 'Kredensial tidak cocok dengan email akun.' },
          401
        );
      }

      const clientDataBytes = base64UrlToBytes(clientDataJSON);
      let clientData: any;
      try {
        clientData = JSON.parse(new TextDecoder().decode(clientDataBytes));
      } catch {
        return jsonResponse({ ok: false, error: 'Data klien WebAuthn tidak valid.' }, 400);
      }

      const expectedRpId = (cred.rp_id || challengeRow.rp_id).toLowerCase();
      if (
        clientData.type !== 'webauthn.get' ||
        clientData.challenge !== challenge ||
        !isValidWebAuthnOrigin(clientData.origin, expectedRpId)
      ) {
        return jsonResponse(
          { ok: false, error: 'Verifikasi tantangan atau origin login gagal.' },
          401
        );
      }

      const authDataBytes = base64UrlToBytes(authenticatorData);
      if (authDataBytes.byteLength < 37) {
        return jsonResponse({ ok: false, error: 'Data authenticator tidak valid.' }, 400);
      }

      const expectedRpHashBuf = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(expectedRpId)
      );
      const expectedRpHash = new Uint8Array(expectedRpHashBuf);
      if (!timingSafeEqualBytes(authDataBytes.subarray(0, 32), expectedRpHash)) {
        return jsonResponse({ ok: false, error: 'Verifikasi domain RP ID biometrik gagal.' }, 401);
      }

      const flags = authDataBytes[32];
      if ((flags & 0x01) === 0) {
        return jsonResponse({ ok: false, error: 'Verifikasi kehadiran pengguna gagal.' }, 401);
      }
      const nextSignCount = readUint32BE(authDataBytes, 33);

      const sigBytes = base64UrlToBytes(signature);
      const isValidSig = await verifyWebAuthnAssertionSignature({
        publicKeySpkiBase64Url: cred.public_key_spki,
        algorithm: Number(cred.algorithm),
        authenticatorData: authDataBytes,
        clientDataJSON: clientDataBytes,
        signature: sigBytes,
      });

      if (!isValidSig) {
        return jsonResponse({ ok: false, error: 'Tanda tangan biometrik tidak valid.' }, 401);
      }

      const prevCount = Number(cred.sign_count || 0);
      if (prevCount > 0 && nextSignCount > 0 && nextSignCount <= prevCount) {
        return jsonResponse(
          { ok: false, error: 'Terdeteksi anomali counter authenticator.' },
          401
        );
      }

      await db
        .prepare(`UPDATE biometric_credentials SET sign_count = ?, last_used_at = ? WHERE credential_id = ?`)
        .bind(Math.max(nextSignCount, prevCount), new Date().toISOString(), cred.credential_id)
        .run();

      return jsonResponse({
        ok: true,
        verified: true,
        method: 'webauthn',
        email: cred.email_lower,
        customToken: null,
        requiresPasswordConfirmation: true,
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal memverifikasi login biometrik.' },
        500
      );
    }
  }

  // 7. DELETE /api/auth/biometric/passkey/:credentialId
  if (pathname.startsWith('/api/auth/biometric/passkey/') && method === 'DELETE') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      const rawId = pathname.slice('/api/auth/biometric/passkey/'.length);
      const credentialId = decodeURIComponent(rawId || '').trim();
      if (!credentialId) {
        return jsonResponse({ ok: false, error: 'ID kredensial wajib diisi.' }, 400);
      }
      await db
        .prepare(`DELETE FROM biometric_credentials WHERE credential_id = ? AND uid = ?`)
        .bind(credentialId, auth.user.uid)
        .run();
      return jsonResponse({ ok: true });
    } catch {
      return jsonResponse({ ok: false, error: 'Gagal menghapus kunci biometrik.' }, 500);
    }
  }

  // 8. POST /api/auth/biometric/face/enroll
  if (pathname === '/api/auth/biometric/face/enroll' && method === 'POST') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      const body = await readJsonBody(request);
      const emailLower = normalizeEmail(auth.user.email);
      if (!emailLower) {
        return jsonResponse(
          { ok: false, error: 'Email akun diperlukan untuk mendaftarkan wajah.' },
          400
        );
      }
      const normalized = normalizeDescriptor(body.descriptor);
      if (!normalized) {
        return jsonResponse(
          {
            ok: false,
            error: 'Data fitur wajah tidak valid. Ulangi pemindaian dengan pencahayaan cukup.',
          },
          400
        );
      }

      const nowIso = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO biometric_face_templates (uid, email_lower, descriptor_json, enrolled_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET
             email_lower = excluded.email_lower,
             descriptor_json = excluded.descriptor_json,
             updated_at = excluded.updated_at`
        )
        .bind(auth.user.uid, emailLower, JSON.stringify(normalized), nowIso, nowIso)
        .run();

      await clearFaceFailures(db, `${emailLower}:${getClientIp(request)}`);
      return jsonResponse({
        ok: true,
        faceEnabled: true,
        updatedAt: nowIso,
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal menyimpan data pengenalan wajah.' },
        500
      );
    }
  }

  // 9. POST /api/auth/biometric/face/verify (public)
  if (pathname === '/api/auth/biometric/face/verify' && method === 'POST') {
    try {
      const body = await readJsonBody(request);
      const emailLower = normalizeEmail(body.email);
      const livenessPassed = body.livenessPassed === true;
      const throttleKey = `${emailLower || 'anon'}:${getClientIp(request)}`;

      const throttle = await checkFaceThrottle(db, throttleKey);
      if (!throttle.allowed) {
        return jsonResponse(
          {
            ok: false,
            error: `Terlalu banyak percobaan wajah gagal. Tunggu ${throttle.retryAfterSec} detik.`,
          },
          429
        );
      }

      if (!emailLower || !emailLower.includes('@')) {
        return jsonResponse(
          { ok: false, error: 'Email akun wajib diisi untuk verifikasi wajah.' },
          400
        );
      }
      if (!livenessPassed) {
        return jsonResponse(
          {
            ok: false,
            error: 'Pemeriksaan keaktifan wajah belum lolos. Pastikan wajah bergerak alami di depan kamera.',
          },
          400
        );
      }

      const candidate = normalizeDescriptor(body.descriptor);
      if (!candidate) {
        return jsonResponse({ ok: false, error: 'Data fitur wajah tidak valid.' }, 400);
      }

      const template = await db
        .prepare(`SELECT * FROM biometric_face_templates WHERE email_lower = ?`)
        .bind(emailLower)
        .first<FaceTemplateRow>();
      if (!template) {
        return jsonResponse(
          { ok: false, error: 'Akun ini belum mengaktifkan login pengenalan wajah.' },
          404
        );
      }

      let parsedStored: unknown = null;
      try {
        parsedStored = JSON.parse(template.descriptor_json);
      } catch {
        return jsonResponse(
          { ok: false, error: 'Template wajah di server rusak. Silakan daftar ulang.' },
          500
        );
      }
      const stored = normalizeDescriptor(parsedStored);
      if (!stored) {
        return jsonResponse(
          { ok: false, error: 'Template wajah di server rusak. Silakan daftar ulang.' },
          500
        );
      }

      const { cosine, distance } = compareDescriptors(candidate, stored);
      const matched = cosine >= FACE_COSINE_THRESHOLD && distance <= FACE_DISTANCE_THRESHOLD;

      if (!matched) {
        await recordFaceFailure(db, throttleKey);
        return jsonResponse(
          {
            ok: false,
            verified: false,
            similarity: Math.round(Math.max(0, cosine) * 100),
            error: 'Wajah belum cocok dengan data terdaftar. Pastikan pencahayaan cukup dan wajah menghadap kamera.',
          },
          401
        );
      }

      await clearFaceFailures(db, throttleKey);
      return jsonResponse({
        ok: true,
        verified: true,
        method: 'face',
        email: template.email_lower,
        similarity: Math.round(Math.min(1, Math.max(0, cosine)) * 100),
        customToken: null,
        requiresPasswordConfirmation: true,
      });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal memverifikasi pengenalan wajah.' },
        500
      );
    }
  }

  // 10. DELETE /api/auth/biometric/face
  if (pathname === '/api/auth/biometric/face' && method === 'DELETE') {
    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;
    try {
      await db
        .prepare(`DELETE FROM biometric_face_templates WHERE uid = ?`)
        .bind(auth.user.uid)
        .run();
      return jsonResponse({ ok: true, faceEnabled: false });
    } catch {
      return jsonResponse(
        { ok: false, error: 'Gagal menonaktifkan pengenalan wajah.' },
        500
      );
    }
  }

  return jsonResponse({ ok: false, error: `API route biometrik tidak ditemukan: ${pathname}` }, 404);
}
