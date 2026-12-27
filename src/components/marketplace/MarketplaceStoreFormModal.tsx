import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Globe,
  ImagePlus,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { addDoc, collection, deleteField, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { uploadMedia } from '../../utils/uploadUtils';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import {
  StorefrontHomepagePreview,
  MarketplaceImage,
  extractHostname,
  looksLikeWebpageUrl,
  normalizeStoreInputUrl,
  primeStorePreviewCache,
} from './MarketplaceImage';
import { StoreLogoAvatar } from './StoreLogoAvatar';
import { StorePaymentConfigSection } from './StorePaymentConfigSection';
import { saveUnifiedStoreToFirestore, slugifyStoreId } from '../../services/marketplaceStoreSync';
import { inferMenuCategory, normalizeStoreNameSpelling, type MarketplaceStoreGroup } from '../../data/marketplaceStores';
import { sanitizeStorePaymentConfig } from '../../utils/storePaymentConfig';
import { isDeveloperRole } from '../../utils/rbac';
import {
  MANUAL_DELIVERY_OPTIONS,
  formatRupiah,
  isSafeHttpUrl,
  normalizeWhatsApp,
  type DetectedStoreProductItem,
  type MarketplaceBanom,
  type MarketplaceCategory,
  type MarketplaceItem,
  type MarketplaceProductVariant,
  type MarketplaceStatus,
  type MarketplaceTingkat,
  type StoreDocument,
  type StoreMode,
  type StorePaymentConfig,
} from '../../types/marketplacePayment';

const CATEGORIES: MarketplaceCategory[] = [
  'Atribut & Seragam',
  'Buku & Modul',
  'Jasa Desain & Media',
  'Merchandise',
  'Konsumsi & Katering',
  'Lainnya',
];

const STATUS_OPTIONS: MarketplaceStatus[] = ['Tersedia', 'Pre-Order', 'Habis'];
const TINGKAT_OPTIONS: MarketplaceTingkat[] = ['PC', 'PAC', 'PK', 'PR'];
const BANOM_OPTIONS: MarketplaceBanom[] = ['IPNU', 'IPPNU', 'Bersama'];
const UNIT_SUGGESTIONS = ['pcs', 'porsi', 'paket', 'cup', 'box', 'butir', 'eksemplar', 'project'];
const PROMO_HIGHLIGHTS = [
  'Best Seller',
  'Favorit',
  'Homemade',
  'Halal',
  'Pre-Order',
  'Promo Paket',
  'Terlaris',
  'Pedas Manis',
  'Segar',
];

type ExtendedDetectedProduct = DetectedStoreProductItem & {
  variants?: Array<{ name: string; priceDelta: number; stock?: number }>;
};

const isSafeImageUrl = (url?: string): boolean => {
  const s = (url || '').trim();
  if (!s) return false;
  if (s.startsWith('/uploads/') || s.startsWith('/api/media/')) {
    return !s.includes('..');
  }
  return isSafeHttpUrl(s);
};

interface VariantDraft {
  name: string;
  priceDelta: string;
  stock: string;
}

interface FormState {
  storeMode: StoreMode;
  title: string;
  category: MarketplaceCategory;
  price: string;
  unit: string;
  stock: string;
  minOrder: string;
  status: MarketplaceStatus;
  description: string;
  imageUrl: string;
  galleryUrls: string[];
  storeUrl: string;
  storeName: string;
  logoUrl: string;
  logoSource: string;
  bannerUrl: string;
  commissionOrigin: string;
  orderSystem: 'PO' | 'Ready';
  storeAddress: string;
  storeHours: string;
  prepTime: string;
  deliveryOptions: string[];
  supportsCod: boolean;
  codMaxAmount: string;
  codAreas: string;
  poPaymentTerms: string;
  localDeliveryFee: string;
  roadshowEnabled: boolean;
  paymentConfig: StorePaymentConfig;
  variants: VariantDraft[];
  promoBadge: string;
  sellerName: string;
  pimpinanName: string;
  tingkat: MarketplaceTingkat;
  banom: MarketplaceBanom;
  whatsapp: string;
}

const createEmptyForm = (): FormState => ({
  storeMode: 'link',
  title: '',
  category: 'Atribut & Seragam',
  price: '',
  unit: 'pcs',
  stock: '',
  minOrder: '1',
  status: 'Tersedia',
  description: '',
  imageUrl: '',
  galleryUrls: [],
  storeUrl: '',
  storeName: '',
  logoUrl: '',
  logoSource: '',
  bannerUrl: '',
  commissionOrigin: '',
  orderSystem: 'PO',
  storeAddress: '',
  storeHours: '',
  prepTime: '',
  deliveryOptions: [
    'Ambil di Sekretariat',
    'Ambil di Toko / Rumah Penjual',
    'Kurir Lokal (Pesan-Antar)',
  ],
  supportsCod: true,
  codMaxAmount: '100000',
  codAreas: '',
  poPaymentTerms: '',
  localDeliveryFee: '0',
  roadshowEnabled: false,
  paymentConfig: {
    qrisMerchantName: '',
    qrisPayload: '',
    qrisImageUrl: '',
    bankAccounts: [],
    eWallets: [],
    instructions: '',
  },
  variants: [],
  promoBadge: '',
  sellerName: '',
  pimpinanName: '',
  tingkat: 'PAC',
  banom: 'Bersama',
  whatsapp: '',
});

interface MarketplaceStoreFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: () => void;
  editingItem: MarketplaceItem | null;
  presetStore?: MarketplaceStoreGroup | null;
  initialStoreMode?: StoreMode;
  isDeveloper?: boolean;
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  userData: Record<string, any> | null;
  role: string | null | undefined;
  canSell: boolean;
}

export const MarketplaceStoreFormModal: React.FC<MarketplaceStoreFormModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  editingItem,
  presetStore = null,
  initialStoreMode,
  isDeveloper: isDeveloperProp,
  user,
  userData,
  role,
  canSell,
}) => {
  const isDev = Boolean(isDeveloperProp ?? isDeveloperRole(role, user?.email));
  const { showToast } = useToast();
  const isFetchingRef = useRef(false);
  const editingItemRef = useRef<MarketplaceItem | null>(editingItem);
  const userDataRef = useRef<Record<string, any> | null>(userData);
  const formContainerRef = useRef<HTMLFormElement | null>(null);
  const hydratedStoreIdRef = useRef<string | null>(null);
  const hydratedStoreSellerUidRef = useRef<string | null>(null);
  const hydratedStoreExistsRef = useRef<boolean>(false);

  editingItemRef.current = editingItem;
  userDataRef.current = userData;

  const [form, setForm] = useState<FormState>(createEmptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [isBulkImporting, setIsBulkImporting] = useState(false);
  const [isHydratingStore, setIsHydratingStore] = useState(false);
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingGallery, setIsUploadingGallery] = useState(false);
  const [previewNotice, setPreviewNotice] = useState('');
  const [previewNoticeTone, setPreviewNoticeTone] = useState<'success' | 'warning' | 'error'>('success');
  const [formError, setFormError] = useState('');
  const [detectedProducts, setDetectedProducts] = useState<ExtendedDetectedProduct[]>([]);
  const [selectedDetectedIndex, setSelectedDetectedIndex] = useState<number | null>(null);
  const [selectedDetectedIndices, setSelectedDetectedIndices] = useState<number[]>([]);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [keepOpenForMore, setKeepOpenForMore] = useState(false);

  const editingItemId = editingItem?.id ?? null;
  const currentUid = user?.uid ?? null;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setPreviewNotice('');
    setPreviewNoticeTone('success');
    setFormError('');
    setDetectedProducts([]);
    setSelectedDetectedIndex(null);
    setSelectedDetectedIndices([]);
    setImportProgress(null);
    setKeepOpenForMore(false);
    hydratedStoreIdRef.current = null;
    hydratedStoreSellerUidRef.current = null;
    hydratedStoreExistsRef.current = false;

    const currentItem = editingItemRef.current;
    const currentUserData = userDataRef.current;

    if (currentItem) {
      const hasLink = Boolean(
        currentItem.storeUrl ||
          (currentItem.imageUrl && looksLikeWebpageUrl(currentItem.imageUrl))
      );
      const inferredMode: StoreMode =
        currentItem.storeMode === 'manual' ? 'manual' : hasLink ? 'link' : 'manual';

      setForm({
        storeMode: inferredMode,
        title: currentItem.title || '',
        category: currentItem.category || 'Atribut & Seragam',
        price: String(currentItem.price ?? ''),
        unit: currentItem.unit || 'pcs',
        stock: currentItem.stock !== undefined ? String(currentItem.stock) : '',
        minOrder: currentItem.minOrder !== undefined ? String(currentItem.minOrder) : '1',
        status: currentItem.status || 'Tersedia',
        description: currentItem.description || '',
        imageUrl: currentItem.imageUrl || '',
        galleryUrls: Array.isArray(currentItem.galleryUrls) ? currentItem.galleryUrls : [],
        storeUrl: currentItem.storeUrl || '',
        storeName: currentItem.storeName || '',
        logoUrl: currentItem.storeLogoUrl || '',
        logoSource: currentItem.storeLogoUrl ? 'saved' : '',
        bannerUrl: currentItem.storeBannerUrl || '',
        commissionOrigin: currentItem.commissionOrigin || currentItem.pimpinanName || '',
        orderSystem:
          currentItem.orderSystem || (currentItem.status === 'Pre-Order' ? 'PO' : 'Ready'),
        storeAddress: currentItem.storeAddress || '',
        storeHours: currentItem.storeHours || '',
        prepTime: currentItem.prepTime || '',
        deliveryOptions:
          Array.isArray(currentItem.deliveryOptions) && currentItem.deliveryOptions.length > 0
            ? currentItem.deliveryOptions
            : ['Ambil di Sekretariat', 'Ambil di Toko / Rumah Penjual', 'Kurir Lokal (Pesan-Antar)'],
        supportsCod: true,
        codMaxAmount: '100000',
        codAreas: '',
        poPaymentTerms: '',
        localDeliveryFee: '0',
        roadshowEnabled: Boolean(
          currentItem.deliveryOptions?.includes('Titip Drop Roadshow')
        ),
        paymentConfig: {
          qrisMerchantName: '',
          qrisPayload: '',
          qrisImageUrl: '',
          bankAccounts: [],
          eWallets: [],
          instructions: '',
        },
        variants: Array.isArray(currentItem.variants)
          ? currentItem.variants.map((v) => ({
              name: v.name || '',
              priceDelta: String(v.priceDelta ?? 0),
              stock: v.stock !== undefined ? String(v.stock) : '',
            }))
          : [],
        promoBadge: currentItem.promoBadge || '',
        sellerName: currentItem.sellerName || '',
        pimpinanName: currentItem.pimpinanName || '',
        tingkat: currentItem.tingkat || 'PAC',
        banom: currentItem.banom || 'Bersama',
        whatsapp: currentItem.whatsapp || '',
      });

      const candidateStoreId =
        currentItem.storeId && /^[a-zA-Z0-9_-]{4,80}$/.test(currentItem.storeId)
          ? currentItem.storeId
          : slugifyStoreId(currentItem.storeName || currentItem.pimpinanName || '');

      if (candidateStoreId && /^[a-zA-Z0-9_-]{4,80}$/.test(candidateStoreId)) {
        setIsHydratingStore(true);
        getDoc(doc(db, 'stores', candidateStoreId))
          .then((snap) => {
            if (cancelled || !snap.exists()) return;
            const sd = snap.data() as Omit<StoreDocument, 'id'>;
            hydratedStoreIdRef.current = snap.id;
            hydratedStoreSellerUidRef.current = sd.sellerUid || null;
            hydratedStoreExistsRef.current = true;
            setForm((prev) => {
              const mergedDelivery =
                Array.isArray(sd.deliveryOptions) && sd.deliveryOptions.length > 0
                  ? sd.deliveryOptions.slice(0, 6)
                  : prev.deliveryOptions;
              const roadshow =
                sd.roadshowEnabled !== undefined
                  ? Boolean(sd.roadshowEnabled)
                  : mergedDelivery.includes('Titip Drop Roadshow');
              const finalDelivery = roadshow
                ? Array.from(new Set([...mergedDelivery, 'Titip Drop Roadshow'])).slice(0, 6)
                : mergedDelivery;
              return {
                ...prev,
                storeName: prev.storeName || sd.name || '',
                logoUrl: sd.logoUrl || prev.logoUrl,
                logoSource: sd.logoUrl ? 'saved' : prev.logoSource,
                bannerUrl: sd.bannerUrl || prev.bannerUrl,
                commissionOrigin: sd.commissionOrigin || prev.commissionOrigin,
                orderSystem:
                  sd.orderSystem === 'PO' || sd.orderSystem === 'Ready'
                    ? sd.orderSystem
                    : prev.orderSystem,
                storeAddress: prev.storeAddress || sd.address || sd.location || '',
                storeHours: prev.storeHours || sd.openHours || '',
                storeUrl: prev.storeUrl || sd.websiteUrl || '',
                deliveryOptions: finalDelivery,
                supportsCod:
                  sd.supportsCod !== undefined ? Boolean(sd.supportsCod) : prev.supportsCod,
                codMaxAmount:
                  sd.codMaxAmount !== undefined && Number.isFinite(Number(sd.codMaxAmount))
                    ? String(Math.max(0, Math.round(Number(sd.codMaxAmount))))
                    : prev.codMaxAmount,
                codAreas: sd.codAreas !== undefined ? String(sd.codAreas || '') : prev.codAreas,
                poPaymentTerms:
                  sd.poPaymentTerms !== undefined ? String(sd.poPaymentTerms || '') : prev.poPaymentTerms,
                localDeliveryFee:
                  sd.localDeliveryFee !== undefined && Number.isFinite(Number(sd.localDeliveryFee))
                    ? String(Math.max(0, Math.round(Number(sd.localDeliveryFee))))
                    : prev.localDeliveryFee,
                roadshowEnabled: roadshow,
                paymentConfig: sd.paymentConfig
                  ? sanitizeStorePaymentConfig(sd.paymentConfig)
                  : prev.paymentConfig,
              };
            });
          })
          .catch(() => {
            // Keep item defaults if store document cannot be read
          })
          .finally(() => {
            if (!cancelled) setIsHydratingStore(false);
          });
      }
    } else {
      const defaultTingkat: MarketplaceTingkat =
        role === 'PC' || role === 'admin' || role === 'developer'
          ? 'PC'
          : role === 'PAC'
            ? 'PAC'
            : role === 'PK'
              ? 'PK'
              : 'PR';
      const defaultBanom: MarketplaceBanom =
        currentUserData?.banom === 'IPNU' || currentUserData?.banom === 'IPPNU'
          ? currentUserData.banom
          : 'Bersama';

      if (presetStore) {
        hydratedStoreIdRef.current = presetStore.storeId || presetStore.slug || null;
        hydratedStoreSellerUidRef.current = presetStore.profile.sellerUid || null;
        hydratedStoreExistsRef.current = Boolean(presetStore.hasFirestoreRecord);
        const p = presetStore.profile;
        setForm({
          ...createEmptyForm(),
          storeMode: p.storeUrl ? 'link' : 'manual',
          category: p.category || 'Lainnya',
          storeUrl: p.storeUrl || '',
          storeName: p.name || '',
          logoUrl: p.logoUrl || '',
          logoSource: p.logoUrl ? 'saved' : '',
          bannerUrl: p.bannerUrl || '',
          commissionOrigin: p.commissionOrigin || p.pimpinanName || '',
          orderSystem: p.orderSystem || 'Ready',
          storeAddress: p.address || p.location || '',
          storeHours: p.hours || '',
          deliveryOptions:
            Array.isArray(p.deliveryOptions) && p.deliveryOptions.length > 0
              ? p.deliveryOptions
              : ['Ambil di Sekretariat', 'Ambil di Toko / Rumah Penjual', 'Kurir Lokal (Pesan-Antar)'],
          supportsCod: p.supportsCod ?? true,
          codMaxAmount: String(Math.max(0, Math.round(Number(p.codMaxAmount ?? 100000)))),
          codAreas: p.codAreas || '',
          poPaymentTerms: p.poPaymentTerms || '',
          localDeliveryFee: String(Math.max(0, Math.round(Number(p.localDeliveryFee ?? 0)))),
          roadshowEnabled: Boolean(p.roadshowEnabled),
          paymentConfig: p.paymentConfig
            ? sanitizeStorePaymentConfig(p.paymentConfig)
            : createEmptyForm().paymentConfig,
          sellerName: p.sellerName || currentUserData?.displayName || user?.displayName || '',
          pimpinanName: p.pimpinanName || p.commissionOrigin || currentUserData?.asalPimpinan || '',
          tingkat: p.tingkat || defaultTingkat,
          banom: p.banom || defaultBanom,
          whatsapp: p.whatsapp || currentUserData?.phoneNumber || currentUserData?.noHp || '',
        });
      } else {
        const defaultPimpinan =
          currentUserData?.asalPimpinan || (isDev ? 'Unit Usaha Developer' : '');
        setForm({
          ...createEmptyForm(),
          storeMode: initialStoreMode || 'link',
          sellerName: currentUserData?.displayName || user?.displayName || '',
          pimpinanName: defaultPimpinan,
          commissionOrigin: defaultPimpinan,
          tingkat: defaultTingkat,
          banom: defaultBanom,
          whatsapp: currentUserData?.phoneNumber || currentUserData?.noHp || '',
        });
      }
      setIsHydratingStore(false);
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen, editingItemId, presetStore?.storeId, initialStoreMode, isDev, currentUid, role]);

  if (!isOpen) return null;

  const mapVariantsDraft = (
    raw?: Array<{ name: string; priceDelta: number; stock?: number }>
  ): VariantDraft[] => {
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((v) => v && typeof v.name === 'string' && v.name.trim())
      .slice(0, 12)
      .map((v) => ({
        name: v.name.trim().slice(0, 60),
        priceDelta: String(Math.round(Number(v.priceDelta) || 0)),
        stock: v.stock !== undefined ? String(v.stock) : '',
      }));
  };

  const applyDetectedProduct = (prod: ExtendedDetectedProduct, idx: number) => {
    setSelectedDetectedIndex(idx);
    const validCat = CATEGORIES.includes(prod.category as MarketplaceCategory)
      ? (prod.category as MarketplaceCategory)
      : form.category;
    const mappedVariants = mapVariantsDraft(prod.variants);

    setForm((prev) => ({
      ...prev,
      title: prod.title.slice(0, 160),
      category: validCat,
      price: prod.price !== undefined ? String(prod.price) : prev.price,
      unit: prod.unit || prev.unit,
      status: prod.status || prev.status,
      description: prod.description ? prod.description.slice(0, 2000) : prev.description,
      imageUrl: prod.imageUrl && isSafeImageUrl(prod.imageUrl) ? prod.imageUrl : '',
      promoBadge: prod.promoBadge ? prod.promoBadge.slice(0, 40) : prev.promoBadge,
      variants: mappedVariants.length > 0 ? mappedVariants : prev.variants,
    }));
    showToast(`Produk "${prod.title}" diisikan ke formulir.`, 'success');
  };

  const toggleDetectedSelection = (idx: number) => {
    setSelectedDetectedIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
    );
  };

  const tryDirectBrowserStorePreview = async (
    targetUrl: string
  ): Promise<{ title?: string; description?: string; imageUrl?: string; storeName?: string } | null> => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 4500);
      try {
        const resp = await fetch(targetUrl, {
          method: 'GET',
          mode: 'cors',
          credentials: 'omit',
          signal: controller.signal,
        });
        if (!resp.ok) return null;
        const ct = String(resp.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('text/html') && !ct.includes('application/xhtml')) return null;
        const html = (await resp.text()).slice(0, 300_000);
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const readMeta = (sel: string) =>
          doc.querySelector(sel)?.getAttribute('content')?.trim() || '';
        const title =
          readMeta('meta[property="og:title"]') ||
          readMeta('meta[name="twitter:title"]') ||
          doc.querySelector('title')?.textContent?.trim() ||
          '';
        const description =
          readMeta('meta[property="og:description"]') ||
          readMeta('meta[name="description"]') ||
          '';
        const siteName = readMeta('meta[property="og:site_name"]') || '';
        const rawImage =
          readMeta('meta[property="og:image"]') ||
          readMeta('meta[name="twitter:image"]') ||
          '';
        let imageUrl = '';
        if (rawImage) {
          try {
            const abs = new URL(rawImage, targetUrl).toString();
            if (isSafeImageUrl(abs)) imageUrl = abs;
          } catch {
            // ignore invalid og:image
          }
        }
        if (!title && !description && !imageUrl && !siteName) return null;
        return {
          title: title || undefined,
          description: description || undefined,
          imageUrl: imageUrl || undefined,
          storeName: siteName || (title ? title.split(/[|\-–—]/)[0]?.trim() : undefined),
        };
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      return null;
    }
  };

  const fetchStorePreview = async (rawUrl: string, forceFillAll = false) => {
    if (isFetchingRef.current) return;
    const normalized = normalizeStoreInputUrl(rawUrl);
    if (!normalized || normalized.startsWith('/')) {
      if (rawUrl.trim()) {
        showToast('URL toko tidak valid. Gunakan format https://...', 'error');
      }
      return;
    }

    isFetchingRef.current = true;
    setIsFetchingPreview(true);
    setPreviewNotice('');
    setPreviewNoticeTone('success');
    try {
      const res = await authFetch('/api/marketplace/link-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized, forceRefresh: forceFillAll }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data.preview) {
        setPreviewNoticeTone('error');
        setPreviewNotice(data?.error || 'Tidak dapat membaca halaman dari link toko ini.');
        return;
      }

      let p = data.preview;
      const detected: ExtendedDetectedProduct[] = Array.isArray(p.detectedProducts)
        ? p.detectedProducts
        : [];
      setDetectedProducts(detected);
      setSelectedDetectedIndices(detected.slice(0, 50).map((_, idx) => idx));

      let recoveredViaBrowser = false;
      if (data.partial && !p.title && !p.imageUrl && detected.length === 0) {
        const directMeta = await tryDirectBrowserStorePreview(normalized);
        if (directMeta) {
          recoveredViaBrowser = true;
          p = {
            ...p,
            title: directMeta.title || p.title,
            description: directMeta.description || p.description,
            imageUrl: directMeta.imageUrl || p.imageUrl,
            storeName: directMeta.storeName || p.storeName,
          };
        }
      }

      if (!p.isDirectImage) {
        primeStorePreviewCache(p.sourceUrl || normalized, {
          sourceUrl: p.sourceUrl || normalized,
          imageUrl: isSafeHttpUrl(p.imageUrl) ? p.imageUrl : '',
          proxiedImageUrl: typeof p.proxiedImageUrl === 'string' ? p.proxiedImageUrl : '',
          iconUrl: isSafeHttpUrl(p.iconUrl) ? p.iconUrl : '',
          faviconUrl: isSafeHttpUrl(p.faviconUrl) ? p.faviconUrl : '',
          host: String(p.host || extractHostname(normalized)),
          siteName: String(p.siteName || extractHostname(normalized)),
          storeName: typeof p.storeName === 'string' ? p.storeName : undefined,
          platformName: String(p.platformName || 'Website Toko'),
          title: String(p.title || ''),
          description: String(p.description || ''),
          price: typeof p.price === 'number' ? p.price : undefined,
          whatsapp: typeof p.whatsapp === 'string' ? p.whatsapp : undefined,
          storeAddress: typeof p.storeAddress === 'string' ? p.storeAddress : undefined,
          storeHours: typeof p.storeHours === 'string' ? p.storeHours : undefined,
          suggestedCategory: typeof p.suggestedCategory === 'string' ? p.suggestedCategory : undefined,
          suggestedUnit: typeof p.suggestedUnit === 'string' ? p.suggestedUnit : undefined,
          suggestedStatus: p.suggestedStatus === 'Pre-Order' ? 'Pre-Order' : 'Tersedia',
          homepageLinks: Array.isArray(p.homepageLinks) ? p.homepageLinks : [],
          detectedProducts: detected,
          iframeAllowed: Boolean(p.iframeAllowed),
        });
      }

      const firstProd = detected[0];
      const nextCat =
        (firstProd?.category && CATEGORIES.includes(firstProd.category as MarketplaceCategory)
          ? (firstProd.category as MarketplaceCategory)
          : null) ||
        (p.suggestedCategory && CATEGORIES.includes(p.suggestedCategory as MarketplaceCategory)
          ? (p.suggestedCategory as MarketplaceCategory)
          : null);

      const shouldFill = (currentVal: string) => forceFillAll || !currentVal.trim();

      setForm((prev) => {
        const nextTitle = firstProd?.title
          ? shouldFill(prev.title)
            ? firstProd.title
            : prev.title
          : shouldFill(prev.title) && p.title
            ? String(p.title).slice(0, 160)
            : prev.title;

        const nextPrice =
          firstProd?.price !== undefined
            ? shouldFill(prev.price)
              ? String(firstProd.price)
              : prev.price
            : shouldFill(prev.price) && p.price
              ? String(p.price)
              : prev.price;

        const nextDesc = firstProd?.description
          ? shouldFill(prev.description)
            ? firstProd.description
            : prev.description
          : shouldFill(prev.description) && p.description
            ? String(p.description).slice(0, 2000)
            : prev.description;

        const candidateImg =
          firstProd?.imageUrl || p.imageUrl || (p.isDirectImage ? normalized : '');
        const resolvedImg =
          candidateImg && isSafeImageUrl(candidateImg) ? candidateImg : prev.imageUrl;

        const incomingGallery: string[] = Array.isArray(p.galleryUrls)
          ? p.galleryUrls
              .filter((u: unknown): u is string => typeof u === 'string' && isSafeImageUrl(u))
              .filter((u: string) => u !== resolvedImg)
              .slice(0, 4)
          : [];

        const incomingDelivery: string[] = Array.isArray(p.deliveryOptions)
          ? p.deliveryOptions
              .filter((d: unknown): d is string => typeof d === 'string' && d.trim().length > 0)
              .slice(0, 6)
          : [];

        const incomingVariants = mapVariantsDraft(firstProd?.variants);

        const extractedLogo = String(p.logoUrl || p.iconUrl || '').trim();
        const safeLogo = extractedLogo && isSafeImageUrl(extractedLogo) ? extractedLogo : '';
        const extractedBanner =
          p.bannerUrl && String(p.bannerUrl) !== safeLogo && isSafeImageUrl(String(p.bannerUrl))
            ? String(p.bannerUrl)
            : '';

        return {
          ...prev,
          storeMode: p.isDirectImage ? prev.storeMode : 'link',
          storeUrl: p.isDirectImage ? prev.storeUrl : p.sourceUrl || normalized,
          storeName:
            shouldFill(prev.storeName) && p.storeName
              ? normalizeStoreNameSpelling(String(p.storeName)).slice(0, 140)
              : prev.storeName,
          logoUrl: (forceFillAll || !prev.logoUrl) && safeLogo ? safeLogo : prev.logoUrl,
          logoSource:
            (forceFillAll || !prev.logoUrl) && safeLogo
              ? String(p.logoSource || 'auto')
              : prev.logoSource,
          bannerUrl: (forceFillAll || !prev.bannerUrl) && extractedBanner ? extractedBanner : prev.bannerUrl,
          orderSystem: p.suggestedStatus === 'Pre-Order' ? 'PO' : prev.orderSystem,
          storeAddress:
            shouldFill(prev.storeAddress) && p.storeAddress
              ? String(p.storeAddress).slice(0, 300)
              : prev.storeAddress,
          storeHours:
            shouldFill(prev.storeHours) && p.storeHours
              ? String(p.storeHours).slice(0, 80)
              : prev.storeHours,
          whatsapp:
            shouldFill(prev.whatsapp) && p.whatsapp
              ? String(p.whatsapp).slice(0, 30)
              : prev.whatsapp,
          category: nextCat || prev.category,
          unit: firstProd?.unit || p.suggestedUnit || prev.unit,
          status:
            firstProd?.status ||
            (p.suggestedStatus === 'Pre-Order' ? 'Pre-Order' : prev.status),
          title: nextTitle.slice(0, 160),
          price: nextPrice,
          description: nextDesc.slice(0, 2000),
          promoBadge: firstProd?.promoBadge
            ? String(firstProd.promoBadge).slice(0, 40)
            : prev.promoBadge,
          imageUrl: resolvedImg,
          galleryUrls:
            (forceFillAll || prev.galleryUrls.length === 0) && incomingGallery.length > 0
              ? incomingGallery
              : prev.galleryUrls,
          deliveryOptions:
            forceFillAll && incomingDelivery.length > 0 ? incomingDelivery : prev.deliveryOptions,
          variants:
            (forceFillAll || prev.variants.length === 0) && incomingVariants.length > 0
              ? incomingVariants
              : prev.variants,
        };
      });

      if (detected.length > 0) {
        setSelectedDetectedIndex(0);
        setPreviewNoticeTone('success');
        setPreviewNotice(
          `Ditemukan ${detected.length} produk/menu dari link toko, galeri, dan profil toko siap diimpor.`
        );
        showToast(`${detected.length} produk dari link toko siap digunakan!`, 'success');
      } else if (p.title || p.imageUrl) {
        if (data.partial && data.partialReason && !recoveredViaBrowser) {
          setPreviewNoticeTone('warning');
          setPreviewNotice(
            data.warning ||
              'Info dasar dari tautan toko sudah diisi otomatis. Silakan lengkapi harga dan foto produk.'
          );
          showToast('Info dasar dari tautan toko siap dilengkapi.', 'info');
        } else {
          setPreviewNoticeTone('success');
          setPreviewNotice(
            recoveredViaBrowser
              ? 'Data dasar toko berhasil diambil langsung. Anda dapat melengkapi daftar menu secara manual.'
              : data.warning || 'Data toko & halaman utama berhasil diisi otomatis dari link.'
          );
          showToast('Data toko berhasil diisi otomatis dari link.', 'success');
        }
      } else {
        setPreviewNoticeTone(data.partialReason ? 'warning' : 'success');
        setPreviewNotice(
          data.warning ||
            'Tampilan halaman toko dimuat. Lengkapi nama produk dan harga di bawah.'
        );
      }
    } catch {
      setPreviewNoticeTone('error');
      setPreviewNotice('Gagal terhubung ke server pratinjau. Anda tetap dapat mengisi manual.');
    } finally {
      isFetchingRef.current = false;
      setIsFetchingPreview(false);
    }
  };

  const handleProductPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setIsUploadingPhoto(true);
    setPreviewNotice('');
    try {
      const uploadedUrl = await uploadMedia(file, 'marketplace', user.uid);
      setForm((prev) => ({ ...prev, imageUrl: uploadedUrl }));
      setPreviewNoticeTone('success');
      setPreviewNotice('Foto utama produk berhasil diunggah.');
      showToast('Foto produk berhasil diunggah.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah foto produk.', 'error');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleStoreLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setIsUploadingLogo(true);
    try {
      const uploadedUrl = await uploadMedia(file, 'marketplace', user.uid);
      setForm((prev) => ({ ...prev, logoUrl: uploadedUrl, logoSource: 'manual' }));
      showToast('Logo toko berhasil diperbarui.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah logo toko.', 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length || !user) return;
    const remainingSlots = Math.max(0, 4 - form.galleryUrls.length);
    if (remainingSlots === 0) {
      showToast('Maksimal 4 foto galeri tambahan.', 'info');
      return;
    }

    setIsUploadingGallery(true);
    try {
      const uploaded: string[] = [];
      for (const file of files.slice(0, remainingSlots)) {
        const url = await uploadMedia(file, 'marketplace', user.uid);
        uploaded.push(url);
      }
      setForm((prev) => ({
        ...prev,
        galleryUrls: [...prev.galleryUrls, ...uploaded].slice(0, 4),
      }));
      showToast(`${uploaded.length} foto galeri berhasil ditambahkan.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah foto galeri.', 'error');
    } finally {
      setIsUploadingGallery(false);
    }
  };

  const toggleDeliveryOption = (option: string) => {
    setForm((prev) => {
      const exists = prev.deliveryOptions.includes(option);
      const next = exists
        ? prev.deliveryOptions.filter((o) => o !== option)
        : [...prev.deliveryOptions, option];
      return {
        ...prev,
        deliveryOptions: next.slice(0, 6),
        ...(option === 'Titip Drop Roadshow' ? { roadshowEnabled: !exists } : {}),
      };
    });
  };

  const addVariantRow = (name = '', priceDelta = '0') => {
    if (form.variants.length >= 12) {
      showToast('Maksimal 12 varian per produk.', 'info');
      return;
    }
    setForm((prev) => ({
      ...prev,
      variants: [...prev.variants, { name, priceDelta, stock: '' }],
    }));
  };

  const addPresetVariants = (type: 'food' | 'size') => {
    const presets: VariantDraft[] =
      type === 'food'
        ? [
            { name: 'Original / Tidak Pedas', priceDelta: '0', stock: '' },
            { name: 'Pedas Sedang', priceDelta: '0', stock: '' },
            { name: 'Ekstra Pedas + Topping', priceDelta: '3000', stock: '' },
          ]
        : [
            { name: 'Ukuran M', priceDelta: '0', stock: '' },
            { name: 'Ukuran L', priceDelta: '0', stock: '' },
            { name: 'Ukuran XL', priceDelta: '5000', stock: '' },
          ];
    setForm((prev) => {
      const existingNames = new Set(prev.variants.map((v) => v.name.toLowerCase()));
      const merged = [
        ...prev.variants,
        ...presets.filter((p) => !existingNames.has(p.name.toLowerCase())),
      ].slice(0, 12);
      return { ...prev, variants: merged };
    });
  };

  const buildSanitizedPayload = (overrides?: Partial<FormState>, forUpdate = false) => {
    const src = { ...form, ...(overrides || {}) };
    const now = new Date().toISOString();
    const title = src.title.trim();
    const price = Math.max(0, Math.min(1_000_000_000, Math.round(Number(src.price))));
    const waClean = normalizeWhatsApp(src.whatsapp);
    const sellerName = src.sellerName.trim();
    const pimpinanName = src.pimpinanName.trim();
    const stockNum =
      src.stock.trim() === ''
        ? undefined
        : Math.max(0, Math.min(100000, Math.round(Number(src.stock))));
    const minOrderNum =
      src.minOrder.trim() === ''
        ? undefined
        : Math.max(1, Math.min(1000, Math.round(Number(src.minOrder))));

    const rawImageUrl = src.imageUrl.trim();
    const rawStoreUrl = src.storeMode === 'link' ? src.storeUrl.trim() : '';
    const normalizedStore = normalizeStoreInputUrl(rawStoreUrl);
    const validStoreUrl = normalizedStore && isSafeHttpUrl(normalizedStore) ? normalizedStore : '';
    const normalizedImage = normalizeStoreInputUrl(rawImageUrl);
    const inferredStoreUrl =
      src.storeMode === 'link'
        ? validStoreUrl ||
          (normalizedImage && looksLikeWebpageUrl(normalizedImage) ? normalizedImage : '')
        : '';

    const cleanVariants: MarketplaceProductVariant[] = src.variants
      .map<MarketplaceProductVariant | null>((v) => {
        const name = v.name.trim().slice(0, 60);
        if (!name) return null;
        const priceDelta = Math.round(Number(v.priceDelta) || 0);
        const clampedDelta = Math.max(-100_000_000, Math.min(100_000_000, priceDelta));
        const vStock =
          v.stock.trim() !== '' && Number.isFinite(Number(v.stock))
            ? Math.max(0, Math.min(100000, Math.round(Number(v.stock))))
            : undefined;
        return vStock !== undefined
          ? { name, priceDelta: clampedDelta, stock: vStock }
          : { name, priceDelta: clampedDelta };
      })
      .filter((v): v is MarketplaceProductVariant => v !== null)
      .slice(0, 12);

    const cleanGallery = src.galleryUrls
      .map((u) => normalizeStoreInputUrl(u) || u.trim())
      .filter((u) => isSafeImageUrl(u))
      .slice(0, 4);

    const cleanStoreName = src.storeName.trim()
      ? normalizeStoreNameSpelling(src.storeName.trim()).slice(0, 140)
      : '';

    const payload: Record<string, any> = {
      title: title.slice(0, 160),
      category: src.category,
      price: Number.isFinite(price) ? price : 0,
      unit: src.unit.trim().slice(0, 40) || 'pcs',
      status: src.status,
      description: src.description.trim().slice(0, 2000),
      imageUrl: isSafeImageUrl(normalizedImage || rawImageUrl)
        ? (normalizedImage || rawImageUrl).slice(0, 1000)
        : '',
      storeUrl: isSafeHttpUrl(inferredStoreUrl) ? inferredStoreUrl.slice(0, 1000) : '',
      storeMode: src.storeMode,
      sellerUid: editingItem ? editingItem.sellerUid : user!.uid,
      sellerName: sellerName.slice(0, 140),
      pimpinanName: pimpinanName.slice(0, 180),
      tingkat: src.tingkat,
      banom: src.banom,
      whatsapp: waClean.slice(0, 30),
      createdAt: editingItem ? editingItem.createdAt : now,
      updatedAt: now,
    };

    if (stockNum !== undefined && Number.isFinite(stockNum)) {
      payload.stock = stockNum;
    } else if (forUpdate) {
      payload.stock = deleteField();
    }

    if (minOrderNum !== undefined && Number.isFinite(minOrderNum) && minOrderNum >= 1) {
      payload.minOrder = minOrderNum;
    } else if (forUpdate) {
      payload.minOrder = deleteField();
    }

    if (cleanStoreName) {
      payload.storeName = cleanStoreName;
    } else if (forUpdate) {
      payload.storeName = '';
    }

    if (src.storeAddress.trim()) {
      payload.storeAddress = src.storeAddress.trim().slice(0, 300);
    } else if (forUpdate) {
      payload.storeAddress = '';
    }

    if (src.storeHours.trim()) {
      payload.storeHours = src.storeHours.trim().slice(0, 80);
    } else if (forUpdate) {
      payload.storeHours = '';
    }

    if (src.prepTime.trim()) {
      payload.prepTime = src.prepTime.trim().slice(0, 80);
    } else if (forUpdate) {
      payload.prepTime = '';
    }

    if (src.promoBadge.trim()) {
      payload.promoBadge = src.promoBadge.trim().slice(0, 40);
    } else if (forUpdate) {
      payload.promoBadge = '';
    }

    if (cleanGallery.length > 0) {
      payload.galleryUrls = cleanGallery;
    } else if (forUpdate) {
      payload.galleryUrls = deleteField();
    }

    if (src.deliveryOptions.length > 0) {
      payload.deliveryOptions = src.deliveryOptions.slice(0, 6).map((d) => String(d).slice(0, 60));
    } else if (forUpdate) {
      payload.deliveryOptions = deleteField();
    }

    if (cleanVariants.length > 0) {
      payload.variants = cleanVariants;
    } else if (forUpdate) {
      payload.variants = deleteField();
    }

    return payload;
  };

  const handleBulkImportDetected = async () => {
    if (!user || !canSell || detectedProducts.length === 0) return;
    const targets = selectedDetectedIndices
      .slice(0, 50)
      .map((i) => detectedProducts[i])
      .filter((p): p is ExtendedDetectedProduct => Boolean(p));

    if (targets.length === 0) {
      showToast('Centang minimal 1 menu untuk diterbitkan.', 'info');
      return;
    }

    const sellerName = form.sellerName.trim();
    const pimpinanName = form.pimpinanName.trim();
    const waClean = normalizeWhatsApp(form.whatsapp);
    if (!sellerName || !pimpinanName || waClean.length < 6) {
      showToast(
        'Lengkapi Asal Pimpinan, Nama Penjual, dan No. WhatsApp sebelum mengimpor menu.',
        'error'
      );
      return;
    }

    const hasAnyProductImage = targets.some((p) => Boolean(p.imageUrl && isSafeImageUrl(p.imageUrl)));

    setIsBulkImporting(true);
    setImportProgress({ done: 0, total: targets.length });
    let imported = 0;
    let failed = 0;

    try {
      for (const prod of targets) {
        try {
          const cat = CATEGORIES.includes(prod.category as MarketplaceCategory)
            ? (prod.category as MarketplaceCategory)
            : form.category;
          const resolvedProductImage =
            prod.imageUrl && isSafeImageUrl(prod.imageUrl)
              ? prod.imageUrl
              : hasAnyProductImage
                ? ''
                : form.imageUrl;

          const payload = buildSanitizedPayload({
            title: prod.title,
            category: cat,
            price: String(prod.price ?? (Number(form.price) || 0)),
            unit: prod.unit || form.unit || 'porsi',
            status: prod.status || form.status,
            description: prod.description || form.description,
            imageUrl: resolvedProductImage,
            galleryUrls: [],
            promoBadge: prod.promoBadge || '',
            variants: mapVariantsDraft(prod.variants),
          });
          await addDoc(collection(db, 'marketplace_items'), payload);
          imported++;
        } catch (err) {
          failed++;
          console.warn('Gagal mengimpor menu:', prod.title, err);
        }
        setImportProgress({ done: imported + failed, total: targets.length });
      }

      if (imported > 0) {
        // Also persist unified store record (1 Toko = 1 Induk Data) with separated logo & items
        let storeSyncFailed = false;
        try {
          const cleanStoreName = normalizeStoreNameSpelling(form.storeName.trim() || pimpinanName);
          const storeId = hydratedStoreIdRef.current || slugifyStoreId(cleanStoreName);
          const safeCodMax = Math.max(
            0,
            Math.min(100_000_000, Math.round(Number(form.codMaxAmount || 0) || 0))
          );
          const safeLocalFee = Math.max(
            0,
            Math.min(5_000_000, Math.round(Number(form.localDeliveryFee || 0) || 0))
          );
          await saveUnifiedStoreToFirestore({
            storeId,
            preserveCreatedAt: hydratedStoreExistsRef.current,
            store: {
              slug: slugifyStoreId(cleanStoreName),
              name: cleanStoreName,
              logoUrl: form.logoUrl.trim(),
              bannerUrl: form.bannerUrl.trim(),
              commissionOrigin: form.commissionOrigin.trim() || pimpinanName,
              location: form.storeAddress.trim() || pimpinanName,
              address: form.storeAddress.trim(),
              openHours: form.storeHours.trim() || 'Hubungi Penjual',
              whatsapp: waClean,
              orderSystem: form.orderSystem,
              websiteUrl: form.storeUrl.trim(),
              sellerUid:
                hydratedStoreSellerUidRef.current || (editingItem ? editingItem.sellerUid : user.uid),
              sellerName,
              tingkat: form.tingkat,
              banom: form.banom,
              category: form.category,
              deliveryOptions: form.deliveryOptions,
              supportsCod: form.supportsCod,
              codMaxAmount: safeCodMax,
              codAreas: form.codAreas.trim(),
              poPaymentTerms: form.poPaymentTerms.trim(),
              localDeliveryFee: safeLocalFee,
              roadshowEnabled:
                form.roadshowEnabled || form.deliveryOptions.includes('Titip Drop Roadshow'),
              paymentConfig: sanitizeStorePaymentConfig(form.paymentConfig),
              description: form.description.trim(),
            },
            items: targets.map((prod, idx) => {
              const mc = inferMenuCategory({
                title: prod.title,
                description: prod.description,
                promoBadge: prod.promoBadge,
              });
              return {
                id: `item-${slugifyStoreId(prod.title)}-${idx + 1}`.slice(0, 70),
                code: `${mc === 'Paket' ? 'PKT' : 'STN'}-${idx + 1}`,
                title: prod.title,
                menuCategory: mc === 'Paket' ? 'Paket' : 'Satuan',
                price: Math.max(0, Math.round(Number(prod.price || 0))),
                unit: prod.unit || form.unit || 'porsi',
                status: prod.status || form.status,
                imageUrl:
                  prod.imageUrl && isSafeImageUrl(prod.imageUrl) && prod.imageUrl !== form.logoUrl
                    ? prod.imageUrl
                    : '',
                description: prod.description || '',
                promoBadge: prod.promoBadge || '',
              };
            }),
          });
        } catch (storeErr) {
          storeSyncFailed = true;
          console.warn('Unified store sync notice:', storeErr);
        }

        onSaved?.();
        if (storeSyncFailed) {
          showToast(
            `${imported} menu terbit, namun sinkronisasi profil toko/logo/COD gagal disimpan.`,
            'info'
          );
        } else {
          showToast(
            failed > 0
              ? `${imported} menu terbit, ${failed} gagal diimpor.`
              : `${imported} produk/menu dari link toko berhasil diterbitkan sebagai 1 toko utuh!`,
            failed > 0 ? 'info' : 'success'
          );
        }
        if (failed === 0 && !storeSyncFailed) onClose();
      } else {
        showToast('Seluruh produk gagal diimpor. Periksa koneksi & izin akun.', 'error');
      }
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, 'marketplace_items', auth);
      } catch {
        showToast('Gagal mengimpor daftar produk.', 'error');
      }
    } finally {
      setIsBulkImporting(false);
      setImportProgress(null);
    }
  };

  const reportValidationError = (msg: string) => {
    setFormError(msg);
    showToast(msg, 'error');
    formContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canSell) return;
    setFormError('');

    const title = form.title.trim();
    const rawPrice = form.price.trim();
    const price = Math.round(Number(rawPrice));
    const waClean = normalizeWhatsApp(form.whatsapp);
    const sellerName = form.sellerName.trim();
    const pimpinanName = form.pimpinanName.trim();

    if (form.storeMode === 'manual' && !form.storeName.trim()) {
      reportValidationError('Untuk Toko Manual, isi Nama Toko / Usaha Anda.');
      return;
    }
    if (waClean.length < 6 || waClean.length > 30) {
      reportValidationError('Nomor WhatsApp aktif wajib diisi dengan benar (minimal 6 digit).');
      return;
    }
    if (!title) {
      reportValidationError('Nama produk / menu / jasa wajib diisi.');
      return;
    }
    if (rawPrice === '' || !Number.isFinite(price) || price < 0 || price > 1_000_000_000) {
      reportValidationError('Harga produk wajib diisi dengan angka valid (0 – Rp 1.000.000.000).');
      return;
    }
    if (form.stock.trim() !== '') {
      const sNum = Number(form.stock);
      if (!Number.isFinite(sNum) || sNum < 0 || sNum > 100_000) {
        reportValidationError('Stok harus antara 0 sampai 100.000.');
        return;
      }
    }
    if (form.minOrder.trim() !== '') {
      const mNum = Number(form.minOrder);
      if (!Number.isFinite(mNum) || mNum < 1 || mNum > 1000) {
        reportValidationError('Min. Order harus antara 1 sampai 1.000.');
        return;
      }
    }
    if (form.supportsCod && form.codMaxAmount.trim() !== '') {
      const codNum = Number(form.codMaxAmount);
      if (!Number.isFinite(codNum) || codNum < 0 || codNum > 100_000_000) {
        reportValidationError('Batas maksimal COD harus antara Rp 0 sampai Rp 100.000.000.');
        return;
      }
    }
    if (form.localDeliveryFee.trim() !== '') {
      const feeNum = Number(form.localDeliveryFee);
      if (!Number.isFinite(feeNum) || feeNum < 0 || feeNum > 5_000_000) {
        reportValidationError('Estimasi ongkir lokal harus antara Rp 0 sampai Rp 5.000.000.');
        return;
      }
    }
    if (!sellerName) {
      reportValidationError('Nama penjual wajib diisi.');
      return;
    }
    if (!pimpinanName) {
      reportValidationError('Asal pimpinan wajib diisi.');
      return;
    }

    setIsSaving(true);
    try {
      const isSeedItem = Boolean(
        editingItem && (editingItem.isCatalogSeed || editingItem.id.startsWith('seed-'))
      );
      const isStoreOnlyPlaceholder = Boolean(
        isSeedItem &&
          editingItem &&
          !editingItem.code &&
          editingItem.price === 0 &&
          editingItem.title === editingItem.storeName
      );
      const isRealUpdate = Boolean(editingItem && !isSeedItem);
      const payload = buildSanitizedPayload(undefined, isRealUpdate);

      if (isRealUpdate && editingItem) {
        await updateDoc(doc(db, 'marketplace_items', editingItem.id), payload);
      } else if (!editingItem || (isSeedItem && !isStoreOnlyPlaceholder)) {
        const nextSellerUid =
          !payload.sellerUid ||
          String(payload.sellerUid).startsWith('official-') ||
          String(payload.sellerUid).startsWith('store-')
            ? user.uid
            : payload.sellerUid;
        await addDoc(collection(db, 'marketplace_items'), {
          ...payload,
          sellerUid: nextSellerUid,
          createdAt: new Date().toISOString(),
        });
      }

      // Sync unified store induk record (stores/{storeId}) with separate logoUrl & item
      let storeSyncErrorMsg = '';
      try {
        const cleanStoreName = normalizeStoreNameSpelling(form.storeName.trim() || pimpinanName);
        const baseStoreId =
          hydratedStoreIdRef.current || editingItem?.storeId || slugifyStoreId(cleanStoreName);
        let storeId = baseStoreId;
        if (!hydratedStoreIdRef.current && !editingItem && !presetStore && baseStoreId) {
          try {
            const existingSnap = await getDoc(doc(db, 'stores', baseStoreId));
            if (existingSnap.exists()) {
              const existingSellerUid = String((existingSnap.data() as any)?.sellerUid || '');
              if (existingSellerUid && existingSellerUid !== user.uid) {
                storeId = `${baseStoreId}-${user.uid.slice(0, 6).toLowerCase()}`.slice(0, 80);
              }
            }
          } catch {
            // Fall back to baseStoreId if read check fails
          }
        }
        const mc = inferMenuCategory({
          title,
          description: form.description,
          promoBadge: form.promoBadge,
        });
        const safeCodMax = Math.max(
          0,
          Math.min(100_000_000, Math.round(Number(form.codMaxAmount || 0) || 0))
        );
        const safeLocalFee = Math.max(
          0,
          Math.min(5_000_000, Math.round(Number(form.localDeliveryFee || 0) || 0))
        );
        const savedStoreId = await saveUnifiedStoreToFirestore({
          storeId,
          preserveCreatedAt: hydratedStoreExistsRef.current,
          store: {
            slug: slugifyStoreId(cleanStoreName),
            name: cleanStoreName,
            logoUrl: form.logoUrl.trim(),
            bannerUrl: form.bannerUrl.trim(),
            commissionOrigin: form.commissionOrigin.trim() || pimpinanName,
            location: form.storeAddress.trim() || pimpinanName,
            address: form.storeAddress.trim(),
            openHours: form.storeHours.trim() || 'Hubungi Penjual',
            whatsapp: waClean,
            orderSystem: form.orderSystem,
            websiteUrl: form.storeUrl.trim(),
            sellerUid: hydratedStoreExistsRef.current
              ? hydratedStoreSellerUidRef.current ||
                (editingItem && !editingItem.isCatalogSeed ? editingItem.sellerUid : user.uid)
              : user.uid,
            sellerName,
            tingkat: form.tingkat,
            banom: form.banom,
            category: form.category,
            deliveryOptions: form.deliveryOptions,
            supportsCod: form.supportsCod,
            codMaxAmount: safeCodMax,
            codAreas: form.codAreas.trim(),
            poPaymentTerms: form.poPaymentTerms.trim(),
            localDeliveryFee: safeLocalFee,
            roadshowEnabled:
              form.roadshowEnabled || form.deliveryOptions.includes('Titip Drop Roadshow'),
            paymentConfig: sanitizeStorePaymentConfig(form.paymentConfig),
            description: form.description.trim(),
          },
          items: [
            {
              id: `item-${slugifyStoreId(title)}`.slice(0, 70),
              title,
              menuCategory: mc === 'Paket' ? 'Paket' : 'Satuan',
              price: Number.isFinite(price) ? price : 0,
              unit: form.unit.trim() || 'pcs',
              status: form.status,
              imageUrl:
                typeof payload.imageUrl === 'string' && payload.imageUrl !== form.logoUrl
                  ? payload.imageUrl
                  : '',
              description: form.description.trim(),
              promoBadge: form.promoBadge.trim(),
            },
          ],
        });
        hydratedStoreIdRef.current = savedStoreId;
        hydratedStoreExistsRef.current = true;
      } catch (storeErr: any) {
        console.warn('Unified store save warning:', storeErr);
        storeSyncErrorMsg =
          'Produk tersimpan, tetapi sinkronisasi profil toko/logo/COD belum berhasil. Periksa izin pemilik toko atau coba simpan ulang.';
      }

      onSaved?.();

      if (storeSyncErrorMsg) {
        setFormError(storeSyncErrorMsg);
        showToast(storeSyncErrorMsg, 'info');
      } else if (editingItem) {
        showToast('Toko & produk marketplace berhasil diperbarui.', 'success');
        onClose();
      } else {
        showToast('Toko & produk berhasil disimpan ke Marketplace Pimpinan.', 'success');
        if (keepOpenForMore) {
          setForm((prev) => ({
            ...prev,
            title: '',
            price: '',
            stock: '',
            description: '',
            imageUrl: '',
            galleryUrls: [],
            variants: [],
            promoBadge: '',
          }));
          setPreviewNotice(
            'Produk tersimpan! Profil toko Anda dipertahankan — silakan isi produk berikutnya.'
          );
          setPreviewNoticeTone('success');
        } else {
          onClose();
        }
      }
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          editingItem ? OperationType.UPDATE : OperationType.CREATE,
          editingItem ? `marketplace_items/${editingItem.id}` : 'marketplace_items',
          auth
        );
      } catch (formatted: any) {
        let msg = 'Gagal menyimpan produk.';
        try {
          const parsed = JSON.parse(formatted.message);
          if (parsed.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // keep fallback
        }
        setFormError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const previewStore =
    form.storeMode === 'link'
      ? normalizeStoreInputUrl(form.storeUrl) ||
        (form.imageUrl.trim() && looksLikeWebpageUrl(form.imageUrl)
          ? normalizeStoreInputUrl(form.imageUrl)
          : '')
      : '';

  return (
    <div
      className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)] shrink-0">
          <div className="min-w-0 pr-3">
            <h2 className="text-base font-black flex items-center gap-2">
              <span>
                {editingItem ? 'Edit Toko & Produk Marketplace' : 'Buat Toko / Tambah Produk'}
              </span>
              {isHydratingStore && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                  <Loader2 size={11} className="animate-spin" />
                  Memuat profil...
                </span>
              )}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Pilih impor otomatis dari link toko online atau buat toko lokal manual dengan etalase lengkap.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] shrink-0 cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form
          id="marketplace-store-form"
          ref={formContainerRef}
          noValidate
          onSubmit={handleSave}
          className="p-5 space-y-4 overflow-y-auto flex-1 min-h-0 text-xs"
        >
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[11px] font-semibold flex items-start gap-2"
            >
              <AlertCircle size={15} className="shrink-0 mt-0.5" />
              <span className="flex-1">{formError}</span>
              <button
                type="button"
                onClick={() => setFormError('')}
                aria-label="Tutup pesan error"
                className="p-0.5 hover:opacity-75 cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {/* Store Mode Segmented Switch */}
          <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, storeMode: 'link' }))}
              className={cn(
                'p-2.5 rounded-xl text-left transition-colors cursor-pointer flex items-start gap-2.5',
                form.storeMode === 'link'
                  ? 'bg-[var(--bg-card)] border border-emerald-500/40 text-[var(--text-main)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Globe
                size={16}
                className={cn('shrink-0 mt-0.5', form.storeMode === 'link' ? 'text-emerald-500' : '')}
              />
              <div className="min-w-0">
                <p className="font-black text-xs leading-tight">Dari Link Toko Online</p>
                <p className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">
                  Tempel link toko, data menu &amp; harga terisi otomatis
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, storeMode: 'manual' }))}
              className={cn(
                'p-2.5 rounded-xl text-left transition-colors cursor-pointer flex items-start gap-2.5',
                form.storeMode === 'manual'
                  ? 'bg-[var(--bg-card)] border border-emerald-500/40 text-[var(--text-main)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Store
                size={16}
                className={cn('shrink-0 mt-0.5', form.storeMode === 'manual' ? 'text-emerald-500' : '')}
              />
              <div className="min-w-0">
                <p className="font-black text-xs leading-tight">Buat Toko Manual</p>
                <p className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">
                  Tanpa website: etalase, galeri foto, varian, jam buka &amp; lokasi
                </p>
              </div>
            </button>
          </div>

          {/* MODE 1: Link Toko Online Auto-fill */}
          {form.storeMode === 'link' && (
            <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                  <Globe size={14} className="text-emerald-500" />
                  <span>Link Toko Online / Website Makanan / Katalog</span>
                </label>
                <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  Otomatis deteksi menu, harga, deskripsi &amp; WA
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={form.storeUrl}
                  onChange={(e) => {
                    setForm({ ...form, storeUrl: e.target.value });
                    setPreviewNotice('');
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    const cleaned = normalizeStoreInputUrl(pasted);
                    if (cleaned && !cleaned.startsWith('/')) {
                      if (cleaned !== pasted.trim()) {
                        e.preventDefault();
                        setForm((prev) => ({ ...prev, storeUrl: cleaned }));
                        setPreviewNotice('');
                      }
                      window.setTimeout(() => fetchStorePreview(cleaned, !editingItem), 60);
                    }
                  }}
                  onBlur={() => {
                    const cleaned = normalizeStoreInputUrl(form.storeUrl);
                    if (cleaned && !cleaned.startsWith('/') && cleaned !== form.storeUrl) {
                      setForm((prev) => ({ ...prev, storeUrl: cleaned }));
                    }
                    if (form.storeUrl.trim() && !form.title.trim()) {
                      fetchStorePreview(cleaned || form.storeUrl, true);
                    }
                  }}
                  placeholder="https://rice-bowl.tokoanda.com atau link Shopee / Tokopedia..."
                  className="flex-1 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
                <button
                  type="button"
                  disabled={isFetchingPreview || !form.storeUrl.trim()}
                  onClick={() => fetchStorePreview(form.storeUrl, true)}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  {isFetchingPreview ? (
                    <Loader2 size={13} className="animate-spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  <span>Isi Otomatis</span>
                </button>
              </div>

              {previewNotice && (
                <p
                  className={cn(
                    'text-[11px] font-medium leading-snug',
                    previewNoticeTone === 'error'
                      ? 'text-rose-600 dark:text-rose-400'
                      : previewNoticeTone === 'warning'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  )}
                >
                  {previewNotice}
                </p>
              )}

              {/* Detected Menu / Product List from Store URL */}
              {detectedProducts.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-[var(--border-main)]">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-[11px] font-bold text-[var(--text-main)]">
                      Menu / Produk Terdeteksi ({detectedProducts.length}) — dipilih{' '}
                      {selectedDetectedIndices.length}:
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedDetectedIndices(
                            selectedDetectedIndices.length === Math.min(50, detectedProducts.length)
                              ? []
                              : detectedProducts.slice(0, 50).map((_, idx) => idx)
                          )
                        }
                        className="h-7 px-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[10px] font-semibold hover:border-emerald-500/40 cursor-pointer"
                      >
                        {selectedDetectedIndices.length === Math.min(50, detectedProducts.length)
                          ? 'Kosongkan'
                          : 'Pilih Semua'}
                      </button>
                      {!editingItem && detectedProducts.length > 1 && (
                        <button
                          type="button"
                          disabled={isBulkImporting || selectedDetectedIndices.length === 0}
                          onClick={handleBulkImportDetected}
                          className="h-7 px-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[10px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          {isBulkImporting ? (
                            <>
                              <Loader2 size={11} className="animate-spin" />
                              <span>
                                {importProgress
                                  ? `Mengimpor ${importProgress.done}/${importProgress.total}...`
                                  : 'Mengimpor...'}
                              </span>
                            </>
                          ) : (
                            <>
                              <Plus size={11} />
                              <span>
                                Terbitkan Terpilih ({selectedDetectedIndices.length} Menu)
                              </span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
                    {detectedProducts.map((prod, idx) => {
                      const active = selectedDetectedIndex === idx;
                      const checked = selectedDetectedIndices.includes(idx);
                      const variantLen = Array.isArray(prod.variants) ? prod.variants.length : 0;
                      return (
                        <div
                          key={`${prod.title}-${idx}`}
                          className={cn(
                            'p-2 rounded-xl border transition-colors flex items-center gap-2',
                            active
                              ? 'bg-emerald-500/10 border-emerald-500 text-[var(--text-main)]'
                              : 'bg-[var(--bg-card)] border-[var(--border-main)] hover:border-emerald-500/40'
                          )}
                        >
                          {!editingItem && (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleDetectedSelection(idx)}
                              aria-label={`Pilih ${prod.title}`}
                              className="accent-emerald-600 shrink-0 cursor-pointer"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => applyDetectedProduct(prod, idx)}
                            className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                          >
                            {prod.imageUrl && isSafeImageUrl(prod.imageUrl) && (
                              <img
                                src={prod.imageUrl}
                                alt={prod.title}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-lg object-cover shrink-0 bg-[var(--bg-app)]"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-[11px] text-[var(--text-main)] truncate">
                                {prod.title}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)] truncate">
                                {prod.price ? formatRupiah(prod.price) : 'Harga disesuaikan'}
                                {prod.unit ? ` / ${prod.unit}` : ''}
                                {variantLen > 0 ? ` · ${variantLen} varian` : ''}
                              </p>
                            </div>
                            {active && <Check size={13} className="text-emerald-500 shrink-0" />}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {previewStore && !previewStore.startsWith('/') && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-[11px] font-bold text-[var(--text-muted)]">
                    Pratinjau Halaman Asli Toko Online
                  </p>
                  <StorefrontHomepagePreview
                    storeUrl={previewStore}
                    productImageUrl={form.imageUrl}
                    fallbackTitle={form.storeName || form.title}
                    fallbackSeller={form.pimpinanName || form.sellerName}
                    compact
                  />
                </div>
              )}
            </div>
          )}

          {/* Store Identity & Operations Section (Pratinjau & Konfirmasi) */}
          <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <Store size={14} className="text-emerald-500" />
                <span>
                  {form.storeMode === 'manual'
                    ? 'Profil & Layanan Toko Manual *'
                    : 'Pratinjau & Identitas Toko (1 Induk Data)'}
                </span>
              </p>
              <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                Logo terpisah dari foto produk
              </span>
            </div>

            {/* Store Logo Preview & Manual Upload / Replace */}
            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] flex items-center gap-3 flex-wrap">
              <StoreLogoAvatar
                logoUrl={form.logoUrl}
                storeName={form.storeName || form.title || 'Toko'}
                size="lg"
                rounded="squircle"
              />
              <div className="flex-1 min-w-[160px] space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-[var(--text-main)] text-xs">Logo Toko</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold">
                    {form.logoUrl
                      ? form.logoSource === 'manual'
                        ? 'Upload manual'
                        : form.logoSource === 'header_img'
                          ? 'Dari header web'
                          : form.logoSource === 'apple_touch_icon'
                            ? 'Apple Touch Icon'
                            : form.logoSource === 'favicon'
                              ? 'Favicon resolusi tinggi'
                              : 'Otomatis'
                      : 'Fallback inisial'}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--text-muted)] leading-snug">
                  Tampil di kartu luar toko, header toko, checkout, dan kop Nota Digital Siap LPJ.
                </p>
                <div className="flex items-center gap-2 flex-wrap pt-0.5">
                  <label className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer">
                    {isUploadingLogo ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Upload size={12} />
                    )}
                    <span>{isUploadingLogo ? 'Mengunggah...' : 'Ganti / Upload Logo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleStoreLogoUpload}
                      disabled={isUploadingLogo}
                      className="hidden"
                    />
                  </label>
                  {form.logoUrl && (
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, logoUrl: '', logoSource: '' }))}
                      className="h-7 px-2 rounded-lg border border-[var(--border-main)] text-[10px] font-semibold text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                    >
                      Gunakan Inisial
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Asal Pimpinan Komisariat
                </label>
                <input
                  type="text"
                  value={form.commissionOrigin}
                  onChange={(e) => setForm({ ...form, commissionOrigin: e.target.value })}
                  placeholder="Contoh: PK IPNU IPPNU SMK / MA ..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Sistem Pemesanan
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['PO', 'Ready'] as const).map((sys) => (
                    <button
                      key={sys}
                      type="button"
                      onClick={() => setForm({ ...form, orderSystem: sys })}
                      className={cn(
                        'h-9 rounded-xl border font-bold text-[11px] cursor-pointer transition-colors',
                        form.orderSystem === sys
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                      )}
                    >
                      {sys === 'PO' ? 'Pre-Order (PO)' : 'Ready Stock'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Nama Toko / Usaha {form.storeMode === 'manual' ? '*' : ''}
                </label>
                <input
                  required={form.storeMode === 'manual'}
                  type="text"
                  value={form.storeName}
                  onChange={(e) => setForm({ ...form, storeName: e.target.value })}
                  placeholder="Contoh: Dapur Rice Bowl Syifaudin"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  No. WhatsApp Toko *
                </label>
                <input
                  required
                  type="tel"
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  placeholder="081234567890"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1">
                <label className="font-bold text-[var(--text-muted)] flex items-center gap-1 mb-1">
                  <Clock size={11} className="text-emerald-500" /> Jam Buka
                </label>
                <input
                  type="text"
                  value={form.storeHours}
                  onChange={(e) => setForm({ ...form, storeHours: e.target.value })}
                  placeholder="08.00 – 20.00 WIB"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Estimasi Siap / PO
                </label>
                <input
                  type="text"
                  value={form.prepTime}
                  onChange={(e) => setForm({ ...form, prepTime: e.target.value })}
                  placeholder="Siap ± 20 menit / PO H-1"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Label Sorotan
                </label>
                <input
                  list="marketplace-promo-list"
                  type="text"
                  value={form.promoBadge}
                  onChange={(e) => setForm({ ...form, promoBadge: e.target.value })}
                  placeholder="Mis. Favorit / Hemat Rp 2.000"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
                <datalist id="marketplace-promo-list">
                  {PROMO_HIGHLIGHTS.map((h) => (
                    <option key={h} value={h} />
                  ))}
                </datalist>
              </div>
            </div>

            <div>
              <label className="font-bold text-[var(--text-muted)] flex items-center gap-1 mb-1">
                <MapPin size={11} className="text-emerald-500" /> Alamat Toko / Lokasi Pengambilan
              </label>
              <input
                type="text"
                value={form.storeAddress}
                onChange={(e) => setForm({ ...form, storeAddress: e.target.value })}
                placeholder="Contoh: Jl. Sunan Gunung Jati No. 12, Palimanan, Kab. Cirebon"
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
              />
            </div>

            {/* Delivery & Service Options */}
            <div>
              <label className="font-bold text-[var(--text-muted)] flex items-center gap-1 mb-1.5">
                <Truck size={11} className="text-emerald-500" /> Layanan Pengambilan &amp; Pengiriman Toko
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MANUAL_DELIVERY_OPTIONS.map((opt) => {
                  const selected = form.deliveryOptions.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => toggleDeliveryOption(opt)}
                      className={cn(
                        'h-7 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer',
                        selected
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {selected && <Check size={11} />}
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
              {form.deliveryOptions.length === 0 ? (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 font-medium mt-1.5">
                  Belum ada opsi layanan dipilih. Pilih minimal 1 layanan agar pembeli bisa memilih cara terima pesanan.
                </p>
              ) : (
                <p className="text-[10px] text-[var(--text-muted)] mt-1.5">
                  Opsi yang Anda aktifkan akan otomatis muncul di layar Checkout pembeli.
                </p>
              )}
            </div>

            {/* COD & Local Delivery Fee Settings (saved to stores/{storeId}) */}
            <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[var(--text-main)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.supportsCod}
                    onChange={(e) => setForm({ ...form, supportsCod: e.target.checked })}
                    className="rounded border-[var(--border-main)] accent-emerald-600"
                  />
                  <span>Aktifkan COD (Bayar di Tempat)</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[11px] font-bold text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.roadshowEnabled}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setForm((prev) => ({
                        ...prev,
                        roadshowEnabled: next,
                        deliveryOptions: next
                          ? Array.from(new Set([...prev.deliveryOptions, 'Titip Drop Roadshow'])).slice(0, 6)
                          : prev.deliveryOptions.filter((o) => o !== 'Titip Drop Roadshow'),
                      }));
                    }}
                    className="rounded border-[var(--border-main)] accent-emerald-600"
                  />
                  <span>Titip Drop Roadshow</span>
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                    Batas Maks. COD (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    disabled={!form.supportsCod}
                    value={form.codMaxAmount}
                    onChange={(e) => setForm({ ...form, codMaxAmount: e.target.value })}
                    placeholder="100000 (0 = bebas)"
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)] disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                    Area Layanan COD
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    disabled={!form.supportsCod}
                    value={form.codAreas}
                    onChange={(e) => setForm({ ...form, codAreas: e.target.value })}
                    placeholder="Mis. Pegagan, Palimanan"
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)] disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">
                    Ongkir Lokal Est. (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000000}
                    value={form.localDeliveryFee}
                    onChange={(e) => setForm({ ...form, localDeliveryFee: e.target.value })}
                    placeholder="0 = koordinasi WA"
                    className="w-full h-8 px-2.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)]"
                  />
                </div>
              </div>
              <div className="pt-1 border-t border-[var(--border-main)] space-y-1.5">
                <label className="block text-[10px] font-semibold text-[var(--text-muted)]">
                  Ketentuan Bayar di Muka Khusus Pre-Order (PO)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={form.poPaymentTerms}
                  onChange={(e) => setForm({ ...form, poPaymentTerms: e.target.value })}
                  placeholder="Contoh: Pesanan PO wajib lunas di muka via QRIS/Transfer sebelum masuk antrean produksi."
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)] resize-y"
                />
                <p className="text-[10px] text-amber-600 dark:text-amber-400">
                  Pesanan berstatus Pre-Order (PO) otomatis mengunci COD / Bayar Tunai saat Ambil sehingga pembeli wajib bayar di muka sesuai ketentuan toko.
                </p>
              </div>
            </div>

            <StorePaymentConfigSection
              value={form.paymentConfig}
              onChange={(next) => setForm((prev) => ({ ...prev, paymentConfig: next }))}
              userUid={user?.uid}
            />
          </div>

          {/* Product Details */}
          <div className="space-y-3">
            <div>
              <label className="font-bold text-[var(--text-muted)] block mb-1">
                Nama Produk / Menu / Jasa *
              </label>
              <input
                required
                type="text"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Contoh: Rice Bowl Ayam Teriyaki atau Jas Almamater IPNU"
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Kategori</label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm({ ...form, category: e.target.value as MarketplaceCategory })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Status Ketersediaan
                </label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm({ ...form, status: e.target.value as MarketplaceStatus })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Harga (Rp) *</label>
                <input
                  required
                  type="number"
                  min={0}
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder="15000"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Satuan</label>
                <input
                  list="marketplace-unit-list"
                  type="text"
                  value={form.unit}
                  onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  placeholder="porsi / pcs"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
                <datalist id="marketplace-unit-list">
                  {UNIT_SUGGESTIONS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Stok</label>
                <input
                  type="number"
                  min={0}
                  value={form.stock}
                  onChange={(e) => setForm({ ...form, stock: e.target.value })}
                  placeholder="opsional"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Min. Order</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={form.minOrder}
                  onChange={(e) => setForm({ ...form, minOrder: e.target.value })}
                  placeholder="1"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
            </div>
          </div>

          {/* Product Variants Section */}
          <div className="space-y-2.5 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <Layers size={13} className="text-emerald-500" />
                <span>Varian Menu / Rasa / Ukuran (Opsional)</span>
              </label>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => addPresetVariants('food')}
                  className="h-7 px-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[10px] font-semibold hover:border-emerald-500/40 cursor-pointer"
                >
                  + Preset Level Pedas
                </button>
                <button
                  type="button"
                  onClick={() => addPresetVariants('size')}
                  className="h-7 px-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[10px] font-semibold hover:border-emerald-500/40 cursor-pointer"
                >
                  + Preset Ukuran
                </button>
                <button
                  type="button"
                  onClick={() => addVariantRow('', '0')}
                  className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus size={11} /> Tambah Varian
                </button>
              </div>
            </div>

            {form.variants.length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                Belum ada varian. Gunakan tombol di atas jika produk memiliki pilihan rasa, tingkat pedas, topping, atau ukuran.
              </p>
            ) : (
              <div className="space-y-2">
                {form.variants.map((v, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={v.name}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      placeholder="Nama varian (mis. Ekstra Keju)"
                      className="col-span-6 h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                    />
                    <input
                      type="number"
                      value={v.priceDelta}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], priceDelta: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      placeholder="+Harga (0)"
                      title="Selisih harga dari harga dasar (boleh 0)"
                      className="col-span-3 h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.stock}
                      onChange={(e) => {
                        const next = [...form.variants];
                        next[idx] = { ...next[idx], stock: e.target.value };
                        setForm({ ...form, variants: next });
                      }}
                      placeholder="Stok"
                      className="col-span-2 h-8 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          variants: prev.variants.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label="Hapus varian"
                      className="col-span-1 h-8 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Photo & Multi-Photo Gallery */}
          <div className="space-y-2.5 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <ImagePlus size={13} className="text-emerald-500" />
                <span>Foto Produk &amp; Galeri Menu</span>
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer">
                  {isUploadingPhoto ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Upload size={12} />
                  )}
                  <span>{isUploadingPhoto ? 'Mengunggah...' : 'Upload Foto Utama'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingPhoto}
                    onChange={handleProductPhotoUpload}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:underline cursor-pointer">
                  {isUploadingGallery ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Plus size={12} />
                  )}
                  <span>
                    {isUploadingGallery
                      ? 'Mengunggah...'
                      : `Tambah Galeri (${form.galleryUrls.length}/4)`}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={isUploadingGallery || form.galleryUrls.length >= 4}
                    onChange={handleGalleryUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <input
              type="text"
              value={form.imageUrl}
              onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
              onBlur={() => {
                if (form.imageUrl.trim() && looksLikeWebpageUrl(form.imageUrl)) {
                  fetchStorePreview(form.imageUrl, !form.title.trim());
                }
              }}
              placeholder="URL Foto Produk (https://...) atau klik Upload Foto Utama di atas"
              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
            />

            {form.imageUrl.trim() &&
              isSafeImageUrl(form.imageUrl) &&
              !looksLikeWebpageUrl(form.imageUrl) && (
                <div className="flex items-center gap-3 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)]">
                  <div className="w-16 h-16 rounded-lg overflow-hidden bg-[var(--bg-app)] shrink-0 flex items-center justify-center">
                    <MarketplaceImage
                      imageUrl={form.imageUrl}
                      storeUrl={form.storeUrl}
                      storeName={form.storeName}
                      storeMode={form.storeMode}
                      alt={form.title || form.storeName || 'Pratinjau foto utama'}
                      iconSize={24}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[11px] text-[var(--text-main)]">
                      Foto Utama Produk
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] truncate">
                      {form.imageUrl}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, imageUrl: '' }))}
                    aria-label="Hapus foto utama"
                    className="h-8 w-8 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )}

            {form.galleryUrls.length > 0 && (
              <div className="grid grid-cols-4 gap-2 pt-1">
                {form.galleryUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative aspect-square rounded-xl overflow-hidden bg-[var(--bg-card)] border border-[var(--border-main)]"
                  >
                    <img
                      src={url}
                      alt={`Foto galeri ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          galleryUrls: prev.galleryUrls.filter((_, i) => i !== idx),
                        }))
                      }
                      aria-label={`Hapus foto galeri ${idx + 1}`}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white hover:bg-rose-600 inline-flex items-center justify-center cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Description */}
          <div>
            <label className="font-bold text-[var(--text-muted)] block mb-1">
              Deskripsi Produk / Menu / Jasa
            </label>
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Tuliskan detail bahan, kemasan, isi paket, ketentuan PO, atau informasi ukuran..."
              className="w-full p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)] resize-y"
            />
          </div>

          {/* Seller & Pimpinan Identity */}
          <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <p className="font-bold text-[var(--text-main)]">Data Penjual &amp; Asal Pimpinan *</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Nama Penjual *
                </label>
                <input
                  required
                  type="text"
                  value={form.sellerName}
                  onChange={(e) => setForm({ ...form, sellerName: e.target.value })}
                  placeholder="Nama lengkap penjual / penanggung jawab"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Asal Pimpinan *
                </label>
                <input
                  required
                  type="text"
                  value={form.pimpinanName}
                  onChange={(e) => setForm({ ...form, pimpinanName: e.target.value })}
                  placeholder="Contoh: PAC IPNU IPPNU Palimanan"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Tingkat Pimpinan
                </label>
                <select
                  value={form.tingkat}
                  onChange={(e) =>
                    setForm({ ...form, tingkat: e.target.value as MarketplaceTingkat })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                >
                  {TINGKAT_OPTIONS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Banom</label>
                <select
                  value={form.banom}
                  onChange={(e) =>
                    setForm({ ...form, banom: e.target.value as MarketplaceBanom })
                  }
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                >
                  {BANOM_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

        </form>

        {/* Sticky Footer Action Bar */}
        <div className="px-5 py-3.5 border-t border-[var(--border-main)] bg-[var(--bg-app)] shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          {!editingItem ? (
            <label className="inline-flex items-center gap-2 text-[11px] font-medium text-[var(--text-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={keepOpenForMore}
                onChange={(e) => setKeepOpenForMore(e.target.checked)}
                className="accent-emerald-600 cursor-pointer"
              />
              <span>Simpan lalu tambah menu lain di toko ini</span>
            </label>
          ) : (
            <span className="text-[10px] text-[var(--text-muted)]">
              {isHydratingStore
                ? 'Menyelaraskan data toko dari server...'
                : 'Perubahan profil, logo, dan COD berlaku untuk seluruh toko.'}
            </span>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isBulkImporting}
              className="h-9 px-4 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] font-bold hover:border-emerald-500/40 disabled:opacity-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              form="marketplace-store-form"
              disabled={
                isSaving ||
                isBulkImporting ||
                isUploadingPhoto ||
                isUploadingLogo ||
                isUploadingGallery ||
                !canSell
              }
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Check size={14} />
                  <span>{editingItem ? 'Simpan Perubahan' : 'Terbitkan Produk'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
