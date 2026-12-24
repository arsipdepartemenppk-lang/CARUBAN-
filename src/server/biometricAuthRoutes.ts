import type express from 'express';
import crypto from 'crypto';
import type sqlite3 from 'sqlite3';
import { getAuth } from 'firebase-admin/auth';
import { isValidWebAuthnOrigin } from './securityPolicy';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const FACE_DESCRIPTOR_LENGTH = 128;
const FACE_COSINE_THRESHOLD = 0.78;
const FACE_DISTANCE_THRESHOLD = 0.66;
const MAX_FAILED_FACE_ATTEMPTS = 5;
const FACE_LOCKOUT_MS = 5 * 60 * 1000;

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

function base64UrlToBuffer(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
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

function resolveRpId(req: express.Request): string {
  const candidates: string[] = [];
  const originHeader = String(req.headers.origin || '').trim();
  if (originHeader) {
    try {
      candidates.push(new URL(originHeader).hostname.toLowerCase());
    } catch {
      // ignore invalid origin
    }
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (forwardedHost) {
    candidates.push(forwardedHost.split(':')[0].toLowerCase());
  }

  const clientRpId = String(req.body?.rpId || req.query?.rpId || '').trim().toLowerCase();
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

function verifyWebAuthnAssertionSignature(params: {
  publicKeySpkiBase64Url: string;
  algorithm: number;
  authenticatorData: Buffer;
  clientDataJSON: Buffer;
  signature: Buffer;
}): boolean {
  const spkiBuf = base64UrlToBuffer(params.publicKeySpkiBase64Url);
  const publicKey = crypto.createPublicKey({
    key: spkiBuf,
    format: 'der',
    type: 'spki',
  });
  const clientDataHash = crypto.createHash('sha256').update(params.clientDataJSON).digest();
  const signedData = Buffer.concat([params.authenticatorData, clientDataHash]);

  // COSE alg: -7 = ES256, -257 = RS256, -35 = ES384
  if (params.algorithm === -7) {
    if (crypto.verify('sha256', signedData, { key: publicKey, dsaEncoding: 'der' }, params.signature)) {
      return true;
    }
    if (params.signature.length === 64) {
      return crypto.verify('sha256', signedData, { key: publicKey, dsaEncoding: 'ieee-p1363' }, params.signature);
    }
    return false;
  }
  if (params.algorithm === -35) {
    if (crypto.verify('sha384', signedData, { key: publicKey, dsaEncoding: 'der' }, params.signature)) {
      return true;
    }
    if (params.signature.length === 96) {
      return crypto.verify('sha384', signedData, { key: publicKey, dsaEncoding: 'ieee-p1363' }, params.signature);
    }
    return false;
  }
  if (params.algorithm === -257) {
    return crypto.verify('RSA-SHA256', signedData, publicKey, params.signature);
  }
  return crypto.verify('sha256', signedData, publicKey, params.signature);
}

export function registerBiometricAuthRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler,
  db: sqlite3.Database,
  getFirebaseApp: () => any
) {
  db.serialize(() => {
    db.run(`
      CREATE TABLE IF NOT EXISTS biometric_credentials (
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
      )
    `);
    db.run(`
      CREATE INDEX IF NOT EXISTS idx_biometric_creds_uid
      ON biometric_credentials (uid)
    `);
    db.run(`
      CREATE INDEX IF NOT EXISTS idx_biometric_creds_email
      ON biometric_credentials (email_lower)
    `);
    db.run(`
      CREATE TABLE IF NOT EXISTS biometric_face_templates (
        uid TEXT PRIMARY KEY,
        email_lower TEXT NOT NULL,
        descriptor_json TEXT NOT NULL,
        enrolled_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    db.run(`
      CREATE INDEX IF NOT EXISTS idx_biometric_face_email
      ON biometric_face_templates (email_lower)
    `);
    db.run(`
      CREATE TABLE IF NOT EXISTS biometric_challenges (
        challenge TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        uid TEXT,
        email_lower TEXT,
        rp_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0
      )
    `);
  });

  // In-memory brute-force throttle for face verification attempts
  const failedFaceAttempts = new Map<string, { count: number; lockedUntil: number }>();

  const checkFaceThrottle = (key: string): { allowed: boolean; retryAfterSec: number } => {
    const entry = failedFaceAttempts.get(key);
    if (!entry) return { allowed: true, retryAfterSec: 0 };
    const now = Date.now();
    if (entry.lockedUntil > now) {
      return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
    }
    if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
      failedFaceAttempts.delete(key);
    }
    return { allowed: true, retryAfterSec: 0 };
  };

  const recordFaceFailure = (key: string) => {
    const now = Date.now();
    const prev = failedFaceAttempts.get(key) || { count: 0, lockedUntil: 0 };
    const nextCount = prev.count + 1;
    failedFaceAttempts.set(key, {
      count: nextCount,
      lockedUntil: nextCount >= MAX_FAILED_FACE_ATTEMPTS ? now + FACE_LOCKOUT_MS : 0,
    });
  };

  const clearFaceFailures = (key: string) => {
    failedFaceAttempts.delete(key);
  };

  const dbRun = (sql: string, params: any[] = []): Promise<void> =>
    new Promise((resolve, reject) => {
      db.run(sql, params, (err) => (err ? reject(err) : resolve()));
    });

  const dbGet = <T>(sql: string, params: any[] = []): Promise<T | null> =>
    new Promise((resolve, reject) => {
      db.get(sql, params, (err, row) => (err ? reject(err) : resolve((row as T) || null)));
    });

  const dbAll = <T>(sql: string, params: any[] = []): Promise<T[]> =>
    new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => (err ? reject(err) : resolve((rows as T[]) || [])));
    });

  const tryCreateCustomToken = async (uid: string): Promise<string | null> => {
    const firebaseApp = getFirebaseApp();
    if (!firebaseApp) return null;
    try {
      return await getAuth(firebaseApp).createCustomToken(uid);
    } catch {
      // Starter-tier projects may not have IAM signBlob enabled for custom tokens
      return null;
    }
  };

  // Cleanup expired challenges periodically
  const purgeExpiredChallenges = () => {
    dbRun(`DELETE FROM biometric_challenges WHERE expires_at < ? OR used = 1`, [
      Date.now() - 60_000,
    ]).catch(() => {});
  };

  // Public-safe capability check for a given email (never reveals uid, keys, or descriptors)
  app.get('/api/auth/biometric/status', async (req, res) => {
    try {
      const emailLower = normalizeEmail(req.query.email);
      if (!emailLower || !emailLower.includes('@')) {
        return res.json({
          ok: true,
          hasPasskey: false,
          hasPasskeyForHost: false,
          hasFace: false,
          passkeyCount: 0,
        });
      }
      const rpId = resolveRpId(req);
      const [creds, face] = await Promise.all([
        dbAll<{ credential_id: string; rp_id: string }>(
          `SELECT credential_id, rp_id FROM biometric_credentials WHERE email_lower = ?`,
          [emailLower]
        ),
        dbGet<{ uid: string }>(
          `SELECT uid FROM biometric_face_templates WHERE email_lower = ?`,
          [emailLower]
        ),
      ]);
      const matchingHostCount = creds.filter((c) => !c.rp_id || c.rp_id.toLowerCase() === rpId).length;
      return res.json({
        ok: true,
        hasPasskey: creds.length > 0,
        hasPasskeyForHost: matchingHostCount > 0,
        hasFace: Boolean(face),
        passkeyCount: creds.length,
        rpId,
      });
    } catch (err: any) {
      console.error('Biometric status error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memeriksa status biometrik.' });
    }
  });

  // Current authenticated user's biometric enrollment summary
  app.get('/api/auth/biometric/me', requireAuth, async (req, res) => {
    try {
      const uid = req.authUser!.uid;
      const [passkeys, face] = await Promise.all([
        dbAll<{
          credential_id: string;
          label: string;
          created_at: string;
          last_used_at: string | null;
        }>(
          `SELECT credential_id, label, created_at, last_used_at
           FROM biometric_credentials
           WHERE uid = ?
           ORDER BY created_at DESC`,
          [uid]
        ),
        dbGet<{ enrolled_at: string; updated_at: string }>(
          `SELECT enrolled_at, updated_at FROM biometric_face_templates WHERE uid = ?`,
          [uid]
        ),
      ]);

      return res.json({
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
    } catch (err: any) {
      console.error('Biometric me error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memuat data biometrik akun.' });
    }
  });

  // WebAuthn registration challenge (requires active sign-in)
  app.post('/api/auth/biometric/register-challenge', requireAuth, async (req, res) => {
    try {
      purgeExpiredChallenges();
      const user = req.authUser!;
      const emailLower = normalizeEmail(user.email);
      if (!emailLower) {
        return res.status(400).json({ ok: false, error: 'Email akun diperlukan untuk aktivasi biometrik.' });
      }
      const rpId = resolveRpId(req);
      const challenge = crypto.randomBytes(32).toString('base64url');
      const expiresAt = Date.now() + CHALLENGE_TTL_MS;

      await dbRun(
        `INSERT INTO biometric_challenges (challenge, kind, uid, email_lower, rp_id, expires_at, used)
         VALUES (?, 'register', ?, ?, ?, ?, 0)`,
        [challenge, user.uid, emailLower, rpId, expiresAt]
      );

      const existing = await dbAll<{ credential_id: string }>(
        `SELECT credential_id FROM biometric_credentials WHERE uid = ?`,
        [user.uid]
      );

      return res.json({
        ok: true,
        challenge,
        rpId,
        userId: Buffer.from(user.uid, 'utf8').toString('base64url'),
        email: emailLower,
        excludeCredentialIds: existing.map((r) => r.credential_id),
      });
    } catch (err: any) {
      console.error('Biometric register challenge error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal membuat tantangan registrasi biometrik.' });
    }
  });

  // WebAuthn registration verification & storage
  app.post('/api/auth/biometric/register-verify', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const emailLower = normalizeEmail(user.email);
      const { challenge, credentialId, clientDataJSON, publicKeySpki, algorithm, label } = req.body || {};

      if (
        typeof challenge !== 'string' ||
        typeof credentialId !== 'string' ||
        typeof clientDataJSON !== 'string' ||
        typeof publicKeySpki !== 'string'
      ) {
        return res.status(400).json({ ok: false, error: 'Payload registrasi biometrik tidak lengkap.' });
      }

      const row = await dbGet<ChallengeRow>(
        `SELECT * FROM biometric_challenges WHERE challenge = ? AND kind = 'register'`,
        [challenge]
      );
      if (!row || row.used === 1 || row.expires_at < Date.now() || row.uid !== user.uid) {
        return res.status(400).json({ ok: false, error: 'Tantangan registrasi biometrik tidak valid atau kedaluwarsa.' });
      }

      await dbRun(`UPDATE biometric_challenges SET used = 1 WHERE challenge = ?`, [challenge]);

      const clientDataBuf = base64UrlToBuffer(clientDataJSON);
      let clientData: any;
      try {
        clientData = JSON.parse(clientDataBuf.toString('utf8'));
      } catch {
        return res.status(400).json({ ok: false, error: 'Data klien WebAuthn tidak valid.' });
      }

      if (
        clientData.type !== 'webauthn.create' ||
        clientData.challenge !== challenge ||
        !isValidWebAuthnOrigin(clientData.origin, row.rp_id)
      ) {
        return res.status(400).json({ ok: false, error: 'Verifikasi tantangan atau origin WebAuthn gagal.' });
      }

      // Validate that publicKeySpki parses cleanly as a DER SPKI public key
      try {
        crypto.createPublicKey({
          key: base64UrlToBuffer(publicKeySpki),
          format: 'der',
          type: 'spki',
        });
      } catch {
        return res.status(400).json({
          ok: false,
          error: 'Kunci publik biometrik perangkat tidak didukung oleh browser ini.',
        });
      }

      const safeAlg = Number.isFinite(Number(algorithm)) ? Number(algorithm) : -7;
      const nowIso = new Date().toISOString();

      await dbRun(
        `INSERT INTO biometric_credentials (
          credential_id, uid, email_lower, public_key_spki, algorithm, sign_count, label, rp_id, created_at, last_used_at
        ) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, NULL)
        ON CONFLICT(credential_id) DO UPDATE SET
          public_key_spki = excluded.public_key_spki,
          algorithm = excluded.algorithm,
          label = excluded.label,
          rp_id = excluded.rp_id`,
        [
          credentialId.slice(0, 512),
          user.uid,
          emailLower,
          publicKeySpki.slice(0, 4096),
          safeAlg,
          sanitizeLabel(label),
          row.rp_id,
          nowIso,
        ]
      );

      return res.json({
        ok: true,
        credentialId,
        label: sanitizeLabel(label),
        createdAt: nowIso,
      });
    } catch (err: any) {
      console.error('Biometric register verify error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memverifikasi pendaftaran biometrik.' });
    }
  });

  // WebAuthn login challenge (public endpoint, accepts email)
  app.post('/api/auth/biometric/login-challenge', async (req, res) => {
    try {
      purgeExpiredChallenges();
      const emailLower = normalizeEmail(req.body?.email);
      if (!emailLower || !emailLower.includes('@')) {
        return res.status(400).json({ ok: false, error: 'Masukkan email akun yang sudah terdaftar terlebih dahulu.' });
      }

      const creds = await dbAll<BiometricCredentialRow>(
        `SELECT credential_id, rp_id FROM biometric_credentials WHERE email_lower = ?`,
        [emailLower]
      );
      if (creds.length === 0) {
        return res.status(404).json({
          ok: false,
          error: 'Akun ini belum mengaktifkan login biometrik di perangkat ini.',
        });
      }

      const rpId = resolveRpId(req);
      const challenge = crypto.randomBytes(32).toString('base64url');
      const expiresAt = Date.now() + CHALLENGE_TTL_MS;

      const hostCreds = creds.filter((c) => !c.rp_id || c.rp_id.toLowerCase() === rpId);
      if (hostCreds.length === 0) {
        return res.status(409).json({
          ok: false,
          error: `Kunci biometrik akun ini terdaftar di domain berbeda (${creds[0].rp_id}). Masuk dengan kata sandi lalu aktifkan ulang di domain ${rpId}.`,
        });
      }

      await dbRun(
        `INSERT INTO biometric_challenges (challenge, kind, uid, email_lower, rp_id, expires_at, used)
         VALUES (?, 'login', NULL, ?, ?, ?, 0)`,
        [challenge, emailLower, rpId, expiresAt]
      );

      return res.json({
        ok: true,
        challenge,
        rpId,
        allowCredentialIds: hostCreds.map((c) => c.credential_id),
      });
    } catch (err: any) {
      console.error('Biometric login challenge error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal membuat tantangan login biometrik.' });
    }
  });

  // WebAuthn assertion verification
  app.post('/api/auth/biometric/login-verify', async (req, res) => {
    try {
      const { challenge, credentialId, authenticatorData, clientDataJSON, signature } = req.body || {};
      if (
        typeof challenge !== 'string' ||
        typeof credentialId !== 'string' ||
        typeof authenticatorData !== 'string' ||
        typeof clientDataJSON !== 'string' ||
        typeof signature !== 'string'
      ) {
        return res.status(400).json({ ok: false, error: 'Data verifikasi biometrik tidak lengkap.' });
      }

      const challengeRow = await dbGet<ChallengeRow>(
        `SELECT * FROM biometric_challenges WHERE challenge = ? AND kind = 'login'`,
        [challenge]
      );
      if (!challengeRow || challengeRow.used === 1 || challengeRow.expires_at < Date.now()) {
        return res.status(400).json({ ok: false, error: 'Tantangan login biometrik sudah kedaluwarsa.' });
      }

      await dbRun(`UPDATE biometric_challenges SET used = 1 WHERE challenge = ?`, [challenge]);

      const cred = await dbGet<BiometricCredentialRow>(
        `SELECT * FROM biometric_credentials WHERE credential_id = ?`,
        [credentialId]
      );
      if (!cred) {
        return res.status(401).json({ ok: false, error: 'Kredensial biometrik tidak terdaftar.' });
      }

      if (challengeRow.email_lower && cred.email_lower !== challengeRow.email_lower) {
        return res.status(401).json({ ok: false, error: 'Kredensial tidak cocok dengan email akun.' });
      }

      const clientDataBuf = base64UrlToBuffer(clientDataJSON);
      let clientData: any;
      try {
        clientData = JSON.parse(clientDataBuf.toString('utf8'));
      } catch {
        return res.status(400).json({ ok: false, error: 'Data klien WebAuthn tidak valid.' });
      }

      if (
        clientData.type !== 'webauthn.get' ||
        clientData.challenge !== challenge ||
        !isValidWebAuthnOrigin(clientData.origin, cred.rp_id || challengeRow.rp_id)
      ) {
        return res.status(401).json({ ok: false, error: 'Verifikasi tantangan atau origin login gagal.' });
      }

      const authDataBuf = base64UrlToBuffer(authenticatorData);
      if (authDataBuf.length < 37) {
        return res.status(400).json({ ok: false, error: 'Data authenticator tidak valid.' });
      }
      const expectedRpHash = crypto
        .createHash('sha256')
        .update((cred.rp_id || challengeRow.rp_id).toLowerCase())
        .digest();
      if (!crypto.timingSafeEqual(authDataBuf.subarray(0, 32), expectedRpHash)) {
        return res.status(401).json({ ok: false, error: 'Verifikasi domain RP ID biometrik gagal.' });
      }
      // Check UP (User Present, bit 0) flag
      const flags = authDataBuf[32];
      if ((flags & 0x01) === 0) {
        return res.status(401).json({ ok: false, error: 'Verifikasi kehadiran pengguna gagal.' });
      }
      const nextSignCount = authDataBuf.readUInt32BE(33);

      const isValidSig = verifyWebAuthnAssertionSignature({
        publicKeySpkiBase64Url: cred.public_key_spki,
        algorithm: cred.algorithm,
        authenticatorData: authDataBuf,
        clientDataJSON: clientDataBuf,
        signature: base64UrlToBuffer(signature),
      });

      if (!isValidSig) {
        return res.status(401).json({ ok: false, error: 'Tanda tangan biometrik tidak valid.' });
      }

      // Guard against cloned authenticator replay when authenticator reports increasing counters
      if (cred.sign_count > 0 && nextSignCount > 0 && nextSignCount <= cred.sign_count) {
        return res.status(401).json({ ok: false, error: 'Terdeteksi anomali counter authenticator.' });
      }

      await dbRun(
        `UPDATE biometric_credentials SET sign_count = ?, last_used_at = ? WHERE credential_id = ?`,
        [Math.max(nextSignCount, cred.sign_count), new Date().toISOString(), cred.credential_id]
      );

      const customToken = await tryCreateCustomToken(cred.uid);

      return res.json({
        ok: true,
        verified: true,
        method: 'webauthn',
        email: cred.email_lower,
        customToken,
        requiresPasswordConfirmation: !customToken,
      });
    } catch (err: any) {
      console.error('Biometric login verify error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memverifikasi login biometrik.' });
    }
  });

  // Delete a registered passkey owned by the signed-in user
  app.delete('/api/auth/biometric/passkey/:credentialId', requireAuth, async (req, res) => {
    try {
      const uid = req.authUser!.uid;
      const credentialId = String(req.params.credentialId || '').trim();
      if (!credentialId) {
        return res.status(400).json({ ok: false, error: 'ID kredensial wajib diisi.' });
      }
      await dbRun(`DELETE FROM biometric_credentials WHERE credential_id = ? AND uid = ?`, [
        credentialId,
        uid,
      ]);
      return res.json({ ok: true });
    } catch (err: any) {
      console.error('Delete passkey error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal menghapus kunci biometrik.' });
    }
  });

  // Enroll face recognition descriptor (requires active sign-in)
  app.post('/api/auth/biometric/face/enroll', requireAuth, async (req, res) => {
    try {
      const user = req.authUser!;
      const emailLower = normalizeEmail(user.email);
      if (!emailLower) {
        return res.status(400).json({ ok: false, error: 'Email akun diperlukan untuk mendaftarkan wajah.' });
      }
      const normalized = normalizeDescriptor(req.body?.descriptor);
      if (!normalized) {
        return res.status(400).json({
          ok: false,
          error: 'Data fitur wajah tidak valid. Ulangi pemindaian dengan pencahayaan cukup.',
        });
      }

      const nowIso = new Date().toISOString();
      await dbRun(
        `INSERT INTO biometric_face_templates (uid, email_lower, descriptor_json, enrolled_at, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(uid) DO UPDATE SET
           email_lower = excluded.email_lower,
           descriptor_json = excluded.descriptor_json,
           updated_at = excluded.updated_at`,
        [user.uid, emailLower, JSON.stringify(normalized), nowIso, nowIso]
      );

      clearFaceFailures(`${emailLower}:${req.ip || 'unknown'}`);

      return res.json({
        ok: true,
        faceEnabled: true,
        updatedAt: nowIso,
      });
    } catch (err: any) {
      console.error('Face enroll error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal menyimpan data pengenalan wajah.' });
    }
  });

  // Verify face descriptor for login or session unlock
  app.post('/api/auth/biometric/face/verify', async (req, res) => {
    try {
      const emailLower = normalizeEmail(req.body?.email);
      const livenessPassed = req.body?.livenessPassed === true;
      const throttleKey = `${emailLower || 'anon'}:${req.ip || 'unknown'}`;

      const throttle = checkFaceThrottle(throttleKey);
      if (!throttle.allowed) {
        return res.status(429).json({
          ok: false,
          error: `Terlalu banyak percobaan wajah gagal. Tunggu ${throttle.retryAfterSec} detik.`,
        });
      }

      if (!emailLower || !emailLower.includes('@')) {
        return res.status(400).json({ ok: false, error: 'Email akun wajib diisi untuk verifikasi wajah.' });
      }
      if (!livenessPassed) {
        return res.status(400).json({
          ok: false,
          error: 'Pemeriksaan keaktifan wajah belum lolos. Pastikan wajah bergerak alami di depan kamera.',
        });
      }

      const candidate = normalizeDescriptor(req.body?.descriptor);
      if (!candidate) {
        return res.status(400).json({ ok: false, error: 'Data fitur wajah tidak valid.' });
      }

      const template = await dbGet<FaceTemplateRow>(
        `SELECT * FROM biometric_face_templates WHERE email_lower = ?`,
        [emailLower]
      );
      if (!template) {
        return res.status(404).json({
          ok: false,
          error: 'Akun ini belum mengaktifkan login pengenalan wajah.',
        });
      }

      let parsedStored: unknown = null;
      try {
        parsedStored = JSON.parse(template.descriptor_json);
      } catch {
        return res.status(500).json({ ok: false, error: 'Template wajah di server rusak. Silakan daftar ulang.' });
      }
      const stored = normalizeDescriptor(parsedStored);
      if (!stored) {
        return res.status(500).json({ ok: false, error: 'Template wajah di server rusak. Silakan daftar ulang.' });
      }

      const { cosine, distance } = compareDescriptors(candidate, stored);
      const matched = cosine >= FACE_COSINE_THRESHOLD && distance <= FACE_DISTANCE_THRESHOLD;

      if (!matched) {
        recordFaceFailure(throttleKey);
        return res.status(401).json({
          ok: false,
          verified: false,
          similarity: Math.round(Math.max(0, cosine) * 100),
          error: 'Wajah belum cocok dengan data terdaftar. Pastikan pencahayaan cukup dan wajah menghadap kamera.',
        });
      }

      clearFaceFailures(throttleKey);
      const customToken = await tryCreateCustomToken(template.uid);

      return res.json({
        ok: true,
        verified: true,
        method: 'face',
        email: template.email_lower,
        similarity: Math.round(Math.min(1, Math.max(0, cosine)) * 100),
        customToken,
        requiresPasswordConfirmation: !customToken,
      });
    } catch (err: any) {
      console.error('Face verify error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal memverifikasi pengenalan wajah.' });
    }
  });

  // Delete face template owned by signed-in user
  app.delete('/api/auth/biometric/face', requireAuth, async (req, res) => {
    try {
      const uid = req.authUser!.uid;
      await dbRun(`DELETE FROM biometric_face_templates WHERE uid = ?`, [uid]);
      return res.json({ ok: true, faceEnabled: false });
    } catch (err: any) {
      console.error('Delete face error:', err?.message || err);
      return res.status(500).json({ ok: false, error: 'Gagal menonaktifkan pengenalan wajah.' });
    }
  });
}
