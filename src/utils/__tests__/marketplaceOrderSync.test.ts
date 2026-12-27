import { describe, expect, it } from 'vitest';
import {
  canTransitionOrderStatus,
  isTerminalOrderStatus,
  summarizeGatewayReadiness,
  summarizeOrdersForLedger,
} from '../marketplaceOrderSync';
import {
  aggregateCartStockLines,
  computeStockRelease,
  computeStockReservation,
  shouldTrackItemStock,
} from '../marketplaceStock';
import type { GatewayConfigStatus, MarketplaceItem } from '../../types/marketplacePayment';

const makeItem = (overrides: Partial<MarketplaceItem> = {}): MarketplaceItem => ({
  id: 'item-123',
  title: 'Jaket IPNU',
  category: 'Atribut & Seragam',
  price: 120000,
  stock: 5,
  status: 'Tersedia',
  sellerUid: 'seller-1',
  sellerName: 'Unit Usaha PC',
  pimpinanName: 'PC IPNU',
  tingkat: 'PC',
  banom: 'IPNU',
  whatsapp: '6281234567890',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('marketplaceStock helpers', () => {
  it('skips catalog seed items and unlimited-stock items', () => {
    expect(shouldTrackItemStock({ id: 'seed-syifaudin-1', stock: 10 })).toBe(false);
    expect(shouldTrackItemStock({ id: 'item-1', stock: 10, isCatalogSeed: true })).toBe(false);
    expect(shouldTrackItemStock({ id: 'item-1', stock: undefined })).toBe(false);
    expect(shouldTrackItemStock({ id: 'item-1', stock: 5 })).toBe(true);
  });

  it('decrements stock and switches status to Habis when hitting zero', () => {
    expect(computeStockReservation(5, 'Tersedia', 2)).toEqual({
      ok: true,
      nextStock: 3,
      nextStatus: 'Tersedia',
    });
    expect(computeStockReservation(2, 'Tersedia', 2)).toEqual({
      ok: true,
      nextStock: 0,
      nextStatus: 'Habis',
    });
  });

  it('rejects insufficient stock and invalid quantities', () => {
    const res = computeStockReservation(1, 'Tersedia', 3);
    expect(res.ok).toBe(false);
    expect(computeStockReservation(0, 'Habis', 1).ok).toBe(false);
    expect(computeStockReservation(5, 'Tersedia', 0).ok).toBe(false);
  });

  it('restores stock and re-enables Habis items to Tersedia', () => {
    expect(computeStockRelease(0, 'Habis', 2)).toEqual({
      ok: true,
      nextStock: 2,
      nextStatus: 'Tersedia',
    });
    expect(computeStockRelease(3, 'Pre-Order', 1)).toEqual({
      ok: true,
      nextStock: 4,
      nextStatus: 'Pre-Order',
    });
  });

  it('aggregates multiple variants sharing the same Firestore itemId', () => {
    const item = makeItem({ id: 'jaket-1', stock: 10 });
    const lines = aggregateCartStockLines([
      { item, variant: { name: 'M', priceDelta: 0 }, quantity: 2 },
      { item, variant: { name: 'L', priceDelta: 5000 }, quantity: 3 },
      { item: makeItem({ id: 'seed-menu', stock: 10 }), quantity: 4 },
    ]);
    expect(lines).toEqual([{ itemId: 'jaket-1', title: 'Jaket IPNU', quantity: 5 }]);
  });
});

describe('marketplaceOrderSync transitions', () => {
  it('detects terminal order statuses', () => {
    expect(isTerminalOrderStatus('selesai')).toBe(true);
    expect(isTerminalOrderStatus('dibatalkan')).toBe(true);
    expect(isTerminalOrderStatus('kedaluwarsa')).toBe(true);
    expect(isTerminalOrderStatus('lunas')).toBe(false);
  });

  it('blocks buyer from marking manual order lunas or reviving canceled orders', () => {
    expect(
      canTransitionOrderStatus(
        { status: 'menunggu_pembayaran', paymentProvider: 'manual', paymentMethod: 'qris' },
        'lunas',
        'buyer'
      )
    ).toBe(false);
    expect(
      canTransitionOrderStatus(
        { status: 'dibatalkan', paymentProvider: 'manual', paymentMethod: 'qris' },
        'diproses',
        'seller'
      )
    ).toBe(false);
  });

  it('allows valid buyer/seller/admin transitions and blocks premature lunas', () => {
    expect(
      canTransitionOrderStatus(
        { status: 'menunggu_pembayaran', paymentProvider: 'manual', paymentMethod: 'ewallet' },
        'menunggu_verifikasi',
        'buyer'
      )
    ).toBe(true);
    expect(
      canTransitionOrderStatus(
        {
          status: 'menunggu_pembayaran',
          paymentProvider: 'manual',
          paymentMethod: 'ewallet',
          proofUrl: '',
        },
        'lunas',
        'seller'
      )
    ).toBe(false);
    expect(
      canTransitionOrderStatus(
        {
          status: 'menunggu_verifikasi',
          paymentProvider: 'manual',
          paymentMethod: 'ewallet',
          proofUrl: '',
        },
        'lunas',
        'seller'
      )
    ).toBe(false);
    expect(
      canTransitionOrderStatus(
        {
          status: 'menunggu_verifikasi',
          paymentProvider: 'manual',
          paymentMethod: 'ewallet',
          proofUrl: 'https://cdn.example/bukti.jpg',
        },
        'lunas',
        'seller'
      )
    ).toBe(true);
    expect(
      canTransitionOrderStatus(
        { status: 'menunggu_pembayaran', paymentProvider: 'manual', paymentMethod: 'cod' },
        'lunas',
        'seller'
      )
    ).toBe(false);
    expect(
      canTransitionOrderStatus(
        { status: 'menunggu_pembayaran', paymentProvider: 'manual', paymentMethod: 'cod' },
        'diproses',
        'seller'
      )
    ).toBe(true);
    expect(
      canTransitionOrderStatus(
        { status: 'diproses', paymentProvider: 'manual', paymentMethod: 'cod' },
        'selesai',
        'seller'
      )
    ).toBe(true);
    expect(
      canTransitionOrderStatus(
        { status: 'dibatalkan', paymentProvider: 'manual', paymentMethod: 'qris' },
        'menunggu_pembayaran',
        'admin'
      )
    ).toBe(true);
  });

  it('summarizes gateway readiness accurately', () => {
    const base: GatewayConfigStatus = {
      activeProvider: 'manual',
      providers: {
        xendit: { configured: false, isProduction: false },
        midtrans: { configured: false, isProduction: false },
      },
    };
    expect(summarizeGatewayReadiness(base).tone).toBe('manual_only');
    expect(
      summarizeGatewayReadiness({
        ...base,
        activeProvider: 'xendit',
        providers: { ...base.providers, xendit: { configured: true, isProduction: false } },
      }).tone
    ).toBe('sandbox');
    expect(
      summarizeGatewayReadiness({
        ...base,
        activeProvider: 'xendit',
        providers: { ...base.providers, xendit: { configured: true, isProduction: true } },
      }).tone
    ).toBe('live');
  });

  it('summarizes persistent Firestore orders for ledger fallback', () => {
    const summary = summarizeOrdersForLedger([
      { status: 'lunas', subtotal: 50000, commission_amount_rp: 1000, seller_net_amount_rp: 49000 },
      { status: 'selesai', subtotal: 100000, commission_amount_rp: 2000, seller_net_amount_rp: 98000 },
      { status: 'dibatalkan', subtotal: 20000, commission_amount_rp: 400, seller_net_amount_rp: 19600 },
    ]);
    expect(summary).toEqual({
      pendingCommissionRp: 1000,
      postedCommissionRp: 2000,
      pendingSellerNetRp: 49000,
      availableSellerNetRp: 98000,
      completedCount: 1,
      activePaidCount: 1,
    });
  });
});
