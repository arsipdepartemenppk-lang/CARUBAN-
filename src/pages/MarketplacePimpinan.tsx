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
  ShoppingCart,
  Sparkles,
  Copy,
  RefreshCw,
  Loader2,
  History,
  Bell,
  Volume2,
  VolumeX,
  ScanLine,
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
import { MarketplaceProductEditModal } from '../components/marketplace/MarketplaceProductEditModal';
import { MarketplaceCashAndWalletPanel } from '../components/marketplace/MarketplaceCashAndWalletPanel';
import { MarketplaceTransactionHistoryPanel } from '../components/marketplace/MarketplaceTransactionHistoryPanel';
import { MarketplaceQrisScannerModal } from '../components/marketplace/MarketplaceQrisScannerModal';
import {
  detectMarketplaceOrderEvents,
  getMarketplaceSoundEnabled,
  playMarketplaceSound,
  setMarketplaceSoundEnabled,
  toOrderSnapshotMap,
  unlockMarketplaceAudio,
  type MarketplaceBubbleAlert,
  type MarketplaceBubbleTone,
  type MarketplaceSoundKind,
  type TrackedOrderSnapshot,
} from '../utils/marketplaceAudioNotifications';
import { getProductFormCopy } from '../utils/marketplaceProductForm';
import {
  MarketplaceImage,
  StorefrontHomepagePreview,
  extractHostname,
  invalidateStorePreviewCache,
  looksLikeWebpageUrl,
  normalizeStoreInputUrl,
} from '../components/marketplace/MarketplaceImage';
import { StoreLogoAvatar } from '../components/marketplace/StoreLogoAvatar';
import {
  deleteUnifiedStoreFromFirestore,
  fetchUnifiedStoresFromFirestore,
  saveUnifiedStoreToFirestore,
  slugifyStoreId,
  syncStoreFromUrl,
} from '../services/marketplaceStoreSync';
import {
  buildBidirectionalCheckoutLink,
  buildMarketplaceStoreGroups,
  findStoreItemByCode,
  inferMenuCategory,
  matchOfficialStore,
  normalizeStoreNameSpelling,
  type MarketplaceStoreGroup,
} from '../data/marketplaceStores';
import {
  formatRupiah,
  isSafeHttpUrl,
  normalizeWhatsApp,
  type GatewayConfigStatus,
  type MarketplaceBanom,
  type MarketplaceCartEntry,
  type MarketplaceCategory,
  type MarketplaceItem,
  type MarketplaceMenuCategory,
  type MarketplaceOrder,
  type MarketplacePaymentConfig,
  type MarketplaceProductVariant,
  type MarketplaceStatus,
  type MarketplaceTingkat,
  type ShippingMethod,
  type StoreDocument,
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
  const canManagePaymentSettings = isAdmin || isDeveloper;
  const canSell = Boolean(user) && (isPROrAbove(role) || isDeveloper);

  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [firestoreStores, setFirestoreStores] = useState<StoreDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | MarketplaceCategory>('Semua');
  const [selectedTingkat, setSelectedTingkat] = useState<'Semua' | MarketplaceTingkat>('Semua');
  const [selectedBanom, setSelectedBanom] = useState<'Semua' | MarketplaceBanom>('Semua');
  const [sortBy, setSortBy] = useState<'terbaru' | 'termurah' | 'tertinggi'>('terbaru');
  const [showMineOnly, setShowMineOnly] = useState(false);
  const [activeStoreFilter, setActiveStoreFilter] = useState<{
    sellerUid?: string;
    slug?: string;
    name: string;
  } | null>(null);
  const [storeViewTab, setStoreViewTab] = useState<'katalog' | 'web_asli'>('katalog');
  const [storeMenuTab, setStoreMenuTab] = useState<'Semua' | MarketplaceMenuCategory>('Semua');

  const [selectedDetail, setSelectedDetail] = useState<MarketplaceItem | null>(null);
  const [selectedDetailVariant, setSelectedDetailVariant] =
    useState<MarketplaceProductVariant | null>(null);
  const [selectedGalleryUrl, setSelectedGalleryUrl] = useState('');

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null);
  const [presetStoreForNewItem, setPresetStoreForNewItem] = useState<MarketplaceStoreGroup | null>(null);
  const [initialStoreModeForCreate, setInitialStoreModeForCreate] = useState<
    'link' | 'manual' | undefined
  >(undefined);
  const [quickEditTarget, setQuickEditTarget] = useState<{
    item: MarketplaceItem;
    storeGroup: MarketplaceStoreGroup | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MarketplaceItem | null>(null);
  const [deleteStoreTarget, setDeleteStoreTarget] = useState<MarketplaceStoreGroup | null>(null);
  const [isDeletingStore, setIsDeletingStore] = useState(false);
  const [refreshingStoreKey, setRefreshingStoreKey] = useState<string | null>(null);

  // Payment Gateway & Orders State
  const [activeTab, setActiveTab] = useState<
    'katalog' | 'pesanan_saya' | 'pesanan_masuk' | 'riwayat_transaksi' | 'dompet_unit' | 'kas_aplikasi'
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
  const [checkoutCart, setCheckoutCart] = useState<MarketplaceCartEntry[]>([]);
  const [checkoutPromoCode, setCheckoutPromoCode] = useState('');
  const [checkoutShippingMethod, setCheckoutShippingMethod] = useState<ShippingMethod | undefined>(
    undefined
  );
  const [checkoutStoreSlug, setCheckoutStoreSlug] = useState<string>('');
  const [storeCartBySlug, setStoreCartBySlug] = useState<Record<string, MarketplaceCartEntry[]>>(
    {}
  );
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);
  const [invoiceOrderFallback, setInvoiceOrderFallback] = useState<MarketplaceOrder | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [pendingDeepLinkNotice, setPendingDeepLinkNotice] = useState<string | null>(null);

  // Audio & Bubble Notifications + Quick QRIS Scan State
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getMarketplaceSoundEnabled());
  const [marketplaceAlerts, setMarketplaceAlerts] = useState<MarketplaceBubbleAlert[]>([]);
  const [activeBubble, setActiveBubble] = useState<MarketplaceBubbleAlert | null>(null);
  const [isNotifPopoverOpen, setIsNotifPopoverOpen] = useState(false);
  const [isHeaderQrisOpen, setIsHeaderQrisOpen] = useState(false);
  const initializedMyOrdersRef = React.useRef(false);
  const initializedIncomingOrdersRef = React.useRef(false);
  const prevOrdersSnapRef = React.useRef<Record<string, TrackedOrderSnapshot>>({});
  const bubbleTimerRef = React.useRef<number | null>(null);
  const seenAlertKeysRef = React.useRef<Set<string>>(new Set());
  const recentSemanticAlertsRef = React.useRef<Map<string, number>>(new Map());
  const notifPopoverRef = React.useRef<HTMLDivElement | null>(null);

  const reloadStores = React.useCallback(async () => {
    if (!user) return;
    try {
      const rows = await fetchUnifiedStoresFromFirestore(50);
      setFirestoreStores(rows);
    } catch {
      // keep previous store list
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    let mounted = true;
    fetchUnifiedStoresFromFirestore(50)
      .then((rows) => {
        if (mounted) setFirestoreStores(rows);
      })
      .catch(() => {});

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
    return () => {
      mounted = false;
      unsub();
    };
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

  // Buyer orders listener (ordered newest-first with graceful fallback if composite index is still building)
  useEffect(() => {
    if (!user) {
      setMyOrders([]);
      return;
    }
    setMyOrdersLoading(true);
    let active = true;
    let activeUnsub: (() => void) | null = null;
    let usedFallback = false;

    const handleSnap = (snap: any) => {
      if (!active) return;
      const rows: MarketplaceOrder[] = snap.docs
        .map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<MarketplaceOrder, 'id'>),
        }))
        .sort((a: MarketplaceOrder, b: MarketplaceOrder) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
      setMyOrders(rows);
      setMyOrdersLoading(false);
    };

    const attachBuyerListener = (withOrderBy: boolean) => {
      const q = withOrderBy
        ? query(
            collection(db, 'marketplace_orders'),
            where('buyerUid', '==', user.uid),
            orderBy('createdAt', 'desc'),
            limit(100)
          )
        : query(
            collection(db, 'marketplace_orders'),
            where('buyerUid', '==', user.uid),
            limit(100)
          );
      activeUnsub = onSnapshot(q, handleSnap, (err: any) => {
        if (!active) return;
        if (withOrderBy && !usedFallback && err?.code === 'failed-precondition') {
          usedFallback = true;
          activeUnsub?.();
          attachBuyerListener(false);
          return;
        }
        console.warn('Buyer orders listener notice:', err);
        setMyOrdersLoading(false);
      });
    };

    attachBuyerListener(true);
    return () => {
      active = false;
      activeUnsub?.();
    };
  }, [user]);

  // Seller / Developer incoming orders listener (non-developer admin only sees own store orders)
  useEffect(() => {
    if (!user || (!canSell && !isDeveloper)) {
      setIncomingOrders([]);
      return;
    }
    setIncomingOrdersLoading(true);
    let active = true;
    let activeUnsub: (() => void) | null = null;
    let usedFallback = false;

    const handleSnap = (snap: any) => {
      if (!active) return;
      const rows: MarketplaceOrder[] = snap.docs
        .map((d: any) => ({
          id: d.id,
          ...(d.data() as Omit<MarketplaceOrder, 'id'>),
        }))
        .sort((a: MarketplaceOrder, b: MarketplaceOrder) =>
          (b.createdAt || '').localeCompare(a.createdAt || '')
        );
      setIncomingOrders(rows);
      setIncomingOrdersLoading(false);
    };

    const attachIncomingListener = (withOrderBy: boolean) => {
      const q = isDeveloper
        ? query(collection(db, 'marketplace_orders'), orderBy('createdAt', 'desc'), limit(150))
        : withOrderBy
          ? query(
              collection(db, 'marketplace_orders'),
              where('sellerUid', '==', user.uid),
              orderBy('createdAt', 'desc'),
              limit(150)
            )
          : query(
              collection(db, 'marketplace_orders'),
              where('sellerUid', '==', user.uid),
              limit(150)
            );
      activeUnsub = onSnapshot(q, handleSnap, (err: any) => {
        if (!active) return;
        if (!isDeveloper && withOrderBy && !usedFallback && err?.code === 'failed-precondition') {
          usedFallback = true;
          activeUnsub?.();
          attachIncomingListener(false);
          return;
        }
        console.warn('Seller orders listener notice:', err);
        setIncomingOrdersLoading(false);
      });
    };

    attachIncomingListener(true);
    return () => {
      active = false;
      activeUnsub?.();
    };
  }, [user, canSell, isDeveloper]);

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

  const showBubblePopup = React.useCallback((alert: MarketplaceBubbleAlert) => {
    setActiveBubble(alert);
    if (bubbleTimerRef.current) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    bubbleTimerRef.current = window.setTimeout(() => {
      setActiveBubble((cur) => (cur?.id === alert.id ? null : cur));
    }, 7500);
  }, []);

  const pushMarketplaceAlert = React.useCallback(
    (alert: MarketplaceBubbleAlert, playAudio = true) => {
      if (seenAlertKeysRef.current.has(alert.eventKey)) return;
      const nowMs = Date.now();
      const semanticKey = `${alert.orderId}:${alert.soundKind}`;
      const lastSemanticAt = recentSemanticAlertsRef.current.get(semanticKey) ?? 0;
      if (nowMs - lastSemanticAt < 12000) {
        seenAlertKeysRef.current.add(alert.eventKey);
        return;
      }
      if (recentSemanticAlertsRef.current.size > 120) {
        for (const [k, ts] of recentSemanticAlertsRef.current.entries()) {
          if (nowMs - ts > 30000) recentSemanticAlertsRef.current.delete(k);
        }
      }
      recentSemanticAlertsRef.current.set(semanticKey, nowMs);
      seenAlertKeysRef.current.add(alert.eventKey);
      setMarketplaceAlerts((prev) => [alert, ...prev].slice(0, 30));
      showBubblePopup(alert);
      if (playAudio) {
        playMarketplaceSound(alert.soundKind);
      }
    },
    [showBubblePopup]
  );

  const pushManualMarketplaceAlert = React.useCallback(
    (payload: {
      orderId: string;
      title: string;
      message: string;
      tone: MarketplaceBubbleTone;
      soundKind: MarketplaceSoundKind;
      targetTab: 'pesanan_saya' | 'pesanan_masuk' | 'riwayat_transaksi';
    }) => {
      const nowIso = new Date().toISOString();
      const eventKey = `manual:${payload.orderId}:${payload.soundKind}:${Date.now()}`;
      pushMarketplaceAlert(
        {
          id: eventKey,
          eventKey,
          orderId: payload.orderId,
          title: payload.title,
          message: payload.message,
          tone: payload.tone,
          soundKind: payload.soundKind,
          targetTab: payload.targetTab,
          createdAt: nowIso,
          read: false,
        },
        true
      );
    },
    [pushMarketplaceAlert]
  );

  const markAllAlertsRead = React.useCallback(() => {
    setMarketplaceAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  }, []);

  const handleToggleSound = React.useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      setMarketplaceSoundEnabled(next);
      if (next) {
        unlockMarketplaceAudio();
        playMarketplaceSound('order_progress', false);
      }
      return next;
    });
  }, []);

  // Unlock Web Audio on first user interaction inside Marketplace
  useEffect(() => {
    const onFirstGesture = () => {
      unlockMarketplaceAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      if (bubbleTimerRef.current) window.clearTimeout(bubbleTimerRef.current);
    };
  }, []);

  // Close notification popover on outside click
  useEffect(() => {
    if (!isNotifPopoverOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (notifPopoverRef.current && !notifPopoverRef.current.contains(e.target as Node)) {
        setIsNotifPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [isNotifPopoverOpen]);

  // Reset alert trackers when signed-in account changes
  useEffect(() => {
    initializedMyOrdersRef.current = false;
    initializedIncomingOrdersRef.current = false;
    prevOrdersSnapRef.current = {};
    seenAlertKeysRef.current.clear();
    recentSemanticAlertsRef.current.clear();
    setMarketplaceAlerts([]);
    setActiveBubble(null);
  }, [user?.uid]);

  // Live order-flow detector -> triggers audio chime + notification bubble on every real change
  useEffect(() => {
    if (!user) return;
    const needsIncoming = canSell || isDeveloper;
    const myReady = !myOrdersLoading;
    const incReady = !needsIncoming || !incomingOrdersLoading;
    if (!myReady || !incReady) return;

    const nextSnap = {
      ...toOrderSnapshotMap(mergedMyOrders),
      ...toOrderSnapshotMap(mergedIncomingOrders),
    };

    if (!initializedMyOrdersRef.current || !initializedIncomingOrdersRef.current) {
      prevOrdersSnapRef.current = nextSnap;
      initializedMyOrdersRef.current = true;
      initializedIncomingOrdersRef.current = true;
      return;
    }

    const detected = detectMarketplaceOrderEvents(
      prevOrdersSnapRef.current,
      mergedMyOrders,
      mergedIncomingOrders
    );
    prevOrdersSnapRef.current = nextSnap;

    if (detected.length > 0) {
      for (const ev of detected) {
        pushMarketplaceAlert(ev, true);
      }
    }
  }, [
    user,
    canSell,
    isDeveloper,
    myOrdersLoading,
    incomingOrdersLoading,
    mergedMyOrders,
    mergedIncomingOrders,
    pushMarketplaceAlert,
  ]);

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

  const storeGroups = useMemo(
    () => buildMarketplaceStoreGroups(items, firestoreStores),
    [items, firestoreStores]
  );

  const activeStoreGroup: MarketplaceStoreGroup | null = useMemo(() => {
    if (!activeStoreFilter) return null;
    if (activeStoreFilter.slug) {
      const bySlug = storeGroups.find((g) => g.slug === activeStoreFilter.slug);
      if (bySlug) return bySlug;
    }
    const targetName = normalizeStoreNameSpelling(activeStoreFilter.name).toLowerCase();
    return (
      storeGroups.find(
        (g) =>
          g.profile.name.toLowerCase() === targetName ||
          (activeStoreFilter.sellerUid &&
            g.profile.sellerUid === activeStoreFilter.sellerUid &&
            g.profile.name.toLowerCase().includes(targetName))
      ) || null
    );
  }, [activeStoreFilter, storeGroups]);

  const checkoutStoreGroup: MarketplaceStoreGroup | null = useMemo(() => {
    if (activeInvoiceOrder) {
      if (activeInvoiceOrder.storeId) {
        const byId = storeGroups.find((g) => g.storeId === activeInvoiceOrder.storeId);
        if (byId) return byId;
      }
      const orderStoreName = normalizeStoreNameSpelling(
        activeInvoiceOrder.storeName || activeInvoiceOrder.sellerPimpinan || ''
      ).toLowerCase();
      if (orderStoreName) {
        const byName = storeGroups.find(
          (g) => normalizeStoreNameSpelling(g.profile.name).toLowerCase() === orderStoreName
        );
        if (byName) return byName;
      }
    }
    if (checkoutStoreSlug) {
      const bySlug = storeGroups.find((g) => g.slug === checkoutStoreSlug);
      if (bySlug) return bySlug;
    }
    const refItem = checkoutCart[0]?.item || checkoutItem;
    if (!refItem) return activeStoreGroup;
    const match = matchOfficialStore({
      slug: refItem.storeSlug,
      storeName: refItem.storeName || refItem.pimpinanName,
      storeUrl: refItem.storeUrl,
    });
    if (match) {
      return storeGroups.find((g) => g.slug === match.profile.slug) || null;
    }
    const refName = normalizeStoreNameSpelling(refItem.storeName || refItem.pimpinanName).toLowerCase();
    return storeGroups.find((g) => g.profile.name.toLowerCase() === refName) || null;
  }, [activeInvoiceOrder, checkoutStoreSlug, checkoutCart, checkoutItem, storeGroups, activeStoreGroup]);

  // Arah 2: Two-way deep-link URL reader (?toko=syifaudin&item=kode_menu&qty=1&promo=POHEMAT&shipping=kurir)
  useEffect(() => {
    const tokoParam = (searchParams.get('toko') || searchParams.get('store') || '').trim();
    const itemParams = searchParams.getAll('item').flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean);
    const itemsPairParam = (searchParams.get('items') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const qtyParams = searchParams.getAll('qty').flatMap((v) => v.split(',')).map((v) => Math.max(1, parseInt(v.trim(), 10) || 1));
    const promoParam = (searchParams.get('promo') || '').trim().toUpperCase();
    const shippingRaw = (searchParams.get('shipping') || '').trim().toLowerCase();

    if (!tokoParam && itemParams.length === 0 && itemsPairParam.length === 0) return;
    if (user && loading) return;

    const matchedStore =
      storeGroups.find((g) => {
        const official = matchOfficialStore({ slug: tokoParam });
        if (official && g.slug === official.profile.slug) return true;
        return g.slug === tokoParam.toLowerCase() || g.profile.name.toLowerCase().includes(tokoParam.toLowerCase());
      }) ||
      (tokoParam ? storeGroups.find((g) => g.slug === 'syifaudin') : null) ||
      null;

    if (!matchedStore) return;

    const resolvedCart: MarketplaceCartEntry[] = [];

    // Format 1: ?items=teriyaki:2,pkg-kenyang:1
    for (const pair of itemsPairParam) {
      const [codeRaw, qtyRaw] = pair.split(':');
      const found = findStoreItemByCode(matchedStore.purchasableItems, codeRaw || '');
      if (found) {
        const q = Math.max(1, Math.min(100, parseInt(qtyRaw || '1', 10) || 1));
        const existing = resolvedCart.find((e) => e.item.id === found.id);
        if (existing) existing.quantity += q;
        else resolvedCart.push({ item: found, variant: null, quantity: q });
      }
    }

    // Format 2: ?item=teriyaki&qty=1 (or comma-separated)
    itemParams.forEach((code, idx) => {
      const foundPromo = matchedStore.promos.find((p) => p.code.toUpperCase() === code.toUpperCase());
      if (foundPromo) return;
      const found = findStoreItemByCode(matchedStore.purchasableItems, code);
      if (found) {
        const q = Math.max(1, Math.min(100, qtyParams[idx] ?? qtyParams[0] ?? 1));
        const existing = resolvedCart.find((e) => e.item.id === found.id);
        if (existing) existing.quantity += q;
        else resolvedCart.push({ item: found, variant: null, quantity: q });
      }
    });

    let resolvedShipping: ShippingMethod | undefined;
    if (shippingRaw.includes('kurir')) resolvedShipping = 'Kurir Lokal (Pesan-Antar)';
    else if (shippingRaw.includes('ekspedisi')) resolvedShipping = 'Ekspedisi';
    else if (shippingRaw.includes('ambil') || shippingRaw.includes('sekretariat'))
      resolvedShipping = 'Ambil di Sekretariat';

    const autoPromo =
      promoParam ||
      itemParams.find((c) => matchedStore.promos.some((p) => p.code.toUpperCase() === c.toUpperCase())) ||
      '';

    setActiveTab('katalog');
    setShowMineOnly(false);
    setActiveStoreFilter({
      sellerUid: matchedStore.profile.sellerUid,
      slug: matchedStore.slug,
      name: matchedStore.profile.name,
    });
    setStoreMenuTab('Semua');

    if (resolvedCart.length > 0) {
      setStoreCartBySlug((prev) => ({
        ...prev,
        [matchedStore.slug]: resolvedCart,
      }));
      setCheckoutStoreSlug(matchedStore.slug);
      setCheckoutCart(resolvedCart);
      setCheckoutItem(resolvedCart[0].item);
      setCheckoutVariant(null);
      setCheckoutPromoCode(autoPromo.toUpperCase());
      setCheckoutShippingMethod(resolvedShipping);
      setInvoiceOrderId(null);
      setInvoiceOrderFallback(null);

      if (user) {
        setIsCheckoutOpen(true);
        setPendingDeepLinkNotice(null);
        showToast(
          `${resolvedCart.length} menu dari ${matchedStore.profile.name}${autoPromo ? ` + promo ${autoPromo.toUpperCase()}` : ''} otomatis masuk keranjang Checkout.`,
          'success'
        );
      } else {
        setPendingDeepLinkNotice(
          `${resolvedCart.length} menu dari ${matchedStore.profile.name}${autoPromo ? ` (promo ${autoPromo.toUpperCase()})` : ''} siap di-checkout. Silakan masuk terlebih dahulu.`
        );
      }
    } else if (autoPromo) {
      setCheckoutPromoCode(autoPromo.toUpperCase());
      showToast(`Promo ${autoPromo.toUpperCase()} siap dipakai di ${matchedStore.profile.name}.`, 'info');
    }

    const nextParams = new URLSearchParams(searchParams);
    ['toko', 'store', 'item', 'items', 'qty', 'promo', 'shipping'].forEach((k) =>
      nextParams.delete(k)
    );
    setSearchParams(nextParams, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, storeGroups, user, loading]);

  const addItemToStoreCart = (
    group: MarketplaceStoreGroup,
    item: MarketplaceItem,
    variant?: MarketplaceProductVariant | null,
    qty = 1
  ) => {
    if (item.status === 'Habis') {
      showToast('Produk ini sedang habis.', 'info');
      return;
    }
    if (inferMenuCategory(item) === 'Promo') {
      const code = (item.promoCode || item.code || '').toUpperCase();
      setCheckoutPromoCode(code);
      showToast(`Promo ${code || item.title} dipilih. Silakan lanjutkan checkout menu!`, 'success');
      return;
    }
    setStoreCartBySlug((prev) => {
      const existingList = prev[group.slug] || [];
      const key = `${item.id}::${variant?.name || ''}`;
      const match = existingList.find((e) => `${e.item.id}::${e.variant?.name || ''}` === key);
      const nextList = match
        ? existingList.map((e) =>
            `${e.item.id}::${e.variant?.name || ''}` === key
              ? { ...e, quantity: Math.min(1000, e.quantity + qty) }
              : e
          )
        : [...existingList, { item, variant: variant || null, quantity: Math.max(1, qty) }];
      return { ...prev, [group.slug]: nextList };
    });
    showToast(`${item.title} ditambahkan ke keranjang ${group.profile.name}.`, 'success');
  };

  const openCheckoutForStoreCart = (group: MarketplaceStoreGroup, promoCodeOverride?: string) => {
    if (!user) {
      showToast('Silakan masuk terlebih dahulu untuk melakukan checkout.', 'info');
      return;
    }
    const cartEntries = storeCartBySlug[group.slug] || [];
    if (cartEntries.length === 0) {
      showToast('Pilih minimal 1 menu ke keranjang terlebih dahulu.', 'info');
      return;
    }
    setSelectedDetail(null);
    setInvoiceOrderId(null);
    setInvoiceOrderFallback(null);
    setCheckoutStoreSlug(group.slug);
    setCheckoutCart(cartEntries);
    setCheckoutItem(cartEntries[0].item);
    setCheckoutVariant(cartEntries[0].variant || null);
    if (promoCodeOverride !== undefined) {
      setCheckoutPromoCode(promoCodeOverride.toUpperCase());
    }
    setIsCheckoutOpen(true);
  };

  const openCheckoutForItem = (
    item: MarketplaceItem,
    variant?: MarketplaceProductVariant | null,
    promoOverride?: string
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

    const official = matchOfficialStore({
      slug: item.storeSlug,
      storeName: item.storeName || item.pimpinanName,
      storeUrl: item.storeUrl,
    });
    const matchedGroup = official
      ? storeGroups.find((g) => g.slug === official.profile.slug)
      : storeGroups.find(
          (g) =>
            g.profile.name.toLowerCase() ===
            normalizeStoreNameSpelling(item.storeName || item.pimpinanName).toLowerCase()
        );
    const existingCart = matchedGroup ? storeCartBySlug[matchedGroup.slug] || [] : [];
    const entryKey = `${item.id}::${defaultVar?.name || ''}`;
    const alreadyInCart = existingCart.some(
      (e) => `${e.item.id}::${e.variant?.name || ''}` === entryKey
    );
    const nextCart: MarketplaceCartEntry[] = alreadyInCart
      ? existingCart
      : [{ item, variant: defaultVar, quantity: Math.max(1, item.minOrder || 1) }, ...existingCart];

    setSelectedDetail(null);
    setInvoiceOrderId(null);
    setInvoiceOrderFallback(null);
    setCheckoutStoreSlug(matchedGroup?.slug || '');
    setCheckoutCart(nextCart);
    setCheckoutItem(item);
    setCheckoutVariant(defaultVar);
    if (promoOverride !== undefined) setCheckoutPromoCode(promoOverride.toUpperCase());
    setIsCheckoutOpen(true);
  };

  const openInvoiceForOrder = (order: MarketplaceOrder) => {
    setCheckoutItem(null);
    setCheckoutCart([]);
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

  const waitingVerifyIncomingCount = useMemo(
    () => mergedIncomingOrders.filter((o) => o.status === 'menunggu_verifikasi').length,
    [mergedIncomingOrders]
  );

  const unreadMarketplaceAlertsCount = useMemo(
    () => marketplaceAlerts.filter((a) => !a.read).length,
    [marketplaceAlerts]
  );

  const unreadBuyerAlertsCount = useMemo(
    () => marketplaceAlerts.filter((a) => !a.read && a.targetTab === 'pesanan_saya').length,
    [marketplaceAlerts]
  );

  const unreadSellerAlertsCount = useMemo(
    () => marketplaceAlerts.filter((a) => !a.read && a.targetTab === 'pesanan_masuk').length,
    [marketplaceAlerts]
  );

  const unreadHistoryAlertsCount = useMemo(
    () => marketplaceAlerts.filter((a) => !a.read && a.targetTab === 'riwayat_transaksi').length,
    [marketplaceAlerts]
  );

  const handleJumpToAlert = (alert: MarketplaceBubbleAlert) => {
    setMarketplaceAlerts((prev) =>
      prev.map((a) => (a.id === alert.id ? { ...a, read: true } : a))
    );
    setActiveBubble((cur) => (cur?.id === alert.id ? null : cur));
    setIsNotifPopoverOpen(false);
    setActiveTab(alert.targetTab);
    const matched =
      mergedIncomingOrders.find((o) => o.orderId === alert.orderId) ||
      mergedMyOrders.find((o) => o.orderId === alert.orderId);
    if (matched) {
      openInvoiceForOrder(matched);
    }
  };

  const myStoreGroups = useMemo(
    () =>
      user
        ? storeGroups.filter(
            (g) =>
              g.profile.sellerUid === user.uid ||
              g.items.some((it) => !it.isCatalogSeed && it.sellerUid === user.uid)
          )
        : [],
    [storeGroups, user]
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
    if (activeStoreGroup) return activeStoreGroup.items;
    if (!activeStoreFilter) return [];
    const targetName = normalizeStoreNameSpelling(activeStoreFilter.name).toLowerCase();
    return items.filter((item) => {
      if (normalizeStoreNameSpelling(getItemStoreKey(item)).toLowerCase() !== targetName) {
        return false;
      }
      if (activeStoreFilter.sellerUid && item.sellerUid !== activeStoreFilter.sellerUid) {
        return false;
      }
      return true;
    });
  }, [items, activeStoreFilter, activeStoreGroup]);

  const filteredStoreItems = useMemo(() => {
    if (!activeStoreGroup) return [];
    const term = searchTerm.trim().toLowerCase();
    return activeStoreGroup.items.filter((item) => {
      const mc = inferMenuCategory(item);
      if (storeMenuTab !== 'Semua' && mc !== storeMenuTab) return false;
      if (!term) return true;
      return (
        item.title.toLowerCase().includes(term) ||
        (item.description || '').toLowerCase().includes(term) ||
        (item.promoBadge || '').toLowerCase().includes(term) ||
        (item.promoCode || '').toLowerCase().includes(term) ||
        (item.code || '').toLowerCase().includes(term)
      );
    });
  }, [activeStoreGroup, storeMenuTab, searchTerm]);

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = items.filter((item) => {
      if (showMineOnly && user && item.sellerUid !== user.uid) return false;
      if (activeStoreFilter) {
        if (
          normalizeStoreNameSpelling(getItemStoreKey(item)).toLowerCase() !==
          normalizeStoreNameSpelling(activeStoreFilter.name).toLowerCase()
        ) {
          return false;
        }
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
        normalizeStoreNameSpelling(item.storeName || '').toLowerCase().includes(term) ||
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

  const filteredStoreGroups = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return storeGroups.filter((group) => {
      if (
        showMineOnly &&
        user &&
        group.profile.sellerUid !== user.uid &&
        !group.items.some((it) => !it.isCatalogSeed && it.sellerUid === user.uid)
      ) {
        return false;
      }
      if (selectedCategory !== 'Semua' && group.profile.category !== selectedCategory) return false;
      if (selectedTingkat !== 'Semua' && group.profile.tingkat !== selectedTingkat) return false;
      if (selectedBanom !== 'Semua' && group.profile.banom !== selectedBanom) return false;
      if (!term) return true;
      return (
        group.profile.name.toLowerCase().includes(term) ||
        group.profile.location.toLowerCase().includes(term) ||
        group.profile.pimpinanName.toLowerCase().includes(term) ||
        group.items.some((i) => i.title.toLowerCase().includes(term)) ||
        group.promos.some((p) => p.code.toLowerCase().includes(term))
      );
    });
  }, [storeGroups, searchTerm, selectedCategory, selectedTingkat, selectedBanom, showMineOnly, user]);

  const activeStoreMeta = useMemo(() => {
    if (activeStoreGroup) {
      return {
        storeId: activeStoreGroup.storeId,
        name: activeStoreGroup.profile.name,
        logoUrl: activeStoreGroup.profile.logoUrl,
        bannerUrl: activeStoreGroup.profile.bannerUrl || activeStoreGroup.profile.coverImageUrl || '',
        commissionOrigin:
          activeStoreGroup.profile.commissionOrigin || activeStoreGroup.profile.pimpinanName,
        orderSystem: activeStoreGroup.profile.orderSystem,
        pimpinanName: activeStoreGroup.profile.pimpinanName,
        sellerName: activeStoreGroup.profile.sellerName,
        storeHours: activeStoreGroup.profile.hours,
        hoursNote: activeStoreGroup.profile.hoursNote,
        prepTime: activeStoreGroup.profile.prepTime,
        storeAddress: activeStoreGroup.profile.address,
        location: activeStoreGroup.profile.location,
        deliveryOptions: activeStoreGroup.profile.deliveryOptions,
        storeUrl: activeStoreGroup.profile.storeUrl,
        whatsapp: activeStoreGroup.profile.whatsapp,
        whatsappDisplay: activeStoreGroup.profile.whatsappDisplay,
        count: activeStoreGroup.purchasableItems.length,
        satuanCount: activeStoreGroup.satuanItems.length,
        paketCount: activeStoreGroup.paketItems.length,
        promoCount: activeStoreGroup.promos.length,
        description: activeStoreGroup.profile.description,
      };
    }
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
      storeId: sample.storeId || '',
      name: normalizeStoreNameSpelling(activeStoreFilter.name),
      logoUrl: sample.storeLogoUrl || '',
      bannerUrl: sample.storeBannerUrl || '',
      commissionOrigin: sample.commissionOrigin || sample.pimpinanName,
      orderSystem: sample.orderSystem || (sample.status === 'Pre-Order' ? 'PO' : 'Ready'),
      pimpinanName: sample.pimpinanName,
      sellerName: sample.sellerName,
      storeHours: sample.storeHours,
      hoursNote: undefined,
      prepTime: sample.prepTime,
      storeAddress: sample.storeAddress,
      location: sample.storeAddress || sample.pimpinanName,
      deliveryOptions: Array.isArray(sample.deliveryOptions) ? sample.deliveryOptions : [],
      storeUrl: normalizedStoreUrl,
      whatsapp: normalizeWhatsApp(sample.whatsapp),
      whatsappDisplay: sample.whatsapp,
      count: allStoreItems.length,
      satuanCount: allStoreItems.length,
      paketCount: 0,
      promoCount: 0,
      description: sample.description || '',
    };
  }, [activeStoreFilter, activeStoreGroup, allStoreItems]);

  const stats = useMemo(() => {
    const totalMenus = storeGroups.reduce((acc, g) => acc + g.purchasableItems.length, 0);
    const activePromos = storeGroups.reduce((acc, g) => acc + g.promos.length, 0);
    return {
      total: Math.max(items.length, totalMenus),
      tersedia: activePromos,
      pimpinanCount: storeGroups.length,
    };
  }, [items, storeGroups]);

  const openCreateModal = (
    presetStore?: MarketplaceStoreGroup | null,
    initialMode?: 'link' | 'manual'
  ) => {
    setEditingItem(null);
    setPresetStoreForNewItem(presetStore || null);
    setInitialStoreModeForCreate(initialMode);
    setIsFormOpen(true);
  };

  const openEditModal = (item: MarketplaceItem) => {
    setPresetStoreForNewItem(null);
    setInitialStoreModeForCreate(undefined);
    setEditingItem(item);
    setIsFormOpen(true);
  };

  const openQuickEditProduct = (
    item: MarketplaceItem,
    storeGroup: MarketplaceStoreGroup | null = null
  ) => {
    setQuickEditTarget({ item, storeGroup });
  };

  const openStoreGroup = (group: MarketplaceStoreGroup) => {
    setShowMineOnly(false);
    setStoreViewTab('katalog');
    setStoreMenuTab('Semua');
    setActiveStoreFilter({
      sellerUid: group.profile.sellerUid,
      slug: group.slug,
      name: group.profile.name,
    });
    setSelectedDetail(null);
  };

  const openStorefrontFilter = (item: MarketplaceItem) => {
    const correctedName = normalizeStoreNameSpelling(item.storeName || item.pimpinanName).trim();
    const official = matchOfficialStore({
      slug: item.storeSlug,
      storeName: correctedName,
      storeUrl: item.storeUrl,
    });
    if (!correctedName && !official) return;
    setShowMineOnly(false);
    setStoreMenuTab('Semua');
    setActiveStoreFilter({
      sellerUid: item.sellerUid,
      slug: official?.profile.slug || item.storeSlug,
      name: official?.profile.name || correctedName,
    });
    setSelectedDetail(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.isCatalogSeed || deleteTarget.id.startsWith('seed-')) {
      showToast('Item katalog bawaan tidak bisa dihapus satuan. Gunakan tombol Edit untuk mengubahnya.', 'info');
      setDeleteTarget(null);
      return;
    }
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

  const findStoreDoc = (group: MarketplaceStoreGroup): StoreDocument | undefined =>
    firestoreStores.find(
      (s) => (group.storeId && s.id === group.storeId) || s.slug === group.slug
    );

  const canManageStore = (group: MarketplaceStoreGroup): boolean => {
    if (!user) return false;
    if (isDeveloper) return true;
    const existingDoc = findStoreDoc(group);
    if (existingDoc?.sellerUid && existingDoc.sellerUid === user.uid) return true;
    if (group.profile.sellerUid && group.profile.sellerUid === user.uid) return true;
    return group.items.some((it) => !it.isCatalogSeed && it.sellerUid === user.uid);
  };

  const canManageProduct = (
    item: MarketplaceItem,
    storeGroup?: MarketplaceStoreGroup | null
  ): boolean => {
    if (!user) return false;
    if (isDeveloper) return true;
    if (storeGroup && canManageStore(storeGroup)) return true;
    return Boolean(!item.isCatalogSeed && item.sellerUid && item.sellerUid === user.uid);
  };

  const openEditStore = (group: MarketplaceStoreGroup) => {
    const primaryItem =
      group.items.find((it) => !it.isCatalogSeed) ||
      group.purchasableItems[0] ||
      group.items[0];
    if (primaryItem) {
      openEditModal(primaryItem);
      return;
    }
    const fallbackSeed: MarketplaceItem = {
      id: `seed-${group.slug}`,
      isCatalogSeed: true,
      storeId: group.storeId || group.slug,
      storeSlug: group.slug,
      title: group.profile.name,
      category: group.profile.category || 'Lainnya',
      price: 0,
      unit: 'pcs',
      status: group.profile.orderSystem === 'PO' ? 'Pre-Order' : 'Tersedia',
      description: group.profile.description || '',
      imageUrl: group.profile.bannerUrl || group.profile.coverImageUrl || '',
      storeUrl: group.profile.storeUrl || '',
      storeMode: group.profile.storeUrl ? 'link' : 'manual',
      storeName: group.profile.name,
      storeAddress: group.profile.address || group.profile.location || '',
      storeHours: group.profile.hours || '',
      deliveryOptions: group.profile.deliveryOptions || [],
      sellerUid: group.profile.sellerUid || user?.uid || '',
      sellerName: group.profile.sellerName || userData?.displayName || user?.displayName || 'Admin',
      pimpinanName: group.profile.pimpinanName || group.profile.commissionOrigin || '',
      tingkat: group.profile.tingkat || 'PC',
      banom: group.profile.banom || 'Bersama',
      whatsapp: group.profile.whatsapp || '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    openEditModal(fallbackSeed);
  };

  const handleRefreshStore = async (group: MarketplaceStoreGroup) => {
    if (!user) return;
    if (!canManageStore(group)) {
      showToast('Hanya pemilik toko atau developer yang dapat menyinkronkan toko.', 'error');
      return;
    }
    const rawUrl = (group.profile.storeUrl || '').trim();
    if (!rawUrl || !isSafeHttpUrl(rawUrl)) {
      showToast('Toko ini belum terhubung dengan URL website toko online.', 'info');
      return;
    }
    setRefreshingStoreKey(group.key);
    try {
      invalidateStorePreviewCache(rawUrl);
      const synced = await syncStoreFromUrl(rawUrl, { forceRefresh: true });
      const existingDoc = findStoreDoc(group);
      const targetStoreId = existingDoc?.id || group.storeId || slugifyStoreId(group.slug || group.profile.name);
      await saveUnifiedStoreToFirestore({
        storeId: targetStoreId,
        preserveCreatedAt: Boolean(existingDoc),
        store: {
          slug: existingDoc?.slug || group.slug || slugifyStoreId(synced.name || group.profile.name),
          name: synced.name || group.profile.name,
          logoUrl: synced.logoUrl || group.profile.logoUrl || '',
          bannerUrl: synced.bannerUrl || group.profile.bannerUrl || '',
          commissionOrigin: group.profile.commissionOrigin || 'PC IPNU IPPNU Kab. Cirebon',
          location: synced.location || group.profile.location || 'Kabupaten Cirebon',
          address: synced.address || group.profile.address || '',
          openHours: synced.openHours || group.profile.hours || 'Hubungi Penjual',
          hoursNote: group.profile.hoursNote || '',
          whatsapp: synced.whatsapp || group.profile.whatsapp || '',
          orderSystem: synced.orderSystem || group.profile.orderSystem || 'Ready',
          websiteUrl: synced.sourceUrl || rawUrl,
          sellerUid: existingDoc ? existingDoc.sellerUid : user.uid,
          sellerName:
            existingDoc?.sellerName ||
            group.profile.sellerName ||
            userData?.displayName ||
            user.displayName ||
            'Pengurus',
          tingkat: group.profile.tingkat || 'PC',
          banom: group.profile.banom || 'Bersama',
          category: synced.category || group.profile.category || 'Lainnya',
          deliveryOptions: group.profile.deliveryOptions || [],
          supportsCod: group.profile.supportsCod ?? true,
          codMaxAmount: group.profile.codMaxAmount ?? 0,
          codAreas: group.profile.codAreas || '',
          poPaymentTerms: group.profile.poPaymentTerms || '',
          localDeliveryFee: group.profile.localDeliveryFee ?? 0,
          roadshowEnabled: group.profile.roadshowEnabled ?? false,
          ...(existingDoc?.paymentConfig || group.profile.paymentConfig
            ? { paymentConfig: existingDoc?.paymentConfig || group.profile.paymentConfig }
            : {}),
          hidden: false,
          description: synced.description || group.profile.description || '',
        },
        items: synced.items,
        promos: synced.promos,
      });
      await reloadStores();
      showToast(
        `Toko ${group.profile.name} berhasil di-refresh dari website (${synced.items.length} menu).`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal me-refresh toko dari website.', 'error');
    } finally {
      setRefreshingStoreKey(null);
    }
  };

  const handleConfirmDeleteStore = async () => {
    if (!deleteStoreTarget || !user) return;
    if (!canManageStore(deleteStoreTarget)) {
      showToast('Anda tidak memiliki izin untuk menghapus toko ini.', 'error');
      setDeleteStoreTarget(null);
      return;
    }
    setIsDeletingStore(true);
    try {
      const existingDoc = findStoreDoc(deleteStoreTarget);
      const targetStoreId = existingDoc?.id || deleteStoreTarget.storeId || deleteStoreTarget.slug;
      const realItemIds = deleteStoreTarget.items
        .filter((it) => !it.isCatalogSeed && !it.id.startsWith('seed-'))
        .map((it) => it.id);
      const shouldMarkHidden = deleteStoreTarget.isOfficialStore;

      await deleteUnifiedStoreFromFirestore({
        storeId: existingDoc || shouldMarkHidden ? targetStoreId : undefined,
        marketplaceItemIds: realItemIds,
        markHidden: shouldMarkHidden
          ? {
              store: {
                slug: deleteStoreTarget.slug,
                name: deleteStoreTarget.profile.name,
                logoUrl: deleteStoreTarget.profile.logoUrl || '',
                commissionOrigin:
                  deleteStoreTarget.profile.commissionOrigin || 'PC IPNU IPPNU Kab. Cirebon',
                location: deleteStoreTarget.profile.location || 'Kabupaten Cirebon',
                openHours: deleteStoreTarget.profile.hours || 'Hubungi Penjual',
                whatsapp: deleteStoreTarget.profile.whatsapp || '',
                orderSystem: deleteStoreTarget.profile.orderSystem || 'Ready',
                websiteUrl: deleteStoreTarget.profile.storeUrl || '',
                sellerUid: existingDoc ? existingDoc.sellerUid : user.uid,
                sellerName:
                  existingDoc?.sellerName ||
                  deleteStoreTarget.profile.sellerName ||
                  userData?.displayName ||
                  user.displayName ||
                  'Admin',
                tingkat: deleteStoreTarget.profile.tingkat || 'PC',
                banom: deleteStoreTarget.profile.banom || 'Bersama',
                category: deleteStoreTarget.profile.category || 'Lainnya',
                hidden: true,
              },
            }
          : undefined,
      });

      if (deleteStoreTarget.profile.storeUrl) {
        invalidateStorePreviewCache(deleteStoreTarget.profile.storeUrl);
      }
      await reloadStores();
      if (
        activeStoreFilter &&
        (activeStoreFilter.slug === deleteStoreTarget.slug ||
          activeStoreFilter.name.toLowerCase() === deleteStoreTarget.profile.name.toLowerCase())
      ) {
        setActiveStoreFilter(null);
      }
      showToast(`Toko ${deleteStoreTarget.profile.name} berhasil dihapus.`, 'success');
      setDeleteStoreTarget(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus toko. Periksa izin akun Anda.', 'error');
    } finally {
      setIsDeletingStore(false);
    }
  };

  const buildOrderUrl = (
    item: MarketplaceItem,
    variant?: MarketplaceProductVariant | null
  ) => {
    const wa = normalizeWhatsApp(item.whatsapp);
    if (!wa) return '';
    const unitPrice = Math.max(0, item.price + (variant?.priceDelta || 0));
    const normalizedStoreName = normalizeStoreNameSpelling(item.storeName);
    const storeLabel = normalizedStoreName
      ? `${normalizedStoreName} (${item.pimpinanName})`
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
          {user && (
            <>
              <button
                type="button"
                onClick={() => setIsHeaderQrisOpen(true)}
                className="h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Pindai kode QRIS pembayaran"
              >
                <ScanLine size={15} className="text-emerald-500" />
                <span className="hidden sm:inline">Scan QRIS</span>
              </button>

              <button
                type="button"
                onClick={handleToggleSound}
                aria-label={soundEnabled ? 'Nonaktifkan suara notifikasi' : 'Aktifkan suara notifikasi'}
                title={soundEnabled ? 'Suara notifikasi aktif (klik untuk bisu)' : 'Suara notifikasi bisu (klik untuk aktifkan)'}
                className={cn(
                  'h-10 w-10 rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors',
                  soundEnabled
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-600 dark:text-emerald-400'
                    : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                )}
              >
                {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
              </button>

              <div className="relative" ref={notifPopoverRef}>
                <button
                  type="button"
                  onClick={() => setIsNotifPopoverOpen((prev) => !prev)}
                  aria-label="Buka notifikasi marketplace"
                  title="Gelembung notifikasi pesanan & alur pembayaran"
                  className={cn(
                    'relative h-10 w-10 rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors',
                    unreadMarketplaceAlertsCount > 0 || waitingVerifyIncomingCount > 0
                      ? 'bg-sky-500/10 border-sky-500/40 text-sky-600 dark:text-sky-400'
                      : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40'
                  )}
                >
                  <Bell size={16} />
                  {unreadMarketplaceAlertsCount + waitingVerifyIncomingCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center shadow-sm tabular-nums animate-pulse">
                      {Math.min(99, unreadMarketplaceAlertsCount || waitingVerifyIncomingCount)}
                    </span>
                  )}
                </button>

                {isNotifPopoverOpen && (
                  <div className="absolute right-0 mt-2 w-[320px] sm:w-[360px] max-w-[92vw] z-[900] rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-2xl overflow-hidden">
                    <div className="px-4 py-3 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-black text-[var(--text-main)]">
                          Notifikasi Marketplace
                        </p>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          {unreadMarketplaceAlertsCount > 0
                            ? `${unreadMarketplaceAlertsCount} pembaruan belum dibaca`
                            : 'Semua alur pembayaran terpantau'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            unlockMarketplaceAudio();
                            playMarketplaceSound('incoming_order', false);
                          }}
                          className="h-7 px-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[10px] font-bold hover:border-emerald-500/40 cursor-pointer"
                        >
                          Tes Suara
                        </button>
                        {unreadMarketplaceAlertsCount > 0 && (
                          <button
                            type="button"
                            onClick={markAllAlertsRead}
                            className="h-7 px-2 rounded-lg bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold cursor-pointer"
                          >
                            Baca Semua
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="max-h-[320px] overflow-y-auto divide-y divide-[var(--border-main)]">
                      {waitingVerifyIncomingCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsNotifPopoverOpen(false);
                            setActiveTab('pesanan_masuk');
                          }}
                          className="w-full text-left px-4 py-3 bg-sky-500/10 hover:bg-sky-500/15 transition-colors cursor-pointer"
                        >
                          <p className="text-[11px] font-black text-sky-700 dark:text-sky-300">
                            {waitingVerifyIncomingCount} Bukti Bayar Menunggu Verifikasi
                          </p>
                          <p className="text-[10px] text-[var(--text-muted)] mt-0.5">
                            Klik untuk membuka Pesanan Masuk dan memverifikasi pembayaran.
                          </p>
                        </button>
                      )}
                      {marketplaceAlerts.length === 0 ? (
                        <div className="py-10 px-4 text-center space-y-1">
                          <Bell size={22} className="mx-auto text-[var(--text-muted)] opacity-50" />
                          <p className="text-[11px] font-bold text-[var(--text-main)]">
                            Belum ada gelembung notifikasi baru
                          </p>
                          <p className="text-[10px] text-[var(--text-muted)]">
                            Pesanan masuk, bukti bayar, pembayaran berhasil/gagal akan berbunyi dan muncul di sini secara langsung.
                          </p>
                        </div>
                      ) : (
                        marketplaceAlerts.map((alert) => {
                          const dotClass =
                            alert.tone === 'emerald'
                              ? 'bg-emerald-500'
                              : alert.tone === 'sky'
                                ? 'bg-sky-500'
                                : alert.tone === 'rose'
                                  ? 'bg-rose-500'
                                  : 'bg-amber-500';
                          return (
                            <button
                              key={alert.id}
                              type="button"
                              onClick={() => handleJumpToAlert(alert)}
                              className={cn(
                                'w-full text-left px-4 py-3 hover:bg-[var(--bg-app)] transition-colors flex items-start gap-2.5 cursor-pointer',
                                !alert.read && 'bg-emerald-500/5'
                              )}
                            >
                              <span className={cn('w-2 h-2 rounded-full mt-1.5 shrink-0', dotClass)} />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[11px] font-bold text-[var(--text-main)] leading-snug">
                                  {alert.title}
                                </p>
                                <p className="text-[10px] text-[var(--text-muted)] leading-snug line-clamp-2">
                                  {alert.message}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
          {canManagePaymentSettings && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="h-10 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              title="Pengaturan Gateway & Metode Pembayaran"
            >
              <Settings size={15} className="text-emerald-500" />
              <span className="hidden sm:inline">Pembayaran</span>
            </button>
          )}
          {isDeveloper && (
            <button
              type="button"
              onClick={() => openCreateModal(null, 'manual')}
              className="h-10 px-3.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              title="Buat toko milik akun developer Anda sendiri"
            >
              <Store size={15} />
              <span>Buat Toko Sendiri</span>
            </button>
          )}
          {canSell && (
            <button
              type="button"
              onClick={() => openCreateModal()}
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
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Total Menu / Produk</p>
          <p className="text-xl sm:text-2xl font-black tabular-nums mt-0.5">{stats.total}</p>
        </div>
        <div className="p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Promo Aktif</p>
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
            onClick={() => {
              setActiveTab('pesanan_saya');
              setMarketplaceAlerts((prev) =>
                prev.map((a) => (a.targetTab === 'pesanan_saya' ? { ...a, read: true } : a))
              );
            }}
            className={cn(
              'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
              activeTab === 'pesanan_saya'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Receipt size={14} />
            <span>Pesanan Saya</span>
            {(pendingBuyerCount > 0 || unreadBuyerAlertsCount > 0) && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums',
                  activeTab === 'pesanan_saya'
                    ? 'bg-white/20 text-white'
                    : unreadBuyerAlertsCount > 0
                      ? 'bg-rose-500 text-white animate-pulse'
                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                )}
              >
                {unreadBuyerAlertsCount > 0 ? unreadBuyerAlertsCount : pendingBuyerCount}
              </span>
            )}
          </button>
          {(canSell || isDeveloper) && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('pesanan_masuk');
                setMarketplaceAlerts((prev) =>
                  prev.map((a) => (a.targetTab === 'pesanan_masuk' ? { ...a, read: true } : a))
                );
              }}
              className={cn(
                'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
                activeTab === 'pesanan_masuk'
                  ? 'bg-emerald-600 text-white'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Inbox size={14} />
              <span>Pesanan Masuk</span>
              {(pendingIncomingCount > 0 || unreadSellerAlertsCount > 0) && (
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums',
                    activeTab === 'pesanan_masuk'
                      ? 'bg-white/20 text-white'
                      : waitingVerifyIncomingCount > 0 || unreadSellerAlertsCount > 0
                        ? 'bg-sky-500 text-white animate-pulse'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  )}
                >
                  {unreadSellerAlertsCount > 0 ? unreadSellerAlertsCount : pendingIncomingCount}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab('riwayat_transaksi');
              setMarketplaceAlerts((prev) =>
                prev.map((a) => (a.targetTab === 'riwayat_transaksi' ? { ...a, read: true } : a))
              );
            }}
            className={cn(
              'h-9 px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors',
              activeTab === 'riwayat_transaksi'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <History size={14} />
            <span>Riwayat Transaksi</span>
            {(unreadHistoryAlertsCount > 0 || waitingVerifyIncomingCount > 0) && (
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums',
                  activeTab === 'riwayat_transaksi'
                    ? 'bg-white/20 text-white'
                    : 'bg-sky-500 text-white'
                )}
              >
                {unreadHistoryAlertsCount || waitingVerifyIncomingCount}
              </span>
            )}
          </button>
          {(canSell || isDeveloper) && (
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
          isAdmin={isDeveloper}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
          onOrderDeleted={removeLocalOrder}
          onPaymentNotification={pushManualMarketplaceAlert}
        />
      ) : activeTab === 'pesanan_masuk' && (canSell || isDeveloper) ? (
        <MarketplaceOrdersPanel
          mode="seller"
          orders={mergedIncomingOrders}
          loading={incomingOrdersLoading}
          isAdmin={isDeveloper}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
          onOrderDeleted={removeLocalOrder}
          onPaymentNotification={pushManualMarketplaceAlert}
        />
      ) : activeTab === 'riwayat_transaksi' && user ? (
        <MarketplaceTransactionHistoryPanel
          myOrders={mergedMyOrders}
          incomingOrders={mergedIncomingOrders}
          loading={myOrdersLoading || incomingOrdersLoading}
          currentUid={user.uid}
          canSell={canSell}
          isAdmin={isDeveloper}
          onOpenInvoice={openInvoiceForOrder}
          onSwitchToIncoming={() => setActiveTab('pesanan_masuk')}
        />
      ) : activeTab === 'dompet_unit' && (canSell || isDeveloper) ? (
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

              {canSell && (myStoreGroups.length > 0 || myItemsCount > 0) && (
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
                  <span>Toko Saya ({myStoreGroups.length || myItemsCount})</span>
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

          {/* Deep-link notice when user isn't logged in yet */}
          {pendingDeepLinkNotice && !user && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShoppingCart size={15} className="shrink-0" />
                <span className="font-semibold">{pendingDeepLinkNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeepLinkNotice(null)}
                className="p-1 rounded-lg hover:bg-amber-500/20 cursor-pointer"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {/* Unified Store Page: Full Profile Header + 2 Tabs (Katalog Terintegrasi / Web Toko Asli) */}
          {activeStoreFilter && activeStoreMeta && (
            <div className="space-y-4">
              <div className="rounded-3xl bg-[var(--bg-card)] border border-emerald-500/35 overflow-hidden">
                {activeStoreMeta.bannerUrl &&
                  isSafeImageUrl(activeStoreMeta.bannerUrl) &&
                  activeStoreMeta.bannerUrl !== activeStoreMeta.logoUrl && (
                    <div className="h-28 sm:h-36 w-full bg-[var(--bg-app)] relative overflow-hidden">
                      <img
                        src={activeStoreMeta.bannerUrl}
                        alt={`Banner ${activeStoreMeta.name}`}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/15 to-transparent" />
                    </div>
                  )}

                <div className="p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="flex items-start gap-3.5 min-w-0">
                      <StoreLogoAvatar
                        logoUrl={activeStoreMeta.logoUrl}
                        storeName={activeStoreMeta.name}
                        size="xl"
                        rounded="squircle"
                      />
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                            {activeStoreMeta.commissionOrigin}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-600 dark:text-sky-400 text-[10px] font-bold">
                            {activeStoreMeta.orderSystem === 'PO' ? 'Buka · Sistem PO' : 'Ready Stock'}
                          </span>
                          {activeStoreMeta.promoCount > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 text-[10px] font-bold inline-flex items-center gap-1">
                              <Sparkles size={10} /> {activeStoreMeta.promoCount} Promo Aktif
                            </span>
                          )}
                        </div>
                        <h2 className="text-lg sm:text-xl font-black text-[var(--text-main)]">
                          {activeStoreMeta.name}
                        </h2>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)]">
                          {(activeStoreMeta.storeAddress || activeStoreMeta.location) && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="text-emerald-500 shrink-0" />
                              {activeStoreMeta.storeAddress || activeStoreMeta.location}
                            </span>
                          )}
                          {activeStoreMeta.storeHours && (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={12} className="text-emerald-500 shrink-0" />
                              {activeStoreMeta.storeHours}
                            </span>
                          )}
                          {activeStoreMeta.whatsappDisplay && (
                            <span className="inline-flex items-center gap-1">
                              <MessageCircle size={12} className="text-emerald-500 shrink-0" />
                              WA: {activeStoreMeta.whatsappDisplay}
                            </span>
                          )}
                        </div>
                        {activeStoreMeta.hoursNote && (
                          <p className="text-[10px] text-[var(--text-muted)]">
                            {activeStoreMeta.hoursNote}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {activeStoreMeta.storeUrl && isSafeHttpUrl(activeStoreMeta.storeUrl) && (
                        <a
                          href={activeStoreMeta.storeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-teal-500/20"
                        >
                          <ExternalLink size={13} />
                          <span>Buka Web Asli</span>
                        </a>
                      )}
                      {activeStoreMeta.whatsapp && (
                        <a
                          href={`https://wa.me/${activeStoreMeta.whatsapp}?text=${encodeURIComponent(
                            `Assalamu'alaikum, saya ingin memesan dari *${activeStoreMeta.name}* melalui Marketplace Pimpinan Caruban Core.`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-9 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-500/20"
                        >
                          <MessageCircle size={13} />
                          <span>Pesan Langsung WA</span>
                        </a>
                      )}
                      {activeStoreGroup && (
                        <>
                          {canManageStore(activeStoreGroup) && (
                            <>
                              {activeStoreMeta.storeUrl && isSafeHttpUrl(activeStoreMeta.storeUrl) && (
                                <button
                                  type="button"
                                  disabled={refreshingStoreKey === activeStoreGroup.key}
                                  onClick={() => void handleRefreshStore(activeStoreGroup)}
                                  title="Sinkronkan ulang profil & menu dari website toko online"
                                  className="h-9 px-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-sky-500/20 disabled:opacity-60 cursor-pointer"
                                >
                                  {refreshingStoreKey === activeStoreGroup.key ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : (
                                    <RefreshCw size={13} />
                                  )}
                                  <span>Refresh Web</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openCreateModal(activeStoreGroup)}
                                className="h-9 px-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-emerald-500/20 cursor-pointer"
                              >
                                <Plus size={13} />
                                <span>Tambah Produk</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditStore(activeStoreGroup)}
                                className="h-9 px-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-amber-500/20 cursor-pointer"
                              >
                                <Edit2 size={13} />
                                <span>Edit Toko</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteStoreTarget(activeStoreGroup)}
                                className="h-9 px-3 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-rose-500/20 cursor-pointer"
                              >
                                <Trash2 size={13} />
                                <span>Hapus Toko</span>
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const link = buildBidirectionalCheckoutLink({
                                storeSlug: activeStoreGroup.slug,
                                itemCode:
                                  activeStoreGroup.paketItems[0]?.code ||
                                  activeStoreGroup.satuanItems[0]?.code,
                                qty: 1,
                                promoCode: activeStoreGroup.promos[0]?.code,
                              });
                              navigator.clipboard
                                .writeText(link)
                                .then(() =>
                                  showToast('Link Checkout 2 Arah berhasil disalin!', 'success')
                                )
                                .catch(() => showToast('Gagal menyalin link checkout.', 'error'));
                            }}
                            title="Salin link deep-link untuk tombol Checkout via Caruban Core di web toko"
                            className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)] text-xs font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                          >
                            <Copy size={13} className="text-emerald-500" />
                            <span className="hidden sm:inline">Link 2 Arah</span>
                          </button>
                        </>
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

                  {/* Primary 2 Tabs: Katalog Terintegrasi & Web Toko Asli */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-main)]">
                    <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <button
                        type="button"
                        onClick={() => setStoreViewTab('katalog')}
                        className={cn(
                          'h-8 px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors',
                          storeViewTab === 'katalog'
                            ? 'bg-emerald-600 text-white'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        <Package size={13} />
                        <span>Katalog Terintegrasi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setStoreViewTab('web_asli')}
                        disabled={!activeStoreMeta.storeUrl}
                        className={cn(
                          'h-8 px-3.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
                          storeViewTab === 'web_asli'
                            ? 'bg-emerald-600 text-white'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        <Globe size={13} />
                        <span>Web Toko Asli</span>
                      </button>
                    </div>

                    {/* Sub-filter Kategori: Semua / Satuan / Paket / Promo */}
                    {storeViewTab === 'katalog' && activeStoreGroup && (
                      <div className="flex items-center gap-1.5 overflow-x-auto">
                        {(
                          [
                            { id: 'Semua', label: `Semua (${activeStoreGroup.items.length})` },
                            { id: 'Satuan', label: `Satuan (${activeStoreGroup.satuanItems.length})` },
                            { id: 'Paket', label: `Paket (${activeStoreGroup.paketItems.length})` },
                            { id: 'Promo', label: `Promo (${activeStoreGroup.promoItems.length})` },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setStoreMenuTab(tab.id)}
                            className={cn(
                              'h-8 px-3 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors',
                              storeMenuTab === tab.id
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/35'
                                : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)] hover:text-[var(--text-main)]'
                            )}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* TAB 2: Web Toko Asli */}
              {storeViewTab === 'web_asli' && activeStoreMeta.storeUrl && (
                <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-3 sm:p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <StoreLogoAvatar
                        logoUrl={activeStoreMeta.logoUrl}
                        storeName={activeStoreMeta.name}
                        size="xs"
                        rounded="full"
                      />
                      <span className="text-xs font-bold truncate">
                        Pratinjau Web Asli: {activeStoreMeta.name}
                      </span>
                    </div>
                    {isSafeHttpUrl(activeStoreMeta.storeUrl) && (
                      <a
                        href={activeStoreMeta.storeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <ExternalLink size={12} />
                        <span>Buka di Tab Baru</span>
                      </a>
                    )}
                  </div>
                  <StorefrontHomepagePreview
                    storeUrl={activeStoreMeta.storeUrl}
                    fallbackTitle={activeStoreMeta.name}
                  />
                </div>
              )}

              {/* TAB 1: Katalog Terintegrasi (foto masing-masing produk, bukan logo toko) */}
              {storeViewTab === 'katalog' && activeStoreGroup && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredStoreItems.map((item) => {
                    const mc = inferMenuCategory(item);
                    const isPromoCard = mc === 'Promo';
                    const isSeed = Boolean(item.isCatalogSeed || item.id.startsWith('seed-'));
                    const canManage = canManageProduct(item, activeStoreGroup);
                    const storeCart = storeCartBySlug[activeStoreGroup.slug] || [];
                    const inCartQty = storeCart
                      .filter((e) => e.item.id === item.id)
                      .reduce((s, e) => s + e.quantity, 0);

                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'bg-[var(--bg-card)] border rounded-2xl overflow-hidden flex flex-col transition-colors',
                          isPromoCard
                            ? 'border-amber-500/35 hover:border-amber-500/60'
                            : 'border-[var(--border-main)] hover:border-emerald-500/40'
                        )}
                      >
                        <div className="px-3 py-1.5 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-md font-bold',
                              mc === 'Promo'
                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                : mc === 'Paket'
                                  ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            )}
                          >
                            {mc}
                          </span>
                          {item.promoBadge && (
                            <span className="font-semibold text-[var(--text-muted)] truncate">
                              {item.promoBadge}
                            </span>
                          )}
                        </div>

                        {!isPromoCard && item.imageUrl && !looksLikeWebpageUrl(item.imageUrl) ? (
                          <button
                            type="button"
                            onClick={() => openDetailModal(item)}
                            className="aspect-[16/10] w-full bg-[var(--bg-app)] overflow-hidden flex items-center justify-center cursor-pointer"
                          >
                            <MarketplaceImage
                              imageUrl={item.imageUrl}
                              storeUrl={item.storeUrl}
                              storeName={item.storeName || item.pimpinanName}
                              storeMode={item.storeMode}
                              alt={item.title}
                              iconSize={32}
                            />
                          </button>
                        ) : null}

                        <div className="p-4 flex-1 flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-black text-[var(--text-main)] leading-snug">
                              {item.title}
                            </h3>
                            {!isPromoCard && renderStatusBadge(item.status)}
                          </div>

                          {item.productSubCategory && (
                            <span className="inline-flex w-fit px-2 py-0.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-main)] text-[10px] font-bold text-[var(--text-muted)]">
                              {item.productSubCategory}
                            </span>
                          )}

                          {item.itemsText && (
                            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {getProductFormCopy(activeStoreGroup.profile.category || item.category).extraInfoCardPrefix}: {item.itemsText}
                            </p>
                          )}

                          {item.description && (
                            <p className="text-[11px] text-[var(--text-muted)] line-clamp-3 leading-relaxed">
                              {item.description}
                            </p>
                          )}

                          {!isPromoCard ? (
                            <div className="flex items-baseline gap-2 flex-wrap pt-1">
                              <p className="text-base font-black text-[var(--text-main)] tabular-nums">
                                {formatRupiah(item.price)}
                              </p>
                              {item.normalPrice && item.normalPrice > item.price && (
                                <span className="text-[11px] line-through text-[var(--text-muted)] tabular-nums">
                                  {formatRupiah(item.normalPrice)}
                                </span>
                              )}
                              {item.unit && (
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  / {item.unit}
                                </span>
                              )}
                            </div>
                          ) : (
                            <div className="pt-1 flex items-center gap-2">
                              <span className="px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-mono text-xs font-black">
                                {item.promoCode || item.code}
                              </span>
                            </div>
                          )}

                          <div className="mt-auto pt-2.5 border-t border-[var(--border-main)] flex items-center gap-1.5">
                            {isPromoCard ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const code = (item.promoCode || item.code || '').toUpperCase();
                                  setCheckoutPromoCode(code);
                                  if ((storeCartBySlug[activeStoreGroup.slug] || []).length > 0) {
                                    openCheckoutForStoreCart(activeStoreGroup, code);
                                  } else {
                                    setStoreMenuTab('Paket');
                                    showToast(
                                      `Kode promo ${code} disiapkan! Pilih menu lalu Checkout.`,
                                      'success'
                                    );
                                  }
                                }}
                                className="flex-1 h-8 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Tag size={12} />
                                <span>Pakai Promo</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={item.status === 'Habis'}
                                  onClick={() => addItemToStoreCart(activeStoreGroup, item)}
                                  className="flex-1 h-8 rounded-lg border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <ShoppingCart size={12} />
                                  <span>{inCartQty > 0 ? `+ Keranjang (${inCartQty})` : '+ Keranjang'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={item.status === 'Habis'}
                                  onClick={() => openCheckoutForItem(item)}
                                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <ShoppingBag size={12} />
                                  <span>Beli</span>
                                </button>
                              </>
                            )}
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openQuickEditProduct(item, activeStoreGroup)}
                                  title="Ubah produk ini"
                                  aria-label={`Ubah produk ${item.title}`}
                                  className="h-8 px-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                                >
                                  <Edit2 size={12} />
                                  <span className="hidden sm:inline">Edit</span>
                                </button>
                                {!isSeed && (
                                  <button
                                    type="button"
                                    onClick={() => setDeleteTarget(item)}
                                    title="Hapus produk"
                                    aria-label={`Hapus produk ${item.title}`}
                                    className="h-8 w-8 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 inline-flex items-center justify-center cursor-pointer shrink-0"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Floating Store Cart Bar */}
              {activeStoreGroup &&
                (storeCartBySlug[activeStoreGroup.slug] || []).length > 0 &&
                (() => {
                  const entries = storeCartBySlug[activeStoreGroup.slug] || [];
                  const qtySum = entries.reduce((s, e) => s + e.quantity, 0);
                  const subtotalSum = entries.reduce(
                    (s, e) =>
                      s +
                      Math.max(0, e.item.price + (e.variant?.priceDelta || 0)) * e.quantity,
                    0
                  );
                  return (
                    <div className="sticky bottom-3 z-30 p-3 sm:p-3.5 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/50 shadow-2xl flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <StoreLogoAvatar
                          logoUrl={activeStoreGroup.profile.logoUrl}
                          storeName={activeStoreGroup.profile.name}
                          size="sm"
                          rounded="squircle"
                        />
                        <div>
                          <p className="text-xs font-black text-[var(--text-main)]">
                            {qtySum} item ({entries.length} menu) · {activeStoreGroup.profile.name}
                          </p>
                          <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            Estimasi subtotal: {formatRupiah(subtotalSum)}
                            {checkoutPromoCode ? ` · Promo ${checkoutPromoCode}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setStoreCartBySlug((prev) => ({
                              ...prev,
                              [activeStoreGroup.slug]: [],
                            }))
                          }
                          className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
                        >
                          Kosongkan
                        </button>
                        <button
                          type="button"
                          onClick={() => openCheckoutForStoreCart(activeStoreGroup)}
                          className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ShoppingBag size={14} />
                          <span>Checkout Sekarang</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
            </div>
          )}

          {/* Outer Store Directory Cards (shows menu count, active promos, & Lihat Semua Menu) */}
          {!activeStoreFilter && filteredStoreGroups.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-[var(--text-main)] flex items-center gap-2">
                  <Store size={15} className="text-emerald-500" />
                  <span>Toko &amp; Unit Usaha Pimpinan ({filteredStoreGroups.length})</span>
                </h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredStoreGroups.map((group) => {
                  const totalMenus = group.purchasableItems.length;
                  const promoCount = group.promos.length;
                  return (
                    <div
                      key={group.key}
                      className="bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/45 rounded-2xl p-4 flex flex-col gap-3 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <StoreLogoAvatar
                            logoUrl={group.profile.logoUrl}
                            storeName={group.profile.name}
                            size="lg"
                            rounded="squircle"
                          />
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-base font-black text-[var(--text-main)] truncate">
                                {group.profile.name}
                              </h3>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                {group.profile.commissionOrigin}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/20 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                                {group.profile.orderSystem === 'PO' ? 'Buka · PO' : 'Ready'}
                              </span>
                            </div>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {group.profile.location}
                            </p>
                            {group.profile.hours && (
                              <p className="text-[11px] text-[var(--text-muted)] inline-flex items-center gap-1">
                                <Clock size={11} className="text-emerald-500 shrink-0" />
                                <span>{group.profile.hours}</span>
                              </p>
                            )}
                          </div>
                        </div>
                        {promoCount > 0 && (
                          <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1 shrink-0">
                            <Sparkles size={11} />
                            <span>{promoCount} Promo Aktif</span>
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-center">
                        <div>
                          <p className="text-[10px] font-semibold text-[var(--text-muted)]">Menu Satuan</p>
                          <p className="text-sm font-black text-[var(--text-main)] tabular-nums">
                            {group.satuanItems.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold text-[var(--text-muted)]">Paket</p>
                          <p className="text-sm font-black text-[var(--text-main)] tabular-nums">
                            {group.paketItems.length}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-semibold text-[var(--text-muted)]">Rentang Harga</p>
                          <p className="text-xs font-black text-emerald-600 dark:text-emerald-400 tabular-nums leading-tight mt-0.5">
                            {group.minPrice > 0
                              ? group.maxPrice > group.minPrice
                                ? `${formatRupiah(group.minPrice)}–${formatRupiah(group.maxPrice)}`
                                : formatRupiah(group.minPrice)
                              : 'Gratis'}
                          </p>
                        </div>
                      </div>

                      {promoCount > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {group.promos.map((p) => (
                            <span
                              key={p.code}
                              className="px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold"
                            >
                              {p.code}: {p.badge || p.title}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-auto pt-2 border-t border-[var(--border-main)] flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openStoreGroup(group)}
                          className="flex-1 min-w-[160px] h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ShoppingBag size={14} />
                          <span>Masuk ke Toko / Lihat Semua Menu</span>
                        </button>
                        {group.profile.storeUrl && isSafeHttpUrl(group.profile.storeUrl) && (
                          <a
                            href={group.profile.storeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-600 dark:text-teal-400 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-teal-500/20"
                          >
                            <ExternalLink size={13} />
                            <span>Buka Web Asli</span>
                          </a>
                        )}
                        {group.profile.whatsapp && (
                          <a
                            href={`https://wa.me/${group.profile.whatsapp}?text=${encodeURIComponent(
                              `Assalamu'alaikum, saya ingin bertanya tentang menu di *${group.profile.name}* melalui Marketplace Pimpinan Caruban Core.`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center gap-1.5"
                          >
                            <MessageCircle size={13} className="text-emerald-500" />
                            <span>WA</span>
                          </a>
                        )}
                        {canManageStore(group) && (
                          <div className="w-full flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-dashed border-[var(--border-main)]">
                            {group.profile.storeUrl && isSafeHttpUrl(group.profile.storeUrl) && (
                              <button
                                type="button"
                                disabled={refreshingStoreKey === group.key}
                                onClick={() => void handleRefreshStore(group)}
                                title="Refresh data toko dari website"
                                className="h-8 px-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-sky-500/20 disabled:opacity-60 cursor-pointer"
                              >
                                {refreshingStoreKey === group.key ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <RefreshCw size={12} />
                                )}
                                <span>Refresh Web</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditStore(group)}
                              className="h-8 px-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-amber-500/20 cursor-pointer"
                            >
                              <Edit2 size={12} />
                              <span>Edit Toko</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteStoreTarget(group)}
                              className="h-8 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-rose-500/20 cursor-pointer ml-auto"
                            >
                              <Trash2 size={12} />
                              <span>Hapus Toko</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Product Grid (shown when not inside a dedicated StoreGroup storefront) */}
          {!user && !activeStoreFilter ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl p-8 text-center space-y-2">
              <Store size={32} className="mx-auto text-emerald-500/70" />
              <p className="text-sm font-bold">Masuk untuk melakukan checkout &amp; melihat produk lainnya</p>
              <p className="text-xs text-[var(--text-muted)]">
                Katalog produk dan jasa unit usaha pimpinan terhubung langsung dengan database organisasi.
              </p>
            </div>
          ) : activeStoreFilter ? null : loading ? (
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
              <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              Memuat katalog Marketplace Pimpinan...
            </div>
          ) : filteredStoreGroups.length === 0 ? (
            <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border-main)] rounded-3xl py-14 px-6 text-center space-y-3">
              <Package size={36} className="mx-auto text-[var(--text-muted)] opacity-60" />
              <div>
                <p className="text-sm font-bold text-[var(--text-main)]">
                  Belum ada toko yang sesuai filter
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  {canSell
                    ? 'Mulai tambahkan toko dari link website atau buat toko manual lengkap.'
                    : 'Toko dari unit usaha PC, PAC, PK, dan PR akan tampil di sini.'}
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
                    onClick={() => openCreateModal()}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} /> Tambah Toko / Produk
                  </button>
                )}
              </div>
            </div>
          ) : (
            <section className="hidden" aria-hidden="true">
              <h2 className="text-sm font-black text-[var(--text-main)]">
                Produk Terdaftar Lainnya ({filteredItems.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredItems.map((item) => {
                  const canManage = canManageProduct(item);
                  const itemStoreUrl =
                    normalizeStoreInputUrl(item.storeUrl) ||
                    (item.imageUrl && looksLikeWebpageUrl(item.imageUrl)
                      ? normalizeStoreInputUrl(item.imageUrl)
                      : '');
                  const itemStoreHost = extractHostname(itemStoreUrl);
                  const storeDisplayLabel =
                    normalizeStoreNameSpelling(item.storeName) || itemStoreHost || item.pimpinanName;
                  const variantCount = Array.isArray(item.variants) ? item.variants.length : 0;
                  const priceInfo = getItemPriceRange(item);

                  return (
                    <div
                      key={item.id}
                      className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden flex flex-col hover:border-emerald-500/40 transition-colors"
                    >
                      <div className="px-3 py-1.5 bg-[var(--bg-app)] border-b border-[var(--border-main)] flex items-center justify-between gap-2 text-[10px]">
                        <button
                          type="button"
                          onClick={() => openStorefrontFilter(item)}
                          title={`Lihat semua menu ${storeDisplayLabel}`}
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
                          storeName={storeDisplayLabel}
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
                          <button
                            type="button"
                            onClick={() => openStorefrontFilter(item)}
                            title={`Lihat semua menu di ${storeDisplayLabel}`}
                            className="h-8 px-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)] hover:border-emerald-500/40 text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Store size={12} className="text-emerald-500" />
                            <span className="hidden sm:inline">Menu</span>
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                onClick={() => openQuickEditProduct(item)}
                                title="Ubah produk ini"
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
            </section>
          )}
        </>
      )}

      {/* Detail Modal */}
      {activeDetail &&
        (() => {
          const isDetailSeed = Boolean(
            activeDetail.isCatalogSeed || activeDetail.id.startsWith('seed-')
          );
          const detailStoreDisplayName =
            normalizeStoreNameSpelling(activeDetail.storeName) || activeDetail.pimpinanName;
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
          const storeKey = normalizeStoreNameSpelling(getItemStoreKey(activeDetail)).toLowerCase();
          const detailStoreGroup =
            (activeDetail.storeSlug
              ? storeGroups.find((g) => g.slug === activeDetail.storeSlug)
              : null) ||
            storeGroups.find((g) => g.profile.name.toLowerCase() === storeKey) ||
            null;
          const canManageDetail = canManageProduct(activeDetail, detailStoreGroup);
          const allOtherStoreItems = detailStoreGroup
            ? detailStoreGroup.purchasableItems.filter((i) => i.id !== activeDetail.id)
            : items.filter(
                (i) =>
                  i.id !== activeDetail.id &&
                  i.sellerUid === activeDetail.sellerUid &&
                  normalizeStoreNameSpelling(getItemStoreKey(i)).toLowerCase() === storeKey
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
                            onClick={() => openQuickEditProduct(activeDetail, detailStoreGroup)}
                            aria-label="Ubah produk"
                            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                          >
                            <Edit2 size={14} />
                          </button>
                          {!isDetailSeed && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(activeDetail)}
                              aria-label="Hapus produk"
                              className="p-1.5 rounded-lg hover:bg-rose-500/15 text-rose-500 cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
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
                        storeName={detailStoreDisplayName}
                        storeMode={activeDetail.storeMode}
                        alt={activeDetail.title}
                        iconSize={48}
                      />
                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        {canManageDetail && (
                          <>
                            <button
                              type="button"
                              onClick={() => openQuickEditProduct(activeDetail, detailStoreGroup)}
                              aria-label="Ubah produk"
                              className="p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                            >
                              <Edit2 size={14} />
                            </button>
                            {!isDetailSeed && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(activeDetail)}
                                aria-label="Hapus produk"
                                className="p-2 rounded-full bg-black/60 text-rose-300 hover:bg-rose-600 hover:text-white cursor-pointer"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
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
                              storeName={detailStoreDisplayName}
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
                          {detailStoreDisplayName}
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
                        fallbackSeller={detailStoreDisplayName}
                      />
                    </div>
                  )}

                  {/* Other Items From This Store */}
                  {otherStoreItems.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] font-bold text-[var(--text-muted)]">
                          Produk Lain di {detailStoreDisplayName}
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
          setPresetStoreForNewItem(null);
          setInitialStoreModeForCreate(undefined);
        }}
        onSaved={() => {
          void reloadStores();
        }}
        editingItem={editingItem}
        presetStore={presetStoreForNewItem}
        initialStoreMode={initialStoreModeForCreate}
        isDeveloper={isDeveloper}
        user={user}
        userData={userData}
        role={role}
        canSell={canSell}
      />

      {/* Focused Per-Product Quick Edit Modal */}
      <MarketplaceProductEditModal
        isOpen={Boolean(quickEditTarget)}
        item={quickEditTarget?.item || null}
        storeGroup={quickEditTarget?.storeGroup || null}
        onClose={() => setQuickEditTarget(null)}
        onSaved={(updated) => {
          if (quickEditTarget && selectedDetail?.id === quickEditTarget.item.id) {
            setSelectedDetail((prev) => (prev ? { ...prev, ...updated } : prev));
          }
          void reloadStores();
        }}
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

      {/* Delete Store Confirmation Modal */}
      {deleteStoreTarget && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isDeletingStore && setDeleteStoreTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-black">Hapus Toko?</h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Toko{' '}
              <strong className="text-[var(--text-main)]">
                {deleteStoreTarget.profile.name}
              </strong>{' '}
              beserta seluruh produk dan promo yang terhubung akan dihapus dari katalog Marketplace
              Pimpinan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingStore}
                onClick={() => setDeleteStoreTarget(null)}
                className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeletingStore}
                onClick={() => void handleConfirmDeleteStore()}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isDeletingStore && <Loader2 size={13} className="animate-spin" />}
                <span>{isDeletingStore ? 'Menghapus...' : 'Hapus Toko'}</span>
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
          setCheckoutShippingMethod(undefined);
        }}
        item={checkoutItem}
        initialVariant={checkoutVariant}
        initialCart={checkoutCart}
        storeCatalogItems={checkoutStoreGroup?.purchasableItems || []}
        availablePromos={checkoutStoreGroup?.promos || []}
        initialPromoCode={checkoutPromoCode}
        initialShippingMethod={checkoutShippingMethod}
        storeUrl={checkoutStoreGroup?.profile.storeUrl}
        storeDisplayName={checkoutStoreGroup?.profile.name}
        storeId={checkoutStoreGroup?.storeId}
        storeLogoUrl={checkoutStoreGroup?.profile.logoUrl}
        commissionOrigin={checkoutStoreGroup?.profile.commissionOrigin}
        openHours={checkoutStoreGroup?.profile.hours}
        orderSystem={checkoutStoreGroup?.profile.orderSystem}
        storeAddress={checkoutStoreGroup?.profile.address}
        storeDeliveryOptions={checkoutStoreGroup?.profile.deliveryOptions}
        storeSupportsCod={checkoutStoreGroup?.profile.supportsCod}
        storeCodMaxAmount={checkoutStoreGroup?.profile.codMaxAmount}
        storeCodAreas={checkoutStoreGroup?.profile.codAreas}
        storePoPaymentTerms={checkoutStoreGroup?.profile.poPaymentTerms}
        storeLocalDeliveryFee={checkoutStoreGroup?.profile.localDeliveryFee}
        storeRoadshowEnabled={checkoutStoreGroup?.profile.roadshowEnabled}
        storePaymentConfig={checkoutStoreGroup?.profile.paymentConfig}
        storeSellerUid={checkoutStoreGroup?.profile.sellerUid}
        existingOrder={activeInvoiceOrder}
        user={user}
        userData={userData}
        paymentConfig={paymentConfig}
        gatewayStatus={gatewayStatus}
        onCartChanged={(nextCart) => {
          setCheckoutCart(nextCart);
          if (checkoutStoreGroup) {
            setStoreCartBySlug((prev) => ({
              ...prev,
              [checkoutStoreGroup.slug]: nextCart,
            }));
          }
        }}
        onOrderCreated={(newOrder) => {
          setMyOrders((prev) => [
            newOrder,
            ...prev.filter((o) => o.orderId !== newOrder.orderId),
          ]);
        }}
        onOrderUpdated={patchLocalOrder}
        onPaymentNotification={pushManualMarketplaceAlert}
      />

      {/* Admin & Developer Payment Gateway Settings Modal */}
      {canManagePaymentSettings && user && (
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

      {/* Header Quick QRIS Scanner Modal */}
      <MarketplaceQrisScannerModal
        isOpen={isHeaderQrisOpen}
        onClose={() => setIsHeaderQrisOpen(false)}
        onQrRecognized={(parsed) => {
          showToast(`QRIS dikenali: ${parsed.merchantName || parsed.title}`, 'success');
        }}
      />

      {/* Floating Marketplace Notification Bubble */}
      {activeBubble && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[980] max-w-[340px] w-[calc(100vw-2rem)]"
        >
          <div
            className={cn(
              'rounded-2xl border shadow-2xl backdrop-blur-md p-3.5 flex items-start gap-3 transition-all',
              activeBubble.tone === 'emerald'
                ? 'bg-emerald-950/95 border-emerald-500/60 text-emerald-50'
                : activeBubble.tone === 'sky'
                  ? 'bg-sky-950/95 border-sky-500/60 text-sky-50'
                  : activeBubble.tone === 'rose'
                    ? 'bg-rose-950/95 border-rose-500/60 text-rose-50'
                    : 'bg-amber-950/95 border-amber-500/60 text-amber-50'
            )}
          >
            <div
              className={cn(
                'w-9 h-9 rounded-xl flex items-center justify-center shrink-0',
                activeBubble.tone === 'emerald'
                  ? 'bg-emerald-500/25 text-emerald-300'
                  : activeBubble.tone === 'sky'
                    ? 'bg-sky-500/25 text-sky-300'
                    : activeBubble.tone === 'rose'
                      ? 'bg-rose-500/25 text-rose-300'
                      : 'bg-amber-500/25 text-amber-300'
              )}
            >
              <Bell size={17} />
            </div>
            <button
              type="button"
              onClick={() => handleJumpToAlert(activeBubble)}
              className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer"
            >
              <p className="text-xs font-black leading-snug">{activeBubble.title}</p>
              <p className="text-[11px] opacity-90 leading-snug line-clamp-2">
                {activeBubble.message}
              </p>
              <p className="text-[10px] font-bold opacity-80 pt-0.5 underline">
                Klik untuk membuka detail
              </p>
            </button>
            <button
              type="button"
              onClick={() => setActiveBubble(null)}
              aria-label="Tutup gelembung notifikasi"
              className="p-1 rounded-lg hover:bg-white/10 shrink-0 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}