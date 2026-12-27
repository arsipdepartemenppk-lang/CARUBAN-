import {
  isSafeHttpUrl,
  normalizeWhatsApp,
  type MarketplaceCategory,
  type MarketplaceItem,
  type MarketplaceMenuCategory,
  type MarketplaceStatus,
} from '../types/marketplacePayment';

export interface ProductFormCopy {
  heading: string;
  submitLabel: string;
  nameLabel: string;
  namePlaceholder: string;
  subCategoryLabel: string;
  subCategoryOptions: string[];
  badgeLabel: string;
  badgePlaceholder: string;
  extraInfoLabel: string;
  extraInfoPlaceholder: string;
  extraInfoCardPrefix: string;
  descriptionLabel: string;
  descriptionPlaceholder: string;
  photoLabel: string;
  unitPlaceholder: string;
  unitSuggestions: string[];
}

export const PRODUCT_FORM_COPY_BY_CATEGORY: Record<MarketplaceCategory, ProductFormCopy> = {
  'Konsumsi & Katering': {
    heading: 'Ubah Menu',
    submitLabel: 'Perbarui Menu',
    nameLabel: 'Nama Menu',
    namePlaceholder: 'Contoh: Es Teh Manis Jumbo Segar',
    subCategoryLabel: 'Kategori',
    subCategoryOptions: ['Makanan', 'Minuman', 'Paket', 'Snack / Cemilan', 'Dessert', 'Lainnya'],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Minuman, Best Seller, Pedas',
    extraInfoLabel: 'Info Kemasan (opsional)',
    extraInfoPlaceholder: 'Contoh: Cup bening • Siap minum dingin',
    extraInfoCardPrefix: 'Kemasan',
    descriptionLabel: 'Deskripsi Menu',
    descriptionPlaceholder: 'Jelaskan rasa, porsi, atau pelengkap menu...',
    photoLabel: 'Foto Menu (opsional, dari galeri/file)',
    unitPlaceholder: 'porsi / cup / box',
    unitSuggestions: ['porsi', 'cup', 'box', 'paket', 'pcs'],
  },
  'Atribut & Seragam': {
    heading: 'Ubah Produk Atribut',
    submitLabel: 'Perbarui Produk',
    nameLabel: 'Nama Produk',
    namePlaceholder: 'Contoh: Jas IPNU Resmi Bordir',
    subCategoryLabel: 'Jenis Produk',
    subCategoryOptions: [
      'Jas / Almamater',
      'Kemeja / PDH',
      'Peci / Kerudung',
      'Pin / Lencana / Aksesoris',
      'Paket Lengkap',
      'Lainnya',
    ],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Bordir Komputer, Ready, Terlaris',
    extraInfoLabel: 'Bahan & Ukuran (opsional)',
    extraInfoPlaceholder: 'Contoh: Drill tebal • Ukuran M, L, XL, XXL',
    extraInfoCardPrefix: 'Spek',
    descriptionLabel: 'Deskripsi Produk',
    descriptionPlaceholder: 'Jelaskan bahan, detail bordir, panduan ukuran, atau kelengkapan...',
    photoLabel: 'Foto Produk (opsional, dari galeri/file)',
    unitPlaceholder: 'pcs / stel / paket',
    unitSuggestions: ['pcs', 'stel', 'paket', 'lusin'],
  },
  'Buku & Modul': {
    heading: 'Ubah Buku / Modul',
    submitLabel: 'Perbarui Produk',
    nameLabel: 'Judul Buku / Modul',
    namePlaceholder: 'Contoh: Buku Panduan Makesta Lengkap',
    subCategoryLabel: 'Jenis Terbitan',
    subCategoryOptions: ['Buku', 'Modul / Panduan', 'Kitab', 'E-Book / PDF', 'Paket Materi', 'Lainnya'],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Edisi Terbaru, Cetak Asli',
    extraInfoLabel: 'Format & Halaman (opsional)',
    extraInfoPlaceholder: 'Contoh: Softcover A5 • 120 halaman',
    extraInfoCardPrefix: 'Format',
    descriptionLabel: 'Deskripsi / Sinopsis',
    descriptionPlaceholder: 'Ringkasan isi buku, penulis, atau kegunaan modul...',
    photoLabel: 'Foto Sampul (opsional, dari galeri/file)',
    unitPlaceholder: 'eks / buku / paket',
    unitSuggestions: ['eks', 'buku', 'paket', 'file'],
  },
  'Jasa Desain & Media': {
    heading: 'Ubah Layanan Jasa',
    submitLabel: 'Perbarui Layanan',
    nameLabel: 'Nama Layanan',
    namePlaceholder: 'Contoh: Desain Poster Kegiatan',
    subCategoryLabel: 'Jenis Layanan',
    subCategoryOptions: [
      'Desain Grafis',
      'Video / Editing',
      'Foto / Dokumentasi',
      'Cetak / Print',
      'Paket Layanan',
      'Lainnya',
    ],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Revisi 2x, Ekspres',
    extraInfoLabel: 'Output & Estimasi (opsional)',
    extraInfoPlaceholder: 'Contoh: File PNG/PDF HD • Selesai 1-2 hari',
    extraInfoCardPrefix: 'Output',
    descriptionLabel: 'Deskripsi Layanan',
    descriptionPlaceholder: 'Jelaskan cakupan pengerjaan, revisi, dan format hasil...',
    photoLabel: 'Foto Contoh / Portofolio (opsional, dari galeri/file)',
    unitPlaceholder: 'desain / proyek / paket',
    unitSuggestions: ['desain', 'proyek', 'jam', 'paket', 'lembar'],
  },
  Merchandise: {
    heading: 'Ubah Merchandise',
    submitLabel: 'Perbarui Produk',
    nameLabel: 'Nama Merchandise',
    namePlaceholder: 'Contoh: Totebag Kanvas IPNU IPPNU',
    subCategoryLabel: 'Jenis Merchandise',
    subCategoryOptions: [
      'Kaos / Apparel',
      'Totebag / Tas',
      'Tumbler / Mug',
      'Stiker / Gantungan',
      'Paket Bundling',
      'Lainnya',
    ],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Limited, Sablon Plastisol',
    extraInfoLabel: 'Bahan & Ukuran (opsional)',
    extraInfoPlaceholder: 'Contoh: Kanvas tebal • 35×40 cm',
    extraInfoCardPrefix: 'Spek',
    descriptionLabel: 'Deskripsi Merchandise',
    descriptionPlaceholder: 'Jelaskan material, warna tersedia, atau detail cetak...',
    photoLabel: 'Foto Merchandise (opsional, dari galeri/file)',
    unitPlaceholder: 'pcs / set / paket',
    unitSuggestions: ['pcs', 'set', 'paket', 'lusin'],
  },
  Lainnya: {
    heading: 'Ubah Produk',
    submitLabel: 'Perbarui Produk',
    nameLabel: 'Nama Produk',
    namePlaceholder: 'Contoh: Nama Produk Toko',
    subCategoryLabel: 'Kategori',
    subCategoryOptions: ['Produk Satuan', 'Paket / Bundling', 'Jasa / Layanan', 'Promo', 'Lainnya'],
    badgeLabel: 'Label Singkat (opsional)',
    badgePlaceholder: 'Contoh: Best Seller, Baru',
    extraInfoLabel: 'Info Kemasan / Spesifikasi (opsional)',
    extraInfoPlaceholder: 'Contoh: Detail ukuran, kemasan, atau isi paket',
    extraInfoCardPrefix: 'Info',
    descriptionLabel: 'Deskripsi Produk',
    descriptionPlaceholder: 'Jelaskan detail dan keunggulan produk...',
    photoLabel: 'Foto Produk (opsional, dari galeri/file)',
    unitPlaceholder: 'pcs / unit / paket',
    unitSuggestions: ['pcs', 'unit', 'paket', 'box'],
  },
};

export function getProductFormCopy(category?: MarketplaceCategory | string): ProductFormCopy {
  if (category && category in PRODUCT_FORM_COPY_BY_CATEGORY) {
    return PRODUCT_FORM_COPY_BY_CATEGORY[category as MarketplaceCategory];
  }
  return PRODUCT_FORM_COPY_BY_CATEGORY.Lainnya;
}

export function inferProductSubCategory(
  item: Pick<MarketplaceItem, 'title' | 'promoBadge' | 'menuCategory' | 'productSubCategory' | 'category'>,
  category?: MarketplaceCategory
): string {
  const effectiveCategory = category || item.category || 'Lainnya';
  const copy = getProductFormCopy(effectiveCategory);
  if (item.productSubCategory && copy.subCategoryOptions.includes(item.productSubCategory)) {
    return item.productSubCategory;
  }

  const hay = `${item.title || ''} ${item.promoBadge || ''}`.toLowerCase();

  if (effectiveCategory === 'Konsumsi & Katering') {
    if (/(paket|combo|hemat|bundl|berdua|rame|family|keluarga)/.test(hay) || item.menuCategory === 'Paket') {
      return 'Paket';
    }
    if (/(es\s+teh|teh\s+manis|kopi|jus|juice|minum|matcha|milk|boba|sirup|jeruk|lemon|air\s+mineral|soda|squash)/.test(hay)) {
      return 'Minuman';
    }
    if (/(keripik|snack|cemilan|risol|dimsum|pisang|tahu|tempe|kentang|kue|basreng|cireng|pentol)/.test(hay)) {
      return 'Snack / Cemilan';
    }
    if (/(dessert|puding|salad|cake|brownies|es\s+krim|ice\s+cream)/.test(hay)) {
      return 'Dessert';
    }
    return 'Makanan';
  }

  if (effectiveCategory === 'Atribut & Seragam') {
    if (item.menuCategory === 'Paket' || /paket|lengkap/.test(hay)) return 'Paket Lengkap';
    if (/jas|almamater/.test(hay)) return 'Jas / Almamater';
    if (/kemeja|pdh|pdl|baju|batik/.test(hay)) return 'Kemeja / PDH';
    if (/peci|songkok|kerudung|jilbab|hijab/.test(hay)) return 'Peci / Kerudung';
    if (/pin|lencana|bros|id\s*card|lanyard|emblem|bordir|bed|gantungan/.test(hay)) {
      return 'Pin / Lencana / Aksesoris';
    }
    return 'Lainnya';
  }

  if (effectiveCategory === 'Buku & Modul') {
    if (item.menuCategory === 'Paket' || /paket/.test(hay)) return 'Paket Materi';
    if (/pdf|ebook|e-book|digital/.test(hay)) return 'E-Book / PDF';
    if (/kitab/.test(hay)) return 'Kitab';
    if (/modul|panduan|silabus|juklak|juknis/.test(hay)) return 'Modul / Panduan';
    return 'Buku';
  }

  if (effectiveCategory === 'Jasa Desain & Media') {
    if (item.menuCategory === 'Paket' || /paket/.test(hay)) return 'Paket Layanan';
    if (/video|reel|edit|motion|tiktok/.test(hay)) return 'Video / Editing';
    if (/foto|dokumentasi|kamera|shooting/.test(hay)) return 'Foto / Dokumentasi';
    if (/cetak|print|banner|spanduk|stiker/.test(hay)) return 'Cetak / Print';
    return 'Desain Grafis';
  }

  if (effectiveCategory === 'Merchandise') {
    if (item.menuCategory === 'Paket' || /paket|bundl/.test(hay)) return 'Paket Bundling';
    if (/kaos|t-shirt|hoodie|jaket|crewneck|topi/.test(hay)) return 'Kaos / Apparel';
    if (/totebag|tote|tas|pouch/.test(hay)) return 'Totebag / Tas';
    if (/tumbler|mug|gelas|botol/.test(hay)) return 'Tumbler / Mug';
    if (/stiker|gantungan|keychain|pin/.test(hay)) return 'Stiker / Gantungan';
    return 'Lainnya';
  }

  if (item.menuCategory === 'Paket' || /paket|bundl/.test(hay)) return 'Paket / Bundling';
  if (item.menuCategory === 'Promo' || /promo|diskon/.test(hay)) return 'Promo';
  if (/jasa|layanan|edit|desain/.test(hay)) return 'Jasa / Layanan';
  return 'Produk Satuan';
}

export function inferMenuCategoryFromSubCategory(
  subCategory: string,
  fallback?: MarketplaceMenuCategory
): MarketplaceMenuCategory {
  const s = (subCategory || '').toLowerCase();
  if (s.includes('paket') || s.includes('bundl')) return 'Paket';
  if (s === 'promo') return 'Promo';
  if (fallback === 'Promo') return 'Promo';
  return 'Satuan';
}

export function isSafeProductImageUrl(url?: string): boolean {
  const s = String(url || '').trim();
  if (!s || s.length > 1000) return false;
  if (s.startsWith('/uploads/') || s.startsWith('/api/media/') || s.startsWith('/assets/')) {
    return !s.includes('..');
  }
  return isSafeHttpUrl(s);
}

export function buildQuickEditMarketplacePayload(input: {
  sourceItem: MarketplaceItem;
  currentUid: string;
  currentUserName: string;
  title: string;
  productSubCategory: string;
  price: number;
  unit: string;
  status: MarketplaceStatus;
  promoBadge: string;
  itemsText: string;
  description: string;
  imageUrl: string;
  forUpdate: boolean;
  nowIso?: string;
}): Record<string, unknown> {
  const { sourceItem, currentUid, currentUserName, forUpdate } = input;
  const nowIso = input.nowIso || new Date().toISOString();
  const cleanTitle = input.title.trim().slice(0, 160);
  const cleanPrice = Math.max(0, Math.min(1_000_000_000, Math.round(Number(input.price) || 0)));
  const cleanUnit = (input.unit.trim() || sourceItem.unit || 'pcs').slice(0, 40);
  const cleanBadge = input.promoBadge.trim().slice(0, 40);
  const cleanItemsText = input.itemsText.trim().slice(0, 300);
  const cleanDesc = input.description.trim().slice(0, 2000);
  const cleanSub = input.productSubCategory.trim().slice(0, 60);
  const cleanImageRaw = input.imageUrl.trim();
  const cleanImage = isSafeProductImageUrl(cleanImageRaw) ? cleanImageRaw : '';
  const nextMenuCategory = inferMenuCategoryFromSubCategory(cleanSub, sourceItem.menuCategory);
  const safeWa = normalizeWhatsApp(sourceItem.whatsapp || '').slice(0, 30);
  const validWa = safeWa.length >= 6 ? safeWa : '6281234567890';
  const rawSellerUid = (sourceItem.sellerUid || '').trim();
  const nextSellerUid =
    forUpdate ||
    (rawSellerUid && !rawSellerUid.startsWith('official-') && !rawSellerUid.startsWith('store-'))
      ? rawSellerUid || currentUid
      : currentUid;

  const payload: Record<string, unknown> = {
    title: cleanTitle,
    category: sourceItem.category || 'Lainnya',
    price: cleanPrice,
    unit: cleanUnit,
    status: input.status,
    description: cleanDesc,
    imageUrl: cleanImage,
    promoBadge: cleanBadge,
    itemsText: cleanItemsText,
    productSubCategory: cleanSub,
    menuCategory: nextMenuCategory,
    sellerUid: nextSellerUid.slice(0, 160),
    sellerName: (sourceItem.sellerName || currentUserName || 'Pengurus').slice(0, 140),
    pimpinanName: (sourceItem.pimpinanName || sourceItem.storeName || 'PC IPNU IPPNU Kab. Cirebon').slice(0, 180),
    tingkat: sourceItem.tingkat || 'PC',
    banom: sourceItem.banom || 'Bersama',
    whatsapp: validWa,
    createdAt: forUpdate ? sourceItem.createdAt || nowIso : nowIso,
    updatedAt: nowIso,
  };

  if (sourceItem.code) payload.code = String(sourceItem.code).slice(0, 40);
  if (sourceItem.storeName) payload.storeName = sourceItem.storeName.slice(0, 140);
  if (sourceItem.storeAddress) payload.storeAddress = sourceItem.storeAddress.slice(0, 300);
  if (sourceItem.storeHours) payload.storeHours = sourceItem.storeHours.slice(0, 80);
  if (sourceItem.storeUrl && isSafeHttpUrl(sourceItem.storeUrl)) {
    payload.storeUrl = sourceItem.storeUrl.slice(0, 1000);
  }
  if (sourceItem.storeMode === 'link' || sourceItem.storeMode === 'manual') {
    payload.storeMode = sourceItem.storeMode;
  }
  if (sourceItem.prepTime) payload.prepTime = sourceItem.prepTime.slice(0, 80);
  if (typeof sourceItem.stock === 'number' && Number.isFinite(sourceItem.stock)) {
    payload.stock = Math.max(0, Math.min(100_000, Math.round(sourceItem.stock)));
  }
  if (typeof sourceItem.minOrder === 'number' && Number.isFinite(sourceItem.minOrder)) {
    payload.minOrder = Math.max(1, Math.min(1000, Math.round(sourceItem.minOrder)));
  }
  if (Array.isArray(sourceItem.deliveryOptions) && sourceItem.deliveryOptions.length > 0) {
    payload.deliveryOptions = sourceItem.deliveryOptions.slice(0, 6).map((d) => String(d).slice(0, 60));
  }
  if (Array.isArray(sourceItem.variants) && sourceItem.variants.length > 0) {
    payload.variants = sourceItem.variants.slice(0, 12);
  }
  if (Array.isArray(sourceItem.galleryUrls) && sourceItem.galleryUrls.length > 0) {
    payload.galleryUrls = sourceItem.galleryUrls
      .filter((u) => isSafeHttpUrl(u) && u.length <= 1000)
      .slice(0, 4);
  }

  return payload;
}
