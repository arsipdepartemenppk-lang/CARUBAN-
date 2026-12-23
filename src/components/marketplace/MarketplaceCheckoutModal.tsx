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
} from 'lucide-react';
import QRCode from 'react-qr-code';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { uploadMedia } from '../../utils/uploadUtils';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import {
  DEFAULT_COMMISSION_SETTINGS,
  formatOrderDate,
  formatRupiah,
  generateOrderId,
  isOrderExpired,
  isSafeHttpUrl,
  isStrictHttpsUrl,
  normalizeWhatsApp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  SHIPPING_OPTIONS,
  type GatewayConfigStatus,
  type MarketplaceItem,
  type MarketplaceOrder,
  type MarketplacePaymentConfig,
  type MarketplaceProductVariant,
  type PaymentMethodId,
  type ShippingMethod,
} from '../../types/marketplacePayment';

interface MarketplaceCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: MarketplaceItem | null;
  initialVariant?: MarketplaceProductVariant | null;
  existingOrder?: MarketplaceOrder | null;
  user: { uid: string; email?: string | null; displayName?: string | null } | null;
  userData: Record<string, any> | null;
  paymentConfig: MarketplacePaymentConfig | null;
  gatewayStatus: GatewayConfigStatus;
  onOrderCreated?: (order: MarketplaceOrder) => void;
  onOrderUpdated?: (orderId: string, patch: Partial<MarketplaceOrder>) => void;
}

export const MarketplaceCheckoutModal: React.FC<MarketplaceCheckoutModalProps> = ({
  isOpen,
  onClose,
  item,
  initialVariant = null,
  existingOrder,
  user,
  userData,
  paymentConfig,
  gatewayStatus,
  onOrderCreated,
  onOrderUpdated,
}) => {
  const { showToast } = useToast();

  const [step, setStep] = useState<'checkout' | 'invoice'>('checkout');
  const [activeOrder, setActiveOrder] = useState<MarketplaceOrder | null>(null);

  const [quantity, setQuantity] = useState(1);
  const [selectedVariant, setSelectedVariant] = useState<MarketplaceProductVariant | null>(null);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('Ambil di Sekretariat');
  const [shippingAddress, setShippingAddress] = useState('');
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

  const [paymentRef, setPaymentRef] = useState('');
  const [proofUrl, setProofUrl] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [remainingText, setRemainingText] = useState('');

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
      desc: paymentConfig?.qrisPayload
        ? 'Scan instan via DANA, GoPay, OVO, ShopeePay, atau Mobile Banking'
        : 'Kode pembayaran QRIS pimpinan (konfirmasi bersama penjual)',
      icon: QrCode,
    });

    list.push({
      id: 'bank_transfer',
      title: 'Transfer Bank',
      desc:
        paymentConfig && paymentConfig.bankAccounts.length > 0
          ? paymentConfig.bankAccounts.map((b) => b.bank).join(' · ')
          : 'Transfer dengan kode unik untuk verifikasi cepat',
      icon: Building2,
    });

    list.push({
      id: 'ewallet',
      title: 'E-Wallet',
      desc:
        paymentConfig && paymentConfig.eWallets.length > 0
          ? paymentConfig.eWallets.map((w) => w.provider).join(' · ')
          : 'DANA, GoPay, OVO, atau ShopeePay',
      icon: Wallet,
    });

    if (paymentConfig?.codEnabled !== false) {
      list.push({
        id: 'cod',
        title: 'Bayar di Tempat (COD)',
        desc: 'Bayar tunai langsung saat pengambilan atau pengiriman lokal',
        icon: Banknote,
      });
    }

    return list;
  }, [gatewayStatus, paymentConfig]);

  useEffect(() => {
    if (!isOpen) return;
    setWarningMsg(null);
    if (existingOrder) {
      setActiveOrder(existingOrder);
      setPaymentRef(existingOrder.paymentRef || '');
      setProofUrl(existingOrder.proofUrl || '');
      setProofNote(existingOrder.proofNote || '');
      setStep('invoice');
    } else if (item) {
      setActiveOrder(null);
      setQuantity(Math.max(1, item.minOrder || 1));
      const itemVariants = Array.isArray(item.variants) ? item.variants : [];
      setSelectedVariant(initialVariant || (itemVariants.length > 0 ? itemVariants[0] : null));
      setShippingMethod(
        item.category === 'Jasa Desain & Media' ? 'Layanan Digital' : 'Ambil di Sekretariat'
      );
      setShippingAddress('');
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
  }, [isOpen, existingOrder?.orderId, item?.id, initialVariant?.name, user?.uid]);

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

  if (!isOpen || (!item && !activeOrder)) return null;

  const minQty = item ? Math.max(1, item.minOrder || 1) : 1;
  const effectiveUnitPrice = item
    ? Math.max(0, item.price + (selectedVariant?.priceDelta || 0))
    : 0;
  const subtotalPreview = item ? effectiveUnitPrice * quantity : 0;
  const commRules = gatewayStatus.commissionSettings || DEFAULT_COMMISSION_SETTINGS;
  const serviceFeePreview =
    commRules.gateway_fee_payer === 'buyer' &&
    (selectedMethod === 'xendit' || selectedMethod === 'midtrans') &&
    subtotalPreview >= 1000
      ? Math.round(subtotalPreview * 0.007)
      : 0;
  const totalPreview = subtotalPreview + serviceFeePreview;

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
    if (!user || !item || isCreating) return;
    const nameClean = buyerName.trim();
    const phoneClean = normalizeWhatsApp(buyerPhone);

    if (nameClean.length < 2 || phoneClean.length < 6 || phoneClean.length > 30) {
      showToast('Nama lengkap dan nomor WhatsApp pembeli wajib diisi dengan benar.', 'error');
      return;
    }
    if (
      (shippingMethod === 'Ekspedisi' || shippingMethod === 'Kurir Lokal') &&
      shippingAddress.trim().length < 5
    ) {
      showToast('Mohon isi alamat pengiriman lengkap.', 'error');
      return;
    }
    if (selectedMethod === 'xendit' && !gatewayStatus.providers.xendit.configured) {
      showToast('Gateway Xendit belum aktif di server. Pilih metode lain sementara.', 'error');
      return;
    }
    if (selectedMethod === 'xendit' && subtotalPreview < 1000) {
      showToast('Pembayaran Xendit membutuhkan minimal nominal Rp 1.000.', 'error');
      return;
    }

    setIsCreating(true);
    setWarningMsg(null);
    const orderId = generateOrderId();

    try {
      // 1) Create transaction via server-side payment gateway endpoint
      const gwRes = await authFetch('/api/marketplace/payment/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          itemId: item.id,
          itemTitle: selectedVariant ? `${item.title} (${selectedVariant.name})` : item.title,
          sellerUid: item.sellerUid,
          sellerUnitId: item.sellerUid,
          unitTier: item.tingkat,
          unitPrice: effectiveUnitPrice,
          quantity,
          shippingFee: 0,
          method: selectedMethod,
          buyerName: nameClean,
          buyerEmail: user.email || '',
          buyerPhone: phoneClean,
        }),
      });
      const gwData = await gwRes.json().catch(() => ({}));
      if (!gwRes.ok || !gwData.ok) {
        showToast(gwData.error || 'Gagal membuat transaksi pembayaran.', 'error');
        return;
      }

      if (gwData.warning) {
        setWarningMsg(String(gwData.warning));
      }

      const safeThumb =
        item.imageUrl &&
        (isSafeHttpUrl(item.imageUrl) ||
          item.imageUrl.startsWith('/uploads/') ||
          item.imageUrl.startsWith('/api/media/'))
          ? item.imageUrl.trim().slice(0, 1000)
          : '';

      const verifiedPaymentUrl = isStrictHttpsUrl(gwData.paymentUrl)
        ? String(gwData.paymentUrl).slice(0, 1000)
        : '';

      if ((gwData.provider === 'xendit' || gwData.provider === 'midtrans') && !verifiedPaymentUrl) {
        showToast('Tautan pembayaran resmi tidak valid (harus HTTPS).', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      const orderPayload: Omit<MarketplaceOrder, 'id'> = {
        orderId,
        itemId: item.id.slice(0, 160),
        itemTitle: item.title.slice(0, 160),
        itemImageUrl: safeThumb,
        ...(selectedVariant ? { variantName: selectedVariant.name.slice(0, 80) } : {}),
        sellerUid: item.sellerUid.slice(0, 160),
        sellerName: item.sellerName.slice(0, 140),
        sellerPimpinan: (item.storeName || item.pimpinanName).slice(0, 180),
        sellerWhatsapp: normalizeWhatsApp(item.whatsapp).slice(0, 30) || '62000000',
        buyerUid: user.uid,
        buyerName: nameClean.slice(0, 140),
        buyerEmail: (user.email || '').slice(0, 160),
        buyerPhone: phoneClean.slice(0, 30),
        shippingMethod,
        shippingAddress: shippingAddress.trim().slice(0, 500),
        notes: [
          selectedVariant ? `Varian: ${selectedVariant.name}` : '',
          notes.trim(),
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 600),
        unitPrice: effectiveUnitPrice,
        quantity,
        subtotal: gwData.subtotal,
        shippingFee: gwData.shippingFee || 0,
        uniqueCode: gwData.uniqueCode || 0,
        totalAmount: gwData.totalAmount,
        paymentMethod: selectedMethod,
        paymentProvider: gwData.provider || 'manual',
        paymentUrl: verifiedPaymentUrl,
        status: 'menunggu_pembayaran',
        expiresAt: gwData.expiresAt || new Date(Date.now() + 86400000).toISOString(),
        unit_tier: gwData.unit_tier || item.tingkat,
        subtotal_amount_rp: Number(gwData.subtotal_amount_rp ?? gwData.subtotal ?? 0),
        shipping_amount_rp: Number(gwData.shipping_amount_rp ?? gwData.shippingFee ?? 0),
        gateway_fee_rp: Number(gwData.gateway_fee_rp ?? 0),
        gross_amount_rp: Number(gwData.gross_amount_rp ?? gwData.totalAmount ?? 0),
        commission_percent_snapshot: Number(gwData.commission_percent_snapshot ?? 0),
        commission_amount_rp: Number(gwData.commission_amount_rp ?? 0),
        seller_net_amount_rp: Number(gwData.seller_net_amount_rp ?? gwData.subtotal ?? 0),
        payment_channel: String(gwData.payment_channel || selectedMethod).slice(0, 80),
        ...(gwData.payment_ref_id ? { payment_ref_id: String(gwData.payment_ref_id).slice(0, 160) } : {}),
        ledger_status: gwData.ledger_status || 'NONE',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      // 2) Persist order to Firestore for buyer & seller history
      await setDoc(doc(db, 'marketplace_orders', orderId), orderPayload);

      const fullOrder: MarketplaceOrder = { id: orderId, ...orderPayload };
      setActiveOrder(fullOrder);
      setStep('invoice');
      onOrderCreated?.(fullOrder);
      showToast('Pesanan berhasil dibuat. Silakan selesaikan pembayaran.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, `marketplace_orders/${orderId}`, auth);
      } catch (formatted: any) {
        let msg = 'Gagal menyimpan pesanan.';
        try {
          const parsed = JSON.parse(formatted.message);
          if (parsed.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // keep fallback
        }
        showToast(msg, 'error');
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
            showToast(
              `Pembayaran terkonfirmasi LUNAS oleh ${activeOrder.paymentProvider === 'xendit' ? 'Xendit' : 'gateway'}!`,
              'success'
            );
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
        showToast(gwData.error || 'Pembatalan ditolak oleh server pembayaran.', 'error');
        return;
      }
      const patch = { status: 'dibatalkan' as const, updatedAt: new Date().toISOString() };
      await updateDoc(doc(db, 'marketplace_orders', activeOrder.orderId), patch);
      setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      onOrderUpdated?.(activeOrder.orderId, patch);
      showToast('Tagihan berhasil dibatalkan.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${activeOrder.orderId}`,
          auth
        );
      } catch {
        showToast('Gagal membatalkan tagihan.', 'error');
      }
    } finally {
      setIsCanceling(false);
    }
  };

  const handleUploadProofPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !user) return;
    setIsUploadingProof(true);
    try {
      const uploaded = await uploadMedia(file, 'marketplace', user.uid);
      setProofUrl(uploaded);
      showToast('Foto bukti transfer berhasil diunggah.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengunggah bukti transfer.', 'error');
    } finally {
      setIsUploadingProof(false);
    }
  };

  const handleSubmitConfirmation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrder || !user || isConfirming) return;
    if (activeOrder.paymentProvider === 'xendit' || activeOrder.paymentProvider === 'midtrans') {
      showToast('Pembayaran gateway diverifikasi otomatis oleh sistem.', 'info');
      return;
    }
    if (isOrderExpired(activeOrder)) {
      showToast('Waktu pembayaran sudah kedaluwarsa. Silakan buat pesanan baru.', 'error');
      return;
    }

    const trimmedRef = paymentRef.trim();
    const trimmedProof = proofUrl.trim();
    const cleanProofUrl =
      isStrictHttpsUrl(trimmedProof) ||
      trimmedProof.startsWith('/uploads/') ||
      trimmedProof.startsWith('/api/media/')
        ? trimmedProof.slice(0, 1000)
        : '';
    if (trimmedProof && !cleanProofUrl) {
      showToast('URL bukti transfer harus diawali https:// atau hasil unggah foto.', 'error');
      return;
    }
    if (trimmedRef.length < 4 && !cleanProofUrl) {
      showToast('Wajib isi nomor referensi (min. 4 karakter) atau unggah foto bukti pembayaran.', 'error');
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
        updatedAt: nowIso,
      };
      await updateDoc(doc(db, 'marketplace_orders', activeOrder.orderId), patch);
      setActiveOrder((prev) => (prev ? { ...prev, ...patch } : prev));
      onOrderUpdated?.(activeOrder.orderId, patch);
      showToast('Konfirmasi pembayaran dikirim. Menunggu verifikasi penjual.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${activeOrder.orderId}`,
          auth
        );
      } catch {
        showToast('Gagal mengirim konfirmasi pembayaran.', 'error');
      }
    } finally {
      setIsConfirming(false);
    }
  };

  const buildSellerConfirmationWa = (order: MarketplaceOrder) => {
    const wa = normalizeWhatsApp(order.sellerWhatsapp);
    const lines = [
      `Assalamu'alaikum, saya ingin mengonfirmasi pesanan Marketplace Pimpinan Caruban Core:`,
      `• Order ID: *${order.orderId}*`,
      `• Produk: ${order.itemTitle}${order.variantName ? ` (${order.variantName})` : ''} (x${order.quantity})`,
      `• Total: *${formatRupiah(order.totalAmount)}*`,
      `• Metode: ${PAYMENT_METHOD_LABELS[order.paymentMethod]}`,
      `• Pengiriman: ${order.shippingMethod}`,
      order.paymentRef ? `• Ref Pembayaran: ${order.paymentRef}` : '',
      order.proofNote ? `• Catatan: ${order.proofNote}` : '',
    ].filter(Boolean);
    return `https://wa.me/${wa}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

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

  return (
    <div
      className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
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
            onClick={onClose}
            aria-label="Tutup"
            className="p-1.5 rounded-lg hover:bg-[var(--bg-card)] text-[var(--text-muted)] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {step === 'checkout' && item ? (
          <form onSubmit={handleCreateOrder} className="p-5 overflow-y-auto space-y-5 text-xs">
            {/* Product Summary */}
            <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
              <div className="flex items-center gap-3">
                <div className="w-16 h-16 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden shrink-0 flex items-center justify-center">
                  {item.imageUrl &&
                  (isSafeHttpUrl(item.imageUrl) ||
                    item.imageUrl.startsWith('/uploads/') ||
                    item.imageUrl.startsWith('/api/media/')) ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Building2 size={22} className="text-[var(--text-muted)] opacity-50" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-sm line-clamp-1">{item.title}</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {item.storeName ? `${item.storeName} · ${item.pimpinanName}` : item.pimpinanName}
                  </p>
                  <p className="text-sm font-black text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                    {formatRupiah(effectiveUnitPrice)}
                    {item.unit && <span className="text-[10px] font-medium text-[var(--text-muted)]"> / {item.unit}</span>}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(minQty, q - 1))}
                    className="w-7 h-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer"
                    aria-label="Kurangi jumlah"
                  >
                    <Minus size={13} />
                  </button>
                  <span className="w-7 text-center font-black tabular-nums">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(1000, item.stock ? Math.min(item.stock, q + 1) : q + 1))}
                    className="w-7 h-7 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer"
                    aria-label="Tambah jumlah"
                  >
                    <Plus size={13} />
                  </button>
                </div>
              </div>

              {Array.isArray(item.variants) && item.variants.length > 0 && (
                <div className="pt-2 border-t border-[var(--border-main)] space-y-1.5">
                  <span className="text-[10px] font-bold text-[var(--text-muted)] block">
                    Pilih Varian:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {item.variants.map((v) => {
                      const active = selectedVariant?.name === v.name;
                      return (
                        <button
                          key={v.name}
                          type="button"
                          onClick={() => setSelectedVariant(v)}
                          className={cn(
                            'h-7 px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors',
                            active
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/40'
                          )}
                        >
                          {v.name}
                          {v.priceDelta !== 0 && ` (${v.priceDelta > 0 ? '+' : ''}${formatRupiah(v.priceDelta)})`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {(item.storeAddress || item.storeHours || minQty > 1) && (
                <div className="pt-2 border-t border-[var(--border-main)] flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[var(--text-muted)]">
                  {item.storeAddress && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={10} className="text-emerald-500 shrink-0" />
                      {item.storeAddress}
                    </span>
                  )}
                  {item.storeHours && (
                    <span className="inline-flex items-center gap-1">
                      <Clock size={10} className="text-emerald-500 shrink-0" />
                      Buka {item.storeHours}
                    </span>
                  )}
                  {minQty > 1 && <span className="font-semibold text-amber-600 dark:text-amber-400">Min. order {minQty}</span>}
                </div>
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
                {SHIPPING_OPTIONS.map((opt) => {
                  const active = shippingMethod === opt.id;
                  return (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => setShippingMethod(opt.id)}
                      className={cn(
                        'p-2.5 rounded-xl border text-left transition-all cursor-pointer',
                        active
                          ? 'bg-emerald-500/10 border-emerald-500 text-[var(--text-main)]'
                          : 'bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:border-emerald-500/50'
                      )}
                    >
                      <p className="font-bold text-xs text-[var(--text-main)]">{opt.id}</p>
                      <p className="text-[10px] leading-snug mt-0.5">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>
              {(shippingMethod === 'Kurir Lokal' || shippingMethod === 'Ekspedisi') && (
                <textarea
                  rows={2}
                  required
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Alamat lengkap pengiriman (Desa/Kel, Kecamatan, patokan)..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              )}
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan untuk penjual (opsional: ukuran, warna, dll.)"
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
              />
            </div>

            {/* Payment Method Picker */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-[var(--text-muted)]">Metode Pembayaran</label>
                {gatewayStatus.providers.xendit.configured ? (
                  <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                    Xendit aktif (sementara)
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    Xendit belum dikonfigurasi di server
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {availableMethods.map((m) => {
                  const Icon = m.icon;
                  const active = selectedMethod === m.id && !m.disabled;
                  return (
                    <button
                      type="button"
                      key={m.id}
                      disabled={m.disabled}
                      onClick={() => !m.disabled && setSelectedMethod(m.id)}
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
            </div>

            {/* Summary */}
            <div className="p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5">
              <div className="flex justify-between text-[var(--text-muted)]">
                <span>Subtotal ({quantity} item)</span>
                <span className="tabular-nums font-semibold text-[var(--text-main)]">{formatRupiah(subtotalPreview)}</span>
              </div>
              {serviceFeePreview > 0 && (
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Biaya Layanan (Gateway Otomatis)</span>
                  <span className="tabular-nums font-semibold text-[var(--text-main)]">{formatRupiah(serviceFeePreview)}</span>
                </div>
              )}
              {(selectedMethod === 'bank_transfer' || selectedMethod === 'ewallet') && subtotalPreview > 0 && (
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

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isCreating}
                className="h-10 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {isCreating ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                <span>{isCreating ? 'Membuat Tagihan...' : 'Buat Tagihan & Bayar'}</span>
              </button>
            </div>
          </form>
        ) : activeOrder ? (
          <div className="p-5 overflow-y-auto space-y-4 text-xs">
            {/* Status & Countdown */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)]">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={cn('px-2.5 py-0.5 rounded-md border text-[10px] font-bold', statusMeta.className)}>
                    {statusMeta.label}
                  </span>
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

            {warningMsg && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
                <span>{warningMsg}</span>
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

            {/* QRIS View */}
            {activeOrder.paymentMethod === 'qris' && !activeOrder.paymentUrl && (
              <div className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] text-center space-y-3">
                {paymentConfig?.qrisPayload ? (
                  <>
                    <div className="bg-white p-3.5 rounded-2xl inline-block mx-auto border border-zinc-200 shadow-sm">
                      <QRCode value={paymentConfig.qrisPayload} size={168} level="M" />
                    </div>
                    <div>
                      <p className="font-black text-sm">{paymentConfig.qrisMerchantName || 'QRIS Marketplace Pimpinan'}</p>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Scan menggunakan DANA, GoPay, OVO, ShopeePay, atau Mobile Banking
                      </p>
                    </div>
                    {isSafeHttpUrl(paymentConfig.qrisPayload) && (
                      <a
                        href={paymentConfig.qrisPayload}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 font-bold"
                      >
                        <ExternalLink size={13} /> Buka Tautan QRIS
                      </a>
                    )}
                  </>
                ) : (
                  <p className="text-[var(--text-muted)] py-2">
                    QRIS resmi pimpinan belum diatur Admin. Silakan hubungi penjual melalui WhatsApp di bawah untuk menerima kode QRIS pembayaran.
                  </p>
                )}
              </div>
            )}

            {/* Bank Accounts */}
            {activeOrder.paymentMethod === 'bank_transfer' && !activeOrder.paymentUrl && (
              <div className="space-y-2">
                <p className="font-bold text-[var(--text-muted)]">Rekening Tujuan Transfer</p>
                {paymentConfig && paymentConfig.bankAccounts.length > 0 ? (
                  paymentConfig.bankAccounts.map((acc, idx) => (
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
                    Daftar rekening resmi belum diatur Admin. Hubungi penjual melalui WhatsApp untuk menerima nomor rekening tujuan.
                  </p>
                )}
              </div>
            )}

            {/* E-Wallets */}
            {activeOrder.paymentMethod === 'ewallet' && !activeOrder.paymentUrl && (
              <div className="space-y-2">
                <p className="font-bold text-[var(--text-muted)]">Akun E-Wallet Tujuan</p>
                {paymentConfig && paymentConfig.eWallets.length > 0 ? (
                  paymentConfig.eWallets.map((w, idx) => (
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
                    Akun E-Wallet resmi belum diatur Admin. Hubungi penjual melalui WhatsApp untuk menerima nomor tujuan.
                  </p>
                )}
              </div>
            )}

            {/* COD Note */}
            {activeOrder.paymentMethod === 'cod' && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                <p className="font-bold text-xs flex items-center gap-1.5">
                  <Banknote size={15} className="text-emerald-500" /> Bayar di Tempat (COD)
                </p>
                <p className="text-[var(--text-muted)]">
                  Silakan koordinasikan jadwal pengambilan atau pengantaran dengan penjual. Pembayaran tunai dilakukan saat barang diterima.
                </p>
              </div>
            )}

            {paymentConfig?.instructions && activeOrder.paymentMethod !== 'cod' && (
              <p className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 leading-relaxed">
                {paymentConfig.instructions}
              </p>
            )}

            {/* Manual Payment Confirmation Form (STRICT: only for non-gateway, non-COD, non-expired orders) */}
            {user &&
              activeOrder.buyerUid === user.uid &&
              !isAutomatedGatewayOrder &&
              !activeOrderExpired &&
              (activeOrder.status === 'menunggu_pembayaran' || activeOrder.status === 'menunggu_verifikasi') &&
              activeOrder.paymentMethod !== 'cod' && (
                <form
                  onSubmit={handleSubmitConfirmation}
                  className="p-4 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5"
                >
                  <p className="font-black text-xs flex items-center gap-1.5">
                    <CheckCircle2 size={15} className="text-emerald-500" />
                    Konfirmasi Sudah Membayar (Manual)
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Wajib isi <strong>No. Referensi (min. 4 karakter)</strong> atau unggah <strong>foto bukti transfer</strong> agar penjual dapat memverifikasi.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder="No. referensi / nama pengirim *"
                      className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={proofUrl}
                        onChange={(e) => setProofUrl(e.target.value)}
                        placeholder="Link https:// atau upload foto"
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                      />
                      <label className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer">
                        {isUploadingProof ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} className="text-emerald-500" />}
                        <span>Upload</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={isUploadingProof}
                          onChange={handleUploadProofPhoto}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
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
                      disabled={isConfirming || isUploadingProof}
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
                <span>Hubungi / Kirim Bukti ke WA Penjual</span>
              </a>
              <button
                type="button"
                onClick={onClose}
                className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-bold cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
