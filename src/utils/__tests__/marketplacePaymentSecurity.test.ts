import { describe, expect, it } from 'vitest';
import {
  buildXenditInvoicePayload,
  canTransitionPaymentStatus,
  isStrictHttpsUrl as serverIsStrictHttpsUrl,
  mapXenditStatus,
  verifyMidtransWebhookMatch,
  verifyXenditWebhookMatch,
} from '../../server/marketplacePaymentRoutes';
import { isOrderExpired, isStrictHttpsUrl } from '../../types/marketplacePayment';

describe('marketplace payment state machine', () => {
  it('allows valid forward transitions from menunggu_pembayaran and menunggu_verifikasi', () => {
    expect(canTransitionPaymentStatus('menunggu_pembayaran', 'menunggu_verifikasi')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_pembayaran', 'lunas')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_pembayaran', 'kedaluwarsa')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_pembayaran', 'dibatalkan')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_verifikasi', 'lunas')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_verifikasi', 'dibatalkan')).toBe(true);
    expect(canTransitionPaymentStatus('menunggu_verifikasi', 'kedaluwarsa')).toBe(true);
  });

  it('blocks regressing terminal statuses (lunas, kedaluwarsa, dibatalkan)', () => {
    expect(canTransitionPaymentStatus('lunas', 'menunggu_pembayaran')).toBe(false);
    expect(canTransitionPaymentStatus('lunas', 'kedaluwarsa')).toBe(false);
    expect(canTransitionPaymentStatus('lunas', 'dibatalkan')).toBe(false);
    expect(canTransitionPaymentStatus('lunas', 'lunas')).toBe(false);
    expect(canTransitionPaymentStatus('kedaluwarsa', 'lunas')).toBe(false);
    expect(canTransitionPaymentStatus('dibatalkan', 'lunas')).toBe(false);
  });
});

describe('Xendit webhook & status verification', () => {
  const stored = {
    order_id: 'CC-MKT-20261222-ABCDEF',
    provider: 'xendit',
    external_id: 'inv_xendit_001',
    total_amount: 45000,
  };

  it('accepts valid PAID callback matching id, external_id, IDR, and amount', () => {
    const res = verifyXenditWebhookMatch(stored, {
      id: 'inv_xendit_001',
      external_id: 'CC-MKT-20261222-ABCDEF',
      status: 'PAID',
      currency: 'IDR',
      paid_amount: 45000,
      amount: 45000,
    });
    expect(res).toEqual({ ok: true, mappedStatus: 'lunas' });
  });

  it('rejects underpaid callback', () => {
    const res = verifyXenditWebhookMatch(stored, {
      id: 'inv_xendit_001',
      external_id: 'CC-MKT-20261222-ABCDEF',
      status: 'SETTLED',
      currency: 'IDR',
      paid_amount: 1000,
    });
    expect(res.ok).toBe(false);
  });

  it('rejects non-IDR currency', () => {
    const res = verifyXenditWebhookMatch(stored, {
      id: 'inv_xendit_001',
      external_id: 'CC-MKT-20261222-ABCDEF',
      status: 'PAID',
      currency: 'USD',
      paid_amount: 45000,
    });
    expect(res.ok).toBe(false);
  });

  it('rejects mismatched invoice id or cross-provider replay', () => {
    expect(
      verifyXenditWebhookMatch(stored, {
        id: 'inv_OTHER',
        external_id: 'CC-MKT-20261222-ABCDEF',
        status: 'PAID',
        currency: 'IDR',
        paid_amount: 45000,
      }).ok
    ).toBe(false);

    expect(
      verifyXenditWebhookMatch(
        { ...stored, provider: 'midtrans' },
        {
          id: 'inv_xendit_001',
          external_id: 'CC-MKT-20261222-ABCDEF',
          status: 'PAID',
          currency: 'IDR',
          paid_amount: 45000,
        }
      ).ok
    ).toBe(false);
  });

  it('maps Xendit invoice statuses cleanly', () => {
    expect(mapXenditStatus('PAID')).toBe('lunas');
    expect(mapXenditStatus('SETTLED')).toBe('lunas');
    expect(mapXenditStatus('EXPIRED')).toBe('kedaluwarsa');
    expect(mapXenditStatus('PENDING')).toBe('menunggu_pembayaran');
  });

  it('includes shippingFee line item in Xendit invoice payload when > 0', () => {
    const payload = buildXenditInvoicePayload({
      orderId: 'CC-MKT-20261222-ABCDEF',
      itemTitle: 'Rice Bowl Teriyaki',
      unitPrice: 15000,
      quantity: 2,
      shippingFee: 10000,
      totalAmount: 40000,
      buyerName: 'Budi',
      buyerEmail: 'budi@example.com',
      buyerPhone: '628123456789',
      appUrl: 'https://example.com/',
    });
    expect(payload.amount).toBe(40000);
    expect(payload.currency).toBe('IDR');
    expect(payload.items).toHaveLength(2);
    expect(payload.items[1]).toEqual({ name: 'Ongkos Kirim', quantity: 1, price: 10000 });
    expect(payload.success_redirect_url).toContain('order=CC-MKT-20261222-ABCDEF');
  });
});

describe('Midtrans webhook verification', () => {
  it('checks order_id, provider, and exact gross_amount', () => {
    const stored = { order_id: 'CC-MKT-20261222-MT1234', provider: 'midtrans', total_amount: 25000 };
    expect(
      verifyMidtransWebhookMatch(stored, {
        order_id: 'CC-MKT-20261222-MT1234',
        gross_amount: '25000.00',
        transaction_status: 'settlement',
      })
    ).toEqual({ ok: true, mappedStatus: 'lunas' });

    expect(
      verifyMidtransWebhookMatch(stored, {
        order_id: 'CC-MKT-20261222-MT1234',
        gross_amount: '20000.00',
        transaction_status: 'settlement',
      }).ok
    ).toBe(false);
  });
});

describe('HTTPS URL & expiry helpers', () => {
  it('requires https:// for gateway payment URLs', () => {
    expect(isStrictHttpsUrl('https://checkout.xendit.co/web/inv_123')).toBe(true);
    expect(isStrictHttpsUrl('http://checkout.xendit.co/web/inv_123')).toBe(false);
    expect(isStrictHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(serverIsStrictHttpsUrl('https://checkout.xendit.co/web/inv_123')).toBe(
      'https://checkout.xendit.co/web/inv_123'
    );
    expect(serverIsStrictHttpsUrl('http://evil.example')).toBe('');
  });

  it('detects expired unpaid orders accurately', () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(isOrderExpired({ status: 'menunggu_pembayaran', expiresAt: past })).toBe(true);
    expect(isOrderExpired({ status: 'menunggu_pembayaran', expiresAt: future })).toBe(false);
    expect(isOrderExpired({ status: 'lunas', expiresAt: past })).toBe(false);
    expect(isOrderExpired({ status: 'kedaluwarsa', expiresAt: future })).toBe(true);
  });
});
