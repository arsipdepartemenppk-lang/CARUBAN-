import { describe, expect, it } from 'vitest';
import {
  buildQuickEditMarketplacePayload,
  getProductFormCopy,
  inferMenuCategoryFromSubCategory,
  inferProductSubCategory,
  isSafeProductImageUrl,
} from '../marketplaceProductForm';
import type { MarketplaceItem } from '../../types/marketplacePayment';

const baseItem: MarketplaceItem = {
  id: 'seed-rice-bowl-syifaudin-M01',
  isCatalogSeed: true,
  code: 'M01',
  title: 'Es Teh Manis',
  category: 'Konsumsi & Katering',
  price: 5000,
  unit: 'cup',
  status: 'Tersedia',
  description: 'Teh manis segar',
  imageUrl: 'https://example.com/esteh.jpg',
  storeName: 'Rice Bowl Syifaudin',
  sellerUid: 'official-rice-bowl-syifaudin',
  sellerName: 'Syifaudin',
  pimpinanName: 'PC IPNU IPPNU Kab. Cirebon',
  tingkat: 'PC',
  banom: 'Bersama',
  whatsapp: '6281234567890',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('marketplaceProductForm', () => {
  it('adapts labels and subcategories based on store product category', () => {
    const food = getProductFormCopy('Konsumsi & Katering');
    expect(food.heading).toBe('Ubah Menu');
    expect(food.submitLabel).toBe('Perbarui Menu');
    expect(food.extraInfoLabel).toBe('Info Kemasan (opsional)');
    expect(food.subCategoryOptions).toContain('Minuman');

    const apparel = getProductFormCopy('Atribut & Seragam');
    expect(apparel.heading).toBe('Ubah Produk Atribut');
    expect(apparel.extraInfoLabel).toBe('Bahan & Ukuran (opsional)');
    expect(apparel.subCategoryOptions).toContain('Jas / Almamater');

    const service = getProductFormCopy('Jasa Desain & Media');
    expect(service.heading).toBe('Ubah Layanan Jasa');
    expect(service.submitLabel).toBe('Perbarui Layanan');
    expect(service.extraInfoLabel).toBe('Output & Estimasi (opsional)');
    expect(service.subCategoryOptions).toContain('Desain Grafis');

    const book = getProductFormCopy('Buku & Modul');
    expect(book.extraInfoLabel).toBe('Format & Halaman (opsional)');
    expect(book.subCategoryOptions).toContain('Modul / Panduan');
  });

  it('infers subcategories accurately from item titles and updates menuCategory for Paket', () => {
    expect(inferProductSubCategory({ title: 'Es Teh Manis jumbo Segar', category: 'Konsumsi & Katering' })).toBe('Minuman');
    expect(inferProductSubCategory({ title: 'Paket Hemat Berdua', category: 'Konsumsi & Katering' })).toBe('Paket');
    expect(inferProductSubCategory({ title: 'Jas IPNU Bordir Komputer', category: 'Atribut & Seragam' })).toBe('Jas / Almamater');
    expect(inferProductSubCategory({ title: 'Desain Poster Kegiatan', category: 'Jasa Desain & Media' })).toBe('Desain Grafis');
    expect(inferMenuCategoryFromSubCategory('Paket Hemat')).toBe('Paket');
    expect(inferMenuCategoryFromSubCategory('Minuman')).toBe('Satuan');
  });

  it('sanitizes quick edit payloads and preserves code & replaces fake seed sellerUid', () => {
    const payload = buildQuickEditMarketplacePayload({
      sourceItem: baseItem,
      currentUid: 'owner-uid-123',
      currentUserName: 'Pemilik Toko',
      title: 'Es Teh Manis Jumbo Segar',
      productSubCategory: 'Minuman',
      price: 6000,
      unit: 'cup',
      status: 'Tersedia',
      promoBadge: 'Minuman',
      itemsText: 'Cup bening • Siap minum dingin',
      description: 'Seduhan teh melati rumahan manis pas dengan es batu segar.',
      imageUrl: '/uploads/esteh-jumbo.jpg',
      forUpdate: false,
      nowIso: '2026-12-27T10:00:00.000Z',
    });

    expect(payload.sellerUid).toBe('owner-uid-123');
    expect(payload.code).toBe('M01');
    expect(payload.productSubCategory).toBe('Minuman');
    expect(payload.menuCategory).toBe('Satuan');
    expect(payload.itemsText).toBe('Cup bening • Siap minum dingin');
    expect(payload.imageUrl).toBe('/uploads/esteh-jumbo.jpg');
    expect(isSafeProductImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeProductImageUrl('/uploads/../secret.jpg')).toBe(false);
    expect(isSafeProductImageUrl('/uploads/ok.jpg')).toBe(true);
    expect(isSafeProductImageUrl('https://cdn.example.com/item.webp')).toBe(true);
  });
});
