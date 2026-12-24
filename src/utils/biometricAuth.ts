import { authFetch } from './authFetch';
import { safeLocalStorage, safeSessionStorage } from './safeStorage';

export const FACE_DESCRIPTOR_LENGTH = 128;
const LOCAL_PREFS_KEY = 'caruban_biometric_prefs_v1';
export const BIOMETRIC_SETUP_PROMPT_KEY = 'caruban_prompt_biometric_setup';
export const BIOMETRIC_SESSION_UNLOCKED_KEY = 'caruban_biometric_session_unlocked';

export interface LocalBiometricPrefs {
  email: string;
  passkeyEnabled: boolean;
  faceEnabled: boolean;
  autoLockOnReturn: boolean;
  updatedAt: string;
}

export interface BiometricVerifyResult {
  ok: boolean;
  verified: boolean;
  method: 'webauthn' | 'face';
  email: string;
  similarity?: number;
  customToken?: string | null;
  requiresPasswordConfirmation?: boolean;
  error?: string;
}

export function loadLocalBiometricPrefs(): LocalBiometricPrefs | null {
  try {
    const raw = safeLocalStorage.getItem(LOCAL_PREFS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.email !== 'string') return null;
    return {
      email: parsed.email.trim().toLowerCase(),
      passkeyEnabled: Boolean(parsed.passkeyEnabled),
      faceEnabled: Boolean(parsed.faceEnabled),
      autoLockOnReturn: parsed.autoLockOnReturn !== false,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveLocalBiometricPrefs(prefs: LocalBiometricPrefs): void {
  try {
    safeLocalStorage.setItem(
      LOCAL_PREFS_KEY,
      JSON.stringify({
        email: prefs.email.trim().toLowerCase(),
        passkeyEnabled: Boolean(prefs.passkeyEnabled),
        faceEnabled: Boolean(prefs.faceEnabled),
        autoLockOnReturn: prefs.autoLockOnReturn !== false,
        updatedAt: prefs.updatedAt || new Date().toISOString(),
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function clearLocalBiometricPrefs(): void {
  try {
    safeLocalStorage.removeItem(LOCAL_PREFS_KEY);
  } catch {
    // ignore
  }
}

export function markBiometricSessionUnlocked(unlocked: boolean): void {
  try {
    if (unlocked) {
      safeSessionStorage.setItem(BIOMETRIC_SESSION_UNLOCKED_KEY, '1');
    } else {
      safeSessionStorage.removeItem(BIOMETRIC_SESSION_UNLOCKED_KEY);
    }
  } catch {
    // ignore
  }
}

export function isBiometricSessionUnlocked(): boolean {
  try {
    return safeSessionStorage.getItem(BIOMETRIC_SESSION_UNLOCKED_KEY) === '1';
  } catch {
    return false;
  }
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.credentials?.create) &&
    Boolean(navigator.credentials?.get)
  );
}

export async function isPlatformBiometricAvailable(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false;
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function isInCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function bufferToBase64Url(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBuffer(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function normalizeVector(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) {
    sumSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(sumSq);
  if (!Number.isFinite(norm) || norm < 1e-6) {
    return vec.map(() => 0);
  }
  return vec.map((v) => v / norm);
}

export function averageFaceDescriptors(descriptors: number[][]): number[] {
  if (descriptors.length === 0) return new Array(FACE_DESCRIPTOR_LENGTH).fill(0);
  const avg = new Array<number>(FACE_DESCRIPTOR_LENGTH).fill(0);
  for (const d of descriptors) {
    for (let i = 0; i < FACE_DESCRIPTOR_LENGTH; i++) {
      avg[i] += d[i] || 0;
    }
  }
  return normalizeVector(avg.map((v) => v / descriptors.length));
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-6 ? dot / denom : 0;
}

export function computeDescriptorDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return Infinity;
  let sumSq = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = a[i] - b[i];
    sumSq += diff * diff;
  }
  return Math.sqrt(sumSq);
}

export interface FaceFrameAnalysis {
  descriptor: number[];
  brightness: number;
  contrast: number;
  faceDetected: boolean;
  qualityOk: boolean;
  qualityMessage: string;
  previewPatch: number[]; // compact 16x16 luma array for liveness motion delta
}

/**
 * Extracts a lighting-normalized 128-dimension face descriptor from a live camera video element.
 * Uses the native FaceDetector API when supported, falling back to a centered portrait ROI.
 */
export async function extractFaceDescriptorFromVideo(
  video: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement
): Promise<FaceFrameAnalysis | null> {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  let sx = vw * 0.25;
  let sy = vh * 0.14;
  let sw = vw * 0.5;
  let sh = vh * 0.7;
  let faceDetected = false;

  const FaceDetectorCtor = (window as any).FaceDetector;
  if (typeof FaceDetectorCtor === 'function') {
    try {
      const detector = new FaceDetectorCtor({ maxDetectedFaces: 1, fastMode: true });
      const faces = await detector.detect(video);
      if (Array.isArray(faces) && faces.length > 0) {
        const box = faces[0].boundingBox;
        const padX = box.width * 0.08;
        const padY = box.height * 0.08;
        sx = Math.max(0, box.x - padX);
        sy = Math.max(0, box.y - padY);
        sw = Math.min(vw - sx, box.width + padX * 2);
        sh = Math.min(vh - sy, box.height + padY * 2);
        faceDetected = sw > vw * 0.14 && sh > vh * 0.14;
      }
      if (!faceDetected) {
        // Fall back to centered portrait oval ROI for consistency across glasses/lighting/angles
        sx = vw * 0.25;
        sy = vh * 0.14;
        sw = vw * 0.5;
        sh = vh * 0.7;
        faceDetected = true;
      }
    } catch {
      // Fallback to centered portrait crop
      sx = vw * 0.25;
      sy = vh * 0.14;
      sw = vw * 0.5;
      sh = vh * 0.7;
      faceDetected = true;
    }
  } else {
    // When FaceDetector API isn't built into the browser, guide the user with centered oval ROI
    faceDetected = true;
  }

  const size = 32;
  scratchCanvas.width = size;
  scratchCanvas.height = size;
  const ctx = scratchCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const gray = new Float32Array(size * size);
  let sum = 0;
  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
    gray[i] = luma;
    sum += luma;
  }
  const mean = sum / (size * size);

  let varSum = 0;
  for (let i = 0; i < gray.length; i++) {
    const d = gray[i] - mean;
    varSum += d * d;
  }
  const std = Math.sqrt(varSum / gray.length);

  // Zero-mean, unit-variance normalization improves stability across different lighting
  const normGray = new Float32Array(size * size);
  const safeStd = std > 1 ? std : 1;
  for (let i = 0; i < gray.length; i++) {
    normGray[i] = (gray[i] - mean) / safeStd;
  }

  // 64 spatial intensity averages (8x8 cells of 4x4 pixels) + 64 gradient magnitudes (8x8 cells)
  const descriptor: number[] = [];
  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      let cellSum = 0;
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 4; px++) {
          cellSum += normGray[(gy * 4 + py) * size + (gx * 4 + px)];
        }
      }
      descriptor.push(cellSum / 16);
    }
  }

  for (let gy = 0; gy < 8; gy++) {
    for (let gx = 0; gx < 8; gx++) {
      let gradSum = 0;
      let count = 0;
      for (let py = 0; py < 4; py++) {
        const y = gy * 4 + py;
        for (let px = 0; px < 4; px++) {
          const x = gx * 4 + px;
          const xNext = Math.min(size - 1, x + 1);
          const yNext = Math.min(size - 1, y + 1);
          const dx = normGray[y * size + xNext] - normGray[y * size + x];
          const dy = normGray[yNext * size + x] - normGray[y * size + x];
          gradSum += Math.sqrt(dx * dx + dy * dy);
          count++;
        }
      }
      descriptor.push(gradSum / count);
    }
  }

  // Compact 16x16 intensity patch for movement/liveness delta between frames
  const previewPatch: number[] = [];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      previewPatch.push(gray[y * 2 * size + x * 2]);
    }
  }

  let qualityMessage = 'Wajah siap dipindai';
  let qualityOk: boolean = faceDetected;
  if (!faceDetected) {
    qualityOk = false;
    qualityMessage = 'Posisikan wajah di dalam bingkai oval';
  } else if (mean < 35) {
    qualityOk = false;
    qualityMessage = 'Cahaya terlalu gelap. Cari area yang lebih terang.';
  } else if (mean > 235) {
    qualityOk = false;
    qualityMessage = 'Cahaya terlalu silau. Kurangi pantulan lampu.';
  } else if (std < 14) {
    qualityOk = false;
    qualityMessage = 'Kontras wajah kurang jelas. Hadapkan wajah ke kamera.';
  }

  return {
    descriptor: normalizeVector(descriptor),
    brightness: mean,
    contrast: std,
    faceDetected,
    qualityOk,
    qualityMessage,
    previewPatch,
  };
}

export function computeFrameMotionDelta(prevPatch: number[], currPatch: number[]): number {
  if (prevPatch.length === 0 || prevPatch.length !== currPatch.length) return 0;
  let totalDiff = 0;
  for (let i = 0; i < prevPatch.length; i++) {
    totalDiff += Math.abs(currPatch[i] - prevPatch[i]);
  }
  return totalDiff / prevPatch.length;
}

export async function fetchBiometricStatusForEmail(email: string): Promise<{
  hasPasskey: boolean;
  hasPasskeyForHost: boolean;
  hasFace: boolean;
  passkeyCount: number;
  rpId?: string;
}> {
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) {
    return { hasPasskey: false, hasPasskeyForHost: false, hasFace: false, passkeyCount: 0 };
  }
  const rpId = typeof window !== 'undefined' ? window.location.hostname : '';
  try {
    const res = await fetch(
      `/api/auth/biometric/status?email=${encodeURIComponent(clean)}&rpId=${encodeURIComponent(rpId)}`
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return { hasPasskey: false, hasPasskeyForHost: false, hasFace: false, passkeyCount: 0 };
    }
    return {
      hasPasskey: Boolean(data.hasPasskey),
      hasPasskeyForHost: Boolean(data.hasPasskeyForHost ?? data.hasPasskey),
      hasFace: Boolean(data.hasFace),
      passkeyCount: Number(data.passkeyCount || 0),
      rpId: typeof data.rpId === 'string' ? data.rpId : rpId,
    };
  } catch {
    return { hasPasskey: false, hasPasskeyForHost: false, hasFace: false, passkeyCount: 0 };
  }
}

export async function registerBiometricPasskey(label: string): Promise<{
  ok: boolean;
  credentialId?: string;
  error?: string;
}> {
  if (!isWebAuthnSupported()) {
    return { ok: false, error: 'Browser atau perangkat ini belum mendukung login biometrik WebAuthn.' };
  }

  try {
    const currentRpId = typeof window !== 'undefined' ? window.location.hostname : '';
    const challengeRes = await authFetch('/api/auth/biometric/register-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rpId: currentRpId }),
    });
    const challengeData = await challengeRes.json().catch(() => ({}));
    if (!challengeRes.ok || !challengeData.ok) {
      return { ok: false, error: challengeData.error || 'Gagal memulai pendaftaran biometrik.' };
    }

    const baseCreateOptions: PublicKeyCredentialCreationOptions = {
      challenge: base64UrlToBuffer(challengeData.challenge) as BufferSource,
      rp: {
        name: 'Caruban Core',
        id: challengeData.rpId || currentRpId,
      },
      user: {
        id: base64UrlToBuffer(challengeData.userId) as BufferSource,
        name: challengeData.email,
        displayName: challengeData.email,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 }, // ES256
        { type: 'public-key', alg: -257 }, // RS256
        { type: 'public-key', alg: -35 }, // ES384
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'preferred',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
      excludeCredentials: Array.isArray(challengeData.excludeCredentialIds)
        ? challengeData.excludeCredentialIds.map((id: string) => ({
            type: 'public-key' as const,
            id: base64UrlToBuffer(id) as BufferSource,
          }))
        : [],
    };

    let credential: PublicKeyCredential | null = null;
    try {
      credential = (await navigator.credentials.create({
        publicKey: baseCreateOptions,
      })) as PublicKeyCredential | null;
    } catch (firstErr: any) {
      // Retry without platform attachment constraint for devices using cross-device passkeys / Windows Hello / external keys
      if (
        firstErr?.name === 'NotSupportedError' ||
        firstErr?.name === 'ConstraintError' ||
        firstErr?.name === 'InvalidStateError'
      ) {
        credential = (await navigator.credentials.create({
          publicKey: {
            ...baseCreateOptions,
            authenticatorSelection: {
              userVerification: 'preferred',
              residentKey: 'preferred',
            },
          },
        })) as PublicKeyCredential | null;
      } else {
        throw firstErr;
      }
    }

    if (!credential) {
      return { ok: false, error: 'Pendaftaran biometrik dibatalkan.' };
    }

    const response = credential.response as AuthenticatorAttestationResponse;
    const spkiBuffer =
      typeof response.getPublicKey === 'function' ? response.getPublicKey() : null;
    if (!spkiBuffer) {
      return {
        ok: false,
        error: 'Browser belum mendukung ekspor kunci publik WebAuthn. Gunakan Chrome/Safari/Edge terbaru atau aktifkan Pengenalan Wajah.',
      };
    }

    const alg =
      typeof response.getPublicKeyAlgorithm === 'function'
        ? response.getPublicKeyAlgorithm()
        : -7;

    const verifyRes = await authFetch('/api/auth/biometric/register-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge: challengeData.challenge,
        credentialId: bufferToBase64Url(credential.rawId),
        clientDataJSON: bufferToBase64Url(response.clientDataJSON),
        publicKeySpki: bufferToBase64Url(spkiBuffer),
        algorithm: alg,
        label,
      }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyData.ok) {
      return { ok: false, error: verifyData.error || 'Gagal menyimpan kredensial biometrik.' };
    }

    return { ok: true, credentialId: verifyData.credentialId };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (err?.name === 'NotAllowedError') {
      if (msg.includes('publickey-credentials-create') || isInCrossOriginIframe()) {
        return {
          ok: false,
          error:
            'Akses sidik jari/Face ID dibatasi di jendela pratinjau. Buka aplikasi di tab penuh atau gunakan Pengenalan Wajah.',
        };
      }
      return { ok: false, error: 'Verifikasi biometrik dibatalkan atau tidak diizinkan.' };
    }
    if (err?.name === 'InvalidStateError') {
      return { ok: false, error: 'Perangkat biometrik ini sudah terdaftar untuk akun Anda.' };
    }
    return { ok: false, error: msg || 'Gagal mengaktifkan login biometrik perangkat.' };
  }
}

export async function authenticateBiometricPasskey(email: string): Promise<BiometricVerifyResult> {
  if (!isWebAuthnSupported()) {
    return {
      ok: false,
      verified: false,
      method: 'webauthn',
      email,
      error: 'Browser atau perangkat ini belum mendukung login biometrik WebAuthn.',
    };
  }

  try {
    const currentRpId = typeof window !== 'undefined' ? window.location.hostname : '';
    const challengeRes = await fetch('/api/auth/biometric/login-challenge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase(), rpId: currentRpId }),
    });
    const challengeData = await challengeRes.json().catch(() => ({}));
    if (!challengeRes.ok || !challengeData.ok) {
      return {
        ok: false,
        verified: false,
        method: 'webauthn',
        email,
        error: challengeData.error || 'Biometrik belum aktif untuk akun ini.',
      };
    }

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: base64UrlToBuffer(challengeData.challenge) as BufferSource,
        rpId: challengeData.rpId || currentRpId,
        allowCredentials: Array.isArray(challengeData.allowCredentialIds)
          ? challengeData.allowCredentialIds.map((id: string) => ({
              type: 'public-key' as const,
              id: base64UrlToBuffer(id) as BufferSource,
            }))
          : [],
        userVerification: 'preferred',
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return {
        ok: false,
        verified: false,
        method: 'webauthn',
        email,
        error: 'Verifikasi biometrik dibatalkan.',
      };
    }

    const response = assertion.response as AuthenticatorAssertionResponse;
    const verifyRes = await fetch('/api/auth/biometric/login-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        challenge: challengeData.challenge,
        credentialId: bufferToBase64Url(assertion.rawId),
        authenticatorData: bufferToBase64Url(response.authenticatorData),
        clientDataJSON: bufferToBase64Url(response.clientDataJSON),
        signature: bufferToBase64Url(response.signature),
      }),
    });
    const verifyData = await verifyRes.json().catch(() => ({}));
    if (!verifyRes.ok || !verifyData.ok) {
      return {
        ok: false,
        verified: false,
        method: 'webauthn',
        email,
        error: verifyData.error || 'Verifikasi tanda tangan biometrik gagal.',
      };
    }

    return {
      ok: true,
      verified: true,
      method: 'webauthn',
      email: verifyData.email || email,
      customToken: verifyData.customToken || null,
      requiresPasswordConfirmation: Boolean(verifyData.requiresPasswordConfirmation),
    };
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (err?.name === 'NotAllowedError') {
      if (msg.includes('publickey-credentials-get') || isInCrossOriginIframe()) {
        return {
          ok: false,
          verified: false,
          method: 'webauthn',
          email,
          error:
            'Akses sidik jari/Face ID dibatasi di jendela pratinjau. Buka aplikasi di tab penuh atau gunakan Pengenalan Wajah.',
        };
      }
      return {
        ok: false,
        verified: false,
        method: 'webauthn',
        email,
        error: 'Verifikasi biometrik dibatalkan.',
      };
    }
    return {
      ok: false,
      verified: false,
      method: 'webauthn',
      email,
      error: msg || 'Gagal memverifikasi login biometrik.',
    };
  }
}

export async function enrollFaceDescriptor(descriptor: number[]): Promise<{
  ok: boolean;
  error?: string;
}> {
  const res = await authFetch('/api/auth/biometric/face/enroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ descriptor }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    return { ok: false, error: data.error || 'Gagal menyimpan data pengenalan wajah.' };
  }
  return { ok: true };
}

export async function verifyFaceDescriptor(params: {
  email: string;
  descriptor: number[];
  livenessPassed: boolean;
}): Promise<BiometricVerifyResult> {
  const res = await fetch('/api/auth/biometric/face/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email.trim().toLowerCase(),
      descriptor: params.descriptor,
      livenessPassed: params.livenessPassed,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok || !data.verified) {
    return {
      ok: false,
      verified: false,
      method: 'face',
      email: params.email,
      similarity: data.similarity,
      error: data.error || 'Wajah belum cocok dengan data terdaftar.',
    };
  }
  return {
    ok: true,
    verified: true,
    method: 'face',
    email: data.email || params.email,
    similarity: data.similarity,
    customToken: data.customToken || null,
    requiresPasswordConfirmation: Boolean(data.requiresPasswordConfirmation),
  };
}
