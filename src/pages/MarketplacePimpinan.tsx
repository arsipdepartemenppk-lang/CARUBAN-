import React, { useEffect, useMemo, useState } from 'react';
import {
  Store,
  Plus,
  Search,
  MessageCircle,
  Edit2,
  Trash2,
  X,
  Package,
  Building2,
  Tag,
  CheckCircle2,
  Clock,
  AlertCircle,
  ShoppingBag,
  Receipt,
  Settings,
  Inbox,
  ExternalLink,
  Globe,
  MapPin,
  Truck,
  ArrowLeft,
  RotateCcw,
  Wallet,
  Landmark,
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  deleteDoc,
  doc,
  getDoc,
} from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { db, auth } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { isAdminOrDeveloper, isDeveloperRole, isPROrAbove } from '../utils/rbac';
import { authFetch } from '../utils/authFetch';
import { cn } from '../lib/utils';
import { MarketplaceCheckoutModal } from '../components/marketplace/MarketplaceCheckoutModal';
import { MarketplacePaymentSettingsModal } from '../components/marketplace/MarketplacePaymentSettingsModal';
import { MarketplaceOrdersPanel } from '../components/marketplace/MarketplaceOrdersPanel';
import { MarketplaceStoreFormModal } from '../components/marketplace/MarketplaceStoreFormModal';
import { MarketplaceCashAndWalletPanel } from '../components/marketplace/MarketplaceCashAndWalletPanel';
import {
  MarketplaceImage,
  StorefrontHomepagePreview,
  extractHostname,
  looksLikeWebpageUrl,
  normalizeStoreInputUrl,
} from '../components/marketplace/MarketplaceImage';
import {
  formatRupiah,
  isSafeHttpUrl,
  normalizeWhatsApp,
  type GatewayConfigStatus,
  type MarketplaceBanom,
  type MarketplaceCategory,
  type MarketplaceItem,
  type MarketplaceOrder,
  type MarketplacePaymentConfig,
  type MarketplaceProductVariant,
  type MarketplaceStatus,
  type MarketplaceTingkat,
} from '../types/marketplacePayment';

const CATEGORIES: MarketplaceCategory[] = [
  'Atribut & Seragam',
  'Buku & Modul',
  'Jasa Desain & Media',
  'Merchandise',
  'Konsumsi & Katering',
  'Lainnya',
];

const TINGKAT_OPTIONS: MarketplaceTingkat[] = ['PC', 'PAC', 'PK', 'PR'];
const BANOM_OPTIONS: MarketplaceBanom[] = ['IPNU', 'IPPNU', 'Bersama'];

const isSafeImageUrl = (url?: string): boolean => {
  const s = (url || '').trim();
  if (!s) return false;
  if (s.startsWith('/uploads/') || s.startsWith('/api/media/')) {
    return !s.includes('..');
  }
  return isSafeHttpUrl(s);
};

const getItemGallery = (item: MarketplaceItem): string[] =>
  Array.from(
    new Set(
      [
        item.imageUrl,
        ...(Array.isArray(item.galleryUrls) ? item.galleryUrls : []),
      ].filter((u): u is string => Boolean(u && isSafeImageUrl(u) && !looksLikeWebpageUrl(u)))
    )
  );

const getPrimaryImageUrl = (item: MarketplaceItem): string => {
  const gallery = getItemGallery(item);
  if (gallery.length > 0) return gallery[0];
  return item.imageUrl || '';
};

const getItemPriceRange = (
  item: MarketplaceItem
): { min: number; max: number; hasRange: boolean } => {
  const base = Number.isFinite(item.price) ? Math.max(0, item.price) : 0;
  if (!Array.isArray(item.variants) || item.variants.length === 0) {
    return { min: base, max: base, hasRange: false };
  }
  const prices = item.variants.map((v) => Math.max(0, base + (Number(v.priceDelta) || 0)));
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  return { min, max, hasRange: max > min };
};

const getItemStoreKey = (item: MarketplaceItem): string =>
  (item.storeName || item.pimpinanName || '').trim().toLowerCase();

export default function MarketplacePimpinan() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const isAdmin = isAdminOrDeveloper(role);
  const isDeveloper = isDeveloperRole(role, user?.email);
  const canSell = Boolean(user) && isPROrAbove(role);

  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | MarketplaceCategory>('Semua');
  const [selectedTingkat, setSelectedTingkat] = useState<'Semua' | MarketplaceTingkat>('Semua');
  const [selectedBanom, setSelectedBanom] = useState<'Semua' | MarketplaceBanom>('Semua');
  const [sortBy, setSortBy] = useState<'terbaru' | 'termurah' | 'tertinggi'>('terbaru');
  const [showMineOnly, setShowMineOnly] = useState(false);
  const [activeStoreFilter, setActiveStoreFilter] = useState<{
    sellerUid?: string;
    name: string;
  } | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<MarketplaceItem | null>(null);
  const [selectedDetailVariant, setSelectedDetailVariant] =
    useState<MarketplaceProductVariant | null>(null);
  const [selectedGalleryUrl, setSelectedGalleryUrl] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MarketplaceItem | null>(null);

  // Payment Gateway & Orders State
  const [activeTab, setActiveTab] = useState<
    'katalog' | 'pesanan_saya' | 'pesanan_masuk' | 'dompet_unit' | 'kas_aplikasi'
  >('katalog');
  const [paymentConfig, setPaymentConfig] = useState<MarketplacePaymentConfig | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayConfigStatus>({
    activeProvider: 'manual',
    providers: {
      xendit: { configured: false, isProduction: false },
      midtrans: { configured: false, isProduction: false },
    },
  });
  const [myOrders, setMyOrders] = useState<MarketplaceOrder[]>([]);
  const [myOrdersLoading, setMyOrdersLoading] = useState(false);
  const [incomingOrders, setIncomingOrders] = useState<MarketplaceOrder[]>([]);
  const [incomingOrdersLoading, setIncomingOrdersLoading] = useState(false);
  const [verifiedLedgerMap, setVerifiedLedgerMap] = useState<
    Record<string, Partial<MarketplaceOrder>>
  >({});
  const [checkoutItem, setCheckoutItem] = useState<MarketplaceItem | null>(null);
  const [checkoutVariant, setCheckoutVariant] = useState<MarketplaceProductVariant | null>(null);
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);
  const [invoiceOrderFallback, setInvoiceOrderFallback] = useState<MarketplaceOrder | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    const q = query(
      collection(db, 'marketplace_items'),
      orderBy('createdAt', 'desc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: MarketplaceItem[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MarketplaceItem, 'id'>),
        }));
        setItems(rows);
        setLoading(false);
      },
      (err) => {
        console.warn('Marketplace listener notice:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, [user]);

  // Load merchant payment config + server gateway capability status
  useEffect(() => {
    if (!user) return;
    let active = true;
    getDoc(doc(db, 'marketplace_payment_config', 'official'))
      .then((snap) => {
        if (active && snap.exists()) {
          setPaymentConfig(snap.data() as MarketplacePaymentConfig);
        }
      })
      .catch(() => {
        // Ignore if not yet created
      });

    authFetch('/api/marketplace/payment/config-status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data?.ok && data.providers) {
          setGatewayStatus({
            activeProvider: data.activeProvider || 'manual',
            providers: data.providers,
            ...(data.commissionSettings ? { commissionSettings: data.commissionSettings } : {}),
          });
        }
      })
      .catch(() => {
        // Keep manual fallback if unreachable
      });

    return () => {
      active = false;
    };
  }, [user]);

  // Buyer orders listener
  useEffect(() => {
    if (!user) {
      setMyOrders([]);
      return;
    }
    setMyOrdersLoading(true);
    const q = query(
      collection(db, 'marketplace_orders'),
      where('buyerUid', '==', user.uid),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: MarketplaceOrder[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MarketplaceOrder, 'id'>),
          }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setMyOrders(rows);
        setMyOrdersLoading(false);
      },
      (err) => {
        console.warn('Buyer orders listener notice:', err);
        setMyOrdersLoading(false);
      }
    );
    return () => unsub();
  }, [user]);

  // Seller / Admin incoming orders listener
  useEffect(() => {
    if (!user || (!canSell && !isAdmin)) {
      setIncomingOrders([]);
      return;
    }
    setIncomingOrdersLoading(true);
    const q = isAdmin
      ? query(collection(db, 'marketplace_orders'), limit(150))
      : query(
          collection(db, 'marketplace_orders'),
          where('sellerUid', '==', user.uid),
          limit(150)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows: MarketplaceOrder[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MarketplaceOrder, 'id'>),
          }))
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setIncomingOrders(rows);
        setIncomingOrdersLoading(false);
      },
      (err) => {
        console.warn('Seller orders listener notice:', err);
        setIncomingOrdersLoading(false);
      }
    );
    return () => unsub();
  }, [user, canSell, isAdmin]);

  const mergeWithLedger = useMemo(() => {
    return (orders: MarketplaceOrder[]) =>
      orders.map((order) => {
        const ledger = verifiedLedgerMap[order.orderId];
        if (!ledger) return order;
        const preferLedgerEdits =
          Boolean(ledger.updatedAt) &&
          (!order.updatedAt || ledger.updatedAt >= order.updatedAt);
        return {
          ...order,
          status: ledger.status || order.status,
          paidAt: ledger.paidAt || order.paidAt,
          paymentChannel: ledger.paymentChannel || order.paymentChannel,
          fulfillmentStatus: ledger.fulfillmentStatus || order.fulfillmentStatus,
          expiresAt: ledger.expiresAt || order.expiresAt,
          paymentUrl: ledger.paymentUrl || order.paymentUrl,
          gatewayVerified: ledger.gatewayVerified ?? order.gatewayVerified,
          unit_tier: ledger.unit_tier || order.unit_tier,
          subtotal_amount_rp: ledger.subtotal_amount_rp ?? order.subtotal_amount_rp,
          shipping_amount_rp: ledger.shipping_amount_rp ?? order.shipping_amount_rp,
          gateway_fee_rp: ledger.gateway_fee_rp ?? order.gateway_fee_rp,
          gross_amount_rp: ledger.gross_amount_rp ?? order.gross_amount_rp,
          commission_percent_snapshot:
            ledger.commission_percent_snapshot ?? order.commission_percent_snapshot,
          commission_amount_rp: ledger.commission_amount_rp ?? order.commission_amount_rp,
          seller_net_amount_rp: ledger.seller_net_amount_rp ?? order.seller_net_amount_rp,
          payment_channel: ledger.payment_channel || order.payment_channel,
          payment_ref_id: ledger.payment_ref_id || order.payment_ref_id,
          ledger_status: ledger.ledger_status || order.ledger_status,
          ...(preferLedgerEdits
            ? {
                ...(ledger.buyerName !== undefined ? { buyerName: ledger.buyerName } : {}),
                ...(ledger.buyerPhone !== undefined ? { buyerPhone: ledger.buyerPhone } : {}),
                ...(ledger.shippingMethod !== undefined
                  ? { shippingMethod: ledger.shippingMethod }
                  : {}),
                ...(ledger.shippingAddress !== undefined
                  ? { shippingAddress: ledger.shippingAddress }
                  : {}),
                ...(ledger.notes !== undefined ? { notes: ledger.notes } : {}),
                ...(ledger.sellerNote !== undefined ? { sellerNote: ledger.sellerNote } : {}),
                updatedAt: ledger.updatedAt || order.updatedAt,
              }
            : {}),
        };
      });
  }, [verifiedLedgerMap]);

  const mergedMyOrders = useMemo(() => mergeWithLedger(myOrders), [mergeWithLedger, myOrders]);
  const mergedIncomingOrders = useMemo(
    () => mergeWithLedger(incomingOrders),
    [mergeWithLedger, incomingOrders]
  );

  const activeInvoiceOrder = useMemo(() => {
    if (!invoiceOrderId) return invoiceOrderFallback;
    return (
      mergedMyOrders.find((o) => o.orderId === invoiceOrderId) ||
      mergedIncomingOrders.find((o) => o.orderId === invoiceOrderId) ||
      (invoiceOrderFallback && verifiedLedgerMap[invoiceOrderId]
        ? { ...invoiceOrderFallback, ...verifiedLedgerMap[invoiceOrderId] }
        : invoiceOrderFallback)
    );
  }, [
    invoiceOrderId,
    invoiceOrderFallback,
    mergedMyOrders,
    mergedIncomingOrders,
    verifiedLedgerMap,
  ]);

  const allTrackedOrderIdsKey = useMemo(() => {
    const ids = Array.from(
      new Set([...myOrders.map((o) => o.orderId), ...incomingOrders.map((o) => o.orderId)])
    )
      .slice(0, 50)
      .sort();
    return ids.join(',');
  }, [myOrders, incomingOrders]);

  // Reconcile server-authoritative payment ledger (Xendit/Midtrans webhook + live API status + seller fulfillment)
  useEffect(() => {
    if (!user || !allTrackedOrderIdsKey) return;
    let active = true;
    const orderIds = allTrackedOrderIdsKey.split(',').filter(Boolean);
    const hasPendingGateway = [...myOrders, ...incomingOrders].some(
      (o) =>
        (o.paymentProvider === 'xendit' || o.paymentProvider === 'midtrans') &&
        (verifiedLedgerMap[o.orderId]?.status || o.status) === 'menunggu_pembayaran'
    );

    const runReconcile = (refreshGateway: boolean) => {
      authFetch('/api/marketplace/payment/reconcile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderIds, refreshGateway }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!active || !data?.ok || !data.orders) return;
          setVerifiedLedgerMap((prev) => ({
            ...prev,
            ...data.orders,
          }));
        })
        .catch(() => {
          // Keep current local state if server unreachable
        });
    };

    runReconcile(hasPendingGateway);

    const handleFocus = () => runReconcile(true);
    window.addEventListener('focus', handleFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', handleFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, allTrackedOrderIdsKey, activeTab]);

  // Handle redirect return from Xendit/Midtrans (?order=CC-MKT-...&payment=success|failed)
  useEffect(() => {
    const orderParam = searchParams.get('order');
    const paymentHint = searchParams.get('payment');
    if (!orderParam || !user) return;
    const found =
      mergedMyOrders.find((o) => o.orderId === orderParam) ||
      mergedIncomingOrders.find((o) => o.orderId === orderParam);
    if (!found) return;

    setActiveTab('pesanan_saya');
    setCheckoutItem(null);
    setInvoiceOrderId(found.orderId);
    setInvoiceOrderFallback(found);
    setIsCheckoutOpen(true);

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('order');
    nextParams.delete('payment');
    setSearchParams(nextParams, { replace: true });

    // ALWAYS verify real status from server API (never trust ?payment=success query param alone)
    authFetch(`/api/marketplace/payment/status/${encodeURIComponent(orderParam)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.ok) return;
        const patch: Partial<MarketplaceOrder> = {
          status: data.status,
          ...(data.paidAt ? { paidAt: data.paidAt } : {}),
          ...(data.paymentChannel ? { paymentChannel: data.paymentChannel } : {}),
          ...(data.fulfillmentStatus ? { fulfillmentStatus: data.fulfillmentStatus } : {}),
          gatewayVerified: true,
        };
        setVerifiedLedgerMap((prev) => ({
          ...prev,
          [orderParam]: { ...(prev[orderParam] || {}), ...patch },
        }));
        if (data.status === 'lunas') {
          showToast('Pembayaran berhasil diverifikasi LUNAS oleh server!', 'success');
        } else if (
          paymentHint === 'failed' ||
          data.status === 'kedaluwarsa' ||
          data.status === 'dibatalkan'
        ) {
          showToast('Pembayaran belum selesai atau telah berakhir.', 'info');
        } else {
          showToast(
            'Menunggu konfirmasi akhir dari Xendit. Klik Cek Status jika baru membayar.',
            'info'
          );
        }
      })
      .catch(() => {
        // Modal will allow manual refresh
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, user, mergedMyOrders, mergedIncomingOrders]);

  // Close top-most modal on Escape key
  useEffect(() => {
    if (!selectedDetail && !deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFormOpen || isCheckoutOpen || isSettingsOpen) return;
        if (deleteTarget) {
          setDeleteTarget(null);
        } else {
          setSelectedDetail(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDetail, deleteTarget, isFormOpen, isCheckoutOpen, isSettingsOpen]);

  // Keep detail modal synced with live Firestore updates
  const activeDetail = useMemo(() => {
    if (!selectedDetail) return null;
    return items.find((i) => i.id === selectedDetail.id) || selectedDetail;
  }, [selectedDetail, items]);

  const activeDetailVariant = useMemo(() => {
    if (
      !activeDetail ||
      !Array.isArray(activeDetail.variants) ||
      activeDetail.variants.length === 0
    ) {
      return null;
    }
    if (selectedDetailVariant) {
      const matched = activeDetail.variants.find((v) => v.name === selectedDetailVariant.name);
      if (matched) return matched;
    }
    return (
      activeDetail.variants.find((v) => v.stock === undefined || v.stock > 0) ||
      activeDetail.variants[0]
    );
  }, [activeDetail, selectedDetailVariant]);

  const openDetailModal = (item: MarketplaceItem) => {
    setSelectedDetail(item);
    const availableVar =
      Array.isArray(item.variants) && item.variants.length > 0
        ? item.variants.find((v) => v.stock === undefined || v.stock > 0) || item.variants[0]
        : null;
    setSelectedDetailVariant(availableVar);
    const gallery = getItemGallery(item);
    setSelectedGalleryUrl(gallery[0] || item.imageUrl || '');
  };

  const openCheckoutForItem = (
    item: MarketplaceItem,
    variant?: MarketplaceProductVariant | null
  ) => {
    if (!user) {
      showToast('Silakan masuk terlebih dahulu untuk melakukan pembelian.', 'info');
      return;
    }
    if (item.status === 'Habis') {
      showToast('Produk ini sedang habis.', 'info');
      return;
    }
    const defaultVar =
      variant ||
      (Array.isArray(item.variants) && item.variants.length > 0
        ? item.variants.find((v) => v.stock === undefined || v.stock > 0) || item.variants[0]
        : null);
    if (defaultVar && defaultVar.stock !== undefined && defaultVar.stock <= 0) {
      showToast(`Varian "${defaultVar.name}" sedang habis. Pilih varian lain.`, 'info');
      return;
    }
    setSelectedDetail(null);
    setInvoiceOrderId(null);
    setInvoiceOrderFallback(null);
    setCheckoutItem(item);
    setCheckoutVariant(defaultVar);
    setIsCheckoutOpen(true);
  };

  const openInvoiceForOrder = (order: MarketplaceOrder) => {
    setCheckoutItem(null);
    setInvoiceOrderId(order.orderId);
    setInvoiceOrderFallback(order);
    setIsCheckoutOpen(true);
  };

  const patchLocalOrder = (orderId: string, patch: Partial<MarketplaceOrder>) => {
    setVerifiedLedgerMap((prev) => ({
      ...prev,
      [orderId]: { ...(prev[orderId] || {}), ...patch },
    }));
    setMyOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, ...patch } : o)));
    setIncomingOrders((prev) =>
      prev.map((o) => (o.orderId === orderId ? { ...o, ...patch } : o))
    );
  };

  const removeLocalOrder = (orderId: string) => {
    setVerifiedLedgerMap((prev) => {
      if (!(orderId in prev)) return prev;
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
    setMyOrders((prev) => prev.filter((o) => o.orderId !== orderId));
    setIncomingOrders((prev) => prev.filter((o) => o.orderId !== orderId));
    if (invoiceOrderId === orderId) {
      setIsCheckoutOpen(false);
      setInvoiceOrderId(null);
      setInvoiceOrderFallback(null);
    }
  };

  const pendingBuyerCount = useMemo(
    () => mergedMyOrders.filter((o) => o.status === 'menunggu_pembayaran').length,
    [mergedMyOrders]
  );

  const pendingIncomingCount = useMemo(
    () =>
      mergedIncomingOrders.filter(
        (o) =>
          o.status === 'menunggu_pembayaran' ||
          o.status === 'menunggu_verifikasi' ||
          o.status === 'lunas'
      ).length,
    [mergedIncomingOrders]
  );

  const myItemsCount = useMemo(
    () => (user ? items.filter((i) => i.sellerUid === user.uid).length : 0),
    [items, user]
  );

  const hasActiveFilters = Boolean(
    searchTerm.trim() ||
      selectedCategory !== 'Semua' ||
      selectedTingkat !== 'Semua' ||
      selectedBanom !== 'Semua' ||
      sortBy !== 'terbaru' ||
      showMineOnly ||
      activeStoreFilter
  );

  const resetAllFilters = () => {
    setSearchTerm('');
    setSelectedCategory('Semua');
    setSelectedTingkat('Semua');
    setSelectedBanom('Semua');
    setSortBy('terbaru');
    setShowMineOnly(false);
    setActiveStoreFilter(null);
  };

  const allStoreItems = useMemo(() => {
    if (!activeStoreFilter) return [];
    const targetName = activeStoreFilter.name.toLowerCase();
    return items.filter((item) => {
      if (getItemStoreKey(item) !== targetName) return false;
      if (activeStoreFilter.sellerUid && item.sellerUid !== activeStoreFilter.sellerUid) {
        return false;
      }
      return true;
    });
  }, [items, activeStoreFilter]);

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = items.filter((item) => {
      if (showMineOnly && user && item.sellerUid !== user.uid) return false;
      if (activeStoreFilter) {
        if (getItemStoreKey(item) !== activeStoreFilter.name.toLowerCase()) return false;
        if (activeStoreFilter.sellerUid && item.sellerUid !== activeStoreFilter.sellerUid) {
          return false;
        }
      }
      if (selectedCategory !== 'Semua' && item.category !== selectedCategory) return false;
      if (selectedTingkat !== 'Semua' && item.tingkat !== selectedTingkat) return false;
      if (selectedBanom !== 'Semua' && item.banom !== selectedBanom) return false;
      if (!term) return true;
      const variantMatch =
        Array.isArray(item.variants) &&
        item.variants.some((v) => (v.name || '').toLowerCase().includes(term));
      return (
        item.title.toLowerCase().includes(term) ||
        item.pimpinanName.toLowerCase().includes(term) ||
        (item.storeName || '').toLowerCase().includes(term) ||
        (item.storeAddress || '').toLowerCase().includes(term) ||
        (item.promoBadge || '').toLowerCase().includes(term) ||
        item.sellerName.toLowerCase().includes(term) ||
        item.category.toLowerCase().includes(term) ||
        (item.description || '').toLowerCase().includes(term) ||
        variantMatch
      );
    });
    if (sortBy === 'termurah') {
      return [...list].sort((a, b) => getItemPriceRange(a).min - getItemPriceRange(b).min);
    }
    if (sortBy === 'tertinggi') {
      return [...list].sort((a, b) => getItemPriceRange(b).max - getItemPriceRange(a).max);
    }
    return [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [
    items,
    searchTerm,
    selectedCategory,
    selectedTingkat,
    selectedBanom,
    sortBy,
    showMineOnly,
    activeStoreFilter,
    user,
  ]);

  const activeStoreMeta = useMemo(() => {
    if (!activeStoreFilter || allStoreItems.length === 0) return null;
    const sample =
      allStoreItems.find((i) => i.storeAddress || i.storeHours || i.storeUrl || i.prepTime) ||
      allStoreItems[0];
    const normalizedStoreUrl =
      normalizeStoreInputUrl(sample.storeUrl) ||
      (sample.imageUrl && looksLikeWebpageUrl(sample.imageUrl)
        ? normalizeStoreInputUrl(sample.imageUrl)
        : '');
    return {
      name: activeStoreFilter.name,
      pimpinanName: sample.pimpinanName,
      sellerName: sample.sellerName,
      storeHours: sample.storeHours,
      prepTime: sample.prepTime,
      storeAddress: sample.storeAddress,
      deliveryOptions: Array.isArray(sample.deliveryOptions) ? sample.deliveryOptions : [],
      storeUrl: normalizedStoreUrl,
      whatsapp: normalizeWhatsApp(sample.whatsapp),
      count: allStoreItems.length,
    };
  }, [activeStoreFilter, allStoreItems]);

  const stats = useMemo(() => {
    const tersedia = items.filter((i) => i.status === 'Tersedia').length;
    const storeCount = new Set(items.map((i) => getItemStoreKey(i)).filter(Boolean)).size;
    return { total: items.length, tersedia, pimpinanCount: storeCount };
  }, [items]);

  const openCreateModal = () => {
    setEditingItem(null);
    setIsFormOpen(true);
  };

  const openEditModal = (item: MarketplaceItem) => {
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const openStorefrontFilter = (item: MarketplaceItem) => {
    const label = (item.storeName || item.pimpinanName).trim();
    if (!label) return;
    setShowMineOnly(false);
    setActiveStoreFilter({ sellerUid: item.sellerUid, name: label });
    setSelectedDetail(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'marketplace_items', deleteTarget.id));
      showToast('Produk berhasil dihapus.', 'success');
      if (selectedDetail?.id === deleteTarget.id) setSelectedDetail(null);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.DELETE,
          `marketplace_items/${deleteTarget.id}`,
          auth
        );
      } catch {
        showToast('Gagal menghapus produk.', 'error');
      }
    } finally {
      setDeleteTarget(null);
    }
  };

  const buildOrderUrl = (
    item: MarketplaceItem,
    variant?: MarketplaceProductVariant | null
  ) => {
    const wa = normalizeWhatsApp(item.whatsapp);
    if (!wa) return '';
    const unitPrice = Math.max(0, item.price + (variant?.priceDelta || 0));
    const storeLabel = item.storeName
      ? `${item.storeName} (${item.pimpinanName})`
      : item.pimpinanName;
    const variantPart = variant?.name ? ` — Varian: ${variant.name}` : '';
    const text = encodeURIComponent(
      `Assalamu'alaikum, saya tertarik memesan *${item.title}${variantPart}* (${formatRupiah(unitPrice)}${item.unit ? `/${item.unit}` : ''}) dari ${storeLabel} melalui Marketplace Pimpinan Caruban Core. Apakah masih tersedia?`
    );
    return `https://wa.me/${wa}?text=${text}`;
  };

  const renderStatusBadge = (status: MarketplaceStatus) => {
    if (status === 'Tersedia') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
          <CheckCircle2 size={10} /> Tersedia
        </span>
      );
    }
    if (status === 'Pre-Order') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 text-[10px] font-bold">
          <Clock size={10} /> Pre-Order
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 text-[10px] font-bold">
        <AlertCircle size={10} /> Habis
      </span>
    );
  };

  return (
    <div className="text-[var(--text-main)] space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-emerald-500">
            Ekonomi Kemandirian PC · PAC · PK · PR
          </p>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight flex items-center gap-2.5">
            <Store className="text-emerald-500 shrink-0" />
            Marketplace Pimpinan
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Etalase produk dan jasa unit usaha pimpinan IPNU–IPPNU Kabupaten Cirebon.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isDeveloper && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="h-10 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              title="Pengaturan Gateway Pembayaran (Khusus Developer)"
            >
              <Settings size={15} className="text-emerald-500" />
              <span className="hidden sm:inline">Pembayaran</span>
            </button>
          )}
          {canSell && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Plus size={16} />
              <span>Tambah Produk</span>
            </button>
          )}
        </div>
      </header>

      {/* Clean KPI Strip */}
      <div className="grid grid-cols-3 border border-[var(--border-main)] rounded-2xl divide-x divide-[var(--border-main)] bg-[var(--bg-card)]">
        <div className="p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Total Produk</p>
          <p className="text-xl sm:text-2xl font-black tabular-nums mt-0.5">{stats.total}</p>
        </div>
        <div className="p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Siap Pesan</p>
          <p className="text-xl sm:text-2xl font-black text-emerald-500 tabular-nums mt-0.5">
            {stats.tersedia}
          </p>
        </div>
        <div className="p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Toko / Unit</p>
          <p className="text-xl sm:text-2xl font-black tabular-nums mt-0.5">
            {stats.pimpinanCount}
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      {user && (
        <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] w-fit max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('katalog')}
            className={cn(
              'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
              activeTab === 'katalog'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Store size={14} />
            <span>Katalog Produk</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pesanan_saya')}
            className={cn(
              'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
              activeTab === 'pesanan_saya'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Receipt size={14} />
            <span>Pesanan Saya</span>
            {pendingBuyerCount > 0 && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums',
                  activeTab === 'pesanan_saya'
                    ? 'bg-white/20 text-white'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                )}
              >
                {pendingBuyerCount}
              </span>
            )}
          </button>
          {(canSell || isAdmin) && (
            <button
              type="button"
              onClick={() => setActiveTab('pesanan_masuk')}
              className={cn(
                'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                activeTab === 'pesanan_masuk'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Inbox size={14} />
              <span>Pesanan Masuk</span>
              {pendingIncomingCount > 0 && (
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums',
                    activeTab === 'pesanan_masuk'
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  )}
                >
                  {pendingIncomingCount}
                </span>
              )}
            </button>
          )}
          {(canSell || isAdmin) && (
            <button
              type="button"
              onClick={() => setActiveTab('dompet_unit')}
              className={cn(
                'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                activeTab === 'dompet_unit'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Wallet size={14} />
              <span>Dompet Unit</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('kas_aplikasi')}
              className={cn(
                'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                activeTab === 'kas_aplikasi'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Landmark size={14} />
              <span>Kas & Payout</span>
            </button>
          )}
        </div>
      )}

      {activeTab === 'pesanan_saya' && user ? (
        <MarketplaceOrdersPanel
          mode="buyer"
          orders={mergedMyOrders}
          loading={myOrdersLoading}
          isAdmin={isAdmin}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
          onOrderDeleted={removeLocalOrder}
        />
      ) : activeTab === 'pesanan_masuk' && (canSell || isAdmin) ? (
        <MarketplaceOrdersPanel
          mode="seller"
          orders={mergedIncomingOrders}
          loading={incomingOrdersLoading}
          isAdmin={isAdmin}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
          onOrderDeleted={removeLocalOrder}
        />
      ) : activeTab === 'dompet_unit' && (canSell || isAdmin) ? (
        <MarketplaceCashAndWalletPanel
          mode="unit"
          commissionPercent={gatewayStatus.commissionSettings?.commission_percent ?? 2}
        />
      ) : activeTab === 'kas_aplikasi' && isAdmin ? (
        <MarketplaceCashAndWalletPanel
          mode="admin"
          commissionPercent={gatewayStatus.commissionSettings?.commission_percent ?? 2}
        />
      ) : (
        <>
          {/* Filter Bar */}
          <div className="flex flex-col lg:flex-row gap-2.5 lg:items-center">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari menu, varian, atribut, jasa desain, atau nama toko..."
                className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedCategory}
                onChange={(e) =>
                  setSelectedCategory(e.target.value as 'Semua' | MarketplaceCategory)
                }
                aria-label="Filter Kategori"
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
              >
                <option value="Semua">Semua Kategori</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={selectedTingkat}
                onChange={(e) =>
                  setSelectedTingkat(e.target.value as 'Semua' | MarketplaceTingkat)
                }
                aria-label="Filter Tingkat Pimpinan"
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
              >
                <option value="Semua">Semua Tingkat</option>
                {TINGKAT_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <select
                value={selectedBanom}
                onChange={(e) => setSelectedBanom(e.target.value as 'Semua' | MarketplaceBanom)}
                aria-label="Filter Banom"
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
              >
                <option value="Semua">IPNU &amp; IPPNU</option>
                {BANOM_OPTIONS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'terbaru' | 'termurah' | 'tertinggi')}
                aria-label="Urutkan Produk"
                className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
              >
                <option value="terbaru">Terbaru</option>
                <option value="termurah">Termurah</option>
                <option value="tertinggi">Termahal</option>
              </select>

              {canSell && myItemsCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveStoreFilter(null);
                    setShowMineOnly((prev) => !prev);
                  }}
                  className={cn(
                    'h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                    showMineOnly
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40'
                  )}
                >
                  <Store size={13} />
                  <span>Toko Saya ({myItemsCount})</span>
                </button>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  title="Reset semua filter"
                  className="h-9 px-2.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] hover:border-emerald-500/40 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <RotateCcw size={12} />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Storefront Active Banner */}
          {activeStoreFilter && (
            <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Store size={19} />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    Etalase Toko
                  </p>
                  <h2 className="text-sm sm:text-base font-black text-[var(--text-main)] truncate">
                    {activeStoreMeta?.name || activeStoreFilter.name}
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {activeStoreMeta
                      ? [
                          activeStoreMeta.pimpinanName,
                          activeStoreMeta.storeHours ? `Buka ${activeStoreMeta.storeHours}` : '',
                          activeStoreMeta.prepTime ? activeStoreMeta.prepTime : '',
                          activeStoreMeta.storeAddress || '',
                          `${activeStoreMeta.count} produk`,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'Menampilkan produk toko terpilih'}
                  </p>
                  {activeStoreMeta && activeStoreMeta.deliveryOptions.length > 0 && (
                    <p className="text-[10px] text-[var(--text-muted)] inline-flex items-center gap-1 truncate">
                      <Truck size={11} className="text-emerald-500 shrink-0" />
                      <span className="truncate">
                        {activeStoreMeta.deliveryOptions.join(' · ')}
                      </span>
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeStoreMeta?.whatsapp && (
                  <a
                    href={`https://wa.me/${activeStoreMeta.whatsapp}?text=${encodeURIComponent(
                      `Assalamu'alaikum, saya ingin bertanya tentang katalog di *${activeStoreMeta.name}* melalui Marketplace Pimpinan Caruban Core.`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40"
                  >
                    <MessageCircle size={13} className="text-emerald-500" />
                    <span>Chat Toko</span>
                  </a>
                )}
                {activeStoreMeta?.storeUrl && isSafeHttpUrl(activeStoreMeta.storeUrl) && (
                  <a
                    href={activeStoreMeta.storeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40"
                  >
                    <ExternalLink size={13} className="text-emerald-500" />
                    <span>Website Toko</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setActiveStoreFilter(null)}
                  className="h-9 px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                >
                  <ArrowLeft size={13} />
                  <span>Semua Toko</span>
                </button>
              </div>
            </div>
          )}

          {/* Product Grid */}
          {!user ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-10 text-center space-y-2">
              <Store size={32} className="mx-auto text-emerald-500/70" />
              <p className="text-sm font-bold">Masuk untuk melihat katalog Marketplace Pimpinan</p>
              <p className="text-xs text-[var(--text-muted)]">
                Katalog produk dan jasa unit usaha pimpinan terhubung langsung dengan database organisasi.
              </p>
            </div>
          ) : loading ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
              <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              Memuat katalog Marketplace Pimpinan...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border-main)] rounded-3xl py-14 px-6 text-center space-y-3">
              <Package size={36} className="mx-auto text-[var(--text-muted)] opacity-60" />
              <div>
                <p className="text-sm font-bold text-[var(--text-main)]">
                  Belum ada produk yang sesuai filter
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  {canSell
                    ? 'Mulai tambahkan produk dari link toko online atau buat toko manual lengkap.'
                    : 'Produk dari unit usaha PC, PAC, PK, dan PR akan tampil di sini.'}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 flex-wrap">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="h-9 px-4 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                  >
                    <RotateCcw size={13} /> Reset Filter
                  </button>
                )}
                {canSell && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} /> Tambah Produk / Toko
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filteredItems.map((item) => {
                const canManage = isAdmin || (user && item.sellerUid === user.uid);
                const itemStoreUrl =
                  normalizeStoreInputUrl(item.storeUrl) ||
                  (item.imageUrl && looksLikeWebpageUrl(item.imageUrl)
                    ? normalizeStoreInputUrl(item.imageUrl)
                    : '');
                const itemStoreHost = extractHostname(itemStoreUrl);
                const storeDisplayLabel = item.storeName || itemStoreHost || item.pimpinanName;
                const variantCount = Array.isArray(item.variants) ? item.variants.length : 0;
                const priceInfo = getItemPriceRange(item);

                return (
                  <div
                    key={item.id}
                    className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden flex flex-col hover:border-emerald-500/40 transition-colors"
                  >
                    {/* Clean Top Store Bar (zero floating badge overlap) */}
                    <div className="px-3 py-1.5 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between gap-2 text-[10px]">
                      <button
                        type="button"
                        onClick={() => openStorefrontFilter(item)}
                        title={`Lihat etalase ${storeDisplayLabel}`}
                        className="flex items-center gap-1.5 min-w-0 text-left hover:text-emerald-500 transition-colors cursor-pointer"
                      >
                        {itemStoreHost ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                        ) : (
                          <Store size={11} className="text-emerald-500 shrink-0" />
                        )}
                        <span className="font-semibold text-[var(--text-main)] truncate">
                          {storeDisplayLabel}
                        </span>
                      </button>
                      <span className="font-semibold text-[var(--text-muted)] shrink-0">
                        {item.tingkat} · {item.banom}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => openDetailModal(item)}
                      className="aspect-[4/3] w-full bg-[var(--bg-app)] relative overflow-hidden flex items-center justify-center cursor-pointer"
                    >
                      <MarketplaceImage
                        imageUrl={getPrimaryImageUrl(item)}
                        storeUrl={item.storeUrl}
                        storeName={item.storeName || item.pimpinanName}
                        storeMode={item.storeMode}
                        alt={item.title}
                        iconSize={36}
                      />
                    </button>

                    <div className="p-4 flex-1 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 truncate">
                          <Tag size={11} className="shrink-0" />
                          <span className="truncate">{item.category}</span>
                          {item.promoBadge && (
                            <span className="text-[var(--text-muted)]">· {item.promoBadge}</span>
                          )}
                        </span>
                        {renderStatusBadge(item.status)}
                      </div>

                      <button
                        type="button"
                        onClick={() => openDetailModal(item)}
                        className="text-left cursor-pointer"
                      >
                        <h3 className="text-sm font-bold text-[var(--text-main)] line-clamp-2 leading-snug hover:text-emerald-500 transition-colors">
                          {item.title}
                        </h3>
                      </button>

                      <div className="space-y-1">
                        <div className="flex items-baseline gap-1.5 flex-wrap">
                          <p className="text-base font-black text-[var(--text-main)] tabular-nums">
                            {priceInfo.hasRange
                              ? `Mulai ${formatRupiah(priceInfo.min)}`
                              : formatRupiah(priceInfo.min)}
                          </p>
                          {item.unit && (
                            <span className="text-[11px] font-medium text-[var(--text-muted)]">
                              / {item.unit}
                            </span>
                          )}
                          {variantCount > 0 && (
                            <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              · {variantCount} varian
                            </span>
                          )}
                        </div>

                        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 truncate">
                          <Building2 size={11} className="shrink-0" />
                          <span className="truncate">
                            {item.pimpinanName}
                            {item.storeHours ? ` · ${item.storeHours}` : ''}
                          </span>
                        </p>
                      </div>

                      <div className="mt-auto pt-2.5 border-t border-[var(--border-main)] flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={item.status === 'Habis'}
                          onClick={() => openCheckoutForItem(item)}
                          className={cn(
                            'flex-1 h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer',
                            item.status === 'Habis'
                              ? 'bg-[var(--bg-app)] text-[var(--text-muted)] cursor-not-allowed opacity-60'
                              : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                          )}
                        >
                          <ShoppingBag size={13} />
                          <span>{item.status === 'Habis' ? 'Habis' : 'Beli'}</span>
                        </button>
                        {isSafeHttpUrl(itemStoreUrl) ? (
                          <a
                            href={itemStoreUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Buka halaman utama toko (${itemStoreHost})`}
                            className="h-8 px-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-teal-600 dark:text-teal-400 hover:border-teal-500/40 text-[11px] font-bold inline-flex items-center justify-center gap-1"
                          >
                            <ExternalLink size={12} />
                            <span className="hidden sm:inline">Toko</span>
                          </a>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openStorefrontFilter(item)}
                            title={`Lihat semua produk di ${storeDisplayLabel}`}
                            className="h-8 px-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)] hover:border-emerald-500/40 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Store size={12} className="text-emerald-500" />
                            <span className="hidden sm:inline">Etalase</span>
                          </button>
                        )}
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              title="Edit produk"
                              className="h-8 w-8 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Edit2 size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              title="Hapus produk"
                              className="h-8 w-8 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Detail Modal */}
      {activeDetail &&
        (() => {
          const canManageDetail = isAdmin || (user && activeDetail.sellerUid === user.uid);
          const galleryList = getItemGallery(activeDetail);
          const detailStoreUrl =
            normalizeStoreInputUrl(activeDetail.storeUrl) ||
            (activeDetail.imageUrl && looksLikeWebpageUrl(activeDetail.imageUrl)
              ? normalizeStoreInputUrl(activeDetail.imageUrl)
              : '');
          const detailHasStoreOnly = Boolean(detailStoreUrl && galleryList.length === 0);
          const activeDetailImage =
            selectedGalleryUrl && galleryList.includes(selectedGalleryUrl)
              ? selectedGalleryUrl
              : galleryList[0] || activeDetail.imageUrl || '';
          const detailUnitPrice = Math.max(
            0,
            activeDetail.price + (activeDetailVariant?.priceDelta || 0)
          );
          const selectedVariantOutOfStock = Boolean(
            activeDetailVariant &&
              activeDetailVariant.stock !== undefined &&
              activeDetailVariant.stock <= 0
          );
          const storeKey = getItemStoreKey(activeDetail);
          const allOtherStoreItems = items.filter(
            (i) =>
              i.id !== activeDetail.id &&
              i.sellerUid === activeDetail.sellerUid &&
              getItemStoreKey(i) === storeKey
          );
          const otherStoreItems = allOtherStoreItems.slice(0, 4);
          const waOrderUrl = buildOrderUrl(activeDetail, activeDetailVariant);

          return (
            <div
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={() => setSelectedDetail(null)}
            >
              <div
                className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
              >
                {detailHasStoreOnly ? (
                  <div className="px-5 py-3 border-b border-[var(--border-main)] flex items-center justify-between gap-2 shrink-0 bg-[var(--bg-app)]">
                    <span className="text-xs font-bold text-[var(--text-main)] inline-flex items-center gap-1.5">
                      <Store size={14} className="text-emerald-500" />
                      Detail Produk &amp; Halaman Toko Asli
                    </span>
                    <div className="flex items-center gap-1">
                      {canManageDetail && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(activeDetail)}
                            aria-label="Edit produk"
                            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                          >
                            <Edit2 size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(activeDetail)}
                            aria-label="Hapus produk"
                            className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedDetail(null)}
                        aria-label="Tutup detail"
                        className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="shrink-0 bg-[var(--bg-app)] border-b border-[var(--border-main)]">
                    <div className="aspect-[16/9] relative flex items-center justify-center overflow-hidden">
                      <MarketplaceImage
                        imageUrl={activeDetailImage}
                        storeUrl={activeDetail.storeUrl}
                        storeName={activeDetail.storeName || activeDetail.pimpinanName}
                        storeMode={activeDetail.storeMode}
                        alt={activeDetail.title}
                        iconSize={48}
                      />
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        {canManageDetail && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(activeDetail)}
                              aria-label="Edit produk"
                              className="p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(activeDetail)}
                              aria-label="Hapus produk"
                              className="p-2 rounded-full bg-black/60 text-rose-300 hover:bg-rose-600 hover:text-white cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedDetail(null)}
                          aria-label="Tutup detail"
                          className="p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </div>
                    {galleryList.length > 1 && (
                      <div className="px-4 py-2 flex items-center gap-2 overflow-x-auto bg-[var(--bg-card)]">
                        {galleryList.map((url, idx) => (
                          <button
                            key={`${url}-${idx}`}
                            type="button"
                            onClick={() => setSelectedGalleryUrl(url)}
                            className={cn(
                              'w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer transition-all bg-[var(--bg-app)]',
                              activeDetailImage === url
                                ? 'border-emerald-500 ring-2 ring-emerald-500/25'
                                : 'border-[var(--border-main)] opacity-75 hover:opacity-100'
                            )}
                          >
                            <MarketplaceImage
                              imageUrl={url}
                              storeUrl={activeDetail.storeUrl}
                              storeName={activeDetail.storeName || activeDetail.pimpinanName}
                              storeMode={activeDetail.storeMode}
                              alt={`Galeri ${idx + 1}`}
                              iconSize={16}
                              compact
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="p-5 space-y-4 overflow-y-auto">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-emerald-500">
                        {activeDetail.category}
                        {activeDetail.promoBadge ? ` · ${activeDetail.promoBadge}` : ''}
                      </span>
                      {renderStatusBadge(activeDetail.status)}
                    </div>
                    <h2 className="text-lg font-black text-[var(--text-main)]">
                      {activeDetail.title}
                    </h2>
                    <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatRupiah(detailUnitPrice)}
                      {activeDetail.unit && (
                        <span className="text-xs font-medium text-[var(--text-muted)]">
                          {' '}
                          / {activeDetail.unit}
                        </span>
                      )}
                    </p>
                  </div>

                  {/* Interactive Product Variants */}
                  {Array.isArray(activeDetail.variants) && activeDetail.variants.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <p className="text-[11px] font-bold text-[var(--text-muted)]">
                        Pilih Varian Produk / Menu:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {activeDetail.variants.map((v) => {
                          const active = activeDetailVariant?.name === v.name;
                          const outOfStock = v.stock !== undefined && v.stock <= 0;
                          return (
                            <button
                              key={v.name}
                              type="button"
                              onClick={() => setSelectedDetailVariant(v)}
                              className={cn(
                                'h-8 px-3 rounded-xl border text-xs font-semibold cursor-pointer transition-colors',
                                active
                                  ? outOfStock
                                    ? 'bg-rose-600 border-rose-600 text-white'
                                    : 'bg-emerald-600 border-emerald-600 text-white'
                                  : outOfStock
                                    ? 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] line-through opacity-70'
                                    : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40'
                              )}
                            >
                              {v.name}
                              {v.priceDelta !== 0 &&
                                ` (${v.priceDelta > 0 ? '+' : ''}${formatRupiah(v.priceDelta)})`}
                              {v.stock !== undefined &&
                                ` · ${outOfStock ? 'Habis' : `Stok ${v.stock}`}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeDetail.description && (
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed whitespace-pre-line">
                      {activeDetail.description}
                    </p>
                  )}

                  {/* Storefront Profile Card */}
                  <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-black text-[var(--text-main)] truncate">
                          {activeDetail.storeName || activeDetail.pimpinanName}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {activeDetail.pimpinanName} · Penjual: {activeDetail.sellerName} ·{' '}
                          {activeDetail.tingkat} · {activeDetail.banom}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openStorefrontFilter(activeDetail)}
                        className="h-7 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0 cursor-pointer"
                      >
                        Lihat Etalase
                      </button>
                    </div>

                    {(activeDetail.storeHours ||
                      activeDetail.prepTime ||
                      activeDetail.stock !== undefined ||
                      (activeDetail.minOrder && activeDetail.minOrder > 1)) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)] pt-1 border-t border-[var(--border-main)]">
                        {activeDetail.storeHours && (
                          <span className="inline-flex items-center gap-1">
                            <Clock size={12} className="text-emerald-500 shrink-0" />
                            Buka {activeDetail.storeHours}
                          </span>
                        )}
                        {activeDetail.prepTime && (
                          <span>Estimasi siap: {activeDetail.prepTime}</span>
                        )}
                        {activeDetail.stock !== undefined && (
                          <span>Stok: {activeDetail.stock}</span>
                        )}
                        {activeDetail.minOrder && activeDetail.minOrder > 1 && (
                          <span>
                            Min. order {activeDetail.minOrder} {activeDetail.unit || 'pcs'}
                          </span>
                        )}
                      </div>
                    )}

                    {activeDetail.storeAddress && (
                      <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1.5">
                        <MapPin size={12} className="text-emerald-500 shrink-0 mt-0.5" />
                        <span>{activeDetail.storeAddress}</span>
                      </p>
                    )}

                    {Array.isArray(activeDetail.deliveryOptions) &&
                      activeDetail.deliveryOptions.length > 0 && (
                        <p className="text-[11px] text-[var(--text-muted)] flex items-start gap-1.5">
                          <Truck size={12} className="text-emerald-500 shrink-0 mt-0.5" />
                          <span>Layanan: {activeDetail.deliveryOptions.join(' · ')}</span>
                        </p>
                      )}
                  </div>

                  {/* Link Storefront Preview */}
                  {detailStoreUrl && isSafeHttpUrl(detailStoreUrl) && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                        <Globe size={12} className="text-emerald-500" />
                        <span>Tampilan Halaman Utama Toko Online</span>
                      </p>
                      <StorefrontHomepagePreview
                        storeUrl={detailStoreUrl}
                        productImageUrl={activeDetail.imageUrl}
                        fallbackTitle={activeDetail.title}
                        fallbackSeller={activeDetail.storeName || activeDetail.pimpinanName}
                      />
                    </div>
                  )}

                  {/* Other Items From This Store */}
                  {otherStoreItems.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-[var(--text-muted)]">
                          Produk Lain di {activeDetail.storeName || activeDetail.pimpinanName}
                        </p>
                        {allOtherStoreItems.length > 4 && (
                          <button
                            type="button"
                            onClick={() => openStorefrontFilter(activeDetail)}
                            className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            Lihat semua ({allOtherStoreItems.length + 1})
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {otherStoreItems.map((other) => {
                          const otherPrice = getItemPriceRange(other);
                          return (
                            <button
                              key={other.id}
                              type="button"
                              onClick={() => openDetailModal(other)}
                              className="p-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 flex items-center gap-2.5 text-left cursor-pointer transition-colors"
                            >
                              <div className="w-11 h-11 rounded-lg overflow-hidden bg-[var(--bg-card)] shrink-0 flex items-center justify-center">
                                <MarketplaceImage
                                  imageUrl={getPrimaryImageUrl(other)}
                                  storeUrl={other.storeUrl}
                                  storeName={other.storeName || other.pimpinanName}
                                  storeMode={other.storeMode}
                                  alt={other.title}
                                  iconSize={18}
                                  compact
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-bold text-[var(--text-main)] truncate">
                                  {other.title}
                                </p>
                                <p className="text-[11px] font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {otherPrice.hasRange
                                    ? `Mulai ${formatRupiah(otherPrice.min)}`
                                    : formatRupiah(otherPrice.min)}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={activeDetail.status === 'Habis' || selectedVariantOutOfStock}
                      onClick={() => openCheckoutForItem(activeDetail, activeDetailVariant)}
                      className={cn(
                        'flex-1 min-w-[160px] h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors',
                        activeDetail.status === 'Habis' || selectedVariantOutOfStock
                          ? 'bg-[var(--bg-app)] text-[var(--text-muted)] cursor-not-allowed opacity-60'
                          : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      )}
                    >
                      <ShoppingBag size={15} />
                      <span>
                        {activeDetail.status === 'Habis' || selectedVariantOutOfStock
                          ? 'Stok Habis'
                          : 'Beli & Bayar Sekarang'}
                      </span>
                    </button>
                    {detailStoreUrl && isSafeHttpUrl(detailStoreUrl) && (
                      <a
                        href={detailStoreUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-teal-500/40 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink size={14} className="text-teal-500" />
                        <span>Kunjungi Toko</span>
                      </a>
                    )}
                    {waOrderUrl && (
                      <a
                        href={waOrderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageCircle size={15} className="text-emerald-500" />
                        <span>Chat WA</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Dual-Mode Store & Product Creator Modal */}
      <MarketplaceStoreFormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingItem(null);
        }}
        editingItem={editingItem}
        user={user}
        userData={userData}
        role={role}
        canSell={canSell}
      />

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-black">Hapus Produk?</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Produk <strong className="text-[var(--text-main)]">{deleteTarget.title}</strong> akan
              dihapus permanen dari Marketplace Pimpinan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout & Payment Gateway Modal */}
      <MarketplaceCheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => {
          setIsCheckoutOpen(false);
          setCheckoutVariant(null);
        }}
        item={checkoutItem}
        initialVariant={checkoutVariant}
        existingOrder={activeInvoiceOrder}
        user={user}
        userData={userData}
        paymentConfig={paymentConfig}
        gatewayStatus={gatewayStatus}
        onOrderCreated={(newOrder) => {
          setMyOrders((prev) => [
            newOrder,
            ...prev.filter((o) => o.orderId !== newOrder.orderId),
          ]);
        }}
        onOrderUpdated={patchLocalOrder}
      />

      {/* Developer-Only Payment Gateway Settings Modal */}
      {isDeveloper && user && (
        <MarketplacePaymentSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          userUid={user.uid}
          currentConfig={paymentConfig}
          gatewayStatus={gatewayStatus}
          onSaved={(cfg) => setPaymentConfig(cfg)}
          onGatewayStatusUpdated={(nextStatus) => setGatewayStatus(nextStatus)}
        />
      )}
    </div>
  );
}