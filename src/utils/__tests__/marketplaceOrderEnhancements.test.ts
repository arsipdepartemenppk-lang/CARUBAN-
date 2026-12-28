import { describe, expect, it } from 'vitest';
import { computeEmvCrc16, parseQrisPayload } from '../qrisParser';
import {
  detectMarketplaceOrderEvents,
  toOrderSnapshotMap,
} from '../marketplaceAudioNotifications';
import { canTransitionOrderStatus } from '../marketplaceOrderSync';
import { getShippingLocationMeta, type MarketplaceOrder } from '../../types/marketplacePayment';

function makeOrder(overrides: Partial<MarketplaceOrder> = {}): MarketplaceOrder {
  return {
    id: 'CC-MKT-20261228-TEST01',
    orderId: 'CC-MKT-20261228-TEST01',
    itemId: 'item-1',
    itemTitle: 'Rice Bowl Teriyaki',
    sellerUid: 'seller-uid-1',
    sellerName: 'Syifaudin',
    sellerPimpinan: 'PC IPNU IPPNU',
    sellerWhatsapp: '628123456789',
    buyerUid: 'buyer-uid-1',
    buyerName: 'Budi Santoso',
    buyerPhone: '081987654321',
    shippingMethod: 'Ambil di Sekretariat',
    shippingAddress: 'Sekretariat PC IPNU IPPNU Cirebon',
    unitPrice: 15_000,
    quantity: 2,
    subtotal: 30_000,
    shippingFee: 0,
    uniqueCode: 123,
    totalAmount: 30_123,
    paymentMethod: 'qris',
    paymentProvider: 'manual',
    status: 'menunggu_pembayaran',
    expiresAt: '2026-12-29T00:00:00.000Z',
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
}

function buildEmvQris(merchantName: string, city: string, amount?: number): string {
  const tlv = (tag: string, value: string) =>
    `${tag}${String(value.length).padStart(2, '0')}${value}`;
  const merchantInfo = tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', '93600001');
  const body =
    tlv('00', '01') +
    tlv('01', amount ? '12' : '11') +
    tlv('26', merchantInfo) +
    tlv('53', '360') +
    (amount ? tlv('54', String(amount)) : '') +
    tlv('58', 'ID') +
    tlv('59', merchantName) +
    tlv('60', city) +
    '6304';
  return body + computeEmvCrc16(body);
}

describe('QRIS parser & CRC-16 validator', () => {
  it('parses a valid dynamic EMVCo QRIS payload with verified CRC', () => {
    const raw = buildEmvQris('RICE BOWL SYIFAUDIN', 'CIREBON', 30123);
    const parsed = parseQrisPayload(raw);
    expect(parsed.isValid).toBe(true);
    expect(parsed.kind).toBe('emv_qris');
    expect(parsed.crcValid).toBe(true);
    expect(parsed.merchantName).toBe('RICE BOWL SYIFAUDIN');
    expect(parsed.merchantCity).toBe('CIREBON');
    expect(parsed.amountRp).toBe(30123);
    expect(parsed.pointOfInitiation).toBe('dynamic');
    expect(parsed.acquirerDomain).toBe('ID.CO.QRIS.WWW');
  });

  it('rejects a tampered EMVCo QRIS checksum', () => {
    const valid = buildEmvQris('TOKO KADER', 'CIREBON', 15000);
    const tampered = valid.slice(0, -1) + (valid.endsWith('0') ? '1' : '0');
    const parsed = parseQrisPayload(tampered);
    expect(parsed.isValid).toBe(false);
    expect(parsed.crcValid).toBe(false);
  });

  it('accepts HTTPS marketplace links and HTTPS payment URLs while rejecting plain text', () => {
    const mkt = parseQrisPayload('https://example.com/marketplace?toko=syifaudin');
    expect(mkt.isValid).toBe(true);
    expect(mkt.kind).toBe('marketplace_link');
    expect(mkt.storeSlug).toBe('syifaudin');

    const payUrl = parseQrisPayload('https://checkout.xendit.co/web/inv_123');
    expect(payUrl.isValid).toBe(true);
    expect(payUrl.kind).toBe('payment_url');

    const unknown = parseQrisPayload('halo dunia bukan qris');
    expect(unknown.isValid).toBe(false);
    expect(unknown.kind).toBe('unknown');
  });
});

describe('Marketplace audio & bubble event detector', () => {
  it('detects new incoming order, buyer proof upload, payment success, and proof rejection', () => {
    const initial = makeOrder({ status: 'menunggu_pembayaran' });
    const eventsNew = detectMarketplaceOrderEvents({}, [], [initial]);
    expect(eventsNew).toHaveLength(1);
    expect(eventsNew[0].soundKind).toBe('incoming_order');
    expect(eventsNew[0].targetTab).toBe('pesanan_masuk');

    const snap1 = toOrderSnapshotMap([initial]);
    const withProof = makeOrder({
      status: 'menunggu_verifikasi',
      proofUrl: 'https://example.com/bukti.jpg',
      proofSubmittedAt: '2026-12-28T00:05:00.000Z',
      updatedAt: '2026-12-28T00:05:00.000Z',
    });
    const eventsProof = detectMarketplaceOrderEvents(snap1, [], [withProof]);
    expect(eventsProof).toHaveLength(1);
    expect(eventsProof[0].soundKind).toBe('proof_uploaded');
    expect(eventsProof[0].tone).toBe('sky');

    const snap2 = toOrderSnapshotMap([withProof]);
    const paid = makeOrder({
      status: 'lunas',
      proofUrl: 'https://example.com/bukti.jpg',
      proofSubmittedAt: '2026-12-28T00:05:00.000Z',
      paidAt: '2026-12-28T00:10:00.000Z',
      updatedAt: '2026-12-28T00:10:00.000Z',
    });
    const eventsPaid = detectMarketplaceOrderEvents(snap2, [paid], []);
    expect(eventsPaid).toHaveLength(1);
    expect(eventsPaid[0].soundKind).toBe('payment_success');
    expect(eventsPaid[0].tone).toBe('emerald');

    const rejected = makeOrder({
      status: 'menunggu_pembayaran',
      proofRejectedAt: '2026-12-28T00:08:00.000Z',
      proofRejectedReason: 'Nominal kurang Rp 123',
      updatedAt: '2026-12-28T00:08:00.000Z',
    });
    const eventsRejected = detectMarketplaceOrderEvents(snap2, [rejected], []);
    expect(eventsRejected).toHaveLength(1);
    expect(eventsRejected[0].soundKind).toBe('payment_failed');
    expect(eventsRejected[0].tone).toBe('rose');
  });

  it('allows sellers to reject submitted proof back to menunggu_pembayaran while blocking buyers', () => {
    const waitingVerify = makeOrder({ status: 'menunggu_verifikasi' });
    expect(canTransitionOrderStatus(waitingVerify, 'menunggu_pembayaran', 'seller')).toBe(true);
    expect(canTransitionOrderStatus(waitingVerify, 'menunggu_pembayaran', 'admin')).toBe(true);
    expect(canTransitionOrderStatus(waitingVerify, 'menunggu_pembayaran', 'buyer')).toBe(false);
  });

  it('returns required location metadata for every shipping method', () => {
    expect(getShippingLocationMeta('Ambil di Sekretariat').shortTag).toBeTruthy();
    expect(getShippingLocationMeta('Ambil di Toko / Rumah Penjual').shortTag).toBeTruthy();
    expect(getShippingLocationMeta('Kurir Lokal (Pesan-Antar)').shortTag).toBeTruthy();
    expect(getShippingLocationMeta('Ekspedisi').shortTag).toBeTruthy();
  });
});
