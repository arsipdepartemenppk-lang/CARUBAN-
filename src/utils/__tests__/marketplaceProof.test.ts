import { describe, expect, it } from 'vitest';
import {
  checkProofAmountMatch,
  getProofTypeLabel,
  getSafeProofUrl,
  isSafeProofUrl,
  validateProofImageFile,
} from '../marketplaceProof';

describe('marketplaceProof helpers', () => {
  describe('validateProofImageFile', () => {
    it('accepts valid image MIME types and extensions within size limit', () => {
      expect(validateProofImageFile({ type: 'image/jpeg', size: 120_000, name: 'struk.jpg' })).toEqual({
        ok: true,
      });
      expect(validateProofImageFile({ type: 'image/png', size: 500_000, name: 'qris.png' })).toEqual({
        ok: true,
      });
      expect(validateProofImageFile({ type: 'image/webp', size: 50_000, name: 'dana.webp' })).toEqual({
        ok: true,
      });
      expect(validateProofImageFile({ type: '', size: 200_000, name: 'IMG_1234.HEIC' })).toEqual({
        ok: true,
      });
    });

    it('rejects non-image files', () => {
      const pdf = validateProofImageFile({ type: 'application/pdf', size: 50_000, name: 'doc.pdf' });
      expect(pdf.ok).toBe(false);
      const txt = validateProofImageFile({ type: 'text/plain', size: 5_000, name: 'note.txt' });
      expect(txt.ok).toBe(false);
    });

    it('rejects tiny/empty files and files over 8 MB', () => {
      expect(validateProofImageFile({ type: 'image/jpeg', size: 512, name: 'tiny.jpg' }).ok).toBe(
        false
      );
      expect(
        validateProofImageFile({ type: 'image/jpeg', size: 9 * 1024 * 1024, name: 'huge.jpg' }).ok
      ).toBe(false);
    });
  });

  describe('isSafeProofUrl & getSafeProofUrl', () => {
    it('allows https URLs and same-origin media/upload paths', () => {
      expect(isSafeProofUrl('https://res.cloudinary.com/demo/image/upload/v1/bukti.jpg')).toBe(true);
      expect(isSafeProofUrl('/api/media/abc123')).toBe(true);
      expect(isSafeProofUrl('/uploads/proof-1.png')).toBe(true);
      expect(getSafeProofUrl('  /api/media/xyz  ')).toBe('/api/media/xyz');
    });

    it('blocks unsafe schemes, plain http, traversal, and markup chars', () => {
      expect(isSafeProofUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeProofUrl('data:image/svg+xml;base64,abc')).toBe(false);
      expect(isSafeProofUrl('http://example.com/proof.jpg')).toBe(false);
      expect(isSafeProofUrl('/api/media/../secret')).toBe(false);
      expect(isSafeProofUrl('/api/media/a"><script>')).toBe(false);
      expect(getSafeProofUrl('javascript:alert(1)')).toBe('');
      expect(getSafeProofUrl(null)).toBe('');
    });
  });

  describe('checkProofAmountMatch', () => {
    it('matches exact Rupiah amount', () => {
      expect(checkProofAmountMatch(15123, 15123)).toEqual({
        matched: true,
        mismatch: false,
        diffRp: 0,
      });
    });

    it('flags mismatch when extracted nominal differs', () => {
      expect(checkProofAmountMatch(15000, 15123)).toEqual({
        matched: false,
        mismatch: true,
        diffRp: -123,
      });
    });

    it('returns neutral result when nominal is missing or invalid', () => {
      expect(checkProofAmountMatch(null, 15000)).toEqual({
        matched: false,
        mismatch: false,
        diffRp: 0,
      });
      expect(checkProofAmountMatch(0, 15000)).toEqual({
        matched: false,
        mismatch: false,
        diffRp: 0,
      });
    });
  });

  describe('getProofTypeLabel', () => {
    it('returns clear Indonesian labels for all detected proof types', () => {
      expect(getProofTypeLabel('bank_transfer')).toBe('Transfer Bank / M-Banking');
      expect(getProofTypeLabel('qris')).toBe('Pembayaran QRIS');
      expect(getProofTypeLabel('ewallet')).toBe('Transfer E-Wallet');
      expect(getProofTypeLabel('cash_receipt')).toBe('Struk Pembayaran Tunai / EDC');
      expect(getProofTypeLabel('not_payment_proof')).toBe('Bukan Bukti Pembayaran');
    });
  });
});
