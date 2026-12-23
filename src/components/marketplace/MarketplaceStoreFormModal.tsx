import React, { useEffect, useRef, useState } from 'react';
import {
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
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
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
  type StoreMode,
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
  storeAddress: string;
  storeHours: string;
  prepTime: string;
  deliveryOptions: string[];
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
  storeAddress: '',
  storeHours: '',
  prepTime: '',
  deliveryOptions: ['Ambil di Toko / Sekretariat', 'Antar Kurir Lokal'],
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
  editingItem: MarketplaceItem | null;
  user: { uid: string; displayName?: string | null } | null;
  userData: Record<string, any> | null;
  role: string | null | undefined;
  canSell: boolean;
}

export const MarketplaceStoreFormModal: React.FC<MarketplaceStoreFormModalProps> = ({
  isOpen,
  onClose,
  editingItem,
  user,
  userData,
  role,
  canSell,
}) => {
  const { showToast } = useToast();
  const isFetchingRef = useRef(false);

  const [form, setForm] = useState<FormState>(createEmptyForm);
  const [isSaving, setIsSaving] = useState(false);
  const [isBulkImporting, setIsBulkImporting] = useState(false);
  const [isFetchingPreview, setIsFetchingPreview] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isUploadingGallery, setIsUploadingGallery] = useState(false);
  const [previewNotice, setPreviewNotice] = useState('');
  const [detectedProducts, setDetectedProducts] = useState<ExtendedDetectedProduct[]>([]);
  const [selectedDetectedIndex, setSelectedDetectedIndex] = useState<number | null>(null);
  const [selectedDetectedIndices, setSelectedDetectedIndices] = useState<number[]>([]);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [keepOpenForMore, setKeepOpenForMore] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setPreviewNotice('');
    setDetectedProducts([]);
    setSelectedDetectedIndex(null);
    setSelectedDetectedIndices([]);
    setImportProgress(null);
    setKeepOpenForMore(false);

    if (editingItem) {
      const hasLink = Boolean(
        editingItem.storeUrl ||
          (editingItem.imageUrl && looksLikeWebpageUrl(editingItem.imageUrl))
      );
      const inferredMode: StoreMode =
        editingItem.storeMode === 'manual' ? 'manual' : hasLink ? 'link' : 'manual';

      setForm({
        storeMode: inferredMode,
        title: editingItem.title || '',
        category: editingItem.category || 'Atribut & Seragam',
        price: String(editingItem.price ?? ''),
        unit: editingItem.unit || 'pcs',
        stock: editingItem.stock !== undefined ? String(editingItem.stock) : '',
        minOrder: editingItem.minOrder !== undefined ? String(editingItem.minOrder) : '1',
        status: editingItem.status || 'Tersedia',
        description: editingItem.description || '',
        imageUrl: editingItem.imageUrl || '',
        galleryUrls: Array.isArray(editingItem.galleryUrls) ? editingItem.galleryUrls : [],
        storeUrl: editingItem.storeUrl || '',
        storeName: editingItem.storeName || '',
        storeAddress: editingItem.storeAddress || '',
        storeHours: editingItem.storeHours || '',
        prepTime: editingItem.prepTime || '',
        deliveryOptions:
          Array.isArray(editingItem.deliveryOptions) && editingItem.deliveryOptions.length > 0
            ? editingItem.deliveryOptions
            : ['Ambil di Toko / Sekretariat', 'Antar Kurir Lokal'],
        variants: Array.isArray(editingItem.variants)
          ? editingItem.variants.map((v) => ({
              name: v.name || '',
              priceDelta: String(v.priceDelta ?? 0),
              stock: v.stock !== undefined ? String(v.stock) : '',
            }))
          : [],
        promoBadge: editingItem.promoBadge || '',
        sellerName: editingItem.sellerName || '',
        pimpinanName: editingItem.pimpinanName || '',
        tingkat: editingItem.tingkat || 'PAC',
        banom: editingItem.banom || 'Bersama',
        whatsapp: editingItem.whatsapp || '',
      });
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
        userData?.banom === 'IPNU' || userData?.banom === 'IPPNU' ? userData.banom : 'Bersama';

      setForm({
        ...createEmptyForm(),
        sellerName: userData?.displayName || user?.displayName || '',
        pimpinanName: userData?.asalPimpinan || '',
        tingkat: defaultTingkat,
        banom: defaultBanom,
        whatsapp: userData?.phoneNumber || userData?.noHp || '',
      });
    }
  }, [isOpen, editingItem, user, userData, role]);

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
    try {
      const res = await authFetch('/api/marketplace/link-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data.preview) {
        setPreviewNotice(data?.error || 'Tidak dapat membaca halaman dari link toko ini.');
        return;
      }

      const p = data.preview;
      const detected: ExtendedDetectedProduct[] = Array.isArray(p.detectedProducts)
        ? p.detectedProducts
        : [];
      setDetectedProducts(detected);
      setSelectedDetectedIndices(detected.slice(0, 50).map((_, idx) => idx));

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

        return {
          ...prev,
          storeMode: p.isDirectImage ? prev.storeMode : 'link',
          storeUrl: p.isDirectImage ? prev.storeUrl : p.sourceUrl || normalized,
          storeName:
            shouldFill(prev.storeName) && p.storeName
              ? String(p.storeName).slice(0, 140)
              : prev.storeName,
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
        setPreviewNotice(
          `Ditemukan ${detected.length} produk/menu dari link toko, galeri, dan profil toko siap diimpor.`
        );
        showToast(`${detected.length} produk dari link toko siap digunakan!`, 'success');
      } else if (p.title || p.imageUrl) {
        setPreviewNotice(
          data.warning || 'Data toko & halaman utama berhasil diisi otomatis dari link.'
        );
        showToast('Data toko berhasil diisi otomatis dari link.', 'success');
      } else {
        setPreviewNotice(
          data.warning ||
            'Tampilan halaman toko dimuat. Lengkapi nama produk dan harga di bawah.'
        );
      }
    } catch {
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
      setPreviewNotice('Foto utama produk berhasil diunggah.');
      showToast('Foto produk berhasil diunggah.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah foto produk.', 'error');
    } finally {
      setIsUploadingPhoto(false);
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
      return { ...prev, deliveryOptions: next.slice(0, 6) };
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

  const buildSanitizedPayload = (overrides?: Partial<FormState>) => {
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
    }
    if (minOrderNum !== undefined && Number.isFinite(minOrderNum) && minOrderNum >= 1) {
      payload.minOrder = minOrderNum;
    }
    if (src.storeName.trim()) {
      payload.storeName = src.storeName.trim().slice(0, 140);
    }
    if (src.storeAddress.trim()) {
      payload.storeAddress = src.storeAddress.trim().slice(0, 300);
    }
    if (src.storeHours.trim()) {
      payload.storeHours = src.storeHours.trim().slice(0, 80);
    }
    if (src.prepTime.trim()) {
      payload.prepTime = src.prepTime.trim().slice(0, 80);
    }
    if (src.promoBadge.trim()) {
      payload.promoBadge = src.promoBadge.trim().slice(0, 40);
    }
    if (cleanGallery.length > 0) {
      payload.galleryUrls = cleanGallery;
    }
    if (src.deliveryOptions.length > 0) {
      payload.deliveryOptions = src.deliveryOptions.slice(0, 6).map((d) => String(d).slice(0, 60));
    }
    if (cleanVariants.length > 0) {
      payload.variants = cleanVariants;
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
        showToast(
          failed > 0
            ? `${imported} menu terbit, ${failed} gagal diimpor.`
            : `${imported} produk/menu dari link toko berhasil diterbitkan!`,
          failed > 0 ? 'info' : 'success'
        );
        if (failed === 0) onClose();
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canSell) return;

    const title = form.title.trim();
    const price = Math.round(Number(form.price));
    const waClean = normalizeWhatsApp(form.whatsapp);
    const sellerName = form.sellerName.trim();
    const pimpinanName = form.pimpinanName.trim();

    if (!title || !sellerName || !pimpinanName) {
      showToast('Nama produk, penjual, dan asal pimpinan wajib diisi.', 'error');
      return;
    }
    if (form.storeMode === 'manual' && !form.storeName.trim()) {
      showToast('Untuk Toko Manual, isi Nama Toko / Usaha Anda.', 'error');
      return;
    }
    if (!Number.isFinite(price) || price < 0 || price > 1_000_000_000) {
      showToast('Harga produk harus berupa angka yang valid.', 'error');
      return;
    }
    if (waClean.length < 6 || waClean.length > 30) {
      showToast('Nomor WhatsApp aktif wajib diisi dengan benar.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const payload = buildSanitizedPayload();

      if (editingItem) {
        await updateDoc(doc(db, 'marketplace_items', editingItem.id), payload);
        showToast('Produk marketplace berhasil diperbarui.', 'success');
        onClose();
      } else {
        await addDoc(collection(db, 'marketplace_items'), payload);
        showToast('Produk berhasil ditambahkan ke Marketplace Pimpinan.', 'success');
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
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)] shrink-0">
          <div>
            <h2 className="text-base font-black">
              {editingItem ? 'Edit Toko & Produk Marketplace' : 'Buat Toko / Tambah Produk'}
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Pilih impor otomatis dari link toko online atau buat toko lokal manual dengan etalase lengkap.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4 overflow-y-auto text-xs">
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
                    if (pasted && normalizeStoreInputUrl(pasted)) {
                      window.setTimeout(() => fetchStorePreview(pasted, !editingItem), 60);
                    }
                  }}
                  onBlur={() => {
                    if (form.storeUrl.trim() && !form.title.trim()) {
                      fetchStorePreview(form.storeUrl, true);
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
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium leading-snug">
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

          {/* Store Identity & Operations Section */}
          <div className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-[var(--text-main)] flex items-center gap-1.5">
                <Store size={14} className="text-emerald-500" />
                <span>
                  {form.storeMode === 'manual'
                    ? 'Profil & Layanan Toko Manual *'
                    : 'Identitas & Lokasi Toko'}
                </span>
              </p>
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
                  onChange={(e) => setForm
