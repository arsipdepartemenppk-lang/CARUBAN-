import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { authFetch } from '../utils/authFetch';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { sanitizeStorePaymentConfig } from '../utils/storePaymentConfig';
import {
  inferMenuCategory,
  normalizeStoreNameSpelling,
  OFFICIAL_MARKETPLACE_STORES,
} from '../data/marketplaceStores';
import {
  normalizeWhatsApp,
  type DetectedStoreProductItem,
  type MarketplaceCategory,
  type OrderSystemType,
  type StoreDocument,
  type StoreSubItemDocument,
  type StoreSubPromoDocument,
} from '../types/marketplacePayment';

export interface SyncedStorePreviewResult {
  sourceUrl: string;
  name: string;
  logoUrl: string;
  logoSource: string;
  bannerUrl: string;
  location: string;
  address: string;
  openHours: string;
  whatsapp: string;
  orderSystem: OrderSystemType;
  category: MarketplaceCategory;
  description: string;
  items: StoreSubItemDocument[];
  promos: StoreSubPromoDocument[];
  warning?: string;
}

export function slugifyStoreId(raw: string): string {
  const base = normalizeStoreNameSpelling(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return base.length >= 4 ? base : `toko-${Date.now().toString(36)}`;
}

/**
 * Fetches and normalizes a store profile, logo (strictly separated from food/product photos),
 * Satuan/Paket items, and promos from an external store website via the app's preview proxy.
 * Sellers do not need to modify their website code or structure.
 */
export async function syncStoreFromUrl(
  rawUrl: string,
  options?: { forceRefresh?: boolean }
): Promise<SyncedStorePreviewResult> {
  const res = await authFetch('/api/marketplace/link-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: rawUrl, forceRefresh: Boolean(options?.forceRefresh) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.preview) {
    throw new Error(data?.error || 'Gagal membaca isi web toko.');
  }

  const p = data.preview;
  const correctedName = normalizeStoreNameSpelling(p.storeName || p.siteName || p.host || 'Toko');
  const nowIso = new Date().toISOString();

  // Check if URL matches an official seed profile so we enrich missing info without dropping menus
  const officialMatch = OFFICIAL_MARKETPLACE_STORES.find((def) => {
    const u = String(p.sourceUrl || rawUrl || '').toLowerCase();
    return def.profile.storeUrl && u.includes(new URL(def.profile.storeUrl).hostname.toLowerCase());
  });

  const detectedRaw: DetectedStoreProductItem[] = Array.isArray(p.detectedProducts)
    ? p.detectedProducts
    : [];

  const extractedItems: StoreSubItemDocument[] = detectedRaw
    .slice(0, 40)
    .map((dp, idx) => {
      const cat = inferMenuCategory({
        title: dp.title,
        description: dp.description,
        promoBadge: dp.promoBadge,
      });
      const menuCategory: 'Satuan' | 'Paket' = cat === 'Paket' ? 'Paket' : 'Satuan';
      return {
        id: `item-${slugifyStoreId(dp.title)}-${idx + 1}`.slice(0, 70),
        code: `${menuCategory === 'Paket' ? 'PKT' : 'STN'}-${idx + 1}`,
        title: String(dp.title || 'Produk').slice(0, 140),
        menuCategory,
        price: Math.max(0, Math.round(Number(dp.price || 0))),
        unit: String(dp.unit || (menuCategory === 'Paket' ? 'paket' : 'porsi')).slice(0, 40),
        status: dp.status || (p.suggestedStatus === 'Pre-Order' ? 'Pre-Order' : 'Tersedia'),
        imageUrl: dp.imageUrl && dp.imageUrl !== p.logoUrl ? dp.imageUrl : '',
        description: String(dp.description || '').slice(0, 500),
        promoBadge: dp.promoBadge ? String(dp.promoBadge).slice(0, 40) : '',
        updatedAt: nowIso,
      };
    });

  const items: StoreSubItemDocument[] =
    extractedItems.length > 0
      ? extractedItems
      : officialMatch
        ? officialMatch.items.map((s) => ({
            id: `item-${slugifyStoreId(s.code)}`,
            code: s.code,
            title: s.title,
            menuCategory: s.menuCategory === 'Paket' ? 'Paket' : 'Satuan',
            price: s.price,
            normalPrice: s.normalPrice,
            unit: s.unit,
            status: s.status,
            imageUrl: s.imageUrl || '',
            description: s.description,
            itemsText: s.itemsText,
            promoBadge: s.promoBadge,
            updatedAt: nowIso,
          }))
        : [];

  const promos: StoreSubPromoDocument[] = officialMatch
    ? officialMatch.promos.map((pr, idx) => ({
        id: `promo-${slugifyStoreId(pr.code || String(idx + 1))}`,
        title: pr.title,
        code: pr.code,
        type: pr.type,
        value: pr.value,
        minOrder: pr.minOrder,
        description: pr.description,
        badge: pr.badge,
        active: pr.active,
        updatedAt: nowIso,
      }))
    : [];

  // Strict separation: logoUrl is the store emblem/icon; bannerUrl is optional hero image
  const logoUrl = String(p.logoUrl || p.iconUrl || '').trim();
  const bannerUrl =
    p.bannerUrl && p.bannerUrl !== logoUrl
      ? String(p.bannerUrl)
      : p.imageUrl && p.imageUrl !== logoUrl
        ? String(p.imageUrl)
        : '';

  return {
    sourceUrl: String(p.sourceUrl || rawUrl).trim(),
    name: officialMatch ? officialMatch.profile.name : correctedName,
    logoUrl,
    logoSource: String(p.logoSource || (logoUrl ? 'auto' : 'none')),
    bannerUrl,
    location:
      officialMatch?.profile.location ||
      String(p.storeAddress || '').split(',').slice(-2).join(',').trim() ||
      'Kabupaten Cirebon',
    address: String(p.storeAddress || officialMatch?.profile.address || '').trim(),
    openHours: String(p.storeHours || officialMatch?.profile.hours || '').trim(),
    whatsapp: normalizeWhatsApp(String(p.whatsapp || officialMatch?.profile.whatsapp || '')),
    orderSystem:
      p.suggestedStatus === 'Pre-Order' || officialMatch?.profile.orderSystem === 'PO'
        ? 'PO'
        : 'Ready',
    category: (p.suggestedCategory || officialMatch?.profile.category || 'Lainnya') as MarketplaceCategory,
    description: String(p.description || officialMatch?.profile.description || '').slice(0, 500),
    items,
    promos,
    warning: data.warning,
  };
}

/**
 * Persists a unified store document to `stores/{storeId}` along with its
 * separated `items` and `promos` subcollections in Firestore.
 */
export async function saveUnifiedStoreToFirestore(input: {
  storeId?: string;
  store: Omit<StoreDocument, 'id' | 'lastSyncedAt' | 'createdAt' | 'updatedAt'>;
  items?: StoreSubItemDocument[];
  promos?: StoreSubPromoDocument[];
  preserveCreatedAt?: boolean;
}): Promise<string> {
  const nowIso = new Date().toISOString();
  const cleanStoreId = input.storeId && /^[a-zA-Z0-9_-]{4,80}$/.test(input.storeId)
    ? input.storeId
    : slugifyStoreId(input.store.slug || input.store.name);

  const correctedName = normalizeStoreNameSpelling(input.store.name).slice(0, 140);
  const clampedCodMax = Math.max(
    0,
    Math.min(100_000_000, Math.round(Number(input.store.codMaxAmount ?? 0) || 0))
  );
  const clampedLocalFee = Math.max(
    0,
    Math.min(5_000_000, Math.round(Number(input.store.localDeliveryFee ?? 0) || 0))
  );
  const cleanStoreDoc: Record<string, unknown> = {
    slug: slugifyStoreId(input.store.slug || correctedName),
    name: correctedName,
    logoUrl: String(input.store.logoUrl || '').slice(0, 120000),
    bannerUrl: String(input.store.bannerUrl || '').slice(0, 120000),
    commissionOrigin: String(input.store.commissionOrigin || 'PC IPNU IPPNU Kab. Cirebon').slice(0, 180),
    location: String(input.store.location || 'Kabupaten Cirebon').slice(0, 200),
    address: String(input.store.address || '').slice(0, 400),
    openHours: String(input.store.openHours || '').slice(0, 160),
    hoursNote: String(input.store.hoursNote || '').slice(0, 240),
    whatsapp: normalizeWhatsApp(input.store.whatsapp || '').slice(0, 30),
    orderSystem: input.store.orderSystem === 'PO' ? 'PO' : 'Ready',
    websiteUrl: String(input.store.websiteUrl || '').slice(0, 1000),
    lastSyncedAt: nowIso,
    sellerUid: String(input.store.sellerUid || auth.currentUser?.uid || '').slice(0, 160),
    sellerName: String(input.store.sellerName || '').slice(0, 140),
    tingkat: input.store.tingkat || 'PC',
    banom: input.store.banom || 'Bersama',
    category: input.store.category || 'Lainnya',
    deliveryOptions: Array.isArray(input.store.deliveryOptions)
      ? input.store.deliveryOptions.slice(0, 10)
      : [],
    supportsCod: Boolean(input.store.supportsCod ?? true),
    codMaxAmount: clampedCodMax,
    codAreas: String(input.store.codAreas || '').slice(0, 300),
    poPaymentTerms: String(input.store.poPaymentTerms || '').trim().slice(0, 500),
    localDeliveryFee: clampedLocalFee,
    roadshowEnabled: Boolean(input.store.roadshowEnabled ?? false),
    ...(input.store.paymentConfig !== undefined
      ? {
          paymentConfig: sanitizeStorePaymentConfig({
            ...input.store.paymentConfig,
            updatedAt: nowIso,
          }),
        }
      : {}),
    hidden: Boolean(input.store.hidden ?? false),
    description: String(input.store.description || '').slice(0, 800),
    ...(input.preserveCreatedAt ? {} : { createdAt: nowIso }),
    updatedAt: nowIso,
  };

  try {
    const batch = writeBatch(db);
    const storeRef = doc(db, 'stores', cleanStoreId);
    batch.set(storeRef, cleanStoreDoc, { merge: true });

    const safeItems = (input.items || []).slice(0, 50);
    for (let idx = 0; idx < safeItems.length; idx++) {
      const it = safeItems[idx];
      const itemId =
        it.id && /^[a-zA-Z0-9_-]{4,80}$/.test(it.id)
          ? it.id
          : `item-${slugifyStoreId(it.title)}-${idx + 1}`.slice(0, 70);
      const itemRef = doc(db, 'stores', cleanStoreId, 'items', itemId);
      batch.set(
        itemRef,
        {
          code: String(it.code || '').slice(0, 40),
          title: String(it.title || 'Produk').slice(0, 140),
          menuCategory: it.menuCategory === 'Paket' ? 'Paket' : 'Satuan',
          price: Math.max(0, Math.round(Number(it.price || 0))),
          ...(typeof it.normalPrice === 'number' && it.normalPrice > 0
            ? { normalPrice: Math.round(it.normalPrice) }
            : {}),
          unit: String(it.unit || 'pcs').slice(0, 40),
          status: it.status || 'Tersedia',
          imageUrl: String(it.imageUrl || '').slice(0, 120000),
          description: String(it.description || '').slice(0, 500),
          itemsText: String(it.itemsText || '').slice(0, 300),
          promoBadge: String(it.promoBadge || '').slice(0, 40),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    const safePromos = (input.promos || []).slice(0, 20);
    for (let idx = 0; idx < safePromos.length; idx++) {
      const pr = safePromos[idx];
      const promoId =
        pr.id && /^[a-zA-Z0-9_-]{4,80}$/.test(pr.id)
          ? pr.id
          : `promo-${slugifyStoreId(pr.code || pr.title || String(idx + 1))}`.slice(0, 70);
      const promoRef = doc(db, 'stores', cleanStoreId, 'promos', promoId);
      batch.set(
        promoRef,
        {
          title: String(pr.title || 'Promo Toko').slice(0, 140),
          code: String(pr.code || '').toUpperCase().slice(0, 40),
          type: pr.type === 'percent' || pr.type === 'shipping' ? pr.type : 'fixed',
          value: Math.max(0, Math.round(Number(pr.value || 0))),
          minOrder: Math.max(0, Math.round(Number(pr.minOrder || 0))),
          description: String(pr.description || '').slice(0, 300),
          badge: String(pr.badge || '').slice(0, 40),
          active: Boolean(pr.active),
          updatedAt: nowIso,
        },
        { merge: true }
      );
    }

    await batch.commit();
    return cleanStoreId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `stores/${cleanStoreId}`, auth);
    throw err;
  }
}

/**
 * Loads bounded unified stores directory from Firestore `stores` collection.
 */
export async function fetchUnifiedStoresFromFirestore(maxCount = 50): Promise<StoreDocument[]> {
  try {
    const snap = await getDocs(query(collection(db, 'stores'), limit(maxCount)));
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<StoreDocument, 'id'>),
    }));
  } catch {
    return [];
  }
}

/**
 * On-demand loader for a single store's subcollections (`items` & `promos`).
 */
export async function fetchStoreSubcollections(storeId: string): Promise<{
  items: StoreSubItemDocument[];
  promos: StoreSubPromoDocument[];
}> {
  if (!storeId || !/^[a-zA-Z0-9_-]{4,80}$/.test(storeId)) {
    return { items: [], promos: [] };
  }
  try {
    const [itemsSnap, promosSnap] = await Promise.all([
      getDocs(query(collection(db, 'stores', storeId, 'items'), limit(60))),
      getDocs(query(collection(db, 'stores', storeId, 'promos'), limit(25))),
    ]);
    return {
      items: itemsSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StoreSubItemDocument, 'id'>),
      })),
      promos: promosSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StoreSubPromoDocument, 'id'>),
      })),
    };
  } catch {
    return { items: [], promos: [] };
  }
}

/**
 * Deletes a store document (`stores/{storeId}`), its `items` and `promos` subcollections,
 * and all linked `marketplace_items` documents in bounded batches.
 * If `markHiddenFallback` is true (for official built-in catalog stores), persists a
 * `hidden: true` flag on `stores/{storeId}` so the built-in store stays removed across reloads.
 */
export async function deleteUnifiedStoreFromFirestore(params: {
  storeId?: string;
  marketplaceItemIds?: string[];
  markHidden?: {
    store: Omit<StoreDocument, 'id' | 'lastSyncedAt' | 'createdAt' | 'updatedAt'>;
  };
}): Promise<{ deletedItemsCount: number; deletedStoreDoc: boolean }> {
  const cleanStoreId =
    params.storeId && /^[a-zA-Z0-9_-]{4,80}$/.test(params.storeId) ? params.storeId : '';
  const realItemIds = Array.from(
    new Set(
      (params.marketplaceItemIds || []).filter(
        (id) => Boolean(id) && !id.startsWith('seed-')
      )
    )
  );

  let deletedItemsCount = 0;
  let deletedStoreDoc = false;

  // 1) Delete linked marketplace_items documents in chunks of 40
  for (let i = 0; i < realItemIds.length; i += 40) {
    const chunk = realItemIds.slice(i, i + 40);
    const batch = writeBatch(db);
    for (const itemId of chunk) {
      batch.delete(doc(db, 'marketplace_items', itemId));
    }
    try {
      await batch.commit();
      deletedItemsCount += chunk.length;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `marketplace_items/${chunk[0]}`, auth);
      throw err;
    }
  }

  // 2) Delete subcollections items & promos under stores/{storeId}
  if (cleanStoreId) {
    try {
      const [itemsSnap, promosSnap] = await Promise.all([
        getDocs(query(collection(db, 'stores', cleanStoreId, 'items'), limit(100))),
        getDocs(query(collection(db, 'stores', cleanStoreId, 'promos'), limit(50))),
      ]);
      const refs = [...itemsSnap.docs.map((d) => d.ref), ...promosSnap.docs.map((d) => d.ref)];
      for (let i = 0; i < refs.length; i += 40) {
        const batch = writeBatch(db);
        for (const ref of refs.slice(i, i + 40)) {
          batch.delete(ref);
        }
        await batch.commit();
      }
    } catch {
      // Non-fatal if store document doesn't exist yet or has no subcollections
    }

    // 3) Either mark built-in official store as hidden or delete stores/{storeId}
    if (params.markHidden) {
      const nowIso = new Date().toISOString();
      const s = params.markHidden.store;
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'stores', cleanStoreId),
        {
          slug: slugifyStoreId(s.slug || s.name),
          name: normalizeStoreNameSpelling(s.name).slice(0, 140),
          commissionOrigin: String(s.commissionOrigin || 'PC IPNU IPPNU Kab. Cirebon').slice(0, 180),
          location: String(s.location || 'Kabupaten Cirebon').slice(0, 200),
          openHours: String(s.openHours || '').slice(0, 160),
          whatsapp: normalizeWhatsApp(s.whatsapp || '').slice(0, 30),
          orderSystem: s.orderSystem === 'PO' ? 'PO' : 'Ready',
          websiteUrl: String(s.websiteUrl || '').slice(0, 1000),
          lastSyncedAt: nowIso,
          sellerUid: String(s.sellerUid || auth.currentUser?.uid || '').slice(0, 160),
          sellerName: String(s.sellerName || '').slice(0, 140),
          tingkat: s.tingkat || 'PC',
          banom: s.banom || 'Bersama',
          category: s.category || 'Lainnya',
          hidden: true,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      try {
        await batch.commit();
        deletedStoreDoc = true;
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `stores/${cleanStoreId}`, auth);
        throw err;
      }
    } else {
      try {
        const batch = writeBatch(db);
        batch.delete(doc(db, 'stores', cleanStoreId));
        await batch.commit();
        deletedStoreDoc = true;
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `stores/${cleanStoreId}`, auth);
        throw err;
      }
    }
  }

  return { deletedItemsCount, deletedStoreDoc };
}
