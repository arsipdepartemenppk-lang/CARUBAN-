import crypto from 'crypto';
import CryptoJS from 'crypto-js';

// Must stay aligned with securityEncryption.ts so Firestore PII encrypted by webhook
// can be decrypted seamlessly by client-side decryptData / decryptMemberData.
const PII_CIPHER_SECRET = 'CarubanCore_Secure_AES256_AuditTrail_2026_PC_IPNU_IPPNU';

export const ALLOWED_NOTIFICATION_TOPICS = new Set([
  'all_users',
  'management',
  'notifications',
  'announcements',
]);

export const NOTIFICATION_PRIVILEGED_ROLES = new Set([
  'admin',
  'developer',
  'PC',
  'PAC',
  'PK',
  'PR',
  'Pengurus',
]);

export type WebhookSecretCheckResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: string };

export function verifyWebhookSecretHeader(
  providedHeader: string | string[] | undefined,
  configuredSecret: string | undefined
): WebhookSecretCheckResult {
  const expected = String(configuredSecret || '').trim();
  if (!expected) {
    return {
      ok: false,
      status: 503,
      error: 'Webhook secret not configured on server',
    };
  }

  const provided = Array.isArray(providedHeader)
    ? String(providedHeader[0] || '')
    : String(providedHeader || '');

  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized webhook signature',
    };
  }

  return { ok: true };
}

export function encryptPiiString(value: string): string {
  const str = String(value ?? '');
  return CryptoJS.AES.encrypt(JSON.stringify(str), PII_CIPHER_SECRET).toString();
}

export function encryptMemberWebhookPayload(input: {
  namaLengkap: string;
  email: string;
  noHp: string;
}): {
  namaLengkap: string;
  email: string;
  noHp: string;
  emailHash: string;
  _isEncrypted: true;
} {
  const emailNormalized = input.email.trim().toLowerCase();
  return {
    namaLengkap: encryptPiiString(input.namaLengkap),
    email: encryptPiiString(input.email),
    noHp: encryptPiiString(input.noHp),
    emailHash: crypto.createHash('sha256').update(emailNormalized).digest('hex'),
    _isEncrypted: true,
  };
}

export function isValidTopicIdentifier(topic: string): boolean {
  return /^[a-zA-Z0-9_-]{2,64}$/.test(topic);
}

export function isAllowedSubscriptionTopic(topic: string, uid?: string): boolean {
  if (!isValidTopicIdentifier(topic)) return false;
  if (ALLOWED_NOTIFICATION_TOPICS.has(topic)) return true;
  if (uid && topic === `user_${uid}`) return true;
  return false;
}
