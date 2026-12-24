import { describe, expect, it } from 'vitest';
import {
  buildXenditInvoicePayload,
  calculateCommissionSnapshot,
  canTransitionFulfillmentStatus,
  canTransitionPaymentStatus,
  computeEffectiveOrderStatus,
  DEFAULT_COMMISSION_SETTINGS_SERVER,
  extractXenditPaymentChannel,
  isAuthorizedManualVerifier,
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
    expect(payload.success_redirect_url).toContain('payment=success');
    expect(payload.failure_redirect_url).toContain('order=CC-MKT-20261222-ABCDEF');
    expect(payload.failure_redirect_url).toContain('payment=failed');
  });

  it('captures validated paidAt ISO timestamp and paymentChannel from Xendit callback', () => {
    const res = verifyXenditWebhookMatch(stored, {
      id: 'inv_xendit_001',
      external_id: 'CC-MKT-20261222-ABCDEF',
      status: 'PAID',
      currency: 'IDR',
      paid_amount: 45000,
      paid_at: '2026-12-22T10:15:30.000Z',
      payment_channel: 'BCA',
      payment_method: 'BANK_TRANSFER',
    });
    expect(res).toEqual({
      ok: true,
      mappedStatus: 'lunas',
      paidAt: '2026-12-22T10:15:30.000Z',
      paymentChannel: 'BCA · BANK TRANSFER',
    });
  });

  it('formats Xendit payment channel cleanly and ignores empty fields', () => {
    expect(
      extractXenditPaymentChannel({ payment_channel: 'BCA', payment_method: 'BANK_TRANSFER' })
    ).toBe('BCA · BANK TRANSFER');
    expect(extractXenditPaymentChannel({ payment_channel: 'QRIS', payment_method: 'QRIS' })).toBe(
      'QRIS'
    );
    expect(extractXenditPaymentChannel({ payment_channel: 'QRIS' })).toBe('QRIS');
    expect(extractXenditPaymentChannel({})).toBe('');
  });
});

describe('marketplace fulfillment state machine', () => {
  it('allows linear fulfillment only on paid (lunas) orders', () => {
    expect(canTransitionFulfillmentStatus('lunas', null, 'diproses')).toBe(true);
    expect(canTransitionFulfillmentStatus('lunas', 'menunggu', 'diproses')).toBe(true);
    expect(canTransitionFulfillmentStatus('lunas', 'diproses', 'selesai')).toBe(true);
    expect(canTransitionFulfillmentStatus('lunas', 'menunggu', 'selesai')).toBe(false);
    expect(canTransitionFulfillmentStatus('lunas', 'selesai', 'diproses')).toBe(false);
    expect(canTransitionFulfillmentStatus('menunggu_pembayaran', 'menunggu', 'diproses')).toBe(
      false
    );
    expect(canTransitionFulfillmentStatus('dibatalkan', 'menunggu', 'diproses')).toBe(false);
  });

  it('computes effective order status combining payment and fulfillment', () => {
    expect(computeEffectiveOrderStatus('lunas', null)).toBe('lunas');
    expect(computeEffectiveOrderStatus('lunas', 'menunggu')).toBe('lunas');
    expect(computeEffectiveOrderStatus('lunas', 'diproses')).toBe('diproses');
    expect(computeEffectiveOrderStatus('lunas', 'selesai')).toBe('selesai');
    expect(computeEffectiveOrderStatus('menunggu_pembayaran', 'diproses')).toBe(
      'menunggu_pembayaran'
    );
    expect(computeEffectiveOrderStatus('kedaluwarsa', 'selesai')).toBe('kedaluwarsa');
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

describe('calculateCommissionSnapshot & Biaya Layanan line item', () => {
  it('charges 2% commission on subtotal only for PAC/PK/PR and excludes shipping/gateway fee', () => {
    const snap = calculateCommissionSnapshot({
      subtotalAmountRp: 100_000,
      shippingAmountRp: 15_000,
      uniqueCodeRp: 0,
      method: 'xendit',
      unitTier: 'PAC',
      settings: DEFAULT_COMMISSION_SETTINGS_SERVER,
    });
    expect(snap.commission_percent_snapshot).toBe(2);
    expect(snap.commission_amount_rp).toBe(2_000);
    expect(snap.seller_net_amount_rp).toBe(98_000);
    expect(snap.gateway_fee_rp).toBe(Math.round(115_000 * 0.007));
    expect(snap.gross_amount_rp).toBe(100_000 + 15_000 + snap.gateway_fee_rp);
  });

  it('exempts official PC units when exempt_pc_unit is true', () => {
    const snap = calculateCommissionSnapshot({
      subtotalAmountRp: 250_000,
      shippingAmountRp: 0,
      method: 'xendit',
      unitTier: 'PC',
      settings: { ...DEFAULT_COMMISSION_SETTINGS_SERVER, exempt_pc_unit: true },
    });
    expect(snap.commission_percent_snapshot).toBe(0);
    expect(snap.commission_amount_rp).toBe(0);
    expect(snap.seller_net_amount_rp).toBe(250_000);
  });

  it('applies commission_cap_rp when > 0', () => {
    const snap = calculateCommissionSnapshot({
      subtotalAmountRp: 1_000_000,
      shippingAmountRp: 0,
      method: 'qris',
      unitTier: 'PK',
      settings: { ...DEFAULT_COMMISSION_SETTINGS_SERVER, commission_cap_rp: 10_000 },
    });
    expect(snap.commission_amount_rp).toBe(10_000);
    expect(snap.seller_net_amount_rp).toBe(990_000);
    expect(snap.gateway_fee_rp).toBe(0);
  });

  it('sets gateway_fee_rp to 0 when payer is seller or channel is manual', () => {
    const sellerPaid = calculateCommissionSnapshot({
      subtotalAmountRp: 50_000,
      shippingAmountRp: 0,
      method: 'xendit',
      unitTier: 'PR',
      settings: { ...DEFAULT_COMMISSION_SETTINGS_SERVER, gateway_fee_payer: 'seller' },
    });
    expect(sellerPaid.gateway_fee_rp).toBe(0);
    expect(sellerPaid.commission_amount_rp).toBe(1_000);

    const manual = calculateCommissionSnapshot({
      subtotalAmountRp: 50_000,
      shippingAmountRp: 0,
      method: 'bank_transfer',
      uniqueCodeRp: 123,
      unitTier: 'PR',
      settings: DEFAULT_COMMISSION_SETTINGS_SERVER,
    });
    expect(manual.gateway_fee_rp).toBe(0);
    expect(manual.gross_amount_rp).toBe(50_123);
  });

  it('includes Biaya Layanan line item in Xendit invoice payload matching gross total', () => {
    const payload = buildXenditInvoicePayload({
      orderId: 'CC-MKT-20261222-FEE001',
      itemTitle: 'Paket Merchandise',
      unitPrice: 50_000,
      quantity: 2,
      shippingFee: 10_000,
      gatewayFeeRp: 770,
      totalAmount: 110_770,
      buyerName: 'Siti',
    });
    expect(payload.items).toHaveLength(3);
    expect(payload.items[2]).toEqual({ name: 'Biaya Layanan', quantity: 1, price: 770 });
    const itemSum = payload.items.reduce(
      (sum: number, item: { quantity: number; price: number }) => sum + item.quantity * item.price,
      0
    );
    expect(itemSum).toBe(payload.amount);
  });
});

describe('isAuthorizedManualVerifier (QRIS / bank transfer / e-wallet / COD)', () => {
  it('allows matching order seller, admin, and developer while blocking unrelated users', () => {
    expect(
      isAuthorizedManualVerifier({
        callerUid: 'seller-uid-1',
        callerIsAdmin: false,
        orderSellerUid: 'seller-uid-1',
      })
    ).toBe(true);
    expect(
      isAuthorizedManualVerifier({
        callerUid: 'admin-uid-1',
        callerIsAdmin: true,
        orderSellerUid: 'seller-uid-1',
      })
    ).toBe(true);
    expect(
      isAuthorizedManualVerifier({
        callerUid: 'other-user-2',
        callerIsAdmin: false,
        orderSellerUid: 'seller-uid-1',
      })
    ).toBe(false);
    expect(
      isAuthorizedManualVerifier({
        callerUid: '',
        callerIsAdmin: false,
        orderSellerUid: '',
      })
    ).toBe(false);
  });

  it('computes commission and zero gateway fees consistently across manual methods (ewallet, bank_transfer, qris, cod, cash_on_pickup)', () => {
    for (const method of ['ewallet', 'bank_transfer', 'qris', 'cod', 'cash_on_pickup'] as const) {
      const snap = calculateCommissionSnapshot({
        subtotalAmountRp: 75_000,
        shippingAmountRp: 5_000,
        uniqueCodeRp: method === 'bank_transfer' || method === 'ewallet' ? 234 : 0,
        method,
        unitTier: 'PAC',
        settings: DEFAULT_COMMISSION_SETTINGS_SERVER,
      });
      expect(snap.gateway_fee_rp).toBe(0);
      expect(snap.commission_amount_rp).toBe(1_500);
      expect(snap.seller_net_amount_rp).toBe(73_500);
    }
  });
});

