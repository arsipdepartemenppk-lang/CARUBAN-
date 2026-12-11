import { describe, it, expect } from 'vitest';
import {
  verifyWebhookSecretHeader,
  encryptMemberWebhookPayload,
  isAllowedSubscriptionTopic,
  isValidTopicIdentifier,
} from '../webhookSecurity';
import { decryptData } from '../securityEncryption';

describe('audit regression fixes: webhook security & notification topic checks', () => {
  describe('verifyWebhookSecretHeader (fail-closed)', () => {
    it('rejects requests with HTTP 503 when WEBHOOK_SECRET is not configured', () => {
      expect(verifyWebhookSecretHeader('anything', undefined)).toEqual({
        ok: false,
        status: 503,
        error: 'Webhook secret not configured on server',
      });
      expect(verifyWebhookSecretHeader('anything', '   ')).toEqual({
        ok: false,
        status: 503,
        error: 'Webhook secret not configured on server',
      });
    });

    it('rejects invalid or missing headers with HTTP 401 and accepts exact secret match', () => {
      expect(verifyWebhookSecretHeader(undefined, 'super-secret-123')).toEqual({
        ok: false,
        status: 401,
        error: 'Unauthorized webhook signature',
      });
      expect(verifyWebhookSecretHeader('wrong-secret', 'super-secret-123')).toEqual({
        ok: false,
        status: 401,
        error: 'Unauthorized webhook signature',
      });
      expect(verifyWebhookSecretHeader('super-secret-123', 'super-secret-123')).toEqual({
        ok: true,
      });
    });
  });

  describe('encryptMemberWebhookPayload', () => {
    it('encrypts PII fields compatibly with client decryptData and sets _isEncrypted', () => {
      const payload = encryptMemberWebhookPayload({
        namaLengkap: 'Ahmad Fauzi',
        email: 'Fauzi@Example.com',
        noHp: '081234567890',
      });

      expect(payload._isEncrypted).toBe(true);
      expect(payload.namaLengkap).not.toContain('Ahmad Fauzi');
      expect(payload.email).not.toContain('Example.com');
      expect(payload.noHp).not.toContain('081234567890');
      expect(payload.emailHash).toMatch(/^[a-f0-9]{64}$/);

      expect(decryptData(payload.namaLengkap)).toBe('Ahmad Fauzi');
      expect(decryptData(payload.email)).toBe('Fauzi@Example.com');
      expect(decryptData(payload.noHp)).toBe('081234567890');
    });
  });

  describe('FCM topic validation', () => {
    it('validates topic syntax strictly', () => {
      expect(isValidTopicIdentifier('management')).toBe(true);
      expect(isValidTopicIdentifier('user_abc-123')).toBe(true);
      expect(isValidTopicIdentifier('')).toBe(false);
      expect(isValidTopicIdentifier('a')).toBe(false);
      expect(isValidTopicIdentifier('topic with space')).toBe(false);
      expect(isValidTopicIdentifier('admin/all')).toBe(false);
    });

    it('restricts subscribe topics to safe allowlist or caller user topic', () => {
      expect(isAllowedSubscriptionTopic('management', 'uid123')).toBe(true);
      expect(isAllowedSubscriptionTopic('all_users', 'uid123')).toBe(true);
      expect(isAllowedSubscriptionTopic('user_uid123', 'uid123')).toBe(true);
      expect(isAllowedSubscriptionTopic('user_other999', 'uid123')).toBe(false);
      expect(isAllowedSubscriptionTopic('internal_admin_secret', 'uid123')).toBe(false);
    });
  });
});
