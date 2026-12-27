import {
  normalizeWhatsApp,
  type MarketplaceBanom,
  type MarketplaceCategory,
  type MarketplaceItem,
  type MarketplaceMenuCategory,
  type MarketplaceStorePromo,
  type MarketplaceTingkat,
  type StorePaymentConfig,
} from '../types/marketplacePayment';

export interface MarketplaceStoreProfile {
  slug: string;
  aliases: string[];
  name: string;
  logoUrl?: string;
  bannerUrl?: string;
  commissionOrigin: string;
  orderSystem: 'PO' | 'Ready';
  pimpinanName: string;
  sellerName: string;
  tingkat: MarketplaceTingkat;
  banom: MarketplaceBanom;
  location: string;
  address: string;
  hours: string;
  hoursNote?: string;
  whatsappDisplay: string;
  whatsapp: string;
  storeUrl: string;
  category: MarketplaceCategory;
  deliveryOptions: string[];
  supportsCod?: boolean;
  codMaxAmount?: number;
  codAreas?: string;
  poPaymentTerms?: string;
  localDeliveryFee?: number;
  roadshowEnabled?: boolean;
  paymentConfig?: StorePaymentConfig;
  prepTime?: string;
  description: string;
  lastSyncedAt?: string;
}

export interface MarketplaceStoreSeedItem {
  code: string;
  title: string;
  menuCategory: MarketplaceMenuCategory;
  price: number;
  normalPrice?: number;
  unit: string;
  status: 'Tersedia' | 'Pre-Order' | 'Habis';
  description: string;
  itemsText?: string;
  promoBadge?: string;
  promoCode?: string;
  imageUrl?: string;
}

export interface MarketplaceStoreDefinition {
  profile: MarketplaceStoreProfile;
  items: MarketplaceStoreSeedItem[];
  promos: MarketplaceStorePromo[];
}

export interface MarketplaceStoreGroup {
  key: string;
  slug: string;
  storeId: string;
  isOfficialStore: boolean;
  profile: {
    name: string;
    logoUrl: string;
    bannerUrl: string;
    commissionOrigin: string;
    orderSystem: 'PO' | 'Ready';
    pimpinanName: string;
    sellerUid: string;
    sellerName: string;
    tingkat: MarketplaceTingkat;
    banom: MarketplaceBanom;
    location: string;
    address: string;
    hours: string;
    hoursNote?: string;
    whatsappDisplay: string;
    whatsapp: string;
    storeUrl: string;
    category: MarketplaceCategory;
    deliveryOptions: string[];
    supportsCod?: boolean;
    codMaxAmount?: number;
    codAreas?: string;
    poPaymentTerms?: string;
    localDeliveryFee?: number;
    roadshowEnabled?: boolean;
    paymentConfig?: StorePaymentConfig;
    prepTime?: string;
    description: string;
    coverImageUrl?: string;
    lastSyncedAt?: string;
  };
  /** All individual items separated into Satuan / Paket / Promo */
  items: MarketplaceItem[];
  /** Purchasable items only (Satuan + Paket) */
  purchasableItems: MarketplaceItem[];
  satuanItems: MarketplaceItem[];
  paketItems: MarketplaceItem[];
  promoItems: MarketplaceItem[];
  promos: MarketplaceStorePromo[];
  minPrice: number;
  maxPrice: number;
  hasFirestoreRecord: boolean;
}

export const RICE_BOWL_SYIFAUDIN_URL = 'https://rice-bowl.arsipdepartemenppk.workers.dev/';

/**
 * Corrects the common typo "Rise bowl Syifaudin" -> "Rice Bowl Syifaudin"
 * while leaving unrelated store names untouched.
 */
export function normalizeStoreNameSpelling(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return s
    .replace(/\brise\s*bowl\s+syifaudin\b/gi, 'Rice Bowl Syifaudin')
    .replace(/\brise\s+bowl\b/gi, 'Rice Bowl')
    .replace(/\brice\s+bowl\s+syifaudin\b/gi, 'Rice Bowl Syifaudin');
}

/**
 * Generates clean 2-letter initials for a store logo fallback.
 * Example: "Rice Bowl Syifaudin" -> "RS", "Toko Berkah" -> "TB", "Warungku" -> "WA".
 */
export function getStoreInitials(name?: string): string {
  const cleaned = normalizeStoreNameSpelling(name)
    .replace(/^(toko|warung|kedai|dapur|koperasi|unit\s+usaha)\s+/i, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return 'TK';
}

function normalizeSlugToken(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Official structured store definitions separating store profile from items & promos.
 * Data for Rice Bowl Syifaudin is synchronized directly with
 * https://rice-bowl.arsipdepartemenppk.workers.dev/
 */
export const OFFICIAL_MARKETPLACE_STORES: MarketplaceStoreDefinition[] = [
  {
    profile: {
      slug: 'syifaudin',
      aliases: [
        'syifaudin',
        'rice-bowl-syifaudin',
        'rise-bowl-syifaudin',
        'dapur-rice-bowl-syifaudin',
        'rice-bowl',
        'rise-bowl',
      ],
      name: 'Rice Bowl Syifaudin',
      logoUrl: '',
      bannerUrl: '',
      commissionOrigin: 'Pimpinan Komisariat (PK) IPNU IPPNU',
      orderSystem: 'PO',
      pimpinanName: 'PC IPNU IPPNU Kab. Cirebon',
      sellerName: 'Ahmad Syifaudin',
      tingkat: 'PC',
      banom: 'IPNU',
      location: 'Pegagan, Palimanan, Kabupaten Cirebon',
      address:
        'Gang Tajug Abah Thohir No. depan, Pegagan, Kec. Palimanan, Kabupaten Cirebon, Jawa Barat 45171',
      hours: '07:00-12:00 & 15:30-21:00 WIB',
      hoursNote: 'Jumat sesi 1: 07:00-11:30 WIB · Pre-Order (PO) aktif setiap hari',
      whatsappDisplay: '0838-5654-7027',
      whatsapp: '6283856547027',
      storeUrl: RICE_BOWL_SYIFAUDIN_URL,
      category: 'Konsumsi & Katering',
      deliveryOptions: [
        'Ambil di Sekretariat',
        'Ambil di Toko / Rumah Penjual',
        'Kurir Lokal (Pesan-Antar)',
        'Kurir Instan / Ojek Online',
        'Ekspedisi',
        'Titip Drop Roadshow',
      ],
      supportsCod: true,
      codMaxAmount: 100000,
      codAreas: 'Pegagan, Palimanan, Gempol, Ciwaringin & sekitar',
      localDeliveryFee: 0,
      roadshowEnabled: true,
      prepTime: 'Pre-Order / Pesan Antar',
      description:
        'Rice bowl rumahan hangat dengan sistem Pre-Order (PO) dan layanan pesan antar di Pegagan, Palimanan, Kabupaten Cirebon.',
    },
    promos: [
      {
        code: 'POHEMAT',
        title: 'Promo Hemat PO',
        description: 'Potongan langsung Rp 2.000 untuk minimal belanja Rp 25.000.',
        type: 'fixed',
        value: 2000,
        minOrder: 25000,
        active: true,
        badge: 'Potongan Rp 2.000',
      },
      {
        code: 'RAME10',
        title: 'Promo Rame-Rame 10%',
        description: 'Diskon 10% dari subtotal untuk minimal belanja Rp 50.000.',
        type: 'percent',
        value: 10,
        minOrder: 50000,
        active: true,
        badge: 'Diskon 10%',
      },
      {
        code: 'ONGKIRGRATIS',
        title: 'Subsidi Ongkir Rp 10.000',
        description: 'Gratis / potongan ongkos kirim hingga Rp 10.000 untuk minimal belanja Rp 30.000.',
        type: 'shipping',
        value: 10000,
        minOrder: 30000,
        active: true,
        badge: 'Gratis Ongkir s.d. Rp 10.000',
      },
    ],
    items: [
      // === SATUAN ===
      {
        code: 'teriyaki',
        title: 'Rice Bowl Ayam Teriyaki',
        menuCategory: 'Satuan',
        price: 15000,
        unit: 'porsi',
        status: 'Pre-Order',
        promoBadge: 'Favorit',
        description:
          'Nasi putih hangat dengan potongan ayam teriyaki saus cokelat mengkilap, irisan bawang bombay, taburan wijen dan daun bawang, telur dadar iris, serta tiga iris timun segar (paper bowl 650 ml).',
      },
      {
        code: 'suwir-pedas',
        title: 'Rice Bowl Ayam Suwir Pedas Manis',
        menuCategory: 'Satuan',
        price: 15000,
        unit: 'porsi',
        status: 'Pre-Order',
        promoBadge: 'Pedas Manis',
        description:
          'Nasi putih hangat dengan ayam suwir pedas manis kemerahan, potongan cabai dan wangi daun jeruk, ditemani telur dadar iris serta tiga iris timun segar (paper bowl 650 ml).',
      },
      {
        code: 'telur-ceplok',
        title: 'Ekstra Telur Ceplok',
        menuCategory: 'Satuan',
        price: 3000,
        unit: 'butir',
        status: 'Pre-Order',
        promoBadge: 'Tambahan',
        description:
          'Tambahan lauk telur ceplok gurih hangat untuk melengkapi pesanan rice bowl pilihanmu biar makin kenyang dan nikmat.',
      },
      {
        code: 'es-teh-manis',
        title: 'Es Teh Manis Segar',
        menuCategory: 'Satuan',
        price: 5000,
        unit: 'cup',
        status: 'Pre-Order',
        promoBadge: 'Minuman',
        description:
          'Seduhan teh melati rumahan manis pas dengan es batu segar, teman paling cocok untuk menyantap rice bowl hangat.',
      },
      {
        code: 'es-jeruk-peras',
        title: 'Es Jeruk Peras',
        menuCategory: 'Satuan',
        price: 6000,
        unit: 'cup',
        status: 'Pre-Order',
        promoBadge: 'Segar',
        description:
          'Perasan jeruk segar asli dengan rasa asam manis alami dan irisan jeruk tipis yang bikin makan siang makin segar.',
      },
      {
        code: 'es-kopi-susu',
        title: 'Es Kopi Susu Gula Aren',
        menuCategory: 'Satuan',
        price: 10000,
        unit: 'cup',
        status: 'Pre-Order',
        promoBadge: 'Favorit',
        description:
          'Perpaduan kopi rumahan, susu creamy, dan lelehan gula aren wangi yang pas dinikmati dingin kapan saja.',
      },
      {
        code: 'puding-cokelat-vla',
        title: 'Puding Cokelat Vla',
        menuCategory: 'Satuan',
        price: 8000,
        unit: 'cup',
        status: 'Pre-Order',
        promoBadge: 'Penutup',
        description:
          'Puding cokelat lembut manis pas dengan siraman vla susu vanila dingin yang lumer di mulut (lengkap sendok kecil).',
      },
      {
        code: 'pisang-cokelat-lumer',
        title: 'Pisang Cokelat Lumer',
        menuCategory: 'Satuan',
        price: 10000,
        unit: 'box',
        status: 'Pre-Order',
        promoBadge: 'Manis',
        description:
          'Pisang goreng gulung renyah keemasan dengan siraman cokelat lumer dan taburan keju parut gurih (box kertas putih).',
      },
      {
        code: 'salad-buah-segar',
        title: 'Salad Buah Segar',
        menuCategory: 'Satuan',
        price: 12000,
        unit: 'cup',
        status: 'Pre-Order',
        promoBadge: 'Segar',
        description:
          'Potongan buah segar (melon, apel, anggur, mangga, stroberi) dengan saus yogurt creamy dan keju parut.',
      },

      // === PAKET ===
      {
        code: 'pkg-kenyang',
        title: 'Paket Kenyang',
        menuCategory: 'Paket',
        price: 18000,
        normalPrice: 20000,
        unit: 'paket',
        status: 'Pre-Order',
        promoBadge: 'Hemat Rp 2.000',
        itemsText: '1 Rice Bowl Ayam Teriyaki + 1 Es Teh Manis Segar',
        description:
          'Paket hemat kenyang berisi 1 Rice Bowl Ayam Teriyaki + 1 Es Teh Manis Segar (normal Rp 20.000, hemat Rp 2.000).',
      },
      {
        code: 'pkg-komplit',
        title: 'Paket Komplit Pedas',
        menuCategory: 'Paket',
        price: 21000,
        normalPrice: 24000,
        unit: 'paket',
        status: 'Pre-Order',
        promoBadge: 'Hemat Rp 3.000',
        itemsText: '1 Ayam Suwir Pedas Manis + Ekstra Telur Ceplok + Es Jeruk Peras',
        description:
          'Paket komplit pedas berisi 1 Ayam Suwir Pedas Manis + Ekstra Telur Ceplok + Es Jeruk Peras (normal Rp 24.000, hemat Rp 3.000).',
      },
      {
        code: 'pkg-manis',
        title: 'Paket Makan & Manis',
        menuCategory: 'Paket',
        price: 29000,
        normalPrice: 33000,
        unit: 'paket',
        status: 'Pre-Order',
        promoBadge: 'Hemat Rp 4.000',
        itemsText: '1 Ayam Teriyaki + Puding Cokelat Vla + Es Kopi Susu Gula Aren',
        description:
          'Paket lengkap makan & dessert berisi 1 Ayam Teriyaki + Puding Cokelat Vla + Es Kopi Susu Gula Aren (normal Rp 33.000, hemat Rp 4.000).',
      },

      // === PROMO ===
      {
        code: 'POHEMAT',
        title: 'Promo Hemat PO (POHEMAT)',
        menuCategory: 'Promo',
        price: 0,
        unit: 'promo',
        status: 'Tersedia',
        promoBadge: 'Potongan Rp 2.000',
        promoCode: 'POHEMAT',
        description:
          'Gunakan kode POHEMAT saat checkout untuk potongan langsung Rp 2.000 dengan minimal belanja Rp 25.000.',
      },
      {
        code: 'RAME10',
        title: 'Promo Rame-Rame 10% (RAME10)',
        menuCategory: 'Promo',
        price: 0,
        unit: 'promo',
        status: 'Tersedia',
        promoBadge: 'Diskon 10%',
        promoCode: 'RAME10',
        description:
          'Gunakan kode RAME10 saat checkout untuk diskon 10% dari subtotal dengan minimal belanja Rp 50.000.',
      },
      {
        code: 'ONGKIRGRATIS',
        title: 'Subsidi Ongkir Rp 10.000 (ONGKIRGRATIS)',
        menuCategory: 'Promo',
        price: 0,
        unit: 'promo',
        status: 'Tersedia',
        promoBadge: 'Subsidi Ongkir',
        promoCode: 'ONGKIRGRATIS',
        description:
          'Gunakan kode ONGKIRGRATIS saat checkout untuk potongan ongkir hingga Rp 10.000 (minimal belanja Rp 30.000).',
      },
    ],
  },
];

export function matchOfficialStore(input: {
  slug?: string;
  storeName?: string;
  storeUrl?: string;
}): MarketplaceStoreDefinition | null {
  const slugTok = normalizeSlugToken(input.slug);
  const nameTok = normalizeSlugToken(normalizeStoreNameSpelling(input.storeName));
  const rawUrl = String(input.storeUrl || '').trim().toLowerCase();

  for (const def of OFFICIAL_MARKETPLACE_STORES) {
    if (slugTok && (def.profile.slug === slugTok || def.profile.aliases.includes(slugTok))) {
      return def;
    }
    if (
      nameTok &&
      (def.profile.aliases.some((a) => nameTok === a || nameTok.includes(a)) ||
        nameTok.includes(def.profile.slug))
    ) {
      return def;
    }
    if (rawUrl) {
      try {
        const host = new URL(def.profile.storeUrl).hostname.toLowerCase();
        if (host && rawUrl.includes(host)) return def;
      } catch {
        // ignore invalid url
      }
    }
  }
  return null;
}

export function inferMenuCategory(item: Partial<MarketplaceItem>): MarketplaceMenuCategory {
  if (
    item.menuCategory === 'Satuan' ||
    item.menuCategory === 'Paket' ||
    item.menuCategory === 'Promo'
  ) {
    return item.menuCategory;
  }
  const titleLower = `${item.title || ''} ${item.promoBadge || ''}`.toLowerCase();
  if (titleLower.includes('promo') || titleLower.includes('voucher') || titleLower.includes('diskon')) {
    return 'Promo';
  }
  if (titleLower.includes('paket') || titleLower.includes('bundl') || titleLower.includes('combo')) {
    return 'Paket';
  }
  return 'Satuan';
}

export function findStoreItemByCode(
  items: MarketplaceItem[],
  rawCode: string
): MarketplaceItem | null {
  const target = normalizeSlugToken(rawCode);
  if (!target) return null;

  const exactCode = items.find((i) => normalizeSlugToken(i.code) === target);
  if (exactCode) return exactCode;

  const exactId = items.find((i) => normalizeSlugToken(i.id) === target);
  if (exactId) return exactId;

  const exactTitle = items.find((i) => normalizeSlugToken(i.title) === target);
  if (exactTitle) return exactTitle;

  const promoMatch = items.find((i) => normalizeSlugToken(i.promoCode) === target);
  if (promoMatch) return promoMatch;

  return (
    items.find(
      (i) =>
        normalizeSlugToken(i.title).includes(target) ||
        (i.code ? normalizeSlugToken(i.code).includes(target) : false)
    ) || null
  );
}

export function calculatePromoDiscount(
  subtotalRp: number,
  shippingFeeRp: number,
  promo: MarketplaceStorePromo | null | undefined
): {
  eligible: boolean;
  subtotalDiscountRp: number;
  shippingDiscountRp: number;
  totalDiscountRp: number;
  reason?: string;
} {
  const safeSubtotal = Math.max(0, Math.round(subtotalRp || 0));
  const safeShipping = Math.max(0, Math.round(shippingFeeRp || 0));
  if (!promo || !promo.active) {
    return { eligible: false, subtotalDiscountRp: 0, shippingDiscountRp: 0, totalDiscountRp: 0 };
  }
  if (safeSubtotal < promo.minOrder) {
    const kurang = promo.minOrder - safeSubtotal;
    return {
      eligible: false,
      subtotalDiscountRp: 0,
      shippingDiscountRp: 0,
      totalDiscountRp: 0,
      reason: `Kurang Rp ${kurang.toLocaleString('id-ID')} lagi (min. belanja Rp ${promo.minOrder.toLocaleString('id-ID')})`,
    };
  }
  if (promo.type === 'shipping') {
    const shippingDiscountRp = Math.min(safeShipping, Math.max(0, Math.round(promo.value)));
    return {
      eligible: true,
      subtotalDiscountRp: 0,
      shippingDiscountRp,
      totalDiscountRp: shippingDiscountRp,
      reason:
        safeShipping === 0
          ? `Aktif (hemat ongkir s.d. Rp ${promo.value.toLocaleString('id-ID')} saat Kurir Lokal / Ekspedisi)`
          : undefined,
    };
  }
  const rawDisc =
    promo.type === 'percent'
      ? Math.round((safeSubtotal * promo.value) / 100)
      : Math.round(promo.value);
  const subtotalDiscountRp = Math.min(safeSubtotal, Math.max(0, rawDisc));
  return {
    eligible: true,
    subtotalDiscountRp,
    shippingDiscountRp: 0,
    totalDiscountRp: subtotalDiscountRp,
  };
}

/**
 * Formats Indonesian phone numbers nicely, e.g. 6283856547027 -> 0838-5654-7027
 */
export function formatIndonesianPhoneDisplay(raw?: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  let local = digits;
  if (local.startsWith('62')) local = `0${local.slice(2)}`;
  else if (local.startsWith('8')) local = `0${local}`;
  if (local.length >= 11 && local.length <= 13) {
    return `${local.slice(0, 4)}-${local.slice(4, 8)}-${local.slice(8)}`;
  }
  return local;
}

/**
 * Separates store profiles from item lists, normalizes spellings ("Rise bowl Syifaudin" -> "Rice Bowl Syifaudin"),
 * and merges official full menus (Satuan / Paket / Promo) with Firestore records so stores never collapse to 1 item.
 */
export function buildMarketplaceStoreGroups(
  firestoreItems: MarketplaceItem[],
  firestoreStores: Array<{
    id: string;
    slug?: string;
    name: string;
    logoUrl?: string;
    bannerUrl?: string;
    commissionOrigin?: string;
    location?: string;
    address?: string;
    openHours?: string;
    hoursNote?: string;
    whatsapp?: string;
    orderSystem?: 'PO' | 'Ready';
    websiteUrl?: string;
    lastSyncedAt?: string;
    sellerUid: string;
    sellerName: string;
    tingkat: MarketplaceTingkat;
    banom: MarketplaceBanom;
    category: MarketplaceCategory;
    deliveryOptions?: string[];
    supportsCod?: boolean;
    codMaxAmount?: number;
    codAreas?: string;
    poPaymentTerms?: string;
    localDeliveryFee?: number;
    roadshowEnabled?: boolean;
    paymentConfig?: StorePaymentConfig;
    hidden?: boolean;
    description?: string;
  }> = []
): MarketplaceStoreGroup[] {
  const groupsByKey = new Map<
    string,
    {
      officialDef: MarketplaceStoreDefinition | null;
      fsStore?: (typeof firestoreStores)[number];
      fsItems: MarketplaceItem[];
    }
  >();
  const hiddenOfficialSlugs = new Set<string>();
  const hiddenStoreIds = new Set<string>();

  const normalizeStoreUrlKey = (rawUrl?: string): string => {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    try {
      const parsed = new URL(s);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
      return path ? `${host}${path}` : host;
    } catch {
      return '';
    }
  };

  const storeKeyById = new Map<string, string>();
  const storeKeyBySellerAndName = new Map<string, string>();
  const storeKeyBySellerAndSlug = new Map<string, string>();
  const storeKeyBySellerAndUrl = new Map<string, string>();

  // 0) Seed groups from unified Firestore stores/{storeId} documents
  for (const storeDoc of firestoreStores) {
    const officialDef = matchOfficialStore({
      slug: storeDoc.slug || storeDoc.id,
      storeName: storeDoc.name,
      storeUrl: storeDoc.websiteUrl,
    });
    if (storeDoc.hidden) {
      hiddenStoreIds.add(storeDoc.id);
      if (officialDef) hiddenOfficialSlugs.add(officialDef.profile.slug);
      continue;
    }
    const correctedName = officialDef
      ? officialDef.profile.name
      : normalizeStoreNameSpelling(storeDoc.name);
    const key = officialDef
      ? `official:${officialDef.profile.slug}`
      : `store:${storeDoc.id}`;
    groupsByKey.set(key, {
      officialDef,
      fsStore: { ...storeDoc, name: correctedName },
      fsItems: [],
    });

    if (!officialDef) {
      storeKeyById.set(storeDoc.id, key);
      const seller = String(storeDoc.sellerUid || '').trim();
      if (seller) {
        const nameTok = normalizeSlugToken(correctedName);
        const slugTok = normalizeSlugToken(storeDoc.slug || storeDoc.id);
        const urlTok = normalizeStoreUrlKey(storeDoc.websiteUrl);
        if (nameTok && !storeKeyBySellerAndName.has(`${seller}::${nameTok}`)) {
          storeKeyBySellerAndName.set(`${seller}::${nameTok}`, key);
        }
        if (slugTok && !storeKeyBySellerAndSlug.has(`${seller}::${slugTok}`)) {
          storeKeyBySellerAndSlug.set(`${seller}::${slugTok}`, key);
        }
        if (urlTok && !storeKeyBySellerAndUrl.has(`${seller}::${urlTok}`)) {
          storeKeyBySellerAndUrl.set(`${seller}::${urlTok}`, key);
        }
      }
    }
  }

  // 1) Bucket Firestore items into their store group (merging aliases like "Rise bowl Syifaudin" with "syifaudin")
  for (const raw of firestoreItems) {
    const officialDef = matchOfficialStore({
      slug: raw.storeSlug || raw.storeId,
      storeName: raw.storeName || raw.pimpinanName,
      storeUrl: raw.storeUrl,
    });
    if (officialDef && hiddenOfficialSlugs.has(officialDef.profile.slug)) continue;
    if (raw.storeId && hiddenStoreIds.has(raw.storeId)) continue;
    const correctedStoreName = officialDef
      ? officialDef.profile.name
      : normalizeStoreNameSpelling(raw.storeName || raw.pimpinanName);
    const seller = String(raw.sellerUid || '').trim();
    const nameTok = normalizeSlugToken(correctedStoreName);
    const slugTok = normalizeSlugToken(raw.storeSlug || raw.storeId);
    const urlTok = normalizeStoreUrlKey(raw.storeUrl);

    let key = `${raw.sellerUid || 'anon'}::${nameTok}`;
    if (officialDef) {
      key = `official:${officialDef.profile.slug}`;
    } else if (raw.storeId && storeKeyById.has(raw.storeId)) {
      key = storeKeyById.get(raw.storeId)!;
    } else if (seller && nameTok && storeKeyBySellerAndName.has(`${seller}::${nameTok}`)) {
      key = storeKeyBySellerAndName.get(`${seller}::${nameTok}`)!;
    } else if (seller && slugTok && storeKeyBySellerAndSlug.has(`${seller}::${slugTok}`)) {
      key = storeKeyBySellerAndSlug.get(`${seller}::${slugTok}`)!;
    } else if (seller && urlTok && storeKeyBySellerAndUrl.has(`${seller}::${urlTok}`)) {
      key = storeKeyBySellerAndUrl.get(`${seller}::${urlTok}`)!;
    }

    const parentStore = groupsByKey.get(key)?.fsStore;
    const resolvedStoreName = officialDef
      ? officialDef.profile.name
      : parentStore?.name || correctedStoreName;
    const normalizedItem: MarketplaceItem = {
      ...raw,
      storeName: resolvedStoreName,
      storeSlug:
        officialDef?.profile.slug ||
        parentStore?.slug ||
        normalizeSlugToken(resolvedStoreName),
      menuCategory: inferMenuCategory(raw),
      ...(officialDef
        ? {
            storeAddress: raw.storeAddress || officialDef.profile.address,
            storeHours: raw.storeHours || officialDef.profile.hours,
            storeUrl: raw.storeUrl || officialDef.profile.storeUrl,
            whatsapp: normalizeWhatsApp(raw.whatsapp || officialDef.profile.whatsapp),
            deliveryOptions:
              Array.isArray(raw.deliveryOptions) && raw.deliveryOptions.length > 0
                ? raw.deliveryOptions
                : officialDef.profile.deliveryOptions,
          }
        : {}),
    };

    const existing = groupsByKey.get(key);
    if (existing) {
      existing.fsItems.push(normalizedItem);
    } else {
      groupsByKey.set(key, { officialDef, fsItems: [normalizedItem] });
    }
  }

  // 2) Ensure every official store (e.g. Rice Bowl Syifaudin) always exists with its full catalog unless hidden/deleted
  for (const def of OFFICIAL_MARKETPLACE_STORES) {
    if (hiddenOfficialSlugs.has(def.profile.slug)) continue;
    const key = `official:${def.profile.slug}`;
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, { officialDef: def, fsItems: [] });
    }
  }

  const nowIso = new Date().toISOString();
  const result: MarketplaceStoreGroup[] = [];

  for (const [key, entry] of groupsByKey.entries()) {
    const { officialDef, fsStore, fsItems } = entry;

    if (officialDef) {
      const sample = fsItems[0];
      const storeId = fsStore?.id || officialDef.profile.slug;
      const sellerUid = fsStore?.sellerUid || sample?.sellerUid || `official-${officialDef.profile.slug}`;
      const sellerName = fsStore?.sellerName || sample?.sellerName || officialDef.profile.sellerName;
      const pimpinanName = fsStore?.commissionOrigin || sample?.pimpinanName || officialDef.profile.pimpinanName;
      const tingkat = fsStore?.tingkat || sample?.tingkat || officialDef.profile.tingkat;
      const banom = fsStore?.banom || sample?.banom || officialDef.profile.banom;
      const logoUrl =
        fsStore?.logoUrl ||
        sample?.storeLogoUrl ||
        officialDef.profile.logoUrl ||
        '';
      const bannerUrl =
        fsStore?.bannerUrl ||
        sample?.storeBannerUrl ||
        officialDef.profile.bannerUrl ||
        '';
      const coverFromFs =
        bannerUrl ||
        fsItems.find((i) => i.imageUrl && !i.imageUrl.includes('rice-bowl.arsipdepartemenppk'))?.imageUrl ||
        '';
      const commissionOrigin =
        fsStore?.commissionOrigin ||
        sample?.commissionOrigin ||
        officialDef.profile.commissionOrigin ||
        pimpinanName;
      const orderSystem: 'PO' | 'Ready' =
        fsStore?.orderSystem || sample?.orderSystem || officialDef.profile.orderSystem || 'PO';

      const matchedFsIds = new Set<string>();
      const mergedItems: MarketplaceItem[] = [];

      for (const seed of officialDef.items) {
        const seedTok = normalizeSlugToken(seed.title);
        const seedCode = normalizeSlugToken(seed.code);
        const matchedFs = fsItems.find((fi) => {
          if (matchedFsIds.has(fi.id)) return false;
          const fiTitle = normalizeSlugToken(fi.title);
          const fiCode = normalizeSlugToken(fi.code);
          return fiCode === seedCode || fiTitle === seedTok;
        });

        if (matchedFs) {
          matchedFsIds.add(matchedFs.id);
          mergedItems.push({
            ...matchedFs,
            storeId,
            storeLogoUrl: logoUrl || matchedFs.storeLogoUrl,
            storeBannerUrl: bannerUrl || matchedFs.storeBannerUrl,
            commissionOrigin,
            orderSystem,
            code: matchedFs.code || seed.code,
            storeSlug: officialDef.profile.slug,
            storeName: officialDef.profile.name,
            menuCategory: matchedFs.menuCategory || seed.menuCategory,
            productSubCategory: matchedFs.productSubCategory,
            price: Number.isFinite(matchedFs.price) && matchedFs.price > 0 ? matchedFs.price : seed.price,
            normalPrice: seed.normalPrice,
            itemsText: matchedFs.itemsText !== undefined ? matchedFs.itemsText : seed.itemsText,
            promoCode: seed.promoCode,
            promoBadge: matchedFs.promoBadge !== undefined ? matchedFs.promoBadge : seed.promoBadge,
            unit: matchedFs.unit || seed.unit,
            description: matchedFs.description !== undefined ? matchedFs.description : seed.description,
            imageUrl: matchedFs.imageUrl !== undefined ? matchedFs.imageUrl : seed.imageUrl,
            storeAddress: fsStore?.address || officialDef.profile.address,
            storeHours: fsStore?.openHours || officialDef.profile.hours,
            storeUrl: fsStore?.websiteUrl || officialDef.profile.storeUrl,
            whatsapp: normalizeWhatsApp(fsStore?.whatsapp || officialDef.profile.whatsapp),
            deliveryOptions:
              fsStore?.deliveryOptions?.length
                ? fsStore.deliveryOptions
                : officialDef.profile.deliveryOptions,
          });
        } else {
          mergedItems.push({
            id: `seed-${officialDef.profile.slug}-${seed.code}`,
            storeId,
            storeLogoUrl: logoUrl,
            storeBannerUrl: bannerUrl,
            commissionOrigin,
            orderSystem,
            code: seed.code,
            storeSlug: officialDef.profile.slug,
            menuCategory: seed.menuCategory,
            normalPrice: seed.normalPrice,
            itemsText: seed.itemsText,
            promoCode: seed.promoCode,
            isCatalogSeed: true,
            title: seed.title,
            category: officialDef.profile.category,
            price: seed.price,
            unit: seed.unit,
            status: seed.status,
            description: seed.description,
            promoBadge: seed.promoBadge,
            imageUrl: seed.imageUrl,
            storeUrl: fsStore?.websiteUrl || officialDef.profile.storeUrl,
            storeMode: 'link',
            storeName: officialDef.profile.name,
            storeAddress: fsStore?.address || officialDef.profile.address,
            storeHours: fsStore?.openHours || officialDef.profile.hours,
            prepTime: officialDef.profile.prepTime,
            deliveryOptions: fsStore?.deliveryOptions?.length
              ? fsStore.deliveryOptions
              : officialDef.profile.deliveryOptions,
            sellerUid,
            sellerName,
            pimpinanName,
            tingkat,
            banom,
            whatsapp: normalizeWhatsApp(fsStore?.whatsapp || officialDef.profile.whatsapp),
            createdAt: sample?.createdAt || nowIso,
            updatedAt: fsStore?.lastSyncedAt || sample?.updatedAt || nowIso,
          });
        }
      }

      for (const fi of fsItems) {
        if (!matchedFsIds.has(fi.id)) {
          mergedItems.push({
            ...fi,
            storeId,
            storeLogoUrl: logoUrl || fi.storeLogoUrl,
            commissionOrigin,
            orderSystem,
          });
        }
      }

      const satuanItems = mergedItems.filter((i) => inferMenuCategory(i) === 'Satuan');
      const paketItems = mergedItems.filter((i) => inferMenuCategory(i) === 'Paket');
      const promoItems = mergedItems.filter((i) => inferMenuCategory(i) === 'Promo');
      const purchasableItems = [...satuanItems, ...paketItems];
      const prices = purchasableItems.map((i) => i.price).filter((p) => Number.isFinite(p) && p > 0);
      const wa = normalizeWhatsApp(fsStore?.whatsapp || officialDef.profile.whatsapp);

      result.push({
        key,
        slug: officialDef.profile.slug,
        storeId,
        isOfficialStore: true,
        profile: {
          name: officialDef.profile.name,
          logoUrl,
          bannerUrl,
          commissionOrigin,
          orderSystem,
          pimpinanName,
          sellerUid,
          sellerName,
          tingkat,
          banom,
          location: fsStore?.location || officialDef.profile.location,
          address: fsStore?.address || officialDef.profile.address,
          hours: fsStore?.openHours || officialDef.profile.hours,
          hoursNote: fsStore?.hoursNote || officialDef.profile.hoursNote,
          whatsappDisplay: formatIndonesianPhoneDisplay(wa) || officialDef.profile.whatsappDisplay,
          whatsapp: wa,
          storeUrl: fsStore?.websiteUrl || officialDef.profile.storeUrl,
          category: fsStore?.category || officialDef.profile.category,
          deliveryOptions:
            fsStore?.deliveryOptions?.length
              ? fsStore.deliveryOptions
              : officialDef.profile.deliveryOptions,
          supportsCod:
            typeof fsStore?.supportsCod === 'boolean'
              ? fsStore.supportsCod
              : officialDef.profile.supportsCod ?? true,
          codMaxAmount:
            typeof fsStore?.codMaxAmount === 'number'
              ? fsStore.codMaxAmount
              : officialDef.profile.codMaxAmount ?? 100000,
          codAreas: fsStore?.codAreas ?? officialDef.profile.codAreas ?? '',
          poPaymentTerms: fsStore?.poPaymentTerms ?? officialDef.profile.poPaymentTerms ?? '',
          localDeliveryFee:
            typeof fsStore?.localDeliveryFee === 'number'
              ? fsStore.localDeliveryFee
              : officialDef.profile.localDeliveryFee ?? 0,
          roadshowEnabled:
            typeof fsStore?.roadshowEnabled === 'boolean'
              ? fsStore.roadshowEnabled
              : officialDef.profile.roadshowEnabled ?? false,
          paymentConfig: fsStore?.paymentConfig ?? officialDef.profile.paymentConfig,
          prepTime: officialDef.profile.prepTime,
          description: fsStore?.description || officialDef.profile.description,
          coverImageUrl: coverFromFs,
          lastSyncedAt: fsStore?.lastSyncedAt || officialDef.profile.lastSyncedAt,
        },
        items: mergedItems,
        purchasableItems,
        satuanItems,
        paketItems,
        promoItems,
        promos: officialDef.promos.filter((p) => p.active),
        minPrice: prices.length > 0 ? Math.min(...prices) : 0,
        maxPrice: prices.length > 0 ? Math.max(...prices) : 0,
        hasFirestoreRecord: Boolean(fsStore) || fsItems.length > 0,
      });
    } else if (fsStore || fsItems.length > 0) {
      const sample =
        fsItems.find((i) => i.storeAddress || i.storeHours || i.storeUrl || i.prepTime) || fsItems[0];
      const storeId =
        fsStore?.id ||
        sample?.storeId ||
        normalizeSlugToken(sample?.storeName || sample?.pimpinanName || 'toko');
      const storeName = normalizeStoreNameSpelling(
        fsStore?.name || sample?.storeName || sample?.pimpinanName || 'Toko Pimpinan'
      );
      const satuanItems = fsItems.filter((i) => inferMenuCategory(i) === 'Satuan');
      const paketItems = fsItems.filter((i) => inferMenuCategory(i) === 'Paket');
      const promoItems = fsItems.filter((i) => inferMenuCategory(i) === 'Promo');
      const purchasableItems = [...satuanItems, ...paketItems];
      const priceSource = purchasableItems.length > 0 ? purchasableItems : fsItems;
      const prices = priceSource.map((i) => i.price).filter((p) => Number.isFinite(p) && p >= 0);
      const wa = normalizeWhatsApp(fsStore?.whatsapp || sample?.whatsapp || '');
      const hasPoItem = fsItems.some((i) => i.status === 'Pre-Order');
      const orderSystem: 'PO' | 'Ready' = fsStore?.orderSystem || sample?.orderSystem || (hasPoItem ? 'PO' : 'Ready');
      const logoUrl = fsStore?.logoUrl || sample?.storeLogoUrl || '';
      const bannerUrl = fsStore?.bannerUrl || sample?.storeBannerUrl || '';
      const promosFromBadges: MarketplaceStorePromo[] = [];
      for (const fi of fsItems) {
        if (fi.promoBadge && fi.promoCode) {
          promosFromBadges.push({
            code: fi.promoCode,
            title: fi.title,
            description: fi.description || fi.promoBadge,
            type: 'fixed',
            value: 0,
            minOrder: 0,
            active: true,
            badge: fi.promoBadge,
          });
        }
      }

      const commissionOrigin =
        fsStore?.commissionOrigin ||
        sample?.commissionOrigin ||
        sample?.pimpinanName ||
        'Pimpinan IPNU IPPNU';

      result.push({
        key,
        slug: fsStore?.slug || normalizeSlugToken(storeName),
        storeId,
        isOfficialStore: false,
        profile: {
          name: storeName,
          logoUrl,
          bannerUrl,
          commissionOrigin,
          orderSystem,
          pimpinanName: sample?.pimpinanName || commissionOrigin,
          sellerUid:
            fsStore?.sellerUid ||
            sample?.sellerUid ||
            `store-${storeId || normalizeSlugToken(storeName) || 'marketplace'}`,
          sellerName: fsStore?.sellerName || sample?.sellerName || '',
          tingkat: fsStore?.tingkat || sample?.tingkat || 'PC',
          banom: fsStore?.banom || sample?.banom || 'Bersama',
          location: fsStore?.location || sample?.storeAddress || commissionOrigin,
          address: fsStore?.address || sample?.storeAddress || '',
          hours: fsStore?.openHours || sample?.storeHours || '',
          hoursNote: fsStore?.hoursNote,
          whatsappDisplay: formatIndonesianPhoneDisplay(wa),
          whatsapp: wa,
          storeUrl: fsStore?.websiteUrl || sample?.storeUrl || '',
          category: fsStore?.category || sample?.category || 'Lainnya',
          deliveryOptions:
            fsStore?.deliveryOptions?.length
              ? fsStore.deliveryOptions
              : Array.isArray(sample?.deliveryOptions)
                ? sample.deliveryOptions
                : [],
          supportsCod: typeof fsStore?.supportsCod === 'boolean' ? fsStore.supportsCod : true,
          codMaxAmount: typeof fsStore?.codMaxAmount === 'number' ? fsStore.codMaxAmount : 0,
          codAreas: fsStore?.codAreas || '',
          poPaymentTerms: fsStore?.poPaymentTerms || '',
          localDeliveryFee:
            typeof fsStore?.localDeliveryFee === 'number' ? fsStore.localDeliveryFee : 0,
          roadshowEnabled:
            typeof fsStore?.roadshowEnabled === 'boolean' ? fsStore.roadshowEnabled : false,
          paymentConfig: fsStore?.paymentConfig,
          prepTime: sample?.prepTime,
          description: fsStore?.description || sample?.description || '',
          coverImageUrl: bannerUrl || sample?.imageUrl || '',
          lastSyncedAt: fsStore?.lastSyncedAt || sample?.updatedAt,
        },
        items: fsItems.map((i) => ({
          ...i,
          storeId,
          storeLogoUrl: logoUrl || i.storeLogoUrl,
          commissionOrigin,
          orderSystem,
        })),
        purchasableItems: purchasableItems.length > 0 ? purchasableItems : fsItems,
        satuanItems,
        paketItems,
        promoItems,
        promos: promosFromBadges,
        minPrice: prices.length > 0 ? Math.min(...prices) : 0,
        maxPrice: prices.length > 0 ? Math.max(...prices) : 0,
        hasFirestoreRecord: true,
      });
    }
  }

  // Sort official featured stores (Rice Bowl Syifaudin) first, then by menu count
  return result.sort((a, b) => {
    if (a.isOfficialStore !== b.isOfficialStore) return a.isOfficialStore ? -1 : 1;
    return b.purchasableItems.length - a.purchasableItems.length;
  });
}

export function buildBidirectionalCheckoutLink(params: {
  origin?: string;
  storeSlug: string;
  itemCode?: string;
  qty?: number;
  promoCode?: string;
}): string {
  const base =
    (params.origin || (typeof window !== 'undefined' ? window.location.origin : '')).replace(
      /\/+$/,
      ''
    );
  const qs = new URLSearchParams();
  qs.set('toko', params.storeSlug);
  if (params.itemCode) qs.set('item', params.itemCode);
  if (params.qty && params.qty > 0) qs.set('qty', String(params.qty));
  if (params.promoCode) qs.set('promo', params.promoCode);
  return `${base}/marketplace?${qs.toString()}`;
}
