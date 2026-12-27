import { describe, expect, it } from 'vitest';
import {
  canSellerVerifyManualPayment,
  DEFAULT_PO_PAYMENT_TERMS,
  evaluatePaymentMethodEligibility,
  hasValidPaymentProof,
  isPayLaterPaymentMethod,
  isPreOrderContext,
  resolvePoPaymentTermsText,
} from '../marketplacePaymentPolicy';
import {
  validateCreateOrderMethodPolicy,
  validateManualVerificationRequest,
} from '../../server/marketplacePaymentRoutes';

describe('marketplacePaymentPolicy', () => {
  it('identifies COD and cash_on_pickup as pay-later methods', () => {
    expect(isPayLaterPaymentMethod('cod')).toBe(true);
    expect(isPayLaterPaymentMethod('cash_on_pickup')).toBe(true);
    expect(isPayLaterPaymentMethod('qris')).toBe(false);
    expect(isPayLaterPaymentMethod('bank_transfer')).toBe(false);
    expect(isPayLaterPaymentMethod('ewallet')).toBe(false);
  });

  it('validates uploaded proofUrl strictly before allowing seller manual verification', () => {
    expect(hasValidPaymentProof({ proofUrl: '' })).toBe(false);
    expect(hasValidPaymentProof({ proofUrl: 'http://insecure.example/proof.jpg' })).toBe(false);
    expect(hasValidPaymentProof({ proofUrl: 'javascript:alert(1)' })).toBe(false);
    expect(hasValidPaymentProof({ proofUrl: '/uploads/bukti-123.jpg' })).toBe(true);
    expect(hasValidPaymentProof({ proofUrl: 'https://storage.example.com/bukti.png' })).toBe(true);

    expect(
      canSellerVerifyManualPayment({
        status: 'menunggu_pembayaran',
        paymentProvider: 'manual',
        paymentMethod: 'bank_transfer',
        proofUrl: '',
      }).allowed
    ).toBe(false);

    expect(
      canSellerVerifyManualPayment({
        status: 'menunggu_verifikasi',
        paymentProvider: 'manual',
        paymentMethod: 'bank_transfer',
        proofUrl: '',
      }).allowed
    ).toBe(false);

    expect(
      canSellerVerifyManualPayment({
        status: 'menunggu_verifikasi',
        paymentProvider: 'manual',
        paymentMethod: 'qris',
        proofUrl: 'https://cdn.example.com/struk-qris.jpg',
      })
    ).toEqual({ allowed: true });

    expect(
      canSellerVerifyManualPayment({
        status: 'diproses',
        paymentProvider: 'manual',
        paymentMethod: 'cod',
      }).allowed
    ).toBe(false);
  });

  it('detects Pre-Order context from store, cart items, or existing order', () => {
    expect(isPreOrderContext({ orderSystem: 'PO', cart: [] })).toBe(true);
    expect(
      isPreOrderContext({
        orderSystem: 'Ready',
        cart: [{ item: { status: 'Pre-Order', orderSystem: 'Ready' } as any }],
      })
    ).toBe(true);
    expect(
      isPreOrderContext({
        orderSystem: 'Ready',
        cart: [{ item: { status: 'Tersedia', orderSystem: 'Ready' } as any }],
      })
    ).toBe(false);
  });

  it('locks COD and cash_on_pickup on Pre-Order orders with custom store PO terms', () => {
    const customTerms = 'Wajib DP/Lunas 100% via QRIS sebelum masuk dapur.';
    const codRes = evaluatePaymentMethodEligibility({
      method: 'cod',
      isPreOrder: true,
      storeSupportsCod: true,
      storeCodMaxAmount: 200_000,
      subtotalRp: 50_000,
      poPaymentTerms: customTerms,
    });
    expect(codRes.allowed).toBe(false);
    expect(codRes.reason).toContain(customTerms);

    const pickupRes = evaluatePaymentMethodEligibility({
      method: 'cash_on_pickup',
      isPreOrder: true,
      shippingMethod: 'Ambil di Sekretariat',
    });
    expect(pickupRes.allowed).toBe(false);
    expect(pickupRes.reason).toContain(DEFAULT_PO_PAYMENT_TERMS);

    const qrisRes = evaluatePaymentMethodEligibility({
      method: 'qris',
      isPreOrder: true,
      poPaymentTerms: customTerms,
    });
    expect(qrisRes.allowed).toBe(true);
    expect(resolvePoPaymentTermsText('')).toBe(DEFAULT_PO_PAYMENT_TERMS);
  });

  it('enforces store COD max amount limit for Ready Stock orders', () => {
    expect(
      evaluatePaymentMethodEligibility({
        method: 'cod',
        isPreOrder: false,
        storeSupportsCod: true,
        storeCodMaxAmount: 100_000,
        subtotalRp: 120_000,
      }).allowed
    ).toBe(false);

    expect(
      evaluatePaymentMethodEligibility({
        method: 'cod',
        isPreOrder: false,
        storeSupportsCod: true,
        storeCodMaxAmount: 100_000,
        subtotalRp: 80_000,
      }).allowed
    ).toBe(true);
  });

  it('enforces server payment route policies for PO lock, proof photo, and COD completion settlement', () => {
    expect(validateCreateOrderMethodPolicy({ method: 'cod', isPreOrder: true }).ok).toBe(false);
    expect(validateCreateOrderMethodPolicy({ method: 'cash_on_pickup', isPreOrder: true }).ok).toBe(false);
    expect(validateCreateOrderMethodPolicy({ method: 'qris', isPreOrder: true }).ok).toBe(true);

    expect(
      validateManualVerificationRequest({
        method: 'bank_transfer',
        provider: 'manual',
        proofUrl: '',
      }).ok
    ).toBe(false);

    expect(
      validateManualVerificationRequest({
        method: 'bank_transfer',
        provider: 'manual',
        proofUrl: '/api/media/proof-123.jpg',
      }).ok
    ).toBe(true);

    expect(
      validateManualVerificationRequest({
        method: 'cod',
        provider: 'manual',
        settleOnComplete: false,
      }).ok
    ).toBe(false);

    expect(
      validateManualVerificationRequest({
        method: 'cod',
        provider: 'manual',
        settleOnComplete: true,
      }).ok
    ).toBe(true);
  });
});
