import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ShieldCheck,
  QrCode,
  Building2,
  Wallet,
  Banknote,
  CreditCard,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  MessageCircle,
  Clock,
  CheckCircle2,
  Minus,
  Plus,
  Loader2,
  AlertCircle,
  Send,
  Upload,
  MapPin,
  XCircle,
  Tag,
  Trash2,
  ShoppingBag,
  ChevronDown,
  ChevronUp,
  Printer,
  ScanLine,
  FileCheck2,
} from 'lucide-react';
import QRCode from 'react-qr-code';
import imageCompression from 'browser-image-compression';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { sendMarketplaceOrderNotification } from '../../utils/adminNotificationService';
import {
  playMarketplaceSound,
  type MarketplaceBubbleTone,
  type MarketplaceSoundKind,
} from '../../utils/marketplaceAudioNotifications';
import {
  buildValidatedMarketplaceOrderPayload,
  validateMarketplaceOrderPayload,
} from '../../utils/marketplaceOrderPayload';
import { summarizeGatewayReadiness } from '../../utils/marketplaceOrderSync';
import {
  evaluatePaymentMethodEligibility,
  hasValidPaymentProof,
  isPayLaterPaymentMethod,
  isPreOrderContext,
  resolvePoPaymentTermsText,
} from '../../utils/marketplacePaymentPolicy';
import { reserveMarketplaceStock } from '../../utils/marketplaceStock';
import {
  getProofTypeLabel,
  getSafeProofUrl,
  isSafeProofUrl,
  validateProofImageFile,
  type ProofAnalysisResult,
} from '../../utils/marketplaceProof';
import { resolveEffectivePaymentConfig } from '../../utils/storePaymentConfig';
import { uploadMedia } from '../../utils/uploadUtils';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import { StoreLogoAvatar } from './StoreLogoAvatar';
import { MarketplaceLpjReceiptModal } from './MarketplaceLpjReceiptModal';
import { MarketplaceQrisScannerModal } from './MarketplaceQrisScannerModal';
import { MarketplaceOrderFlowTimeline } from './MarketplaceOrderFlowTimeline';
import {
  calculatePromoDiscount,
  formatIndonesianPhoneDisplay,
  inferMenuCategory,
  normalizeStoreNameSpelling,
} from '../../data/marketplaceStores';
import {
  DEFAULT_COMMISSION_SETTINGS,
  DELIVERY_TIME_SLOTS,
  formatOrderDate,
  formatRupiah,
  generateOrderId,
  getShippingLocationMeta,
  isDeliveryShippingMethod,
  isOrderExpired,
  isPickupShippingMethod,
  isSafeHttpUrl,
  isStrictHttpsUrl,
  normalizeWhatsApp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PO_BATCH_SLOTS,
  SHIPPING_OPTIONS,
  type DeliveryScheduleType,
  type GatewayConfigStatus,
  type MarketplaceCartEntry,
  type MarketplaceItem,
  type MarketplaceOrder,
  type MarketplacePaymentConfig,
  type MarketplaceProductVariant,
  type MarketplaceStorePromo,
  type OrderSystemType,
  type PaymentMethodId,
  type ShippingMethod,
  type StorePaymentConfig,
} from '../../types/marketplacePayment';

interface MarketplaceCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: MarketplaceItem | null;
  initialVariant?: MarketplaceProductVariant | null;
  initialQuantity?: number;
  initialCart?: MarketplaceCartEntry[];
  storeCatalogItems?: MarketplaceItem[];
  availablePromos?: MarketplaceStorePromo[];
  initialPromoCode?: string;
  initialShippingMethod?: ShippingMethod;
  storeUrl?: string;
  storeDisplayName?: string;
  storeId?: string;
  storeLogoUrl?: string;
  commissionOrigin?: string;
  openHours?: string;
  orderSystem?: OrderSystemType;
  storeAddress?: string;
  storeDeliveryOptions?: string[];
  storeSupportsCod?: boolean;
  storeCodMaxAmount?: number;
  storeCodAreas?: string;
  storePoPaymentTerms?: string;
  storeLocalDeliveryFee?: number;
  storeRoadshowEnabled?: boolean;
  storePaymentConfig?: StorePaymentConfig | null;
  storeSellerUid?: string;
  existingOrder?: MarketplaceOrder | null;
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  userData: Record<string, any> | null;
  paymentConfig: MarketplacePaymentConfig | null;
  gatewayStatus: GatewayConfigStatus;
  onOrderCreated?: (order: MarketplaceOrder) => void;
  onOrderUpdated?: (orderId: string, patch: Partial<MarketplaceOrder>) => void;
  onCartChanged?: (nextCart: MarketplaceCartEntry[]) => void;
  onPaymentNotification?: (info: {
    orderId: string;
    title: string;
    message: string;
    tone: MarketplaceBubbleTone;
    soundKind: MarketplaceSoundKind;
    targetTab: 'pesanan_saya' | 'pesanan_masuk' | 'riwayat_transaksi';
  }) => void;
}

export const MarketplaceCheckoutModal: React.FC<MarketplaceCheckoutModalProps> = ({
  isOpen,
  onClose,
  item,
  initialVariant = null,
  initialQuantity = 1,
  initialCart,
  storeCatalogItems = [],
  availablePromos = [],
  initialPromoCode = '',
  initialShippingMethod,
  storeUrl,
  storeDisplayName,
  storeId,
  storeLogoUrl,
  commissionOrigin,
  openHours,
  orderSystem,
  storeAddress,
  storeDeliveryOptions,
  storeSupportsCod,
  storeCodMaxAmount,
  storeCodAreas,
  storePoPaymentTerms,
  storeLocalDeliveryFee,
  storeRoadshowEnabled,
  storePaymentConfig,
  storeSellerUid,
  existingOrder,
  user,
  userData,
  paymentConfig,
  gatewayStatus,
  onOrderCreated,
  onOrderUpdated,
  onCartChanged,
  onPaymentNotification,
}) => {
  const { showToast } = useToast();

  const [step, setStep] = useState<'checkout' | 'invoice'>('checkout');
  const [activeOrder, setActiveOrder] = useState<MarketplaceOrder | null>(null);
  const [isLpjReceiptOpen, setIsLpjReceiptOpen] = useState(false);

  const [cart, setCart] = useState<MarketplaceCartEntry[]>([]);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState('');
  const [promoMessage, setPromoMessage] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [showAddMenuDrawer, setShowAddMenuDrawer] = useState(false);

  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('Ambil di Sekretariat');
  const [poBatchSlot, setPoBatchSlot] = useState<string>(PO_BATCH_SLOTS[0]);
  const [shippingAddress, setShippingAddress] = useState('');
  const [locationLandmark, setLocationLandmark] = useState('');
  const [courierNote, setCourierNote] = useState('');
  const [deliveryScheduleType, setDeliveryScheduleType] = useState<DeliveryScheduleType>('now');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState<string>(DELIVERY_TIME_SLOTS[0]);
  const [notes, setNotes] = useState('');
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId>('qris');

  const [isCreating, setIsCreating] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isCanceling, setIsCanceling] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [isUploadingProof, setIsUploadingProof] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [paymentRef, setPaymentRef] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofCheckState, setProofCheckState] = useState<
    'idle' | 'checking' | 'verified' | 'mismatch' | 'rejected' | 'manual'
  >('idle');
  const [proofCheckMessage, setProofCheckMessage] = useState('');
  const [proofPreviewFailed, setProofPreviewFailed] = useState(false);
  const [proofLightboxUrl, setProofLightboxUrl] = useState<string | null>(null);
  const [remainingText, setRemainingText] = useState('');
  const [isQrisScannerOpen, setIsQrisScannerOpen] = useState(false);
  const [lastQrisScanInfo, setLastQrisScanInfo] = useState<{
    title: string;
    summary: string;
    isValid: boolean;
  } | null>(null);

  const effectivePayment = useMemo(
    () =>
      resolveEffectivePaymentConfig(
        storePaymentConfig,
        paymentConfig,
        activeOrder?.storeName || storeDisplayName
      ),
    [storePaymentConfig, paymentConfig, activeOrder?.storeName, storeDisplayName]
  );

  const isPreOrderCheckout = useMemo(
    () =>
      isPreOrderContext({
        orderSystem:
          orderSystem ||
          (cart[0]?.item || item)?.orderSystem ||
          ((cart[0]?.item || item)?.status === 'Pre-Order' ? 'PO' : 'Ready'),
        cart: cart.length > 0 ? cart : item ? [{ item }] : [],
        existingOrder: activeOrder || existingOrder,
      }),
    [orderSystem, cart, item, activeOrder, existingOrder]
  );
  const resolvedPoTerms = useMemo(
    () => resolvePoPaymentTermsText(storePoPaymentTerms),
    [storePoPaymentTerms]
  );

  const availableMethods = useMemo(() => {
    const list: {
      id: PaymentMethodId;
      title: string;
      desc: string;
      icon: React.ElementType;
      badge?: string;
      disabled?: boolean;
    }[] = [];

    // Temporary primary automated gateway: Xendit
    list.push({
      id: 'xendit',
      title: 'Pembayaran Otomatis (Xendit)',
      desc: gatewayStatus.providers.xendit.configured
        ? 'Invoice resmi Xendit: VA Bank, QRIS, E-Wallet & verifikasi otomatis'
        : 'Jalur utama sementara sedang menunggu konfigurasi kunci server Xendit',
      icon: CreditCard,
      badge: gatewayStatus.providers.xendit.configured
        ? gatewayStatus.providers.xendit.isProduction
          ? 'Utama · Live'
          : 'Utama · Sandbox'
        : 'Belum aktif',
      disabled: !gatewayStatus.providers.xendit.configured,
    });

    if (gatewayStatus.providers.midtrans.configured) {
      list.push({
        id: 'midtrans',
        title: 'Pembayaran Otomatis (Midtrans)',
        desc: 'Cadangan sekunder: QRIS, Virtual Account, GoPay, ShopeePay',
        icon: CreditCard,
        badge: gatewayStatus.providers.midtrans.isProduction ? 'Live' : 'Sandbox',
      });
    }

    list.push({
      id: 'qris',
      title: 'QRIS',
      desc: effectivePayment.hasQris
        ? `${effectivePayment.source === 'store' ? 'QRIS toko: ' : ''}${effectivePayment.qrisMerchantName}`
        : effectivePayment.source === 'store'
          ? 'Toko belum menambahkan QRIS sendiri (hubungi WA penjual)'
          : 'Kode pembayaran QRIS pimpinan (konfirmasi bersama penjual)',
      icon: QrCode,
      ...(effectivePayment.source === 'store' && effectivePayment.hasQris
        ? { badge: 'QRIS Toko' }
        : {}),
    });

    list.push({
      id: 'bank_transfer',
      title: 'Transfer Bank',
      desc: effectivePayment.hasBank
        ? effectivePayment.bankAccounts.map((b) => b.bank).join(' · ')
        : effectivePayment.source === 'store'
          ? 'Toko belum menambahkan rekening bank sendiri'
          : 'Transfer dengan kode unik untuk verifikasi cepat',
      icon: Building2,
      ...(effectivePayment.source === 'store' && effectivePayment.hasBank
        ? { badge: 'Rek. Toko' }
        : {}),
    });

    list.push({
      id: 'ewallet',
      title: 'E-Wallet',
      desc: effectivePayment.hasEWallet
        ? effectivePayment.eWallets.map((w) => w.provider).join(' · ')
        : effectivePayment.source === 'store'
          ? 'Toko belum menambahkan akun e-wallet sendiri'
          : 'DANA, GoPay, OVO, atau ShopeePay',
      icon: Wallet,
      ...(effectivePayment.source === 'store' && effectivePayment.hasEWallet
        ? { badge: 'E-Wallet Toko' }
        : {}),
    });

    if (isPickupShippingMethod(shippingMethod)) {
      const pickupCheck = evaluatePaymentMethodEligibility({
        method: 'cash_on_pickup',
        isPreOrder: isPreOrderCheckout,
        shippingMethod,
        poPaymentTerms: storePoPaymentTerms,
      });
      list.push({
        id: 'cash_on_pickup',
        title: 'Bayar Tunai saat Ambil',
        desc: !pickupCheck.allowed
          ? 'Khusus Ready Stock — pesanan Pre-Order (PO) wajib bayar di muka'
          : shippingMethod === 'Ambil di Sekretariat'
            ? 'Bayar tunai langsung saat pengambilan di sekretariat (lunas saat serah terima)'
            : 'Bayar tunai langsung saat mengambil pesanan di toko (lunas saat serah terima)',
        icon: Banknote,
        badge: pickupCheck.badge,
        disabled: !pickupCheck.allowed,
      });
    }

    const estCartSubtotal = cart.reduce(
      (sum, entry) =>
        sum +
        Math.max(0, (Number(entry.item.price) || 0) + (Number(entry.variant?.priceDelta) || 0)) *
          Math.max(1, entry.quantity),
      0
    );
    const codCheck = evaluatePaymentMethodEligibility({
      method: 'cod',
      isPreOrder: isPreOrderCheckout,
      storeSupportsCod,
      storeCodMaxAmount,
      subtotalRp: estCartSubtotal,
      globalCodEnabled: effectivePayment.codEnabled,
      poPaymentTerms: storePoPaymentTerms,
    });
    const codAllowedByStore = storeSupportsCod !== false && effectivePayment.codEnabled;
    if (codAllowedByStore) {
      const codMax = Number(storeCodMaxAmount || 0);
      list.push({
        id: 'cod',
        title: 'COD (Bayar di Tempat)',
        desc: isPreOrderCheckout
          ? 'Khusus Ready Stock — pesanan Pre-Order (PO) wajib bayar di muka'
          : !codCheck.allowed
            ? codCheck.reason || `Melebihi batas maksimal COD toko (${formatRupiah(codMax)})`
            : storeCodAreas
              ? `Area COD: ${storeCodAreas}${codMax > 0 ? ` · Maks. ${formatRupiah(codMax)}` : ''}`
              : `Bayar tunai saat barang jadi / kurir tiba${codMax > 0 ? ` · Maks. ${formatRupiah(codMax)}` : ''}`,
        icon: Banknote,
        badge: codCheck.badge || 'COD',
        disabled: !codCheck.allowed,
      });
    }

    return list;
  }, [
    gatewayStatus,
    effectivePayment,
    shippingMethod,
    storeSupportsCod,
    storeCodMaxAmount,
    storeCodAreas,
    storePoPaymentTerms,
    isPreOrderCheckout,
    cart,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    setWarningMsg(null);
    setCheckoutError(null);
    setPromoMessage(null);
    setShowAddMenuDrawer(false);
    setIsLpjReceiptOpen(false);
    setProofCheckState('idle');
    setProofCheckMessage('');
    setProofPreviewFailed(false);
    setProofLightboxUrl(null);
    setIsQrisScannerOpen(false);
    setLastQrisScanInfo(null);
    if (existingOrder) {
      setActiveOrder(existingOrder);
      setPaymentRef(existingOrder.paymentRef || '');
      setProofUrl(existingOrder.proofUrl || '');
      setProofNote(existingOrder.proofNote || '');
      setStep('invoice');
    } else if ((initialCart && initialCart.length > 0) || item) {
      setActiveOrder(null);
      const nextCart: MarketplaceCartEntry[] =
        initialCart && initialCart.length > 0
          ? initialCart.map((entry) => ({
              ...entry,
              quantity: Math.max(1, entry.quantity || 1),
            }))
          : item
            ? [
                {
                  item,
                  variant:
                    initialVariant ||
                    (Array.isArray(item.variants) && item.variants.length > 0
                      ? item.variants[0]
                      : null),
                  quantity: Math.max(1, initialQuantity || item.minOrder || 1),
                },
              ]
            : [];
      setCart(nextCart);
      const lead = nextCart[0]?.item || item;
      const cleanPromo = String(initialPromoCode || '').trim().toUpperCase();
      setPromoInput(cleanPromo);
      setAppliedPromoCode(cleanPromo);
      setShippingMethod(
        initialShippingMethod ||
          (lead?.category === 'Jasa Desain & Media' ? 'Layanan Digital' : 'Ambil di Sekretariat')
      );
      setPoBatchSlot(PO_BATCH_SLOTS[0]);
      setShippingAddress('');
      setLocationLandmark('');
      setCourierNote('');
      setDeliveryScheduleType('now');
      setDeliveryDate('');
      setDeliveryTimeSlot(DELIVERY_TIME_SLOTS[0]);
      setNotes('');
      setBuyerName(userData?.displayName || user?.displayName || '');
      setBuyerPhone(userData?.phoneNumber || userData?.noHp || '');
      setPaymentRef('');
      setProofUrl('');
      setProofNote('');
      setSelectedMethod(
        gatewayStatus.providers.xendit.configured
          ? 'xendit'
          : gatewayStatus.providers.midtrans.configured
            ? 'midtrans'
            : 'qris'
      );
      setStep('checkout');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOpen,
    existingOrder?.orderId,
    item?.id,
    initialVariant?.name,
    initialPromoCode,
    initialShippingMethod,
    user?.uid,
  ]);

  useEffect(() => {
    if (!isOpen || step !== 'checkout') return;
    if (isPreOrderCheckout && isPayLaterPaymentMethod(selectedMethod)) {
      setSelectedMethod(
        gatewayStatus.providers.xendit.configured
          ? 'xendit'
          : gatewayStatus.providers.midtrans.configured
            ? 'midtrans'
            : 'qris'
      );
    }
  }, [isOpen, step, isPreOrderCheckout, selectedMethod, gatewayStatus]);

  // Keep open invoice synchronized with live server ledger updates
  useEffect(() => {
    if (!isOpen || step !== 'invoice' || !existingOrder) return;
    setActiveOrder((prev) =>
      prev && prev.orderId === existingOrder.orderId ? { ...prev, ...existingOrder } : prev
    );
  }, [
    isOpen,
    step,
    existingOrder,
  ]);

  // One-time status sync when opening an unpaid automated gateway order (Xendit/Midtrans)
  useEffect(() => {
    if (!isOpen || step !== 'invoice' || !activeOrder) return;
    if (
      (activeOrder.paymentProvider !== 'xendit' && activeOrder.paymentProvider !== 'midtrans') ||
      activeOrder.status !== 'menunggu_pembayaran'
    ) {
      return;
    }
    let cancelled = false;
    authFetch(`/api/marketplace/payment/status/${encodeURIComponent(activeOrder.orderId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok || !data.status) return;
        const nextStatus = data.status as MarketplaceOrder['status'];
        const patch: Partial<MarketplaceOrder> = {
          status: nextStatus,
          ...(data.paidAt ? { paidAt: data.paidAt } : {}),
          ...(data.paymentChannel ? { paymentChannel: data.paymentChannel } : {}),
          ...(data.fulfillmentStatus ? { fulfillmentStatus: data.fulfillmentStatus } : {}),
          gatewayVerified: true,
        };
        if (nextStatus !== activeOrder.status || data.paymentChannel) {
          setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
          onOrderUpdated?.(activeOrder.orderId, patch);
        }
      })
      .catch(() => {
        // Keep current view if check fails silently
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, step, activeOrder?.orderId]);

  useEffect(() => {
    if (!isOpen || step !== 'invoice' || !activeOrder) return;
    const updateCountdown = () => {
      if (
        activeOrder.status === 'lunas' ||
        activeOrder.status === 'selesai' ||
        activeOrder.status === 'dibatalkan' ||
        activeOrder.status === 'kedaluwarsa'
      ) {
        setRemainingText('');
        return;
      }
      const diff = new Date(activeOrder.expiresAt).getTime() - Date.now();
      if (diff <= 0) {
        setRemainingText('Waktu pembayaran berakhir');
        return;
      }
      const hrs = Math.floor(diff / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      setRemainingText(
        `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
      );
    };
    updateCountdown();
    const timer = window.setInterval(updateCountdown, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen, step, activeOrder]);

  const visibleShippingOptions = useMemo(() => {
    const activeLead = cart[0]?.item || item;
    const storeList =
      Array.isArray(storeDeliveryOptions) && storeDeliveryOptions.length > 0
        ? storeDeliveryOptions
        : Array.isArray(activeLead?.deliveryOptions) && activeLead.deliveryOptions.length > 0
          ? activeLead.deliveryOptions
          : null;
    const filtered = SHIPPING_OPTIONS.filter((opt) => {
      if (opt.id === 'Titip Drop Roadshow') {
        return Boolean(
          storeRoadshowEnabled || storeList?.includes('Titip Drop Roadshow')
        );
      }
      if (opt.id === 'Layanan Digital') {
        return activeLead?.category === 'Jasa Desain & Media';
      }
      if (opt.id === 'Kurir Lokal') return false; // Legacy alias only
      if (!storeList) return true;
      return storeList.some((label) => {
        const l = label.toLowerCase();
        if (opt.id === 'Ambil di Sekretariat') return l.includes('sekretariat');
        if (opt.id === 'Ambil di Toko / Rumah Penjual') return l.includes('toko') || l.includes('rumah');
        if (opt.id === 'Kurir Lokal (Pesan-Antar)') return l.includes('kurir lokal') || l.includes('pesan-antar');
        if (opt.id === 'Kurir Instan / Ojek Online') return l.includes('instan') || l.includes('ojek');
        if (opt.id === 'Ekspedisi') return l.includes('ekspedisi');
        return false;
      });
    });
    return filtered.length > 0
      ? filtered
      : SHIPPING_OPTIONS.filter((o) => o.id !== 'Kurir Lokal' && o.id !== 'Layanan Digital');
  }, [storeDeliveryOptions, storeRoadshowEnabled, cart, item]);

  if (!isOpen || (cart.length === 0 && !item && !activeOrder)) return null;

  const primaryEntry = cart[0] || (item ? { item, variant: initialVariant, quantity: 1 } : null);
  const leadItem = primaryEntry?.item || item;
  const resolvedStoreName = normalizeStoreNameSpelling(
    storeDisplayName || leadItem?.storeName || leadItem?.pimpinanName || ''
  );
  const resolvedStoreId = (storeId || leadItem?.storeId || leadItem?.storeSlug || '').trim().slice(0, 80);
  const resolvedStoreLogoUrl = (storeLogoUrl || leadItem?.storeLogoUrl || '').trim();
  const resolvedCommissionOrigin = (commissionOrigin || leadItem?.commissionOrigin || leadItem?.pimpinanName || '').trim().slice(0, 180);
  const resolvedOpenHours = (openHours || leadItem?.storeHours || '').trim();
  const resolvedOrderSystem: OrderSystemType =
    orderSystem || leadItem?.orderSystem || (leadItem?.status === 'Pre-Order' ? 'PO' : 'Ready');
  const resolvedStoreUrl = (storeUrl || leadItem?.storeUrl || '').trim();
  const resolvedSellerWa = normalizeWhatsApp(leadItem?.whatsapp || '');

  const getCartEntryUnitPrice = (entry: MarketplaceCartEntry) =>
    Math.max(0, (Number(entry.item.price) || 0) + (Number(entry.variant?.priceDelta) || 0));

  const getCartEntryKey = (entry: MarketplaceCartEntry) =>
    `${entry.item.id}::${entry.variant?.name || ''}`;

  const totalItemQty = cart.reduce((sum, entry) => sum + Math.max(1, entry.quantity), 0);
  const rawSubtotalPreview = cart.reduce(
    (sum, entry) => sum + getCartEntryUnitPrice(entry) * Math.max(1, entry.quantity),
    0
  );

  const activePromos = availablePromos.filter((p) => p.active);
  const appliedPromo =
    activePromos.find((p) => p.code.toUpperCase() === appliedPromoCode.trim().toUpperCase()) ||
    null;

  const grossShippingPreview =
    shippingMethod === 'Kurir Lokal (Pesan-Antar)'
      ? Math.max(0, Math.round(Number(storeLocalDeliveryFee || 0)))
      : 0;
  const promoEval = calculatePromoDiscount(rawSubtotalPreview, grossShippingPreview, appliedPromo);
  const discountRp = promoEval.subtotalDiscountRp;
  const estimatedShippingRp = Math.max(0, grossShippingPreview - promoEval.shippingDiscountRp);
  const netSubtotalPreview = Math.max(0, rawSubtotalPreview - discountRp);

  const commRules = gatewayStatus.commissionSettings || DEFAULT_COMMISSION_SETTINGS;
  const gatewayBasePreview = netSubtotalPreview + estimatedShippingRp;
  const serviceFeePreview =
    commRules.gateway_fee_payer === 'buyer' &&
    (selectedMethod === 'xendit' || selectedMethod === 'midtrans') &&
    gatewayBasePreview >= 1000
      ? Math.round(gatewayBasePreview * 0.007)
      : 0;
  const totalPreview = netSubtotalPreview + estimatedShippingRp + serviceFeePreview;

  const purchasableCatalog = storeCatalogItems.filter(
    (i) => inferMenuCategory(i) !== 'Promo' && i.status !== 'Habis'
  );

  const updateCartState = (updater: (prev: MarketplaceCartEntry[]) => MarketplaceCartEntry[]) => {
    setCart((prev) => {
      const next = updater(prev);
      onCartChanged?.(next);
      return next;
    });
  };

  const handleStepCartQty = (entryKey: string, delta: number) => {
    updateCartState((prev) =>
      prev.map((entry) => {
        if (getCartEntryKey(entry) !== entryKey) return entry;
        const minQ = Math.max(1, entry.item.minOrder || 1);
        const maxQ = entry.item.stock && entry.item.stock > 0 ? Math.min(1000, entry.item.stock) : 1000;
        const nextQty = Math.max(minQ, Math.min(maxQ, entry.quantity + delta));
        return { ...entry, quantity: nextQty };
      })
    );
  };

  const handleRemoveCartEntry = (entryKey: string) => {
    updateCartState((prev) => prev.filter((entry) => getCartEntryKey(entry) !== entryKey));
  };

  const handleAddCatalogItem = (catalogItem: MarketplaceItem) => {
    const defaultVar =
      Array.isArray(catalogItem.variants) && catalogItem.variants.length > 0
        ? catalogItem.variants.find((v) => v.stock === undefined || v.stock > 0) ||
          catalogItem.variants[0]
        : null;
    const key = `${catalogItem.id}::${defaultVar?.name || ''}`;
    updateCartState((prev) => {
      const exists = prev.find((e) => getCartEntryKey(e) === key);
      if (exists) {
        return prev.map((e) =>
          getCartEntryKey(e) === key ? { ...e, quantity: Math.min(1000, e.quantity + 1) } : e
        );
      }
      return [...prev, { item: catalogItem, variant: defaultVar, quantity: Math.max(1, catalogItem.minOrder || 1) }];
    });
    showToast(`${catalogItem.title} ditambahkan ke keranjang.`, 'success');
  };

  const handleSelectCartVariant = (entryKey: string, variant: MarketplaceProductVariant) => {
    updateCartState((prev) =>
      prev.map((entry) =>
        getCartEntryKey(entry) === entryKey ? { ...entry, variant } : entry
      )
    );
  };

  const handleApplyPromoCode = (rawCode?: string) => {
    const code = String(rawCode ?? promoInput).trim().toUpperCase();
    setPromoInput(code);
    if (!code) {
      setAppliedPromoCode('');
      setPromoMessage(null);
      return;
    }
    const found = activePromos.find((p) => p.code.toUpperCase() === code);
    if (!found) {
      setAppliedPromoCode('');
      setPromoMessage({
        text: `Kode promo "${code}" tidak ditemukan atau tidak aktif di toko ini.`,
        tone: 'warn',
      });
      return;
    }
    setAppliedPromoCode(found.code);
    const evalCheck = calculatePromoDiscount(rawSubtotalPreview, grossShippingPreview, found);
    if (!evalCheck.eligible) {
      setPromoMessage({
        text: `Kode ${found.code} terpasang — ${evalCheck.reason || 'belum memenuhi minimal belanja.'}`,
        tone: 'warn',
      });
    } else if (found.type === 'shipping') {
      setPromoMessage({
        text: `Promo ${found.code} aktif! Subsidi ongkir s.d. ${formatRupiah(found.value)} diterapkan saat pengiriman.`,
        tone: 'ok',
      });
    } else {
      setPromoMessage({
        text: `Promo ${found.code} aktif! Hemat ${formatRupiah(evalCheck.subtotalDiscountRp)}.`,
        tone: 'ok',
      });
    }
  };

  const buildDirectCheckoutWaUrl = () => {
    if (!resolvedSellerWa || cart.length === 0) return '';
    const scheduleText = isDeliveryShippingMethod(shippingMethod)
      ? deliveryScheduleType === 'po_schedule'
        ? `Jadwal PO${deliveryDate ? ` (${deliveryDate})` : ''} · ${deliveryTimeSlot}`
        : 'Kirim Sekarang / Sesuai Jam Buka'
      : shippingMethod === 'Ambil di Sekretariat' && poBatchSlot
        ? poBatchSlot
        : '';
    const lines = [
      `Assalamu'alaikum, saya ingin memesan dari *${resolvedStoreName}* melalui Marketplace Pimpinan Caruban Core:`,
      '',
      ...cart.map((entry, idx) => {
        const up = getCartEntryUnitPrice(entry);
        const varTxt = entry.variant?.name ? ` (${entry.variant.name})` : '';
        return `${idx + 1}. ${entry.item.title}${varTxt} — ${entry.quantity}x @ ${formatRupiah(up)} = ${formatRupiah(up * entry.quantity)}`;
      }),
      '',
      `• Subtotal: ${formatRupiah(rawSubtotalPreview)}`,
      ...(appliedPromo && promoEval.eligible && promoEval.subtotalDiscountRp > 0
        ? [`• Promo ${appliedPromo.code}: -${formatRupiah(promoEval.subtotalDiscountRp)}`]
        : appliedPromo && promoEval.eligible && appliedPromo.type === 'shipping'
          ? [`• Promo ${appliedPromo.code}: Subsidi ongkir s.d. ${formatRupiah(appliedPromo.value)}`]
          : []),
      `• Total Estimasi: *${formatRupiah(totalPreview)}*`,
      `• Metode Bayar: ${PAYMENT_METHOD_LABELS[selectedMethod]}`,
      `• Pengiriman: ${shippingMethod}${scheduleText ? ` (${scheduleText})` : ''}`,
      ...(shippingAddress.trim() ? [`• Alamat: ${shippingAddress.trim()}`] : []),
      ...(locationLandmark.trim() ? [`• Patokan / Maps: ${locationLandmark.trim()}`] : []),
      ...(courierNote.trim() ? [`• Catatan Kurir: ${courierNote.trim()}`] : []),
      ...(buyerName.trim() ? [`• Nama Pembeli: ${buyerName.trim()}`] : []),
      ...(notes.trim() ? [`• Catatan Pesanan: ${notes.trim()}`] : []),
    ];
    return `https://wa.me/${resolvedSellerWa}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(`${label} berhasil disalin.`, 'success');
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      showToast(`Gagal menyalin ${label}.`, 'error');
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0 || !leadItem || isCreating) return;

    const failCheckout = (msg: string) => {
      setCheckoutError(msg);
      showToast(msg, 'error');
    };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      failCheckout(
        'Perangkat sedang offline. Aktifkan koneksi internet Anda terlebih dahulu sebelum membuat tagihan.'
      );
      return;
    }

    const activeUser = auth.currentUser;
    if (!user || !activeUser) {
      failCheckout(
        'Sesi login Anda berakhir atau belum siap. Silakan muat ulang / login kembali sebelum checkout.'
      );
      return;
    }

    const nameClean = buyerName.trim();
    const phoneClean = normalizeWhatsApp(buyerPhone);

    if (nameClean.length < 2 || phoneClean.length < 6 || phoneClean.length > 30) {
      failCheckout('Nama lengkap dan nomor WhatsApp pembeli wajib diisi dengan benar.');
      return;
    }
    const locationMeta = getShippingLocationMeta(shippingMethod);
    if (shippingAddress.trim().length < 5) {
      failCheckout(
        `Mohon isi ${locationMeta.label.toLowerCase()} dengan jelas (minimal 5 karakter).`
      );
      return;
    }
    const methodEligibility = evaluatePaymentMethodEligibility({
      method: selectedMethod,
      isPreOrder: isPreOrderCheckout,
      storeSupportsCod,
      storeCodMaxAmount,
      subtotalRp: netSubtotalPreview,
      shippingMethod,
      globalCodEnabled: effectivePayment.codEnabled,
      poPaymentTerms: storePoPaymentTerms,
    });
    if (!methodEligibility.allowed) {
      failCheckout(
        methodEligibility.reason || 'Metode pembayaran yang dipilih tidak berlaku untuk pesanan ini.'
      );
      return;
    }
    if (selectedMethod === 'xendit' && !gatewayStatus.providers.xendit.configured) {
      failCheckout('Gateway Xendit belum aktif di server. Pilih metode lain sementara.');
      return;
    }
    if (selectedMethod === 'xendit' && gatewayBasePreview < 1000) {
      failCheckout('Pembayaran Xendit membutuhkan minimal nominal Rp 1.000.');
      return;
    }

    setIsCreating(true);
    setWarningMsg(null);
    setCheckoutError(null);
    const orderId = generateOrderId();
    let gwDraftCreated = false;

    const isSingleUndiscounted = cart.length === 1 && discountRp === 0;
    const firstEntry = cart[0];
    const safeOrderUnitPrice = Math.max(
      0,
      Math.round(
        isSingleUndiscounted ? getCartEntryUnitPrice(firstEntry) : netSubtotalPreview
      )
    );
    const safeOrderQuantity = Math.max(
      1,
      Math.min(1000, Math.round(isSingleUndiscounted ? firstEntry.quantity : 1))
    );
    const safeItemId = (leadItem.id || 'item-marketplace').trim().slice(0, 160);
    const summaryTitle =
      cart.length === 1
        ? firstEntry.variant
          ? `${firstEntry.item.title} (${firstEntry.variant.name})`
          : firstEntry.item.title
        : `${firstEntry.item.title} + ${cart.length - 1} menu lainnya`;
    const safeItemTitle = (summaryTitle || 'Pesanan Marketplace').trim().slice(0, 160);
    const realOwnerUid = [leadItem.sellerUid, storeSellerUid].find(
      (u) =>
        typeof u === 'string' &&
        u.trim() &&
        !u.trim().startsWith('store-') &&
        !u.trim().startsWith('official-')
    );
    const safeSellerUid = (
      realOwnerUid ||
      leadItem.sellerUid ||
      storeSellerUid ||
      (resolvedStoreId ? `store-${resolvedStoreId}` : 'official-marketplace')
    )
      .trim()
      .slice(0, 160);
    const safeSellerName = (leadItem.sellerName || resolvedStoreName || 'Penjual Marketplace')
      .trim()
      .slice(0, 140);
    const safeSellerPimpinan = (resolvedStoreName || leadItem.pimpinanName || 'Pimpinan IPNU IPPNU')
      .trim()
      .slice(0, 180);
    const safeSellerWhatsapp =
      resolvedSellerWa.length >= 6 ? resolvedSellerWa.slice(0, 30) : '62800000000';

    const cartNotesLines: string[] = [];
    if (cart.length > 1 || discountRp > 0 || (appliedPromo && promoEval.eligible)) {
      cartNotesLines.push(
        `Keranjang: ${cart
          .map((e) => {
            const varTxt = e.variant?.name ? ` (${e.variant.name})` : '';
            return `${e.quantity}x ${e.item.title}${varTxt} (${formatRupiah(getCartEntryUnitPrice(e) * e.quantity)})`;
          })
          .join(', ')}`
      );
      if (appliedPromo && promoEval.eligible) {
        if (appliedPromo.type === 'shipping') {
          cartNotesLines.push(
            `Promo: ${appliedPromo.code} (Subsidi ongkir s.d. ${formatRupiah(appliedPromo.value)})`
          );
        } else if (discountRp > 0) {
          cartNotesLines.push(
            `Subtotal awal: ${formatRupiah(rawSubtotalPreview)} · Promo ${appliedPromo.code}: -${formatRupiah(discountRp)}`
          );
        }
      }
    } else if (firstEntry.variant?.name) {
      cartNotesLines.push(`Varian: ${firstEntry.variant.name}`);
    }
    if (notes.trim()) cartNotesLines.push(notes.trim());
    const combinedNotes = cartNotesLines.join(' | ').slice(0, 600);

    try {
      // Refresh ID token silently before backend + Firestore write to avoid stale auth state
      await activeUser.getIdToken();

      // 1) Create transaction via server-side payment gateway endpoint
      const gwRes = await authFetch('/api/marketplace/payment/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          itemId: safeItemId,
          itemTitle: safeItemTitle,
          sellerUid: safeSellerUid,
          sellerUnitId: safeSellerUid,
          unitTier: leadItem.tingkat,
          unitPrice: safeOrderUnitPrice,
          quantity: safeOrderQuantity,
          shippingFee: estimatedShippingRp,
          method: selectedMethod,
          isPreOrder: isPreOrderCheckout,
          buyerName: nameClean,
          buyerEmail: activeUser.email || user.email || '',
          buyerPhone: phoneClean,
          ...(cart.length > 1 || discountRp > 0
            ? {
                originalSubtotal: rawSubtotalPreview,
                discountAmount: discountRp,
                promoCode: appliedPromo && promoEval.eligible ? appliedPromo.code : '',
                cartItems: cart.map((e) => ({
                  id: e.item.id,
                  code: e.item.code || '',
                  title: e.item.title,
                  variant: e.variant?.name || '',
                  unitPrice: getCartEntryUnitPrice(e),
                  quantity: e.quantity,
                })),
              }
            : {}),
        }),
      });
      const gwData = await gwRes.json().catch(() => ({}));
      if (!gwRes.ok || !gwData.ok) {
        failCheckout(gwData.error || 'Gagal membuat transaksi pembayaran.');
        return;
      }
      gwDraftCreated = true;

      if (gwData.warning) {
        setWarningMsg(String(gwData.warning));
      }

      const safeThumb =
        leadItem.imageUrl &&
        (isSafeHttpUrl(leadItem.imageUrl) ||
          leadItem.imageUrl.startsWith('/uploads/') ||
          leadItem.imageUrl.startsWith('/api/media/'))
          ? leadItem.imageUrl.trim().slice(0, 1000)
          : '';

      const verifiedPaymentUrl = isStrictHttpsUrl(gwData.paymentUrl)
        ? String(gwData.paymentUrl).slice(0, 1000)
        : '';

      if ((gwData.provider === 'xendit' || gwData.provider === 'midtrans') && !verifiedPaymentUrl) {
        authFetch(`/api/marketplace/payment/cancel/${encodeURIComponent(orderId)}`, {
          method: 'POST',
        }).catch(() => {});
        failCheckout('Tautan pembayaran resmi tidak valid (harus HTTPS).');
        return;
      }

      const safeStoreLogoUrl =
        resolvedStoreLogoUrl &&
        resolvedStoreLogoUrl.length <= 120000 &&
        (isSafeHttpUrl(resolvedStoreLogoUrl) ||
          resolvedStoreLogoUrl.startsWith('/uploads/') ||
          resolvedStoreLogoUrl.startsWith('/api/media/') ||
          resolvedStoreLogoUrl.startsWith('data:image/'))
          ? resolvedStoreLogoUrl
          : '';

      const expectedSubtotal = Math.max(0, safeOrderUnitPrice * safeOrderQuantity);
      const rawServerSubtotal = Math.max(0, Math.round(Number(gwData.subtotal ?? expectedSubtotal)));
      const safeSubtotal =
        rawServerSubtotal === expectedSubtotal ? rawServerSubtotal : expectedSubtotal;
      const safeShippingFee = Math.max(
        0,
        Math.round(Number(gwData.shippingFee ?? estimatedShippingRp))
      );
      const safeUniqueCode = Math.max(
        0,
        Math.min(999, Math.round(Number(gwData.uniqueCode ?? 0)))
      );
      const safeGatewayFee = Math.max(0, Math.round(Number(gwData.gateway_fee_rp ?? 0)));

      const orderInput = {
        orderId,
        itemId: safeItemId,
        itemTitle: safeItemTitle,
        itemImageUrl: safeThumb,
        variantName: cart.length === 1 && firstEntry.variant ? firstEntry.variant.name : undefined,
        sellerUid: safeSellerUid,
        sellerName: safeSellerName,
        sellerPimpinan: safeSellerPimpinan,
        sellerWhatsapp: safeSellerWhatsapp,
        storeId: resolvedStoreId || undefined,
        storeName: resolvedStoreName || undefined,
        storeLogoUrl: safeStoreLogoUrl || undefined,
        commissionOrigin: resolvedCommissionOrigin || undefined,
        poBatchSlot:
          shippingMethod === 'Ambil di Sekretariat' && poBatchSlot ? poBatchSlot : undefined,
        isPreOrder: isPreOrderCheckout,
        poPaymentTermsSnapshot: isPreOrderCheckout ? resolvedPoTerms : undefined,
        promoCode:
          appliedPromo && promoEval.eligible && appliedPromo.code ? appliedPromo.code : undefined,
        buyerUid: activeUser.uid,
        buyerName: nameClean,
        buyerEmail: activeUser.email || user.email || '',
        buyerPhone: phoneClean,
        shippingMethod,
        shippingAddress: shippingAddress.trim(),
        locationLandmark: isDeliveryShippingMethod(shippingMethod)
          ? locationLandmark.trim()
          : undefined,
        courierNote: isDeliveryShippingMethod(shippingMethod) ? courierNote.trim() : undefined,
        deliveryScheduleType: isDeliveryShippingMethod(shippingMethod)
          ? deliveryScheduleType
          : undefined,
        deliveryDate:
          isDeliveryShippingMethod(shippingMethod) && deliveryScheduleType === 'po_schedule'
            ? deliveryDate
            : undefined,
        deliveryTimeSlot:
          isDeliveryShippingMethod(shippingMethod) && deliveryScheduleType === 'po_schedule'
            ? deliveryTimeSlot
            : undefined,
        notes: combinedNotes,
        unitPrice: safeOrderUnitPrice,
        quantity: safeOrderQuantity,
        subtotal: safeSubtotal,
        shippingFee: safeShippingFee,
        uniqueCode: safeUniqueCode,
        gatewayFeeRp: safeGatewayFee,
        paymentMethod: selectedMethod,
        paymentProvider: (
          gwData.provider === 'xendit' || gwData.provider === 'midtrans'
            ? gwData.provider
            : 'manual'
        ) as 'xendit' | 'midtrans' | 'manual',
        paymentUrl: verifiedPaymentUrl,
        expiresAt: gwData.expiresAt || new Date(Date.now() + 86400000).toISOString(),
        unitTier: gwData.unit_tier || leadItem.tingkat || 'PAC',
        commissionPercentSnapshot: Number(gwData.commission_percent_snapshot ?? 0) || 0,
        commissionAmountRp: Number(gwData.commission_amount_rp ?? 0) || 0,
        sellerNetAmountRp: Number(gwData.seller_net_amount_rp ?? safeSubtotal) || 0,
        paymentChannel: String(gwData.payment_channel || selectedMethod),
        paymentRefId: gwData.payment_ref_id ? String(gwData.payment_ref_id) : undefined,
        ledgerStatus: gwData.ledger_status || 'NONE',
      };

      const orderPayload = buildValidatedMarketplaceOrderPayload(orderInput);

      const validation = validateMarketplaceOrderPayload(orderPayload as Record<string, any>);
      if ('reason' in validation) {
        authFetch(`/api/marketplace/payment/cancel/${encodeURIComponent(orderId)}`, {
          method: 'POST',
        }).catch(() => {});
        failCheckout(`Data pesanan belum valid (${validation.reason}). Periksa formulir lalu coba lagi.`);
        return;
      }

      // 2) Persist order to Firestore for buyer & seller history (retry once on stale ID token)
      let persistedPayload = orderPayload;
      try {
        await setDoc(doc(db, 'marketplace_orders', orderId), orderPayload);
      } catch (firstErr: any) {
        const errCode = String(firstErr?.code || firstErr?.message || '').toLowerCase();
        if (errCode.includes('permission') || errCode.includes('unauthenticated') || errCode.includes('auth')) {
          const refreshedUser = auth.currentUser || activeUser;
          await refreshedUser.getIdToken(true);
          const retryPayload =
            refreshedUser.uid === orderPayload.buyerUid
              ? orderPayload
              : buildValidatedMarketplaceOrderPayload({
                  ...orderInput,
                  buyerUid: refreshedUser.uid,
                  buyerEmail: refreshedUser.email || orderInput.buyerEmail,
                });
          persistedPayload = retryPayload;
          await setDoc(doc(db, 'marketplace_orders', orderId), retryPayload);
        } else {
          throw firstErr;
        }
      }

      // 3) Atomically reserve stock for stock-tracked items (no-op for seed/unlimited items)
      const stockRes = await reserveMarketplaceStock(cart);
      if ('error' in stockRes) {
        await authFetch(`/api/marketplace/payment/cancel/${encodeURIComponent(orderId)}`, {
          method: 'POST',
        }).catch(() => {});
        await updateDoc(doc(db, 'marketplace_orders', orderId), {
          status: 'dibatalkan',
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
        failCheckout(stockRes.error);
        return;
      }

      const fullOrder: MarketplaceOrder = { id: orderId, ...persistedPayload };
      setActiveOrder(fullOrder);
      setCheckoutError(null);
      setStep('invoice');
      onCartChanged?.([]);
      onOrderCreated?.(fullOrder);
      if (!onPaymentNotification) playMarketplaceSound('payment_pending');
      onPaymentNotification?.({
        orderId,
        title: `Tagihan Pesanan Dibuat (${orderId})`,
        message: `${safeItemTitle} · ${formatRupiah(fullOrder.totalAmount)}. Silakan selesaikan pembayaran.`,
        tone: 'amber',
        soundKind: 'payment_pending',
        targetTab: 'pesanan_saya',
      });
      void sendMarketplaceOrderNotification({
        title: `Pesanan Masuk Baru: ${orderId}`,
        message: `${nameClean} memesan ${safeItemTitle} (${fullOrder.quantity}x · ${formatRupiah(fullOrder.totalAmount)}) via ${shippingMethod} — ${shippingAddress.trim()}`,
        statusTag: 'PESANAN_MASUK',
        targetUserId: safeSellerUid,
        targetPhone: safeSellerWhatsapp,
        senderName: nameClean,
        createdBy: activeUser.uid,
        orderId,
        type: 'info',
      });
      showToast('Pesanan berhasil dibuat. Silakan selesaikan pembayaran.', 'success');
    } catch (error: any) {
      console.warn('[marketplace-checkout] Firestore order creation rejected:', {
        orderId,
        errorCode: error?.code || 'unknown',
        shippingMethod,
        paymentMethod: selectedMethod,
        uidMatch: Boolean(auth.currentUser?.uid && auth.currentUser.uid === activeUser.uid),
      });
      if (gwDraftCreated) {
        authFetch(`/api/marketplace/payment/cancel/${encodeURIComponent(orderId)}`, {
          method: 'POST',
        }).catch(() => {});
      }
      try {
        handleFirestoreError(error, OperationType.CREATE, `marketplace_orders/${orderId}`, auth);
      } catch (formatted: any) {
        let msg = 'Gagal menyimpan pesanan. Periksa koneksi Anda lalu coba kembali.';
        try {
          const parsed = JSON.parse(formatted.message);
          const errStr = String(parsed.error || '').toLowerCase();
          if (errStr.includes('quota')) {
            msg = 'Kuota harian basis data sedang penuh. Silakan coba lagi nanti atau hubungi admin.';
          } else if (errStr.includes('unauthenticated') || !auth.currentUser) {
            msg = 'Sesi login Anda berakhir. Silakan muat ulang / login kembali lalu ulangi checkout.';
          } else if (errStr.includes('permission')) {
            msg =
              'Pesanan ditolak oleh sistem keamanan/izin basis data. Pastikan data pembeli terisi benar atau muat ulang aplikasi lalu coba kembali.';
          } else if (errStr.includes('unavailable') || errStr.includes('network')) {
            msg = 'Koneksi ke server sedang terganggu. Periksa internet Anda lalu coba kembali.';
          } else if (parsed.userFriendlyMessage) {
            msg = parsed.userFriendlyMessage;
          }
        } catch {
          // keep fallback
        }
        failCheckout(msg);
      }
    } finally {
      setIsCreating(false);
    }
  };

  const handleCheckGatewayStatus = async () => {
    if (!activeOrder || isCheckingStatus) return;
    setIsCheckingStatus(true);
    try {
      const res = await authFetch(
        `/api/marketplace/payment/status/${encodeURIComponent(activeOrder.orderId)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Status pembayaran belum dapat diperiksa.', 'info');
        return;
      }
      if (data.status) {
        const nextStatus = data.status as MarketplaceOrder['status'];
        const patch: Partial<MarketplaceOrder> = {
          status: nextStatus,
          ...(data.paidAt ? { paidAt: data.paidAt } : {}),
          ...(data.paymentChannel ? { paymentChannel: data.paymentChannel } : {}),
          ...(data.fulfillmentStatus ? { fulfillmentStatus: data.fulfillmentStatus } : {}),
          gatewayVerified: true,
        };
        setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
        onOrderUpdated?.(activeOrder.orderId, patch);
        if (nextStatus !== activeOrder.status) {
          if (nextStatus === 'lunas') {
            if (!onPaymentNotification) playMarketplaceSound('payment_success');
            onPaymentNotification?.({
              orderId: activeOrder.orderId,
              title: `Pembayaran Berhasil & Lunas (${activeOrder.orderId})`,
              message: `Pembayaran ${activeOrder.itemTitle} terkonfirmasi LUNAS oleh ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'gateway'}.`,
              tone: 'emerald',
              soundKind: 'payment_success',
              targetTab: 'pesanan_saya',
            });
            showToast(
              `Pembayaran terkonfirmasi LUNAS oleh ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'gateway'}!`,
              'success'
            );
          } else if (nextStatus === 'kedaluwarsa' || nextStatus === 'dibatalkan') {
            if (!onPaymentNotification) playMarketplaceSound('payment_failed');
            onPaymentNotification?.({
              orderId: activeOrder.orderId,
              title: `Pembayaran Tidak Berhasil (${activeOrder.orderId})`,
              message: `Tagihan berstatus ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}.`,
              tone: 'rose',
              soundKind: 'payment_failed',
              targetTab: 'pesanan_saya',
            });
            showToast(`Status pembayaran: ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`, 'error');
          } else {
            showToast(`Status pembayaran: ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`, 'info');
          }
        } else {
          showToast(
            `Status saat ini: ${ORDER_STATUS_META[activeOrder.status]?.label || activeOrder.status}`,
            'info'
          );
        }
      }
    } catch {
      showToast('Gagal menghubungi server pembayaran.', 'error');
    } finally {
      setIsCheckingStatus(false);
    }
  };

  const handleCancelActiveOrder = async () => {
    if (!activeOrder || isCanceling) return;
    setIsCanceling(true);
    try {
      const gwRes = await authFetch(
        `/api/marketplace/payment/cancel/${encodeURIComponent(activeOrder.orderId)}`,
        { method: 'POST' }
      );
      const gwData = await gwRes.json().catch(() => ({}));
      if (gwRes.status === 409 && gwData.status === 'lunas') {
        setActiveOrder((prev) => (prev ? { ...prev, status: 'lunas', paidAt: new Date().toISOString() } : prev));
        onOrderUpdated?.(activeOrder.orderId, { status: 'lunas', paidAt: new Date().toISOString() });
        showToast('Invoice sudah dibayar LUNAS dan tidak dapat dibatalkan.', 'info');
        return;
      }
      if (!gwRes.ok && gwRes.status !== 404) {
        const msg = gwData.error || 'Pembatalan ditolak oleh server pembayaran.';
        setCheckoutError(msg);
        showToast(msg, 'error');
        return;
      }
      const orderDocId = activeOrder.id || activeOrder.orderId;
      const patch = { status: 'dibatalkan' as const, updatedAt: new Date().toISOString() };
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
      setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      setCheckoutError(null);
      onOrderUpdated?.(activeOrder.orderId, patch);
      if (!onPaymentNotification) playMarketplaceSound('payment_failed');
      onPaymentNotification?.({
        orderId: activeOrder.orderId,
        title: `Pesanan Dibatalkan (${activeOrder.orderId})`,
        message: `Tagihan ${activeOrder.itemTitle} telah dibatalkan.`,
        tone: 'rose',
        soundKind: 'payment_failed',
        targetTab: 'pesanan_saya',
      });
      showToast('Tagihan berhasil dibatalkan.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${activeOrder.id || activeOrder.orderId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal membatalkan tagihan.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Keep default fallback
        }
        setCheckoutError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setIsCanceling(false);
    }
  };

  const handleUploadProofPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;

    const fileCheck = validateProofImageFile(file);
    if ('error' in fileCheck) {
      setProofCheckState('rejected');
      setProofCheckMessage(fileCheck.error);
      showToast(fileCheck.error, 'error');
      return;
    }

    setIsUploadingProof(true);
    setProofPreviewFailed(false);
    setProofCheckState('checking');
    setProofCheckMessage('Memeriksa keaslian foto bukti pembayaran...');
    try {
      // Compress large photos (and normalize HEIC/PNG/WebP screenshots) so AI analysis
      // receives a crisp, fast JPEG well within server payload limits.
      let fileForAnalysis: File = file;
      const mimeLower = String(file.type || '').toLowerCase();
      const needsCompression =
        file.size > 1.2 * 1024 * 1024 ||
        mimeLower === 'image/heic' ||
        mimeLower === 'image/heif' ||
        !['image/jpeg', 'image/png', 'image/webp'].includes(mimeLower);
      if (needsCompression) {
        try {
          const compressed = await imageCompression(file, {
            maxSizeMB: 1.0,
            maxWidthOrHeight: 1600,
            useWebWorker: true,
            fileType: 'image/jpeg',
          });
          fileForAnalysis = new File(
            [compressed],
            file.name.replace(/\.[^.]+$/, '') + '.jpg',
            { type: 'image/jpeg' }
          );
        } catch {
          // If client compression fails, continue with the original file
          fileForAnalysis = file;
        }
      }

      // Read image as data URL for server-side AI verification
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
        reader.readAsDataURL(fileForAnalysis);
      });

      const expectedAmount = Number(activeOrder?.totalAmount || 0);
      const analyzeRes = await authFetch('/api/marketplace/payment/analyze-proof', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: fileForAnalysis.type || 'image/jpeg',
          expectedAmountRp: expectedAmount,
          orderId: activeOrder?.orderId || '',
        }),
      });
      const analyzeData = await analyzeRes.json().catch(() => ({}));

      if (analyzeRes.ok && analyzeData?.ok && analyzeData.analysis) {
        const analysis = analyzeData.analysis as ProofAnalysisResult;
        if (!analysis.isPaymentProof || analysis.detectedType === 'not_payment_proof') {
          const reason =
            analysis.reason ||
            'Gambar tidak terdeteksi sebagai bukti transfer, QRIS, atau e-wallet yang sah.';
          setProofUrl('');
          setProofCheckState('rejected');
          setProofCheckMessage(`Foto ditolak: ${reason}`);
          showToast(
            `Foto ditolak karena bukan bukti pembayaran (${reason}). Unggah tangkapan layar struk pembayaran resmi.`,
            'error'
          );
          return;
        }

        // Valid payment proof -> upload and store
        const uploaded = await uploadMedia(fileForAnalysis, 'marketplace', user.uid);
        setProofUrl(uploaded);

        if (analysis.detectedRef && !paymentRef.trim()) {
          setPaymentRef(analysis.detectedRef.slice(0, 160));
        }

        const typeLabel = getProofTypeLabel(analysis.detectedType);
        if (analysis.amountMismatch && analysis.detectedAmountRp) {
          setProofCheckState('mismatch');
          setProofCheckMessage(
            `${typeLabel} terdeteksi, tetapi nominal di foto (${formatRupiah(analysis.detectedAmountRp)}) berbeda dari tagihan (${formatRupiah(expectedAmount)}). Pastikan sudah sesuai.`
          );
          showToast(
            `Nominal pada bukti (${formatRupiah(analysis.detectedAmountRp)}) berbeda dari tagihan (${formatRupiah(expectedAmount)}).`,
            'error'
          );
        } else {
          setProofCheckState('verified');
          setProofCheckMessage(
            analysis.detectedAmountRp
              ? `${typeLabel} terverifikasi · Nominal ${formatRupiah(analysis.detectedAmountRp)}`
              : `${typeLabel} terverifikasi sebagai bukti pembayaran.`
          );
          showToast(`Bukti pembayaran (${typeLabel}) berhasil diverifikasi & diunggah.`, 'success');
        }
        return;
      }

      // Reject outright on client/validation/auth errors instead of uploading invalid files
      if (analyzeRes.status >= 400 && analyzeRes.status < 500) {
        const errMsg =
          analyzeData?.error ||
          'Foto tidak dapat diverifikasi (format, ukuran, atau sesi login tidak valid).';
        setProofUrl('');
        setProofCheckState('rejected');
        setProofCheckMessage(errMsg);
        showToast(errMsg, 'error');
        return;
      }

      // If AI verification is unavailable (e.g., missing key 503 or transient 5xx), still allow upload
      // but clearly flag it as manual check required for buyer & seller.
      const uploaded = await uploadMedia(fileForAnalysis, 'marketplace', user.uid);
      setProofUrl(uploaded);
      setProofCheckState('manual');
      setProofCheckMessage(
        analyzeData?.message ||
          'Pemeriksaan foto otomatis sedang tidak aktif. Penjual akan memverifikasi foto secara manual.'
      );
      showToast('Foto diunggah. Pemeriksaan otomatis tidak aktif, penjual akan cek manual.', 'info');
    } catch (err: any) {
      setProofCheckState('rejected');
      const msg = err?.message || 'Gagal mengunggah bukti transfer.';
      setProofCheckMessage(msg);
      showToast(msg, 'error');
    } finally {
      setIsUploadingProof(false);
    }
  };

  const handleSubmitConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !user || isConfirming) return;
    setCheckoutError(null);
    if (activeOrder.paymentProvider === 'xendit' || activeOrder.paymentProvider === 'midtrans') {
      showToast('Pembayaran gateway diverifikasi otomatis oleh sistem.', 'info');
      return;
    }
    if (isOrderExpired(activeOrder)) {
      const msg = 'Waktu pembayaran sudah kedaluwarsa. Silakan buat pesanan baru.';
      setCheckoutError(msg);
      showToast(msg, 'error');
      return;
    }

    const trimmedRef = paymentRef.trim();
    const trimmedProof = proofUrl.trim();
    const cleanProofUrl = isSafeProofUrl(trimmedProof) ? trimmedProof.slice(0, 1000) : '';
    if (trimmedProof && !cleanProofUrl) {
      const msg = 'Link bukti transfer harus diawali https:// atau hasil unggah foto yang valid.';
      setCheckoutError(msg);
      showToast(msg, 'error');
      return;
    }
    if (proofCheckState === 'rejected') {
      const msg = 'Bukti foto sebelumnya ditolak karena bukan bukti pembayaran resmi. Silakan unggah struk yang valid.';
      setCheckoutError(msg);
      showToast(msg, 'error');
      return;
    }
    if (!cleanProofUrl || cleanProofUrl.length < 8) {
      const msg =
        'Wajib mengunggah foto bukti transfer / QRIS / e-wallet terlebih dahulu sebelum mengirim konfirmasi pembayaran.';
      setCheckoutError(msg);
      showToast(msg, 'error');
      return;
    }

    setIsConfirming(true);
    try {
      const nowIso = new Date().toISOString();
      const patch = {
        status: 'menunggu_verifikasi' as const,
        paymentRef: trimmedRef.slice(0, 160),
        proofUrl: cleanProofUrl,
        proofNote: proofNote.trim().slice(0, 500),
        proofSubmittedAt: nowIso,
        updatedAt: nowIso,
      };
      const orderDocId = activeOrder.id || activeOrder.orderId;
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
      setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      setCheckoutError(null);
      onOrderUpdated?.(activeOrder.orderId, patch);
      if (!onPaymentNotification) playMarketplaceSound('proof_uploaded');
      onPaymentNotification?.({
        orderId: activeOrder.orderId,
        title: `Bukti Bayar Terkirim (${activeOrder.orderId})`,
        message: `Bukti pembayaran untuk ${activeOrder.itemTitle} telah dikirim ke penjual dan masuk ke alur transaksi.`,
        tone: 'sky',
        soundKind: 'proof_uploaded',
        targetTab: 'pesanan_saya',
      });
      void sendMarketplaceOrderNotification({
        title: `Bukti Pembayaran Diterima: ${activeOrder.orderId}`,
        message: `${activeOrder.buyerName} mengirim bukti bayar ${formatRupiah(activeOrder.totalAmount)}${trimmedRef ? ` (Ref: ${trimmedRef})` : ''}. Buka Pesanan Masuk untuk verifikasi Lunas.`,
        statusTag: 'BUKTI_BAYAR',
        targetUserId: activeOrder.sellerUid,
        targetPhone: activeOrder.sellerWhatsapp,
        senderName: activeOrder.buyerName,
        createdBy: user.uid,
        orderId: activeOrder.orderId,
        type: 'info',
      });
      showToast('Konfirmasi pembayaran dikirim ke penjual. Menunggu verifikasi.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${activeOrder.id || activeOrder.orderId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal mengirim konfirmasi pembayaran.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Keep default fallback
        }
        setCheckoutError(msg);
        showToast(msg, 'error');
      }
    } finally {
      setIsConfirming(false);
    }
  };

  const buildSellerConfirmationWa = (order: MarketplaceOrder) => {
    const wa = normalizeWhatsApp(order.sellerWhatsapp);
    const scheduleStr = order.deliveryScheduleType === 'po_schedule'
      ? `Jadwal PO${order.deliveryDate ? ` (${order.deliveryDate})` : ''}${order.deliveryTimeSlot ? ` · ${order.deliveryTimeSlot}` : ''}`
      : order.deliveryScheduleType === 'now'
        ? 'Kirim Sekarang / Sesuai Jam Buka'
        : order.poBatchSlot || '';
    const lines = [
      `Assalamu'alaikum, ringkasan pesanan saya di Marketplace Pimpinan Caruban Core:`,
      `• Order ID: *${order.orderId}*`,
      `• Toko: ${normalizeStoreNameSpelling(order.storeName || order.sellerPimpinan)}`,
      `• Produk: ${order.itemTitle}${order.variantName ? ` (${order.variantName})` : ''} (x${order.quantity})`,
      ...(order.promoCode ? [`• Promo: ${order.promoCode}`] : []),
      `• Total Akhir: *${formatRupiah(order.totalAmount)}*`,
      `• Metode Bayar: *${PAYMENT_METHOD_LABELS[order.paymentMethod]}*`,
      `• Pengiriman: ${order.shippingMethod}${scheduleStr ? ` (${scheduleStr})` : ''}`,
      order.shippingAddress ? `• Alamat: ${order.shippingAddress}` : '',
      order.locationLandmark ? `• Patokan / Maps: ${order.locationLandmark}` : '',
      order.courierNote ? `• Catatan Kurir: ${order.courierNote}` : '',
      order.paymentRef ? `• Ref Pembayaran: ${order.paymentRef}` : '',
      order.notes ? `• Catatan / Rincian: ${order.notes}` : '',
      order.proofNote ? `• Catatan Bukti: ${order.proofNote}` : '',
    ].filter(Boolean);
    return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  const resolvedStoreAddress = (storeAddress || leadItem?.storeAddress || '').trim();

  const activeOrderExpired = isOrderExpired(activeOrder);
  const displayOrderStatus = activeOrder
    ? activeOrderExpired && activeOrder.status === 'menunggu_pembayaran'
      ? 'kedaluwarsa'
      : activeOrder.status
    : 'menunggu_pembayaran';
  const isAutomatedGatewayOrder = Boolean(
    activeOrder && (activeOrder.paymentProvider === 'xendit' || activeOrder.paymentProvider === 'midtrans')
  );
  const isPayableInvoice = Boolean(
    activeOrder && activeOrder.status === 'menunggu_pembayaran' && !activeOrderExpired
  );
  const statusMeta = ORDER_STATUS_META[displayOrderStatus];

  const isBusyAction = isCreating || isCanceling || isConfirming;

  return (
    <div
      className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={() => {
        if (!isBusyAction) onClose();
      }}
    >
      <div
        className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden text-[var(--text-main)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between bg-[var(--bg-app)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black truncate">
                {step === 'checkout' ? 'Checkout & Gateway Pembayaran' : 'Invoice Pembayaran'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                {step === 'checkout'
                  ? 'Pilih pengiriman dan metode pembayaran resmi pimpinan'
                  : activeOrder?.orderId}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusyAction}
            onClick={() => {
              if (!isBusyAction) onClose();
            }}
            aria-label="Tutup"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {step === 'checkout' && cart.length > 0 && leadItem ? (
          <form onSubmit={handleCreateOrder} className="p-5 overflow-y-auto space-y-5 text-xs">
            {/* Compact Checkout Progress Indicator */}
            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-bold">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[9px] flex items-center justify-center shrink-0">1</span>
                <span className="truncate">Data &amp; Kirim</span>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[9px] flex items-center justify-center shrink-0">2</span>
                <span className="truncate">Pembayaran</span>
              </div>
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)]">
                <span className="w-4 h-4 rounded-full bg-[var(--border-main)] text-[var(--text-muted)] text-[9px] flex items-center justify-center shrink-0">3</span>
                <span className="truncate">Tagihan</span>
              </div>
            </div>

            {/* Store Identity Strip (1 order per store) + Two-Way Action (Arah 1) */}
            <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 pb-2.5 border-b border-[var(--border-main)]">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <StoreLogoAvatar
                    logoUrl={resolvedStoreLogoUrl}
                    storeName={resolvedStoreName}
                    size="md"
                    rounded="squircle"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-black text-[var(--text-main)] leading-snug break-words">
                        {resolvedStoreName}
                      </p>
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded-md text-[9px] font-bold border shrink-0',
                          resolvedOrderSystem === 'PO'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                        )}
                      >
                        {resolvedOrderSystem === 'PO' ? 'Sistem PO' : 'Ready Stock'}
                      </span>
                    </div>
                    {resolvedCommissionOrigin && (
                      <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug break-words">
                        {resolvedCommissionOrigin}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--text-muted)]">
                      {leadItem.storeAddress && (
                        <span className="inline-flex items-start gap-1">
                          <MapPin size={10} className="text-emerald-500 shrink-0 mt-0.5" />
                          <span className="leading-snug break-words">{leadItem.storeAddress}</span>
                        </span>
                      )}
                      {resolvedOpenHours && (
                        <span className="inline-flex items-center gap-1">
                          <Clock size={10} className="text-emerald-500 shrink-0" />
                          {resolvedOpenHours}
                        </span>
                      )}
                      {resolvedSellerWa && (
                        <span>WA: {formatIndonesianPhoneDisplay(resolvedSellerWa)}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {isSafeHttpUrl(resolvedStoreUrl) && (
                    <a
                      href={resolvedStoreUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-teal-500/40 text-teal-600 dark:text-teal-400 text-[10px] font-bold inline-flex items-center gap-1"
                    >
                      <ExternalLink size={11} />
                      <span>Buka Web Toko</span>
                    </a>
                  )}
                  {resolvedSellerWa && (
                    <a
                      href={buildDirectCheckoutWaUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-7 px-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold inline-flex items-center gap-1"
                    >
                      <MessageCircle size={11} />
                      <span>Pesan Langsung WA</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Multi-item Cart List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[var(--text-muted)] inline-flex items-center gap-1.5">
                    <ShoppingBag size={12} className="text-emerald-500" />
                    <span>Keranjang ({totalItemQty} porsi / {cart.length} menu)</span>
                  </span>
                  {purchasableCatalog.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAddMenuDrawer((v) => !v)}
                      className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 cursor-pointer hover:underline"
                    >
                      <Plus size={12} />
                      <span>Tambah Menu Lain</span>
                      {showAddMenuDrawer ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  )}
                </div>

                {cart.map((entry) => {
                  const key = getCartEntryKey(entry);
                  const up = getCartEntryUnitPrice(entry);
                  const minQ = Math.max(1, entry.item.minOrder || 1);
                  const menuCat = inferMenuCategory(entry.item);
                  return (
                    <div
                      key={key}
                      className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-11 h-11 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] overflow-hidden shrink-0 flex items-center justify-center">
                          {entry.item.imageUrl &&
                          (isSafeHttpUrl(entry.item.imageUrl) ||
                            entry.item.imageUrl.startsWith('/uploads/') ||
                            entry.item.imageUrl.startsWith('/api/media/')) ? (
                            <img
                              src={entry.item.imageUrl}
                              alt={entry.item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ShoppingBag size={16} className="text-emerald-500/70" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <p className="font-bold text-xs text-[var(--text-main)] truncate">
                              {entry.item.title}
                            </p>
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[9px] font-bold',
                                menuCat === 'Paket'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                              )}
                            >
                              {menuCat}
                            </span>
                          </div>
                          {entry.item.itemsText && (
                            <p className="text-[10px] text-[var(--text-muted)] line-clamp-1">
                              {entry.item.itemsText}
                            </p>
                          )}
                          <p className="text-[11px] font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatRupiah(up)}
                            {entry.item.unit && (
                              <span className="text-[10px] font-medium text-[var(--text-muted)]">
                                {' '}
                                / {entry.item.unit}
                              </span>
                            )}
                            <span className="text-[10px] font-medium text-[var(--text-muted)] ml-1.5">
                              (= {formatRupiah(up * entry.quantity)})
                            </span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStepCartQty(key, -1)}
                            disabled={entry.quantity <= minQ}
                            className="w-7 h-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-center cursor-pointer disabled:opacity-40"
                            aria-label={`Kurangi ${entry.item.title}`}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="w-6 text-center font-black tabular-nums">
                            {entry.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStepCartQty(key, 1)}
                            className="w-7 h-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] flex items-center justify-center cursor-pointer"
                            aria-label={`Tambah ${entry.item.title}`}
                          >
                            <Plus size={12} />
                          </button>
                          {cart.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCartEntry(key)}
                              title="Hapus dari keranjang"
                              className="w-7 h-7 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500 flex items-center justify-center cursor-pointer ml-0.5"
                              aria-label={`Hapus ${entry.item.title}`}
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>

                      {Array.isArray(entry.item.variants) && entry.item.variants.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1 border-t border-[var(--border-main)]">
                          {entry.item.variants.map((v) => {
                            const active = entry.variant?.name === v.name;
                            return (
                              <button
                                key={v.name}
                                type="button"
                                onClick={() => handleSelectCartVariant(key, v)}
                                className={cn(
                                  'h-6 px-2 rounded-md border text-[10px] font-semibold cursor-pointer',
                                  active
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-main)]'
                                )}
                              >
                                {v.name}
                                {v.priceDelta !== 0 &&
                                  ` (${v.priceDelta > 0 ? '+' : ''}${formatRupiah(v.priceDelta)})`}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Quick Add Menu Drawer */}
                {showAddMenuDrawer && purchasableCatalog.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--bg-card)] border border-emerald-500/30 space-y-2 max-h-52 overflow-y-auto">
                    <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      Tambah menu lain dari {resolvedStoreName}:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {purchasableCatalog.map((catItem) => {
                        const catType = inferMenuCategory(catItem);
                        return (
                          <button
                            key={catItem.id}
                            type="button"
                            onClick={() => handleAddCatalogItem(catItem)}
                            className="p-2 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="text-[11px] font-bold text-[var(--text-main)] truncate">
                                {catItem.title}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)]">
                                {catType} · {formatRupiah(catItem.price)}
                              </p>
                            </div>
                            <span className="w-6 h-6 rounded-md bg-emerald-600 text-white flex items-center justify-center shrink-0">
                              <Plus size={12} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Order Notes right in the cart */}
                <div className="pt-2 border-t border-[var(--border-main)] space-y-1">
                  <label className="text-[10px] font-bold text-[var(--text-muted)] block">
                    Catatan Pesanan (mis. level pedas, tanpa bawang, request khusus)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Tulis catatan pesanan untuk penjual (opsional)..."
                    className="w-full h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)]"
                  />
                </div>
              </div>
            </div>

            {/* Promo Picker & Input */}
            <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2">
              <label className="font-bold text-[var(--text-muted)] flex items-center gap-1.5">
                <Tag size={12} className="text-emerald-500" />
                <span>Promo &amp; Kode Diskon</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Masukkan kode promo (mis. POHEMAT)"
                  className="flex-1 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={() => handleApplyPromoCode()}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer shrink-0"
                >
                  Terapkan
                </button>
              </div>
              {activePromos.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activePromos.map((p) => {
                    const isActive = appliedPromo?.code === p.code;
                    const pEval = calculatePromoDiscount(rawSubtotalPreview, estimatedShippingRp, p);
                    return (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => handleApplyPromoCode(isActive ? '' : p.code)}
                        className={cn(
                          'px-2.5 py-1 rounded-lg border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors',
                          isActive
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : pEval.eligible
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                              : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                        )}
                      >
                        <Tag size={10} />
                        <span>{p.code}</span>
                        <span className="opacity-80">
                          · {p.badge || (p.type === 'percent' ? `-${p.value}%` : `-${formatRupiah(p.value)}`)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {promoMessage && (
                <p
                  className={cn(
                    'text-[10px] font-semibold',
                    promoMessage.tone === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  )}
                >
                  {promoMessage.text}
                </p>
              )}
              {!promoMessage && appliedPromo && !promoEval.eligible && (
                <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                  Kode {appliedPromo.code}: {promoEval.reason}
                </p>
              )}
            </div>

            {/* Buyer Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Nama Pembeli *</label>
                <input
                  required
                  type="text"
                  value={buyerName}
                  onChange={(e) => setBuyerName(e.target.value)}
                  placeholder="Nama lengkap penerima"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">No. WhatsApp Pembeli *</label>
                <input
                  required
                  type="tel"
                  value={buyerPhone}
                  onChange={(e) => setBuyerPhone(e.target.value)}
                  placeholder="081234567890"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>
            </div>

            {/* Shipping Method */}
            <div className="space-y-2">
              <label className="font-bold text-[var(--text-muted)] block">Pengiriman / Serah Terima</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {visibleShippingOptions.map((opt) => {
                  const active = shippingMethod === opt.id;
                  const showLocalFee =
                    opt.id === 'Kurir Lokal (Pesan-Antar)' && Number(storeLocalDeliveryFee || 0) > 0;
                  return (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => {
                        setShippingMethod(opt.id);
                        setCheckoutError(null);
                        if (selectedMethod === 'cash_on_pickup' && !isPickupShippingMethod(opt.id)) {
                          setSelectedMethod('qris');
                        }
                      }}
                      className={cn(
                        'p-2.5 rounded-xl border text-left transition-all cursor-pointer',
                        active
                          ? 'bg-emerald-500/10 border-emerald-500 text-[var(--text-main)]'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:border-emerald-500/50'
                      )}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <p className="font-bold text-xs text-[var(--text-main)]">{opt.id}</p>
                        {opt.isFree && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[9px] font-bold">
                            Gratis
                          </span>
                        )}
                        {showLocalFee && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[9px] font-bold">
                            Est. {formatRupiah(Number(storeLocalDeliveryFee))}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] leading-snug mt-0.5">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              {shippingMethod === 'Ambil di Sekretariat' && (
                <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-1.5">
                  <label className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <Clock size={12} />
                    <span>Pilih Jadwal / Slot Pengambilan (Gratis)</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {PO_BATCH_SLOTS.map((slot) => {
                      const active = poBatchSlot === slot;
                      return (
                        <button
                          key={slot}
                          type="button"
                          onClick={() => setPoBatchSlot(slot)}
                          className={cn(
                            'px-2.5 py-2 rounded-lg border text-left text-[11px] font-semibold transition-colors cursor-pointer',
                            active
                              ? 'bg-amber-500/20 border-amber-500 text-amber-800 dark:text-amber-200'
                              : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)] hover:border-amber-500/40'
                          )}
                        >
                          {slot}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {shippingMethod === 'Ambil di Toko / Rumah Penjual' && (
                <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/25 space-y-1 text-[11px]">
                  <p className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                    <MapPin size={12} />
                    <span>Gratis — Ambil Langsung di Alamat Toko</span>
                  </p>
                  {resolvedStoreAddress && (
                    <p className="text-[var(--text-main)]">{resolvedStoreAddress}</p>
                  )}
                  {resolvedOpenHours && (
                    <p className="text-[var(--text-muted)] flex items-center gap-1">
                      <Clock size={11} className="text-emerald-500" />
                      <span>Jam Buka: {resolvedOpenHours}</span>
                    </p>
                  )}
                </div>
              )}

              {/* Mandatory Location / Pickup Address for ALL shipping methods */}
              {(() => {
                const locMeta = getShippingLocationMeta(shippingMethod);
                return (
                  <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                        <label className="text-[10px] font-bold text-[var(--text-muted)]">
                          {locMeta.label} <span className="text-rose-500">*</span>
                        </label>
                        {!isDeliveryShippingMethod(shippingMethod) &&
                          shippingMethod !== 'Layanan Digital' &&
                          resolvedStoreAddress && (
                            <button
                              type="button"
                              onClick={() =>
                                setShippingAddress(
                                  shippingMethod === 'Ambil di Sekretariat'
                                    ? `Sekretariat ${resolvedStoreName} — ${resolvedStoreAddress}`
                                    : `${resolvedStoreName} — ${resolvedStoreAddress}`
                                )
                              }
                              className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                            >
                              Isi otomatis alamat toko/sekretariat
                            </button>
                          )}
                      </div>
                      <textarea
                        rows={2}
                        required
                        minLength={5}
                        maxLength={500}
                        value={shippingAddress}
                        onChange={(e) => setShippingAddress(e.target.value)}
                        placeholder={locMeta.placeholder}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                      />
                      <p className="text-[10px] text-[var(--text-muted)] mt-1">
                        Wajib diisi (min. 5 karakter) sebagai bukti detail tujuan / tempat pengambilan pada invoice &amp; nota.
                      </p>
                    </div>

                    {isDeliveryShippingMethod(shippingMethod) && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-[var(--text-muted)] mb-1">
                              Patokan Lokasi / Link Google Maps (opsional)
                            </label>
                            <input
                              type="text"
                              maxLength={400}
                              value={locationLandmark}
                              onChange={(e) => setLocationLandmark(e.target.value)}
                              placeholder="Dekat masjid / link maps.google..."
                              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-[var(--text-muted)] mb-1">
                              Catatan untuk Kurir (opsional)
                            </label>
                            <input
                              type="text"
                              maxLength={400}
                              value={courierNote}
                              onChange={(e) => setCourierNote(e.target.value)}
                              placeholder="Mis. pagar hijau, hubungi saat sampai"
                              className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                            />
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <label className="block text-[10px] font-bold text-[var(--text-muted)]">
                            Waktu Pengantaran
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDeliveryScheduleType('now')}
                              className={cn(
                                'px-2.5 py-2 rounded-lg border text-left text-[11px] font-semibold cursor-pointer',
                                deliveryScheduleType === 'now'
                                  ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                              )}
                            >
                              Kirim Sekarang / Sesuai Jam Buka
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeliveryScheduleType('po_schedule')}
                              className={cn(
                                'px-2.5 py-2 rounded-lg border text-left text-[11px] font-semibold cursor-pointer',
                                deliveryScheduleType === 'po_schedule'
                                  ? 'bg-amber-500/15 border-amber-500 text-amber-700 dark:text-amber-300'
                                  : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)]'
                              )}
                            >
                              Jadwal PO (Pilih Tanggal &amp; Slot)
                            </button>
                          </div>
                          {deliveryScheduleType === 'po_schedule' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              <input
                                type="date"
                                value={deliveryDate}
                                onChange={(e) => setDeliveryDate(e.target.value)}
                                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                              />
                              <select
                                value={deliveryTimeSlot}
                                onChange={(e) => setDeliveryTimeSlot(e.target.value)}
                                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                              >
                                {DELIVERY_TIME_SLOTS.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Payment Method Picker */}
            {(() => {
              const gwReadiness = summarizeGatewayReadiness(gatewayStatus);
              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="font-bold text-[var(--text-muted)]">Metode Pembayaran</label>
                    <span
                      className={cn(
                        'text-[10px] font-bold',
                        gwReadiness.tone === 'live'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      )}
                    >
                      {gwReadiness.tone === 'live'
                        ? gwReadiness.activeAutoProviderLabel
                        : gwReadiness.tone === 'sandbox'
                          ? `${gwReadiness.activeAutoProviderLabel}`
                          : 'Mode manual & bayar di tempat'}
                    </span>
                  </div>
                  {gwReadiness.tone !== 'live' && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-2.5 py-1.5 leading-relaxed">
                      {gwReadiness.noticeText}
                    </p>
                  )}
                </div>
              );
            })()}
            <div className="space-y-2">
              {isPreOrderCheckout && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-bold">Pesanan Pre-Order (PO) · Wajib Bayar di Muka</p>
                    <p className="leading-relaxed opacity-90">{resolvedPoTerms}</p>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableMethods.map((m) => {
                  const Icon = m.icon;
                  const active = selectedMethod === m.id && !m.disabled;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      disabled={m.disabled}
                      onClick={() => {
                        if (!m.disabled) {
                          setSelectedMethod(m.id);
                          setCheckoutError(null);
                        }
                      }}
                      className={cn(
                        'p-3 rounded-xl border text-left transition-all flex items-start gap-2.5',
                        m.disabled
                          ? 'bg-[var(--bg-app)] border-[var(--border-main)] opacity-55 cursor-not-allowed'
                          : active
                            ? 'bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/30 cursor-pointer'
                            : 'bg-[var(--bg-app)] border-[var(--border-main)] hover:border-emerald-500/40 cursor-pointer'
                      )}
                    >
                      <div
                        className={cn(
                          'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                          active ? 'bg-emerald-600 text-white' : 'bg-[var(--bg-card)] text-[var(--text-muted)]'
                        )}
                      >
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-xs text-[var(--text-main)]">{m.title}</span>
                          {m.badge && (
                            <span
                              className={cn(
                                'px-1.5 py-0.5 rounded text-[9px] font-bold',
                                m.disabled
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              )}
                            >
                              {m.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-[var(--text-muted)] mt-0.5 leading-snug">{m.desc}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
              {selectedMethod === 'cod' && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-[11px] flex items-start gap-2">
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>
                    <strong>Pengingat COD:</strong> Pastikan penerima siap di lokasi &amp; siapkan uang pas. Status Lunas dicatat otomatis saat barang diterima &amp; pesanan diselesaikan penjual.
                  </span>
                </div>
              )}
              {selectedMethod === 'cash_on_pickup' && (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-200 text-[11px] flex items-start gap-2">
                  <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                  <span>
                    <strong>Bayar Tunai saat Ambil:</strong> Pesanan langsung diteruskan ke penjual. Siapkan uang pas saat mengambil pesanan dan penjual akan menyelesaikan pesanan bersamaan saat pelunasan tunai.
                  </span>
                </div>
              )}
            </div>

            {/* Summary */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Subtotal ({totalItemQty} item · {cart.length} menu)</span>
                <span className="tabular-nums font-semibold text-[var(--text-main)]">
                  {formatRupiah(rawSubtotalPreview)}
                </span>
              </div>
              {appliedPromo && promoEval.eligible && discountRp > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Diskon Promo ({appliedPromo.code})</span>
                  <span className="tabular-nums">-{formatRupiah(discountRp)}</span>
                </div>
              )}
              {appliedPromo && promoEval.eligible && appliedPromo.type === 'shipping' && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>Promo Ongkir ({appliedPromo.code})</span>
                  <span className="tabular-nums">
                    {promoEval.shippingDiscountRp > 0
                      ? `-${formatRupiah(promoEval.shippingDiscountRp)}`
                      : `Subsidi s.d. ${formatRupiah(appliedPromo.value)}`}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Pengiriman ({shippingMethod})</span>
                <span className="tabular-nums">
                  {isPickupShippingMethod(shippingMethod) || shippingMethod === 'Layanan Digital'
                    ? 'Gratis (Rp 0)'
                    : grossShippingPreview > 0
                      ? formatRupiah(estimatedShippingRp)
                      : 'Koordinasi penjual'}
                </span>
              </div>
              {serviceFeePreview > 0 && (
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Biaya Layanan (Gateway Otomatis)</span>
                  <span className="tabular-nums font-semibold text-[var(--text-main)]">
                    {formatRupiah(serviceFeePreview)}
                  </span>
                </div>
              )}
              {(selectedMethod === 'bank_transfer' || selectedMethod === 'ewallet') &&
                netSubtotalPreview > 0 && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Kode Unik Verifikasi</span>
                    <span className="tabular-nums">Otomatis saat invoice dibuat</span>
                  </div>
                )}
              <div className="pt-2 border-t border-[var(--border-main)] flex justify-between items-center">
                <span className="font-bold">Total Bayar</span>
                <span className="text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatRupiah(totalPreview)}
                </span>
              </div>
            </div>

            {checkoutError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-start gap-2 text-xs font-medium"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            <div className="flex flex-wrap justify-between items-center gap-2">
              {resolvedSellerWa ? (
                <a
                  href={buildDirectCheckoutWaUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5"
                >
                  <MessageCircle size={15} />
                  <span>Pesan Langsung WA Penjual</span>
                </a>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isCreating}
                  onClick={() => {
                    if (!isCreating) onClose();
                  }}
                  className="h-10 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isCreating ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <ShieldCheck size={15} />
                  )}
                  <span>{isCreating ? 'Membuat Tagihan...' : 'Buat Tagihan & Bayar'}</span>
                </button>
              </div>
            </div>
          </form>
        ) : activeOrder ? (
          <div className="p-5 overflow-y-auto space-y-4 text-xs">
            {/* Store Identity Strip inside Invoice */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <div className="flex items-center gap-2.5 min-w-0">
                <StoreLogoAvatar
                  logoUrl={activeOrder.storeLogoUrl || resolvedStoreLogoUrl}
                  storeName={activeOrder.storeName || activeOrder.sellerPimpinan || resolvedStoreName}
                  size="md"
                  rounded="squircle"
                />
                <div className="min-w-0">
                  <p className="font-black text-sm text-[var(--text-main)] truncate">
                    {normalizeStoreNameSpelling(
                      activeOrder.storeName || activeOrder.sellerPimpinan || resolvedStoreName
                    )}
                  </p>
                  {(activeOrder.commissionOrigin || resolvedCommissionOrigin) && (
                    <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 truncate">
                      {activeOrder.commissionOrigin || resolvedCommissionOrigin}
                    </p>
                  )}
                  <p className="text-[10px] text-[var(--text-muted)] truncate">
                    {activeOrder.shippingMethod}
                    {activeOrder.poBatchSlot ? ` · ${activeOrder.poBatchSlot}` : ''}
                  </p>
                  {activeOrder.shippingAddress && (
                    <p className="text-[10px] font-semibold text-[var(--text-main)] truncate">
                      {getShippingLocationMeta(activeOrder.shippingMethod).shortTag}:{' '}
                      {activeOrder.shippingAddress}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLpjReceiptOpen(true)}
                className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Printer size={13} />
                <span>Nota Digital Siap LPJ</span>
              </button>
            </div>

            {/* Live Payment Outcome Banner */}
            {(() => {
              const isPaidSuccess =
                displayOrderStatus === 'lunas' ||
                displayOrderStatus === 'diproses' ||
                displayOrderStatus === 'siap_diambil' ||
                displayOrderStatus === 'selesai';
              const isWaitingVerify = displayOrderStatus === 'menunggu_verifikasi';
              const isFailedOrCancelled =
                displayOrderStatus === 'kedaluwarsa' || displayOrderStatus === 'dibatalkan';
              const isProofRejected =
                displayOrderStatus === 'menunggu_pembayaran' &&
                Boolean(activeOrder.proofRejectedAt) &&
                (!activeOrder.proofSubmittedAt ||
                  activeOrder.proofRejectedAt! >= activeOrder.proofSubmittedAt);

              if (isPaidSuccess) {
                return (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 flex items-start gap-2.5">
                    <CheckCircle2 size={18} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-black">
                        {displayOrderStatus === 'selesai'
                          ? 'Pembayaran Berhasil & Pesanan Selesai'
                          : 'Pembayaran Berhasil / Terverifikasi Lunas'}
                      </p>
                      <p className="text-[11px] opacity-90">
                        {activeOrder.paidAt
                          ? `Dikonfirmasi pada ${formatOrderDate(activeOrder.paidAt)}. `
                          : ''}
                        Status pesanan saat ini: {statusMeta.label}.
                      </p>
                    </div>
                  </div>
                );
              }
              if (isWaitingVerify) {
                return (
                  <div className="p-3.5 rounded-2xl bg-sky-500/12 border border-sky-500/35 text-sky-700 dark:text-sky-300 flex items-start gap-2.5">
                    <FileCheck2 size={18} className="shrink-0 mt-0.5 text-sky-600 dark:text-sky-400" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-black">
                        Bukti Pembayaran Terkirim — Menunggu Verifikasi Penjual
                      </p>
                      <p className="text-[11px] opacity-90">
                        {activeOrder.proofSubmittedAt
                          ? `Dikirim ${formatOrderDate(activeOrder.proofSubmittedAt)}. `
                          : ''}
                        Notifikasi sudah diteruskan ke riwayat dan pesanan masuk penjual.
                      </p>
                    </div>
                  </div>
                );
              }
              if (isFailedOrCancelled || isProofRejected) {
                return (
                  <div className="p-3.5 rounded-2xl bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
                    <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-black">
                        {isProofRejected
                          ? 'Pembayaran Belum Berhasil — Bukti Ditolak Penjual'
                          : displayOrderStatus === 'kedaluwarsa'
                            ? 'Pembayaran Gagal — Batas Waktu Kedaluwarsa'
                            : 'Pesanan / Pembayaran Dibatalkan'}
                      </p>
                      <p className="text-[11px] opacity-90">
                        {isProofRejected
                          ? activeOrder.proofRejectedReason ||
                            'Silakan periksa kembali nominal dan unggah ulang bukti pembayaran yang valid.'
                          : displayOrderStatus === 'kedaluwarsa'
                            ? 'Waktu pembayaran telah habis. Buat pesanan baru jika masih ingin membeli.'
                            : 'Pesanan ini telah dibatalkan dan tidak perlu dibayar.'}
                      </p>
                    </div>
                  </div>
                );
              }
              return null;
            })()}

            {/* Status & Countdown */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={cn('px-2.5 py-0.5 rounded-md border text-[10px] font-bold', statusMeta.className)}>
                      {statusMeta.label}
                    </span>
                    {activeOrder.isPreOrder && (
                      <span className="px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                        Pre-Order (Bayar di Muka)
                      </span>
                    )}
                    <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                      {PAYMENT_METHOD_LABELS[activeOrder.paymentMethod]}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Dibuat: {formatOrderDate(activeOrder.createdAt)}
                  </p>
                </div>
                {remainingText && (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-600 dark:text-amber-400 font-mono font-bold text-xs">
                    <Clock size={13} />
                    <span>{remainingText}</span>
                  </div>
                )}
              </div>
              <MarketplaceOrderFlowTimeline
                order={activeOrder}
                displayStatus={displayOrderStatus}
                compact
              />
            </div>

            {warningMsg && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{warningMsg}</span>
              </div>
            )}

            {checkoutError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-start gap-2 text-xs font-medium"
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Total Box */}
            <div className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/25 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-muted)] font-semibold">Total Pembayaran</span>
                <button
                  type="button"
                  onClick={() => handleCopy('orderId', activeOrder.orderId, 'Order ID')}
                  className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                >
                  {copiedKey === 'orderId' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  <span>{activeOrder.orderId}</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatRupiah(activeOrder.totalAmount)}
                </p>
                <button
                  type="button"
                  onClick={() => handleCopy('amount', String(activeOrder.totalAmount), 'Nominal total')}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === 'amount' ? <Check size={13} /> : <Copy size={13} />}
                  <span>Salin Nominal</span>
                </button>
              </div>
              <div className="pt-2 border-t border-emerald-500/15 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-[var(--text-muted)]">
                <span>Subtotal: <strong className="text-[var(--text-main)] tabular-nums">{formatRupiah(activeOrder.subtotal)}</strong></span>
                {Number(activeOrder.gateway_fee_rp || 0) > 0 && (
                  <span>Biaya Layanan: <strong className="text-[var(--text-main)] tabular-nums">{formatRupiah(Number(activeOrder.gateway_fee_rp || 0))}</strong></span>
                )}
                {activeOrder.uniqueCode > 0 && (
                  <span>Kode Unik: <strong className="text-[var(--text-main)] tabular-nums">+{activeOrder.uniqueCode}</strong></span>
                )}
                <span>Qty: <strong className="text-[var(--text-main)]">{activeOrder.quantity}x</strong></span>
              </div>
            </div>

            {/* Automated Gateway Link (Xendit primary / Midtrans secondary) */}
            {isAutomatedGatewayOrder && (
              <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-3 text-center">
                <p className="font-bold text-sm flex items-center justify-center gap-1.5">
                  <ShieldCheck size={16} className="text-emerald-500" />
                  <span>
                    {displayOrderStatus === 'lunas' || displayOrderStatus === 'diproses' || displayOrderStatus === 'selesai'
                      ? 'Pembayaran Terverifikasi Otomatis'
                      : isPayableInvoice
                        ? `Halaman Pembayaran Resmi ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'Midtrans'}`
                        : `Invoice ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'Midtrans'} ${statusMeta.label}`}
                  </span>
                </p>
                <p className="text-[var(--text-muted)]">
                  {isPayableInvoice
                    ? `Selesaikan pembayaran langsung melalui ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'Midtrans'}. Status LUNAS hanya diperbarui otomatis oleh server setelah pembayaran tervalidasi.`
                    : displayOrderStatus === 'kedaluwarsa'
                      ? 'Batas waktu pembayaran invoice ini sudah berakhir. Silakan buat pesanan baru untuk membayar.'
                      : displayOrderStatus === 'dibatalkan'
                        ? 'Tagihan ini sudah dibatalkan dan tidak dapat dibayar lagi.'
                        : 'Terima kasih, pembayaran Anda sudah tercatat terverifikasi di server.'}
                </p>
                {(activeOrder.paidAt || activeOrder.paymentChannel) && (
                  <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {activeOrder.paymentChannel ? `Kanal: ${activeOrder.paymentChannel}` : ''}
                    {activeOrder.paymentChannel && activeOrder.paidAt ? ' · ' : ''}
                    {activeOrder.paidAt ? `Dibayar: ${formatOrderDate(activeOrder.paidAt)}` : ''}
                  </p>
                )}
                <div className="flex flex-wrap justify-center gap-2">
                  {isPayableInvoice && isStrictHttpsUrl(activeOrder.paymentUrl) && (
                    <a
                      href={activeOrder.paymentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-2"
                    >
                      <ExternalLink size={15} />
                      <span>Bayar via {activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'Midtrans'}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleCheckGatewayStatus}
                    disabled={isCheckingStatus}
                    className="h-10 px-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw size={14} className={cn(isCheckingStatus && 'animate-spin')} />
                    <span>Cek Status Otomatis</span>
                  </button>
                  {user && activeOrder.buyerUid === user.uid && isPayableInvoice && (
                    <button
                      type="button"
                      onClick={handleCancelActiveOrder}
                      disabled={isCanceling}
                      className="h-10 px-4 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle size={14} />
                      <span>{isCanceling ? 'Membatalkan...' : 'Batalkan'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Payment source badge for manual transfer / QRIS / e-wallet */}
            {!activeOrder.paymentUrl &&
              (activeOrder.paymentMethod === 'qris' ||
                activeOrder.paymentMethod === 'bank_transfer' ||
                activeOrder.paymentMethod === 'ewallet') && (
                <div
                  className={cn(
                    'px-3 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5',
                    effectivePayment.source === 'store'
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
                      : 'bg-sky-500/10 border-sky-500/25 text-sky-700 dark:text-sky-300'
                  )}
                >
                  <ShieldCheck size={13} className="shrink-0" />
                  <span className="truncate">{effectivePayment.label}</span>
                </div>
              )}

            {/* QRIS View */}
            {activeOrder.paymentMethod === 'qris' && !activeOrder.paymentUrl && (
              <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-center space-y-3">
                {effectivePayment.hasQris ? (
                  <>
                    {effectivePayment.qrisImageUrl ? (
                      <button
                        type="button"
                        onClick={() => setProofLightboxUrl(effectivePayment.qrisImageUrl)}
                        className="bg-white p-2 rounded-2xl inline-block mx-auto border border-zinc-200 shadow-sm cursor-pointer hover:opacity-95"
                        title="Klik untuk memperbesar QRIS"
                      >
                        <img
                          src={effectivePayment.qrisImageUrl}
                          alt={`QRIS ${effectivePayment.qrisMerchantName}`}
                          className="w-48 h-48 object-contain rounded-xl"
                        />
                      </button>
                    ) : effectivePayment.qrisPayload ? (
                      <div className="bg-white p-3.5 rounded-2xl inline-block mx-auto border border-zinc-200 shadow-sm">
                        <QRCode value={effectivePayment.qrisPayload} size={168} level="M" />
                      </div>
                    ) : null}
                    <div>
                      <p className="font-black text-sm">{effectivePayment.qrisMerchantName}</p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Scan menggunakan DANA, GoPay, OVO, ShopeePay, atau Mobile Banking
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsQrisScannerOpen(true)}
                        className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                      >
                        <ScanLine size={13} /> Scan QRIS (Kamera / Upload)
                      </button>
                      {effectivePayment.qrisImageUrl && (
                        <button
                          type="button"
                          onClick={() => setProofLightboxUrl(effectivePayment.qrisImageUrl)}
                          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 font-bold cursor-pointer"
                        >
                          <ExternalLink size={13} /> Perbesar QRIS
                        </button>
                      )}
                      {isSafeHttpUrl(effectivePayment.qrisPayload) && (
                        <a
                          href={effectivePayment.qrisPayload}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold"
                        >
                          <ExternalLink size={13} /> Buka Tautan QRIS
                        </a>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-2.5 py-2">
                    <p className="text-[var(--text-muted)]">
                      {effectivePayment.source === 'store'
                        ? 'Toko ini belum menambahkan QRIS sendiri. Anda tetap dapat memindai QRIS yang dikirim penjual lewat WhatsApp.'
                        : 'QRIS resmi pimpinan belum diatur Admin. Hubungi penjual lewat WhatsApp atau pindai kode QRIS dari penjual.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setIsQrisScannerOpen(true)}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold cursor-pointer"
                    >
                      <ScanLine size={13} /> Scan QRIS dari Penjual
                    </button>
                  </div>
                )}
                {lastQrisScanInfo && (
                  <div
                    className={cn(
                      'p-2.5 rounded-xl border text-left text-[11px]',
                      lastQrisScanInfo.isValid
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                    )}
                  >
                    <p className="font-bold">Hasil Scan QRIS: {lastQrisScanInfo.title}</p>
                    <p className="opacity-90">{lastQrisScanInfo.summary}</p>
                  </div>
                )}
              </div>
            )}

            {/* Bank Accounts */}
            {activeOrder.paymentMethod === 'bank_transfer' && !activeOrder.paymentUrl && (
              <div className="space-y-2">
                <p className="font-bold text-[var(--text-muted)]">
                  {effectivePayment.source === 'store'
                    ? 'Rekening Bank Tujuan Toko'
                    : 'Rekening Tujuan Transfer'}
                </p>
                {effectivePayment.hasBank ? (
                  effectivePayment.bankAccounts.map((acc, idx) => (
                    <div
                      key={`${acc.bank}-${idx}`}
                      className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-black text-xs">{acc.bank}</p>
                        <p className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">{acc.accountNumber}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">a.n. {acc.accountName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(`bank-${idx}`, acc.accountNumber, `No. rekening ${acc.bank}`)}
                        className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedKey === `bank-${idx}` ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                        <span>Salin</span>
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)]">
                    {effectivePayment.source === 'store'
                      ? 'Toko ini belum menambahkan rekening bank sendiri. Gunakan metode QRIS/E-Wallet toko atau hubungi penjual lewat WhatsApp.'
                      : 'Daftar rekening resmi belum diatur Admin. Hubungi penjual melalui WhatsApp untuk menerima nomor rekening tujuan.'}
                  </p>
                )}
              </div>
            )}

            {/* E-Wallets */}
            {activeOrder.paymentMethod === 'ewallet' && !activeOrder.paymentUrl && (
              <div className="space-y-2">
                <p className="font-bold text-[var(--text-muted)]">
                  {effectivePayment.source === 'store'
                    ? 'Akun E-Wallet Tujuan Toko'
                    : 'Akun E-Wallet Tujuan'}
                </p>
                {effectivePayment.hasEWallet ? (
                  effectivePayment.eWallets.map((w, idx) => (
                    <div
                      key={`${w.provider}-${idx}`}
                      className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-black text-xs">{w.provider}</p>
                        <p className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">{w.number}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">a.n. {w.accountName}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(`ew-${idx}`, w.number, `Nomor ${w.provider}`)}
                        className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedKey === `ew-${idx}` ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                        <span>Salin</span>
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)]">
                    {effectivePayment.source === 'store'
                      ? 'Toko ini belum menambahkan akun e-wallet sendiri. Gunakan metode QRIS/Transfer Bank toko atau hubungi penjual lewat WhatsApp.'
                      : 'Akun E-Wallet resmi belum diatur Admin. Hubungi penjual melalui WhatsApp untuk menerima nomor tujuan.'}
                  </p>
                )}
              </div>
            )}

            {/* COD / Cash on Pickup Note */}
            {(activeOrder.paymentMethod === 'cod' || activeOrder.paymentMethod === 'cash_on_pickup') && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1">
                <p className="font-bold text-xs flex items-center gap-1.5 text-amber-800 dark:text-amber-200">
                  <Banknote size={15} className="text-amber-600 dark:text-amber-400" />
                  <span>{PAYMENT_METHOD_LABELS[activeOrder.paymentMethod]}</span>
                </p>
                <p className="text-amber-900/90 dark:text-amber-100/90">
                  {activeOrder.paymentMethod === 'cod'
                    ? 'Pastikan penerima siap di lokasi & siapkan uang pas saat pesanan tiba. Klik "Kirim Ringkasan ke WA Penjual" di bawah untuk konfirmasi cepat.'
                    : 'Silakan ambil pesanan sesuai jadwal pengambilan dan siapkan uang pas saat pembayaran tunai di lokasi.'}
                </p>
              </div>
            )}

            {effectivePayment.instructions &&
              activeOrder.paymentMethod !== 'cod' &&
              activeOrder.paymentMethod !== 'cash_on_pickup' && (
              <p className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 leading-relaxed">
                {effectivePayment.instructions}
              </p>
            )}

            {/* Submitted Payment Proof & Payment Link (visible to BOTH Seller & Buyer!) */}
            {(() => {
              const safeOrderProof = getSafeProofUrl(activeOrder.proofUrl);
              const safeGatewayUrl = isStrictHttpsUrl(activeOrder.paymentUrl)
                ? String(activeOrder.paymentUrl)
                : '';
              if (
                !activeOrder.paymentRef &&
                !activeOrder.proofNote &&
                !safeOrderProof &&
                !safeGatewayUrl
              ) {
                return null;
              }
              return (
                <div className="p-4 rounded-2xl bg-sky-500/5 border border-sky-500/25 space-y-2.5">
                  <p className="font-black text-xs flex items-center gap-1.5 text-sky-700 dark:text-sky-300">
                    <ShieldCheck size={15} />
                    <span>Bukti Pembayaran &amp; Tautan</span>
                  </p>
                  {activeOrder.paymentRef && (
                    <p className="text-[11px]">
                      No. Referensi: <strong className="font-mono">{activeOrder.paymentRef}</strong>
                    </p>
                  )}
                  {activeOrder.proofNote && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Catatan Pembeli: {activeOrder.proofNote}
                    </p>
                  )}
                  {safeOrderProof && (
                    <div className="space-y-2">
                      {!proofPreviewFailed ? (
                        <button
                          type="button"
                          onClick={() => setProofLightboxUrl(safeOrderProof)}
                          className="block w-full max-w-xs rounded-xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-card)] cursor-pointer hover:opacity-95 transition-opacity"
                          title="Klik untuk memperbesar bukti pembayaran"
                        >
                          <img
                            src={safeOrderProof}
                            alt="Bukti pembayaran"
                            onError={() => setProofPreviewFailed(true)}
                            className="w-full max-h-64 object-contain bg-black/5"
                          />
                        </button>
                      ) : (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-2">
                          Gambar bukti pembayaran belum bisa ditampilkan langsung. Silakan buka tautan di bawah atau minta pembeli mengirim ulang via WhatsApp.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {!proofPreviewFailed && (
                          <button
                            type="button"
                            onClick={() => setProofLightboxUrl(safeOrderProof)}
                            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 text-[11px] cursor-pointer"
                          >
                            <ExternalLink size={12} />
                            <span>Perbesar Foto Bukti</span>
                          </button>
                        )}
                        <a
                          href={safeOrderProof}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 font-bold inline-flex items-center gap-1.5 text-[11px]"
                        >
                          <ExternalLink size={12} />
                          <span>Buka Link Bukti</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy('proof-url', safeOrderProof, 'Link bukti pembayaran')}
                          className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1.5 text-[11px] cursor-pointer"
                        >
                          {copiedKey === 'proof-url' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                          <span>Salin Link</span>
                        </button>
                      </div>
                    </div>
                  )}
                  {safeGatewayUrl && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-sky-500/20">
                      <a
                        href={safeGatewayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold inline-flex items-center gap-1.5 text-[11px]"
                      >
                        <ExternalLink size={12} />
                        <span>Buka Link Pembayaran</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopy('gateway-url', safeGatewayUrl, 'Link pembayaran')}
                        className="h-8 px-3 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1.5 text-[11px] cursor-pointer"
                      >
                        {copiedKey === 'gateway-url' ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                        <span>Salin Link Bayar</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Manual Payment Confirmation Form (STRICT: only for non-gateway, non-COD/cash-on-pickup, non-expired orders) */}
            {user &&
              activeOrder.buyerUid === user.uid &&
              !isAutomatedGatewayOrder &&
              !activeOrderExpired &&
              (activeOrder.status === 'menunggu_pembayaran' || activeOrder.status === 'menunggu_verifikasi') &&
              activeOrder.paymentMethod !== 'cod' &&
              activeOrder.paymentMethod !== 'cash_on_pickup' && (
                <form
                  onSubmit={handleSubmitConfirmation}
                  className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5"
                >
                  <p className="font-black text-xs flex items-center gap-1.5">
                    <CheckCircle2 size={15} className="text-emerald-500" />
                    Konfirmasi Sudah Membayar (Manual)
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Wajib unggah <strong>foto struk transfer/QRIS/e-wallet asli</strong> (foto acak akan ditolak otomatis) agar penjual dapat memverifikasi status Lunas.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="No. referensi / nama pengirim (opsional)"
                      className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={proofUrl}
                        onChange={(e) => {
                          setProofUrl(e.target.value);
                          setProofPreviewFailed(false);
                          if (!e.target.value.trim()) {
                            setProofCheckState('idle');
                            setProofCheckMessage('');
                          }
                        }}
                        placeholder="Wajib upload foto bukti atau tempel link https:// *"
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                      />
                      <label className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer">
                        {isUploadingProof ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} className="text-emerald-500" />}
                        <span>{isUploadingProof ? 'Cek...' : 'Upload *'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                          disabled={isUploadingProof}
                          onChange={handleUploadProofPhoto}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                  {proofCheckMessage && (
                    <div
                      className={cn(
                        'rounded-xl px-3 py-2 text-[11px] font-semibold border flex items-start gap-2',
                        proofCheckState === 'verified'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : proofCheckState === 'checking'
                            ? 'bg-sky-500/10 border-sky-500/30 text-sky-700 dark:text-sky-300'
                            : proofCheckState === 'rejected'
                              ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      )}
                    >
                      {proofCheckState === 'checking' ? (
                        <Loader2 size={13} className="animate-spin shrink-0 mt-0.5" />
                      ) : proofCheckState === 'verified' ? (
                        <CheckCircle2 size={13} className="shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle size={13} className="shrink-0 mt-0.5" />
                      )}
                      <span>{proofCheckMessage}</span>
                    </div>
                  )}
                  {isSafeProofUrl(proofUrl) && !proofPreviewFailed && (
                    <div className="flex items-center gap-3 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)]">
                      <button
                        type="button"
                        onClick={() => setProofLightboxUrl(getSafeProofUrl(proofUrl))}
                        className="w-16 h-16 rounded-lg overflow-hidden border border-[var(--border-main)] shrink-0 cursor-pointer"
                      >
                        <img
                          src={getSafeProofUrl(proofUrl)}
                          alt="Pratinjau bukti transfer"
                          onError={() => setProofPreviewFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-bold truncate">Pratinjau Bukti Terunggah</p>
                        <p className="text-[10px] text-[var(--text-muted)] truncate">{proofUrl}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setProofUrl('');
                            setProofCheckState('idle');
                            setProofCheckMessage('');
                          }}
                          className="mt-1 text-[10px] font-bold text-rose-600 dark:text-rose-400 cursor-pointer hover:underline"
                        >
                          Hapus &amp; ganti foto
                        </button>
                      </div>
                    </div>
                  )}
                  <input
                    type="text"
                    value={proofNote}
                    onChange={(e) => setProofNote(e.target.value)}
                    placeholder="Catatan tambahan (opsional)"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={
                        isConfirming ||
                        isUploadingProof ||
                        proofCheckState === 'rejected' ||
                        !hasValidPaymentProof({ proofUrl })
                      }
                      className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {isConfirming ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                      <span>Kirim Bukti Pembayaran</span>
                    </button>
                  </div>
                </form>
              )}

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)]">
              <a
                href={buildSellerConfirmationWa(activeOrder)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5"
              >
                <MessageCircle size={14} />
                <span>Kirim Ringkasan ke WA Penjual</span>
              </a>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setIsLpjReceiptOpen(true)}
                  className="h-9 px-3.5 rounded-xl bg-[var(--bg-app)] border border-emerald-500/35 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer size={13} />
                  <span>Cetak Nota LPJ</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-bold cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <MarketplaceLpjReceiptModal
        isOpen={isLpjReceiptOpen}
        onClose={() => setIsLpjReceiptOpen(false)}
        order={activeOrder}
        storeLogoUrl={activeOrder?.storeLogoUrl || resolvedStoreLogoUrl}
        storeName={activeOrder?.storeName || activeOrder?.sellerPimpinan || resolvedStoreName}
        commissionOrigin={activeOrder?.commissionOrigin || resolvedCommissionOrigin}
      />

      <MarketplaceQrisScannerModal
        isOpen={isQrisScannerOpen}
        onClose={() => setIsQrisScannerOpen(false)}
        expectedAmountRp={activeOrder?.totalAmount}
        expectedMerchantName={effectivePayment.qrisMerchantName}
        orderId={activeOrder?.orderId}
        onQrRecognized={(parsed) => {
          setLastQrisScanInfo({
            title: parsed.title,
            summary: parsed.summary,
            isValid: parsed.isValid,
          });
          if (parsed.isValid) {
            showToast(`QRIS valid terbaca: ${parsed.title}`, 'success');
          }
        }}
      />

      {proofLightboxUrl && (
        <div
          className="fixed inset-0 z-[160] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setProofLightboxUrl(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-main)]">
              <p className="text-xs font-black">Bukti Pembayaran</p>
              <div className="flex items-center gap-2">
                <a
                  href={proofLightboxUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                >
                  <ExternalLink size={12} /> Buka Tab Baru
                </a>
                <button
                  type="button"
                  onClick={() => setProofLightboxUrl(null)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-app)] cursor-pointer"
                  aria-label="Tutup pratinjau bukti"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="p-3 bg-black/90 flex items-center justify-center max-h-[78vh] overflow-auto">
              <img
                src={proofLightboxUrl}
                alt="Bukti pembayaran diperbesar"
                className="max-w-full max-h-[72vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
