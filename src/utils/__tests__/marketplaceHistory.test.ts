import { describe, expect, it } from 'vitest';
import {
  buildTransactionHistoryCsv,
  buildTransactionHistoryRows,
  escapeCsvCell,
  filterTransactionHistory,
  summarizeTransactionHistory,
} from '../marketplaceHistory';
import type { MarketplaceOrder } from '../../types/marketplacePayment';

const makeOrder = (overrides: Partial<MarketplaceOrder>): MarketplaceOrder => ({
  id: overrides.orderId || 'ORD-1',
  orderId: 'ORD-1',
  itemId: 'item-1',
  itemTitle: 'Rice Bowl Ayam Teriyaki',
  sellerUid: 'seller-1',
  sellerName: 'Penjual A',
  sellerPimpinan: 'PR Pegagan',
  sellerWhatsapp: '628123456789',
  storeName: 'Rice Bowl Syifaudin',
  buyerUid: 'buyer-1',
  buyerName: 'Pembeli Satu',
  buyerPhone: '628987654321',
  shippingMethod: 'Ambil di Toko / Rumah Penjual',
  unitPrice: 15000,
  quantity: 2,
  subtotal: 30000,
  shippingFee: 0,
  uniqueCode: 123,
  totalAmount: 30123,
  paymentMethod: 'qris',
  paymentProvider: 'manual',
  status: 'selesai',
  expiresAt: '2026-12-30T00:00:00.000Z',
  createdAt: '2026-12-27T01:00:00.000Z',
  updatedAt: '2026-12-27T01:00:00.000Z',
  ...overrides,
});

describe('marketplaceHistory helpers', () => {
  const nowMs = new Date('2026-12-27T10:00:00.000Z').getTime();

  it('deduplicates self-orders, marks overdue pending as kedaluwarsa, and sorts newest first', () => {
    const o1 = makeOrder({
      orderId: 'ORD-OLD',
      status: 'menunggu_pembayaran',
      expiresAt: '2026-12-26T00:00:00.000Z',
      createdAt: '2026-12-20T01:00:00.000Z',
    });
    const o2 = makeOrder({
      orderId: 'ORD-NEW',
      buyerUid: 'buyer-2',
      sellerUid: 'buyer-1',
      seller_net_amount_rp: 29500,
      createdAt: '2026-12-27T02:00:00.000Z',
    });

    const rows = buildTransactionHistoryRows([o1], [o1, o2], 'buyer-1', nowMs);
    expect(rows).toHaveLength(2);
    expect(rows[0].order.orderId).toBe('ORD-NEW');
    expect(rows[0].direction).toBe('seller');
    expect(rows[1].order.orderId).toBe('ORD-OLD');
    expect(rows[1].direction).toBe('buyer');
    expect(rows[1].displayStatus).toBe('kedaluwarsa');
  });

  it('filters by role, status group, payment method, period, store, and search query', () => {
    const rows = buildTransactionHistoryRows(
      [
        makeOrder({
          orderId: 'ORD-BUY-1',
          storeName: 'Toko Alpha',
          paymentMethod: 'qris',
          status: 'selesai',
          paymentRef: 'REF-ALPHA-99',
          createdAt: '2026-12-27T05:00:00.000Z',
        }),
        makeOrder({
          orderId: 'ORD-BUY-2',
          storeName: 'Toko Beta',
          paymentMethod: 'bank_transfer',
          status: 'dibatalkan',
          createdAt: '2026-11-01T05:00:00.000Z',
        }),
      ],
      [
        makeOrder({
          orderId: 'ORD-SELL-1',
          buyerUid: 'other-buyer',
          storeName: 'Toko Saya',
          paymentMethod: 'ewallet',
          status: 'diproses',
          createdAt: '2026-12-25T05:00:00.000Z',
        }),
      ],
      'buyer-1',
      nowMs
    );

    expect(
      filterTransactionHistory(
        rows,
        { search: 'alpha-99', role: 'buyer', status: 'done', paymentMethod: 'qris', period: 'today', storeLabel: 'Toko Alpha' },
        nowMs
      )
    ).toHaveLength(1);

    expect(
      filterTransactionHistory(
        rows,
        { search: '', role: 'seller', status: 'active', paymentMethod: 'all', period: '7d', storeLabel: 'all' },
        nowMs
      ).map((r) => r.order.orderId)
    ).toEqual(['ORD-SELL-1']);

    expect(
      filterTransactionHistory(
        rows,
        { search: '', role: 'all', status: 'cancelled', paymentMethod: 'all', period: 'all', storeLabel: 'all' },
        nowMs
      ).map((r) => r.order.orderId)
    ).toEqual(['ORD-BUY-2']);
  });

  it('summarizes counts and buyer/seller Rupiah totals accurately', () => {
    const rows = buildTransactionHistoryRows(
      [
        makeOrder({ orderId: 'B1', totalAmount: 20000, status: 'selesai' }),
        makeOrder({ orderId: 'B2', totalAmount: 15000, status: 'menunggu_pembayaran', expiresAt: '2026-12-30T00:00:00.000Z' }),
        makeOrder({ orderId: 'B3', totalAmount: 10000, status: 'dibatalkan' }),
      ],
      [
        makeOrder({ orderId: 'S1', buyerUid: 'u2', totalAmount: 50000, seller_net_amount_rp: 49000, status: 'lunas' }),
      ],
      'buyer-1',
      nowMs
    );

    expect(summarizeTransactionHistory(rows)).toEqual({
      totalCount: 4,
      pendingCount: 1,
      successCount: 2,
      cancelledCount: 1,
      completedAmountRp: 70000,
      buyerSpentRp: 20000,
      sellerEarnedRp: 49000,
    });
  });

  it('neutralizes CSV formula injection and properly quotes commas/quotes', () => {
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(escapeCsvCell('+628123')).toBe("'+628123");
    expect(escapeCsvCell('Nasi, Ayam')).toBe('"Nasi, Ayam"');

    const rows = buildTransactionHistoryRows(
      [makeOrder({ orderId: 'CSV-1', itemTitle: '=SUM(A1:A2), Paket' })],
      [],
      'buyer-1',
      nowMs
    );
    const csv = buildTransactionHistoryCsv(rows);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain(`"'=SUM(A1:A2), Paket"`);
    expect(csv).toContain('ID Pesanan');
  });
});
