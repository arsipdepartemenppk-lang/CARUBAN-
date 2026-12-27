import { describe, expect, it } from 'vitest';
import { buildMarketplaceStoreGroups } from '../../data/marketplaceStores';
import type { MarketplaceItem } from '../../types/marketplacePayment';

describe('buildMarketplaceStoreGroups duplicate prevention', () => {
  it('merges a Shopee link store doc and its marketplace_item (without storeId) into 1 unified store card', () => {
    const items: MarketplaceItem[] = [
      {
        id: 'item-shopee-1',
        title: 'Jas Almamater IPNU',
        category: 'Atribut & Seragam',
        price: 150000,
        status: 'Pre-Order',
        storeUrl: 'https://shopee.co.id/toko-pc-ipnu',
        storeMode: 'link',
        storeName: 'shopee.co.id',
        sellerUid: 'seller-pc-1',
        sellerName: 'PC IPNU',
        pimpinanName: 'PC IPNU Kabupaten Cirebon',
        tingkat: 'PC',
        banom: 'IPNU',
        whatsapp: '628123456789',
        createdAt: '2026-12-27T01:00:00.000Z',
        updatedAt: '2026-12-27T01:00:00.000Z',
      },
    ];

    const stores = [
      {
        id: 'shopee-co-id',
        slug: 'shopee-co-id',
        name: 'shopee.co.id',
        logoUrl: 'https://cf.shopee.co.id/logo.png',
        websiteUrl: 'https://shopee.co.id/toko-pc-ipnu',
        sellerUid: 'seller-pc-1',
        sellerName: 'PC IPNU',
        tingkat: 'PC' as const,
        banom: 'IPNU' as const,
        category: 'Atribut & Seragam' as const,
        openHours: 'Hubungi Penjual',
      },
    ];

    const groups = buildMarketplaceStoreGroups(items, stores);
    const shopeeGroups = groups.filter((g) => g.profile.name === 'shopee.co.id');
    expect(shopeeGroups).toHaveLength(1);
    expect(shopeeGroups[0].storeId).toBe('shopee-co-id');
    expect(shopeeGroups[0].profile.logoUrl).toBe('https://cf.shopee.co.id/logo.png');
    expect(shopeeGroups[0].satuanItems).toHaveLength(1);
    expect(shopeeGroups[0].minPrice).toBe(150000);
    expect(shopeeGroups[0].maxPrice).toBe(150000);
  });

  it('merges by same sellerUid + normalized storeUrl even when item storeName differs from store doc name', () => {
    const items: MarketplaceItem[] = [
      {
        id: 'item-2',
        title: 'Kaos Kader',
        category: 'Merchandise',
        price: 85000,
        status: 'Tersedia',
        storeUrl: 'https://www.shopee.co.id/koperasi-ipnu/',
        storeMode: 'link',
        storeName: '',
        sellerUid: 'seller-pc-2',
        sellerName: 'Admin PC',
        pimpinanName: 'PC IPNU Kabupaten Cirebon',
        tingkat: 'PC',
        banom: 'Bersama',
        whatsapp: '628111222333',
        createdAt: '2026-12-27T01:00:00.000Z',
        updatedAt: '2026-12-27T01:00:00.000Z',
      },
    ];

    const stores = [
      {
        id: 'koperasi-ipnu',
        slug: 'koperasi-ipnu',
        name: 'Koperasi IPNU',
        logoUrl: 'https://example.com/logo.png',
        websiteUrl: 'https://shopee.co.id/koperasi-ipnu?sp_atk=123',
        sellerUid: 'seller-pc-2',
        sellerName: 'Admin PC',
        tingkat: 'PC' as const,
        banom: 'Bersama' as const,
        category: 'Merchandise' as const,
      },
    ];

    const groups = buildMarketplaceStoreGroups(items, stores);
    const matches = groups.filter(
      (g) => g.storeId === 'koperasi-ipnu' || g.profile.name === 'PC IPNU Kabupaten Cirebon'
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].storeId).toBe('koperasi-ipnu');
    expect(matches[0].satuanItems).toHaveLength(1);
    expect(matches[0].items[0].storeName).toBe('Koperasi IPNU');
  });

  it('keeps stores from different sellers separate even when both share the same name', () => {
    const items: MarketplaceItem[] = [
      {
        id: 'item-seller-b',
        title: 'Produk B',
        category: 'Lainnya',
        price: 50000,
        status: 'Tersedia',
        storeName: 'shopee.co.id',
        sellerUid: 'seller-b',
        sellerName: 'Seller B',
        pimpinanName: 'PAC B',
        tingkat: 'PAC',
        banom: 'IPNU',
        whatsapp: '628222',
        createdAt: '2026-12-27T01:00:00.000Z',
        updatedAt: '2026-12-27T01:00:00.000Z',
      },
    ];

    const stores = [
      {
        id: 'shopee-co-id',
        slug: 'shopee-co-id',
        name: 'shopee.co.id',
        sellerUid: 'seller-a',
        sellerName: 'Seller A',
        tingkat: 'PC' as const,
        banom: 'IPNU' as const,
        category: 'Lainnya' as const,
      },
    ];

    const groups = buildMarketplaceStoreGroups(items, stores);
    const shopeeGroups = groups.filter((g) => g.profile.name === 'shopee.co.id');
    expect(shopeeGroups).toHaveLength(2);
  });
});
