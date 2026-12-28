import React, { useEffect, useState } from 'react';
import {
  Receipt,
  CheckCircle2,
  Package,
  XCircle,
  ExternalLink,
  MessageCircle,
  Clock,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  Edit2,
  Trash2,
  X,
  Save,
  Printer,
  Copy,
  Check,
  Image as ImageIcon,
  AlertCircle,
} from 'lucide-react';
import { deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { authFetch } from '../../utils/authFetch';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { sendMarketplaceOrderNotification } from '../../utils/adminNotificationService';
import {
  playMarketplaceSound,
  type MarketplaceBubbleTone,
  type MarketplaceSoundKind,
} from '../../utils/marketplaceAudioNotifications';
import { canTransitionOrderStatus } from '../../utils/marketplaceOrderSync';
import {
  canSellerVerifyManualPayment,
  hasValidPaymentProof,
  isPayLaterPaymentMethod,
} from '../../utils/marketplacePaymentPolicy';
import { getSafeProofUrl } from '../../utils/marketplaceProof';
import { releaseMarketplaceStockForOrder } from '../../utils/marketplaceStock';
import { useToast } from '../Toast';
import { cn } from '../../lib/utils';
import { StoreLogoAvatar } from './StoreLogoAvatar';
import { MarketplaceLpjReceiptModal } from './MarketplaceLpjReceiptModal';
import { MarketplaceOrderFlowTimeline } from './MarketplaceOrderFlowTimeline';
import {
  formatOrderDate,
  formatRupiah,
  getShippingLocationMeta,
  isOrderExpired,
  isSafeHttpUrl,
  normalizeWhatsApp,
  ORDER_STATUS_META,
  PAYMENT_METHOD_LABELS,
  PO_BATCH_SLOTS,
  SHIPPING_OPTIONS,
  type MarketplaceOrder,
  type MarketplaceOrderStatus,
  type ShippingMethod,
} from '../../types/marketplacePayment';

interface MarketplaceOrdersPanelProps {
  mode: 'buyer' | 'seller';
  orders: MarketplaceOrder[];
  loading: boolean;
  isAdmin?: boolean;
  onOpenInvoice: (order: MarketplaceOrder) => void;
  onOrderUpdated: (orderId: string, patch: Partial<MarketplaceOrder>) => void;
  onOrderDeleted?: (orderId: string) => void;
  onPaymentNotification?: (payload: {
    orderId: string;
    title: string;
    message: string;
    tone: MarketplaceBubbleTone;
    soundKind: MarketplaceSoundKind;
    targetTab: 'pesanan_saya' | 'pesanan_masuk' | 'riwayat_transaksi';
  }) => void;
}

export const MarketplaceOrdersPanel: React.FC<MarketplaceOrdersPanelProps> = ({
  mode,
  orders,
  loading,
  isAdmin = false,
  onOpenInvoice,
  onOrderUpdated,
  onOrderDeleted,
  onPaymentNotification,
}) => {
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<MarketplaceOrder | null>(null);
  const [editBuyerName, setEditBuyerName] = useState('');
  const [editBuyerPhone, setEditBuyerPhone] = useState('');
  const [editShippingMethod, setEditShippingMethod] = useState<ShippingMethod>('Ambil di Sekretariat');
  const [editPoBatchSlot, setEditPoBatchSlot] = useState<string>(PO_BATCH_SLOTS[0]);
  const [editShippingAddress, setEditShippingAddress] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSellerNote, setEditSellerNote] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MarketplaceOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [lpjOrder, setLpjOrder] = useState<MarketplaceOrder | null>(null);
  const [lightboxProofUrl, setLightboxProofUrl] = useState<string | null>(null);
  const [brokenProofIds, setBrokenProofIds] = useState<Record<string, boolean>>({});
  const [copiedLinkKey, setCopiedLinkKey] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<MarketplaceOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectingProof, setRejectingProof] = useState(false);

  const handleCopyOrderLink = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedLinkKey(key);
      showToast(`${label} berhasil disalin.`, 'success');
      window.setTimeout(() => setCopiedLinkKey(null), 2000);
    } catch {
      showToast(`Gagal menyalin ${label}.`, 'error');
    }
  };

  const openEditModal = (order: MarketplaceOrder) => {
    setEditingOrder(order);
    setEditBuyerName(order.buyerName || '');
    setEditBuyerPhone(order.buyerPhone || '');
    setEditShippingMethod(order.shippingMethod || 'Ambil di Sekretariat');
    setEditPoBatchSlot(order.poBatchSlot || PO_BATCH_SLOTS[0]);
    setEditShippingAddress(order.shippingAddress || '');
    setEditNotes(order.notes || '');
    setEditSellerNote(order.sellerNote || '');
  };

  useEffect(() => {
    if (!editingOrder && !deleteTarget && !lightboxProofUrl && !rejectTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxProofUrl) {
          setLightboxProofUrl(null);
        } else if (rejectTarget && !rejectingProof) {
          setRejectTarget(null);
        } else if (deleteTarget && !deletingOrder) {
          setDeleteTarget(null);
        } else if (editingOrder && !savingEdit) {
          setEditingOrder(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editingOrder, savingEdit, deleteTarget, deletingOrder, lightboxProofUrl, rejectTarget, rejectingProof]);

  const handleConfirmDeleteOrder = async () => {
    if (!deleteTarget || deletingOrder) return;
    setDeletingOrder(true);
    try {
      const orderDocId = deleteTarget.id || deleteTarget.orderId;
      if (
        !isAdmin &&
        deleteTarget.paymentProvider === 'manual' &&
        deleteTarget.status === 'menunggu_pembayaran' &&
        isOrderExpired(deleteTarget)
      ) {
        await updateDoc(doc(db, 'marketplace_orders', orderDocId), {
          status: 'kedaluwarsa',
          updatedAt: new Date().toISOString(),
        });
      }
      await deleteDoc(doc(db, 'marketplace_orders', orderDocId));
      onOrderDeleted?.(deleteTarget.orderId);
      showToast(`Pesanan ${deleteTarget.orderId} berhasil dihapus.`, 'success');
      setDeleteTarget(null);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.DELETE,
          `marketplace_orders/${deleteTarget.id || deleteTarget.orderId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal menghapus pesanan.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Use default message
        }
        showToast(msg, 'error');
      }
    } finally {
      setDeletingOrder(false);
    }
  };

  const handleSaveOrderEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || savingEdit) return;

    const cleanName = editBuyerName.trim().slice(0, 140);
    const cleanPhone = normalizeWhatsApp(editBuyerPhone).slice(0, 30);
    const cleanAddress = editShippingAddress.trim().slice(0, 500);
    const cleanNotes = editNotes.trim().slice(0, 600);
    const cleanSellerNote = editSellerNote.trim().slice(0, 500);

    if (!cleanName) {
      showToast('Nama penerima wajib diisi.', 'error');
      return;
    }
    if (cleanPhone.length < 6) {
      showToast('Nomor WhatsApp penerima tidak valid (minimal 6 digit).', 'error');
      return;
    }
    const locMeta = getShippingLocationMeta(editShippingMethod);
    if (cleanAddress.length < 5) {
      showToast(`${locMeta.label} wajib diisi minimal 5 karakter.`, 'error');
      return;
    }

    setSavingEdit(true);
    try {
      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        buyerName: cleanName,
        buyerPhone: cleanPhone,
        shippingMethod: editShippingMethod,
        ...(editShippingMethod === 'Ambil di Sekretariat' && editPoBatchSlot
          ? { poBatchSlot: editPoBatchSlot.slice(0, 120) }
          : {}),
        shippingAddress: cleanAddress,
        notes: cleanNotes,
        updatedAt: nowIso,
        ...(mode === 'seller' || isAdmin ? { sellerNote: cleanSellerNote } : {}),
      };

      const orderDocId = editingOrder.id || editingOrder.orderId;
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
      onOrderUpdated(editingOrder.orderId, patch);
      showToast('Detail pesanan berhasil diperbarui.', 'success');
      setEditingOrder(null);
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${editingOrder.id || editingOrder.orderId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal menyimpan perubahan detail pesanan.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Use default message
        }
        showToast(msg, 'error');
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const notifyOrderFlow = (
    order: MarketplaceOrder,
    params: {
      title: string;
      message: string;
      statusTag: 'PEMBAYARAN_BERHASIL' | 'PEMBAYARAN_GAGAL' | 'STATUS_PESANAN';
      tone: MarketplaceBubbleTone;
      soundKind: MarketplaceSoundKind;
      target?: 'buyer' | 'seller' | 'both';
    }
  ) => {
    const actorUid = auth.currentUser?.uid || '';
    const recipientTab =
      mode === 'seller' ? 'pesanan_masuk' : 'pesanan_saya';
    onPaymentNotification?.({
      orderId: order.orderId,
      title: params.title,
      message: params.message,
      tone: params.tone,
      soundKind: params.soundKind,
      targetTab: recipientTab,
    });
    if (!onPaymentNotification) {
      playMarketplaceSound(params.soundKind);
    }

    if (!actorUid) return;
    const notifType =
      params.tone === 'emerald' ? 'success' : params.tone === 'rose' ? 'error' : 'info';

    if (params.target === 'buyer' || params.target === 'both') {
      void sendMarketplaceOrderNotification({
        title: params.title,
        message: params.message,
        statusTag: params.statusTag,
        targetUserId: order.buyerUid,
        targetPhone: order.buyerPhone,
        senderName: order.storeName || order.sellerPimpinan || 'Penjual Marketplace',
        createdBy: actorUid,
        orderId: order.orderId,
        type: notifType,
      });
    }
    if (params.target === 'seller' || params.target === 'both') {
      void sendMarketplaceOrderNotification({
        title: params.title,
        message: params.message,
        statusTag: params.statusTag,
        targetUserId: order.sellerUid,
        targetPhone: order.sellerWhatsapp,
        senderName: order.buyerName || 'Pembeli Marketplace',
        createdBy: actorUid,
        orderId: order.orderId,
        type: notifType,
      });
    }
  };

  const handleConfirmRejectProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || rejectingProof) return;
    const reason = rejectReason.trim().slice(0, 300);
    if (reason.length < 5) {
      showToast('Tuliskan alasan penolakan minimal 5 karakter agar pembeli jelas.', 'error');
      return;
    }
    setRejectingProof(true);
    const orderDocId = rejectTarget.id || rejectTarget.orderId;
    try {
      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        status: 'menunggu_pembayaran',
        proofRejectedAt: nowIso,
        proofRejectedReason: reason,
        updatedAt: nowIso,
      };
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
      onOrderUpdated(rejectTarget.orderId, patch);
      notifyOrderFlow(rejectTarget, {
        title: `Bukti Pembayaran Ditolak (${rejectTarget.orderId})`,
        message: `Penjual menolak bukti bayar ${rejectTarget.itemTitle}. Alasan: ${reason}. Silakan unggah ulang bukti yang sesuai.`,
        statusTag: 'PEMBAYARAN_GAGAL',
        tone: 'rose',
        soundKind: 'payment_failed',
        target: 'buyer',
      });
      showToast('Bukti pembayaran ditolak & pembeli telah diberitahu.', 'info');
      setRejectTarget(null);
      setRejectReason('');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${orderDocId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal menolak bukti pembayaran.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // keep default
        }
        showToast(msg, 'error');
      }
    } finally {
      setRejectingProof(false);
    }
  };

  const handleUpdateStatus = async (order: MarketplaceOrder, nextStatus: MarketplaceOrderStatus) => {
    if (busyId) return;
    const isPayLaterMethod = isPayLaterPaymentMethod(order.paymentMethod);
    const isAutomated =
      order.paymentProvider === 'xendit' || order.paymentProvider === 'midtrans';

    if (!isAutomated && nextStatus === 'lunas') {
      const verifyCheck = canSellerVerifyManualPayment(order);
      if (!verifyCheck.allowed) {
        showToast(
          verifyCheck.reason || 'Pembayaran belum memenuhi syarat verifikasi Lunas.',
          'error'
        );
        return;
      }
    }

    const actorRole = isAdmin ? 'admin' : mode === 'seller' ? 'seller' : 'buyer';
    if (!canTransitionOrderStatus(order, nextStatus, actorRole)) {
      showToast(
        `Perubahan status dari "${ORDER_STATUS_META[order.status].label}" ke "${ORDER_STATUS_META[nextStatus].label}" tidak diizinkan.`,
        'error'
      );
      return;
    }
    setBusyId(order.orderId);
    const orderDocId = order.id || order.orderId;
    try {

      if (
        isAutomated &&
        (nextStatus === 'diproses' || nextStatus === 'siap_diambil' || nextStatus === 'selesai')
      ) {
        const res = await authFetch(
          `/api/marketplace/payment/fulfill/${encodeURIComponent(order.orderId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: nextStatus }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          showToast(
            data.error || 'Status pemrosesan belum dapat diperbarui di server.',
            'error'
          );
          return;
        }
        const nowIso = new Date().toISOString();
        onOrderUpdated(order.orderId, {
          status: nextStatus,
          fulfillmentStatus: nextStatus,
          ...(data.ledger_status ? { ledger_status: data.ledger_status } : {}),
          updatedAt: nowIso,
          gatewayVerified: true,
        });
        notifyOrderFlow(order, {
          title: `${ORDER_STATUS_META[nextStatus].label} (${order.orderId})`,
          message: `Pesanan ${order.itemTitle} kini berstatus "${ORDER_STATUS_META[nextStatus].label}".`,
          statusTag: 'STATUS_PESANAN',
          tone: 'emerald',
          soundKind: nextStatus === 'selesai' ? 'payment_success' : 'order_progress',
          target: mode === 'seller' ? 'buyer' : 'seller',
        });
        showToast(
          `Status pesanan diperbarui ke "${ORDER_STATUS_META[nextStatus].label}".`,
          'success'
        );
        return;
      }

      // Server-side manual payment verification (Seller / Admin / Developer) -> calls finalizeOrderPaid
      if (!isAutomated && nextStatus === 'lunas') {
        const preserveInProgress =
          order.status === 'diproses' || order.status === 'siap_diambil';
        const vRes = await authFetch(
          `/api/marketplace/payment/verify-manual/${encodeURIComponent(order.orderId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              subtotal: order.subtotal,
              shippingFee: order.shippingFee || 0,
              uniqueCode: order.uniqueCode || 0,
              sellerUid: order.sellerUid,
              sellerUnitId: order.sellerUid,
              buyerUid: order.buyerUid,
              itemId: order.itemId,
              itemTitle: order.itemTitle,
              method: order.paymentMethod,
              unitTier: order.unit_tier || 'PAC',
              paymentRef: order.paymentRef || `MANUAL-${order.orderId}`,
              proofUrl: order.proofUrl || '',
              ...(preserveInProgress ? { fulfillmentStatus: 'diproses' } : {}),
            }),
          }
        );
        const vData = await vRes.json().catch(() => ({}));
        if (!vRes.ok || !vData?.ok) {
          showToast(vData?.error || 'Verifikasi pembayaran manual ditolak oleh server.', 'error');
          return;
        }
        const nowIso = new Date().toISOString();
        const patch: Partial<MarketplaceOrder> = {
          status: 'lunas',
          paidAt: vData.paidAt || nowIso,
          ledger_status: vData.ledger_status || 'HELD',
          updatedAt: nowIso,
        };
        await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
        onOrderUpdated(order.orderId, {
          ...patch,
          ...(preserveInProgress ? { fulfillmentStatus: 'diproses' } : {}),
          commission_percent_snapshot: vData.commission_percent_snapshot,
          commission_amount_rp: vData.commission_amount_rp,
          seller_net_amount_rp: vData.seller_net_amount_rp,
        });
        notifyOrderFlow(order, {
          title: `Pembayaran Berhasil & Lunas (${order.orderId})`,
          message: `Pembayaran ${order.itemTitle} (${formatRupiah(order.totalAmount)}) telah diverifikasi LUNAS oleh penjual.`,
          statusTag: 'PEMBAYARAN_BERHASIL',
          tone: 'emerald',
          soundKind: 'payment_success',
          target: 'buyer',
        });
        showToast('Pembayaran diverifikasi LUNAS & dana dicatat ke Kas Tertahan.', 'success');
        return;
      }

      // Sync manual paid orders advancing to 'diproses' or 'siap_diambil' with D1 fulfillment_status
      if (
        !isAutomated &&
        (nextStatus === 'diproses' || nextStatus === 'siap_diambil') &&
        (order.status === 'lunas' || order.ledger_status === 'HELD') &&
        order.fulfillmentStatus !== nextStatus &&
        order.fulfillmentStatus !== 'selesai'
      ) {
        const fRes = await authFetch(
          `/api/marketplace/payment/fulfill/${encodeURIComponent(order.orderId)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: nextStatus }),
          }
        );
        if (fRes.status === 403) {
          const fData = await fRes.json().catch(() => ({}));
          showToast(fData?.error || 'Anda tidak berwenang memproses pesanan ini.', 'error');
          return;
        }
      }

      // Server-side completion triggers releaseOrderFunds (HELD -> POSTED, PENDING -> AVAILABLE)
      if (nextStatus === 'selesai') {
        let effectiveLedgerStatus = order.ledger_status;

        // If pay-later (COD / Cash on Pickup) is completed by seller/admin before verify-manual, settle cash first
        if (
          !isAutomated &&
          isPayLaterMethod &&
          effectiveLedgerStatus !== 'HELD' &&
          effectiveLedgerStatus !== 'POSTED' &&
          (mode === 'seller' || isAdmin)
        ) {
          const vRes = await authFetch(
            `/api/marketplace/payment/verify-manual/${encodeURIComponent(order.orderId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                subtotal: order.subtotal,
                shippingFee: order.shippingFee || 0,
                uniqueCode: order.uniqueCode || 0,
                sellerUid: order.sellerUid,
                sellerUnitId: order.sellerUid,
                buyerUid: order.buyerUid,
                itemId: order.itemId,
                itemTitle: order.itemTitle,
                method: order.paymentMethod,
                unitTier: order.unit_tier || 'PAC',
                paymentRef: order.paymentRef || `TUNAI-${order.orderId}`,
                settleOnComplete: true,
                fulfillmentStatus: 'diproses',
              }),
            }
          );
          const vData = await vRes.json().catch(() => ({}));
          if (!vRes.ok || !vData?.ok) {
            showToast(vData?.error || 'Gagal mencatat verifikasi pembayaran tunai.', 'error');
            return;
          }
          effectiveLedgerStatus = vData.ledger_status || 'HELD';
        }

        if (effectiveLedgerStatus === 'HELD') {
          if (
            order.fulfillmentStatus !== 'diproses' &&
            order.fulfillmentStatus !== 'siap_diambil' &&
            (mode === 'seller' || isAdmin)
          ) {
            await authFetch(
              `/api/marketplace/payment/fulfill/${encodeURIComponent(order.orderId)}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'diproses' }),
              }
            ).catch(() => {});
          }
          const res = await authFetch(
            `/api/marketplace/payment/fulfill/${encodeURIComponent(order.orderId)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'selesai' }),
            }
          );
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            showToast(data.error || 'Gagal mengonfirmasi pesanan selesai di server.', 'error');
            return;
          }
          const nowIso = new Date().toISOString();
          const postedStatus = data.ledger_status || 'POSTED';
          const codPaidAt = isPayLaterMethod && !order.paidAt ? nowIso : undefined;
          await updateDoc(doc(db, 'marketplace_orders', orderDocId), {
            status: 'selesai',
            ledger_status: postedStatus,
            ...(codPaidAt ? { paidAt: codPaidAt } : {}),
            updatedAt: nowIso,
          });
          onOrderUpdated(order.orderId, {
            status: 'selesai',
            fulfillmentStatus: 'selesai',
            ledger_status: postedStatus,
            ...(codPaidAt ? { paidAt: codPaidAt } : {}),
            updatedAt: nowIso,
          });
          notifyOrderFlow(order, {
            title: isPayLaterMethod
              ? `Pesanan Selesai & Lunas Tunai (${order.orderId})`
              : `Pesanan Selesai (${order.orderId})`,
            message: `${order.itemTitle} (${formatRupiah(order.totalAmount)}) telah selesai${isPayLaterMethod ? ' dan pembayaran tunai dicatat LUNAS' : ''}.`,
            statusTag: 'PEMBAYARAN_BERHASIL',
            tone: 'emerald',
            soundKind: 'payment_success',
            target: mode === 'seller' ? 'buyer' : 'seller',
          });
          showToast(
            isPayLaterMethod
              ? 'Pesanan selesai & pembayaran tunai dicatat LUNAS! Komisi masuk Kas Resmi.'
              : 'Pesanan selesai! Komisi masuk Kas Resmi & saldo penjual siap cair.',
            'success'
          );
          return;
        }
      }

      if (nextStatus === 'dibatalkan' || nextStatus === 'kedaluwarsa') {
        await authFetch(`/api/marketplace/payment/cancel/${encodeURIComponent(order.orderId)}`, {
          method: 'POST',
        }).catch(() => {});
      }

      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        status: nextStatus,
        ...(nextStatus === 'diproses' || nextStatus === 'siap_diambil'
          ? { fulfillmentStatus: nextStatus }
          : nextStatus === 'selesai'
            ? { fulfillmentStatus: 'selesai' }
            : {}),
        updatedAt: nowIso,
        ...(nextStatus === 'lunas' ? { paidAt: nowIso } : {}),
      };
      const fsPatch: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: nowIso,
        ...(nextStatus === 'lunas' ? { paidAt: nowIso } : {}),
      };
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), fsPatch);

      let stockRestored = false;
      if (
        (nextStatus === 'dibatalkan' || nextStatus === 'kedaluwarsa') &&
        (isAdmin || mode === 'seller')
      ) {
        stockRestored = await releaseMarketplaceStockForOrder(order);
      }

      onOrderUpdated(order.orderId, patch);
      const isFailure = nextStatus === 'dibatalkan' || nextStatus === 'kedaluwarsa';
      const isPaid = nextStatus === 'lunas' || nextStatus === 'selesai';
      notifyOrderFlow(order, {
        title: `${ORDER_STATUS_META[nextStatus].label} (${order.orderId})`,
        message: `Status pesanan ${order.itemTitle} berubah menjadi "${ORDER_STATUS_META[nextStatus].label}".`,
        statusTag: isFailure ? 'PEMBAYARAN_GAGAL' : isPaid ? 'PEMBAYARAN_BERHASIL' : 'STATUS_PESANAN',
        tone: isFailure ? 'rose' : 'emerald',
        soundKind: isFailure ? 'payment_failed' : isPaid ? 'payment_success' : 'order_progress',
        target: mode === 'seller' ? 'buyer' : 'seller',
      });
      showToast(
        stockRestored
          ? `Status pesanan diperbarui ke "${ORDER_STATUS_META[nextStatus].label}" & stok dikembalikan.`
          : `Status pesanan diperbarui ke "${ORDER_STATUS_META[nextStatus].label}".`,
        'success'
      );
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${orderDocId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal memperbarui status pesanan.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Keep default fallback message
        }
        showToast(msg, 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelOrder = async (order: MarketplaceOrder) => {
    if (busyId) return;
    setBusyId(order.orderId);
    const orderDocId = order.id || order.orderId;
    try {
      // Expire/cancel on server payment ledger first (blocks canceling already-paid Xendit invoices)
      const gwRes = await authFetch(
        `/api/marketplace/payment/cancel/${encodeURIComponent(order.orderId)}`,
        { method: 'POST' }
      );
      const gwData = await gwRes.json().catch(() => ({}));
      if (gwRes.status === 409 && gwData.status === 'lunas') {
        onOrderUpdated(order.orderId, { status: 'lunas', paidAt: new Date().toISOString() });
        showToast('Invoice sudah dibayar LUNAS dan tidak dapat dibatalkan.', 'info');
        return;
      }
      if (!gwRes.ok && gwRes.status !== 404) {
        showToast(gwData.error || 'Pembatalan ditolak oleh server pembayaran.', 'error');
        return;
      }

      const nowIso = new Date().toISOString();
      const patch: Partial<MarketplaceOrder> = {
        status: 'dibatalkan',
        updatedAt: nowIso,
      };
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), patch);
      onOrderUpdated(order.orderId, patch);
      notifyOrderFlow(order, {
        title: `Pesanan Dibatalkan (${order.orderId})`,
        message: `Pesanan ${order.itemTitle} (${formatRupiah(order.totalAmount)}) telah dibatalkan.`,
        statusTag: 'PEMBAYARAN_GAGAL',
        tone: 'rose',
        soundKind: 'payment_failed',
        target: mode === 'seller' ? 'buyer' : 'seller',
      });
      showToast('Pesanan berhasil dibatalkan.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `marketplace_orders/${orderDocId}`,
          auth
        );
      } catch (formatted: unknown) {
        let msg = 'Gagal membatalkan pesanan.';
        try {
          const parsed = JSON.parse(formatted instanceof Error ? formatted.message : '');
          if (parsed?.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // Keep default fallback
        }
        showToast(msg, 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleReverseOrder = async (order: MarketplaceOrder) => {
    if (busyId) return;
    setBusyId(order.orderId);
    const orderDocId = order.id || order.orderId;
    try {
      const res = await authFetch(
        `/api/marketplace/payment/reverse/${encodeURIComponent(order.orderId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Dibatalkan / direfund sebelum selesai' }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        showToast(data?.error || 'Gagal membalikkan dana tertahan.', 'error');
        return;
      }
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'marketplace_orders', orderDocId), {
        status: 'dibatalkan',
        ledger_status: 'REVERSED',
        updatedAt: nowIso,
      });
      onOrderUpdated(order.orderId, {
        status: 'dibatalkan',
        ledger_status: 'REVERSED',
        updatedAt: nowIso,
      });
      notifyOrderFlow(order, {
        title: `Pesanan Dibatalkan & Refund (${order.orderId})`,
        message: `Dana tertahan pesanan ${order.itemTitle} telah dibalikkan (REVERSED).`,
        statusTag: 'PEMBAYARAN_GAGAL',
        tone: 'rose',
        soundKind: 'payment_failed',
        target: 'buyer',
      });
      showToast('Dana tertahan & komisi telah dibatalkan (REVERSED).', 'success');
    } catch {
      showToast('Gagal menghubungi server untuk reversal.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCheckGatewayStatus = async (order: MarketplaceOrder) => {
    if (checkingId) return;
    setCheckingId(order.orderId);
    try {
      const res = await authFetch(
        `/api/marketplace/payment/status/${encodeURIComponent(order.orderId)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Status pembayaran belum dapat diperiksa.', 'info');
        return;
      }
      const nextStatus = data.status as MarketplaceOrderStatus;
      if (nextStatus) {
        onOrderUpdated(order.orderId, {
          status: nextStatus,
          ...(data.paidAt ? { paidAt: data.paidAt } : {}),
          ...(data.paymentChannel ? { paymentChannel: data.paymentChannel } : {}),
          ...(data.fulfillmentStatus ? { fulfillmentStatus: data.fulfillmentStatus } : {}),
          ...(data.ledger_status ? { ledger_status: data.ledger_status } : {}),
          ...(data.commission_percent_snapshot !== undefined
            ? { commission_percent_snapshot: data.commission_percent_snapshot }
            : {}),
          ...(data.commission_amount_rp !== undefined
            ? { commission_amount_rp: data.commission_amount_rp }
            : {}),
          ...(data.seller_net_amount_rp !== undefined
            ? { seller_net_amount_rp: data.seller_net_amount_rp }
            : {}),
          gatewayVerified: true,
        });
        if (nextStatus !== order.status) {
          if (nextStatus === 'lunas') {
            notifyOrderFlow(order, {
              title: `Pembayaran Berhasil & Lunas (${order.orderId})`,
              message: `Pembayaran ${order.itemTitle} (${formatRupiah(order.totalAmount)}) terverifikasi LUNAS oleh gateway.`,
              statusTag: 'PEMBAYARAN_BERHASIL',
              tone: 'emerald',
              soundKind: 'payment_success',
              target: 'both',
            });
            showToast(
              `Pembayaran terverifikasi LUNAS oleh ${order.paymentProvider === 'xendit' ? 'Xendit' : 'gateway'}!`,
              'success'
            );
          } else if (nextStatus === 'kedaluwarsa' || nextStatus === 'dibatalkan') {
            notifyOrderFlow(order, {
              title: `Pembayaran Gagal / ${ORDER_STATUS_META[nextStatus]?.label || nextStatus} (${order.orderId})`,
              message: `Status tagihan ${order.itemTitle} kini ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}.`,
              statusTag: 'PEMBAYARAN_GAGAL',
              tone: 'rose',
              soundKind: 'payment_failed',
              target: 'both',
            });
            showToast(`Status pembayaran diperbarui: ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`, 'info');
          } else {
            showToast(`Status pembayaran diperbarui: ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`, 'info');
          }
        } else {
          showToast(
            `Status terverifikasi: ${ORDER_STATUS_META[order.status]?.label || order.status}`,
            'info'
          );
        }
      }
    } catch {
      showToast('Gagal menghubungi server pembayaran.', 'error');
    } finally {
      setCheckingId(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl py-16 text-center text-xs text-[var(--text-muted)]">
        <div className="w-7 h-7 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Memuat daftar transaksi...
      </div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-dashed border-[var(--border-main)] rounded-3xl py-14 px-6 text-center space-y-2">
        <Receipt size={34} className="mx-auto text-[var(--text-muted)] opacity-60" />
        <p className="text-sm font-bold text-[var(--text-main)]">
          {mode === 'buyer' ? 'Belum ada pesanan Anda' : 'Belum ada pesanan masuk'}
        </p>
        <p className="text-xs text-[var(--text-muted)]">
          {mode === 'buyer'
            ? 'Pesanan yang Anda buat melalui Marketplace Pimpinan akan tercatat di sini.'
            : 'Pesanan dari pembeli pada produk Anda akan tampil untuk diverifikasi dan diproses.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const expired = isOrderExpired(order);
        const displayStatus: MarketplaceOrderStatus =
          expired && order.status === 'menunggu_pembayaran' ? 'kedaluwarsa' : order.status;
        const meta = ORDER_STATUS_META[displayStatus];
        const isAutomated =
          order.paymentProvider === 'xendit' || order.paymentProvider === 'midtrans';
        const isTerminal =
          displayStatus === 'selesai' ||
          displayStatus === 'kedaluwarsa' ||
          displayStatus === 'dibatalkan';
        const isBusy = busyId === order.orderId;
        const isChecking = checkingId === order.orderId;
        const contactWa = normalizeWhatsApp(
          mode === 'buyer' ? order.sellerWhatsapp : order.buyerPhone
        );
        const scheduleLabel =
          order.deliveryScheduleType === 'po_schedule'
            ? `Jadwal PO${order.deliveryDate ? ` (${order.deliveryDate})` : ''}${order.deliveryTimeSlot ? ` · ${order.deliveryTimeSlot}` : ''}`
            : order.deliveryScheduleType === 'now'
              ? 'Kirim Sekarang / Sesuai Jam Buka'
              : order.poBatchSlot || '';
        const waSummaryLines = [
          `Assalamu'alaikum, ringkasan pesanan Marketplace Pimpinan *${order.orderId}*:`,
          `• Produk: ${order.itemTitle}${order.variantName ? ` (${order.variantName})` : ''} x${order.quantity}`,
          ...(order.promoCode ? [`• Promo: ${order.promoCode}`] : []),
          `• Total: *${formatRupiah(order.totalAmount)}*`,
          `• Metode Bayar: ${PAYMENT_METHOD_LABELS[order.paymentMethod]}`,
          `• Pengiriman: ${order.shippingMethod}${scheduleLabel ? ` (${scheduleLabel})` : ''}`,
          ...(order.shippingAddress ? [`• Alamat: ${order.shippingAddress}`] : []),
          ...(order.locationLandmark ? [`• Patokan / Maps: ${order.locationLandmark}`] : []),
          ...(order.courierNote ? [`• Catatan Kurir: ${order.courierNote}`] : []),
          ...(order.notes ? [`• Catatan: ${order.notes}`] : []),
        ];
        const waText = encodeURIComponent(waSummaryLines.join('\n'));
        const isPayLaterMethod =
          order.paymentMethod === 'cod' || order.paymentMethod === 'cash_on_pickup';
        const locMeta = getShippingLocationMeta(order.shippingMethod);

        return (
          <div
            key={order.orderId}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-3"
          >
            <MarketplaceOrderFlowTimeline order={order} displayStatus={displayStatus} />
            <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-[var(--border-main)]">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-black text-[var(--text-main)]">
                    {order.orderId}
                  </span>
                  <span className={cn('px-2 py-0.5 rounded-md border text-[10px] font-bold', meta.className)}>
                    {meta.label}
                  </span>
                  {order.isPreOrder && (
                    <span className="px-2 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                      Pre-Order (Bayar di Muka)
                    </span>
                  )}
                  {isAutomated && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                      <ShieldCheck size={10} />
                      {order.paymentProvider === 'xendit' ? 'Terverifikasi Xendit' : 'Terverifikasi Midtrans'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 flex-wrap">
                  <Clock size={11} />
                  <span>{formatOrderDate(order.createdAt)}</span>
                  <span>·</span>
                  <CreditCard size={11} />
                  <span>{PAYMENT_METHOD_LABELS[order.paymentMethod]}</span>
                  {order.paymentChannel && (
                    <>
                      <span>·</span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {order.paymentChannel}
                      </span>
                    </>
                  )}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-[var(--text-muted)]">Total Tagihan</p>
                <p className="text-base font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {formatRupiah(order.totalAmount)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1.4fr_1fr] gap-3 text-xs">
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-sm text-[var(--text-main)] truncate">
                  {order.itemTitle}
                </p>
                <p className="text-[var(--text-muted)]">
                  {order.quantity} × {formatRupiah(order.unitPrice)}
                  {order.uniqueCode > 0 && ` (+ kode unik ${order.uniqueCode})`}
                </p>
                <p className="text-[var(--text-muted)]">
                  Pengiriman: <strong className="text-[var(--text-main)]">{order.shippingMethod}</strong>
                  {scheduleLabel ? ` · ${scheduleLabel}` : ''}
                </p>
                {order.shippingAddress ? (
                  <p className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px] text-[var(--text-main)]">
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {locMeta.shortTag}:
                    </span>{' '}
                    {order.shippingAddress}
                  </p>
                ) : (
                  <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                    {locMeta.shortTag} belum diisi — klik Edit Pesanan untuk melengkapi.
                  </p>
                )}
                {order.locationLandmark && (
                  <p className="text-[var(--text-muted)]">
                    Patokan / Maps: <span className="text-[var(--text-main)]">{order.locationLandmark}</span>
                  </p>
                )}
                {order.courierNote && (
                  <p className="text-[var(--text-muted)]">
                    Catatan Kurir: <span className="text-[var(--text-main)]">{order.courierNote}</span>
                  </p>
                )}
                {order.notes && (
                  <p className="text-[var(--text-muted)]">Catatan Pembeli: {order.notes}</p>
                )}
                {order.sellerNote && (
                  <p className="text-[var(--text-muted)]">
                    Catatan Penjual: <span className="text-[var(--text-main)] font-medium">{order.sellerNote}</span>
                  </p>
                )}
                {order.isPreOrder && order.poPaymentTermsSnapshot && (
                  <p className="text-amber-700 dark:text-amber-300">
                    Ketentuan PO: <span>{order.poPaymentTermsSnapshot}</span>
                  </p>
                )}
                {mode === 'seller' && (
                  <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 space-y-1 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-muted)]">Subtotal Produk</span>
                      <span className="font-semibold tabular-nums">
                        {formatRupiah(Number(order.subtotal_amount_rp ?? order.subtotal ?? 0))}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--text-muted)]">
                        Komisi Kas Caruban CORE ({Number(order.commission_percent_snapshot ?? 0)}%)
                      </span>
                      <span className="font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                        -{formatRupiah(Number(order.commission_amount_rp ?? 0))}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2 pt-1 border-t border-emerald-500/20">
                      <span className="font-bold text-[var(--text-main)]">Estimasi Diterima Bersih</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatRupiah(
                          Number(
                            order.seller_net_amount_rp ??
                              Math.max(0, Number(order.subtotal || 0) - Number(order.commission_amount_rp || 0))
                          )
                        )}
                      </span>
                    </div>
                    {order.ledger_status && order.ledger_status !== 'NONE' && (
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Status Buku Besar:{' '}
                        <strong className="text-[var(--text-main)]">
                          {order.ledger_status === 'HELD'
                            ? 'Dana Tertahan (HELD)'
                            : order.ledger_status === 'POSTED'
                              ? 'Sudah Masuk Saldo (POSTED)'
                              : 'Dibatalkan (REVERSED)'}
                        </strong>
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1">
                {mode === 'buyer' ? (
                  <>
                    <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Penjual / Toko</p>
                    <div className="flex items-center gap-2 min-w-0">
                      <StoreLogoAvatar
                        logoUrl={order.storeLogoUrl}
                        storeName={order.storeName || order.sellerPimpinan}
                        size="xs"
                        rounded="squircle"
                      />
                      <div className="min-w-0">
                        <p className="font-bold truncate">{order.storeName || order.sellerPimpinan}</p>
                        <p className="text-[11px] text-[var(--text-muted)] truncate">
                          {order.commissionOrigin || order.sellerName}
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase">Pembeli</p>
                    <p className="font-bold truncate">{order.buyerName}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{order.buyerPhone}</p>
                  </>
                )}
                {(() => {
                  const safeProof = getSafeProofUrl(order.proofUrl);
                  const safePayUrl = isSafeHttpUrl(order.paymentUrl) ? String(order.paymentUrl) : '';
                  if (!order.paymentRef && !order.proofNote && !safeProof && !safePayUrl) {
                    return null;
                  }
                  const proofBroken = Boolean(brokenProofIds[order.orderId]);
                  return (
                    <div className="pt-2 mt-2 border-t border-[var(--border-main)] text-[11px] space-y-1.5">
                      <p className="text-[10px] font-bold uppercase text-sky-600 dark:text-sky-400">
                        Bukti &amp; Tautan Pembayaran
                      </p>
                      {order.paymentRef && (
                        <p className="break-all">
                          Ref: <strong className="font-mono">{order.paymentRef}</strong>
                        </p>
                      )}
                      {order.proofNote && (
                        <p className="text-[var(--text-muted)] break-words">{order.proofNote}</p>
                      )}
                      {safeProof && (
                        <div className="space-y-1.5">
                          {!proofBroken ? (
                            <button
                              type="button"
                              onClick={() => setLightboxProofUrl(safeProof)}
                              className="block rounded-xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-card)] cursor-pointer hover:opacity-95 max-w-[200px]"
                              title="Klik untuk memperbesar foto bukti pembayaran"
                            >
                              <img
                                src={safeProof}
                                alt={`Bukti pembayaran ${order.orderId}`}
                                onError={() =>
                                  setBrokenProofIds((prev) => ({ ...prev, [order.orderId]: true }))
                                }
                                className="w-full max-h-36 object-cover"
                              />
                            </button>
                          ) : (
                            <p className="text-[10px] text-amber-600 dark:text-amber-400">
                              Foto belum bisa dimuat di pratinjau — gunakan tombol Buka Link di bawah.
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!proofBroken && (
                              <button
                                type="button"
                                onClick={() => setLightboxProofUrl(safeProof)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10px] cursor-pointer"
                              >
                                <ImageIcon size={11} /> Lihat Foto
                              </button>
                            )}
                            <a
                              href={safeProof}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-emerald-600 dark:text-emerald-400 font-bold text-[10px]"
                            >
                              <ExternalLink size={11} /> Buka Link Bukti
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyOrderLink(
                                  `proof-${order.orderId}`,
                                  safeProof,
                                  'Link bukti pembayaran'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold text-[10px] cursor-pointer"
                            >
                              {copiedLinkKey === `proof-${order.orderId}` ? (
                                <Check size={11} className="text-emerald-500" />
                              ) : (
                                <Copy size={11} />
                              )}
                              Salin
                            </button>
                          </div>
                        </div>
                      )}
                      {safePayUrl && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <a
                            href={safePayUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 text-white font-bold text-[10px]"
                          >
                            <ExternalLink size={11} /> Link Pembayaran
                          </a>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyOrderLink(
                                `pay-${order.orderId}`,
                                safePayUrl,
                                'Link pembayaran'
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] font-bold text-[10px] cursor-pointer"
                          >
                            {copiedLinkKey === `pay-${order.orderId}` ? (
                              <Check size={11} className="text-emerald-500" />
                            ) : (
                              <Copy size={11} />
                            )}
                            Salin
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)] text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenInvoice(order)}
                  className="h-8 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] font-bold inline-flex items-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                >
                  <Receipt size={13} />
                  <span>
                    {displayStatus === 'menunggu_pembayaran' && mode === 'buyer'
                      ? 'Bayar / Invoice'
                      : 'Detail Invoice'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setLpjOrder(order)}
                  className="h-8 px-3 rounded-lg bg-emerald-600/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5 hover:bg-emerald-600/20 cursor-pointer"
                >
                  <Printer size={12} />
                  <span>Nota LPJ</span>
                </button>
                {contactWa && (
                  <a
                    href={`https://wa.me/${contactWa}?text=${waText}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1.5"
                  >
                    <MessageCircle size={13} />
                    <span>{mode === 'buyer' ? 'Kirim Ringkasan ke WA Penjual' : 'Chat Pembeli'}</span>
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!isTerminal && (
                  <>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => openEditModal(order)}
                      className="h-8 px-3 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[var(--text-main)] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <Edit2 size={12} />
                      <span>Edit Pesanan</span>
                    </button>

                    {isAutomated && displayStatus === 'menunggu_pembayaran' && (
                      <button
                        type="button"
                        disabled={isChecking}
                        onClick={() => handleCheckGatewayStatus(order)}
                        className="h-8 px-3 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-600 dark:text-sky-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw size={12} className={cn(isChecking && 'animate-spin')} />
                        <span>Cek Status {order.paymentProvider === 'xendit' ? 'Xendit' : 'Gateway'}</span>
                      </button>
                    )}

                    {mode === 'buyer' && displayStatus === 'menunggu_pembayaran' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCancelOrder(order)}
                        className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle size={13} /> Batalkan
                      </button>
                    )}

                    {mode === 'buyer' &&
                      (displayStatus === 'lunas' ||
                        displayStatus === 'diproses' ||
                        displayStatus === 'siap_diambil') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(order, 'selesai')}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 size={13} /> Pesanan Selesai
                        </button>
                      )}

                    {/* Manual verification: strictly enabled ONLY after buyer submits valid payment proof photo */}
                    {mode === 'seller' &&
                      !isAutomated &&
                      !isPayLaterMethod &&
                      canSellerVerifyManualPayment(order).allowed && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(order, 'lunas')}
                          className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 size={13} />
                          <span>Verifikasi Lunas</span>
                        </button>
                      )}

                    {mode === 'seller' &&
                      !isAutomated &&
                      !isPayLaterMethod &&
                      displayStatus === 'menunggu_verifikasi' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectTarget(order);
                            setRejectReason('');
                          }}
                          className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/30 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle size={13} />
                          <span>Tolak Bukti / Gagal</span>
                        </button>
                      )}

                    {mode === 'seller' &&
                      !isAutomated &&
                      !isPayLaterMethod &&
                      (displayStatus === 'menunggu_pembayaran' ||
                        (displayStatus === 'menunggu_verifikasi' && !hasValidPaymentProof(order))) && (
                        <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          Menunggu pembeli mengunggah foto bukti bayar
                        </span>
                      )}

                    {mode === 'seller' &&
                      isPayLaterMethod &&
                      (displayStatus === 'menunggu_pembayaran' ||
                        displayStatus === 'diproses' ||
                        displayStatus === 'siap_diambil') && (
                        <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                          Lunas tunai dicatat saat menekan Selesai
                        </span>
                      )}

                    {mode === 'seller' &&
                      isAdmin &&
                      order.ledger_status === 'HELD' &&
                      (displayStatus === 'lunas' || displayStatus === 'diproses' || displayStatus === 'siap_diambil') && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleReverseOrder(order)}
                          className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <XCircle size={13} /> Batalkan & Refund
                        </button>
                      )}

                    {mode === 'seller' &&
                      (displayStatus === 'lunas' ||
                        (isPayLaterMethod && displayStatus === 'menunggu_pembayaran')) && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleUpdateStatus(order, 'diproses')}
                          className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                        >
                          <Package size={13} /> Proses Pesanan
                        </button>
                      )}

                    {mode === 'seller' &&
                      (displayStatus === 'diproses' ||
                        displayStatus === 'lunas' ||
                        (isPayLaterMethod && displayStatus === 'menunggu_pembayaran')) && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(order, 'siap_diambil')}
                        className="h-8 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <Package size={13} /> Siap Diambil / Diantar
                      </button>
                    )}

                    {mode === 'seller' &&
                      (displayStatus === 'diproses' ||
                        displayStatus === 'siap_diambil' ||
                        displayStatus === 'lunas') && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateStatus(order, 'selesai')}
                        className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 size={13} />
                        <span>{isPayLaterMethod ? 'Selesai & Lunas Tunai' : 'Selesai'}</span>
                      </button>
                    )}
                  </>
                )}

                {(isAdmin ||
                  displayStatus === 'selesai' ||
                  displayStatus === 'kedaluwarsa' ||
                  displayStatus === 'dibatalkan') && (
                  <button
                    type="button"
                    disabled={isBusy || deletingOrder}
                    onClick={() => setDeleteTarget(order)}
                    className="h-8 px-3 rounded-lg bg-rose-500/10 border border-rose-500/25 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                  >
                    <Trash2 size={12} />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {editingOrder && (
        <div
          className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => !savingEdit && setEditingOrder(null)}
        >
          <div
            className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-app)]">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-[var(--text-main)] truncate">
                  Edit Detail Pesanan
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                  {editingOrder.orderId} · {editingOrder.itemTitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !savingEdit && setEditingOrder(null)}
                className="w-8 h-8 rounded-xl border border-[var(--border-main)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
                aria-label="Tutup modal edit pesanan"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSaveOrderEdit} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              <div className="p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-[11px] text-[var(--text-muted)]">
                Nominal tagihan ({formatRupiah(editingOrder.totalAmount)}) dan perhitungan komisi terkunci otomatis sesuai invoice. Anda dapat memperbarui data penerima, pengiriman, dan catatan pesanan.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--text-main)]">
                    Nama Penerima / Pembeli
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={editBuyerName}
                    onChange={(e) => setEditBuyerName(e.target.value)}
                    placeholder="Nama lengkap penerima"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--text-main)]">
                    Nomor WhatsApp Pembeli
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={30}
                    value={editBuyerPhone}
                    onChange={(e) => setEditBuyerPhone(e.target.value)}
                    placeholder="08xxxxxxxxxx"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-[var(--text-main)]">
                  Metode Pengiriman
                </label>
                <select
                  value={editShippingMethod}
                  onChange={(e) => setEditShippingMethod(e.target.value as ShippingMethod)}
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                >
                  {SHIPPING_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.id} — {opt.desc}
                    </option>
                  ))}
                </select>
              </div>

              {editShippingMethod === 'Ambil di Sekretariat' && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--text-main)]">
                    Slot Batch PO Pengambilan
                  </label>
                  <select
                    value={editPoBatchSlot}
                    onChange={(e) => setEditPoBatchSlot(e.target.value)}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  >
                    {PO_BATCH_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(() => {
                const locMeta = getShippingLocationMeta(editShippingMethod);
                return (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-[var(--text-main)]">
                      {locMeta.label} <span className="text-rose-500">*</span>
                    </label>
                    <textarea
                      rows={2}
                      required
                      maxLength={500}
                      value={editShippingAddress}
                      onChange={(e) => setEditShippingAddress(e.target.value)}
                      placeholder={locMeta.placeholder}
                      className="w-full p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500 resize-none"
                    />
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Wajib diisi minimal 5 karakter sebagai alamat tujuan atau tempat pengambilan pesanan.
                    </p>
                  </div>
                );
              })()}

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-[var(--text-main)]">
                  Catatan Pembeli
                </label>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Ukuran, warna, jadwal pickup, atau permintaan khusus"
                  className="w-full p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              {(mode === 'seller' || isAdmin) && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-[var(--text-main)]">
                    Catatan Penjual / Resi / Progres Pengiriman
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={editSellerNote}
                    onChange={(e) => setEditSellerNote(e.target.value)}
                    placeholder="Nomor resi ekspedisi, jadwal pengemasan, atau pesan untuk pembeli"
                    className="w-full p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500 resize-none"
                  />
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  disabled={savingEdit}
                  onClick={() => setEditingOrder(null)}
                  className="h-9 px-4 rounded-xl border border-[var(--border-main)] font-bold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save size={14} />
                  <span>{savingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[1050] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !deletingOrder && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1">
              <h3 className="text-base font-black text-[var(--text-main)]">Hapus Pesanan?</h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Pesanan <strong className="font-mono text-[var(--text-main)]">{deleteTarget.orderId}</strong> ({deleteTarget.itemTitle}) akan dihapus permanen dari daftar transaksi.
              </p>
              {deleteTarget.ledger_status && deleteTarget.ledger_status !== 'NONE' && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400 leading-relaxed pt-1">
                  Catatan komisi &amp; mutasi dompet unit di buku besar server tetap tersimpan utuh untuk audit.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingOrder}
                onClick={() => setDeleteTarget(null)}
                className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingOrder}
                onClick={handleConfirmDeleteOrder}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 size={13} />
                <span>{deletingOrder ? 'Menghapus...' : 'Hapus Pesanan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-[1060] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !rejectingProof && setRejectTarget(null)}
        >
          <form
            onSubmit={handleConfirmRejectProof}
            className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertCircle size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-[var(--text-main)]">
                  Tolak Bukti Pembayaran?
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Pesanan <strong className="font-mono">{rejectTarget.orderId}</strong> akan dikembalikan ke status Menunggu Pembayaran dan pembeli menerima notifikasi beserta alasannya.
                </p>
              </div>
            </div>
            <div className="space-y-1">
              <label className="block text-[11px] font-bold text-[var(--text-main)]">
                Alasan Penolakan <span className="text-rose-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                maxLength={300}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Contoh: Nominal transfer kurang, foto bukti buram, atau dana belum masuk rekening."
                className="w-full p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-rose-500 resize-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={rejectingProof}
                onClick={() => setRejectTarget(null)}
                className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={rejectingProof}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <XCircle size={13} />
                <span>{rejectingProof ? 'Memproses...' : 'Tolak & Beritahu Pembeli'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
      <MarketplaceLpjReceiptModal
        isOpen={Boolean(lpjOrder)}
        onClose={() => setLpjOrder(null)}
        order={lpjOrder}
        storeLogoUrl={lpjOrder?.storeLogoUrl}
        storeName={lpjOrder?.storeName || lpjOrder?.sellerPimpinan}
        commissionOrigin={lpjOrder?.commissionOrigin}
      />

      {lightboxProofUrl && (
        <div
          className="fixed inset-0 z-[1100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxProofUrl(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--border-main)]">
              <p className="text-xs font-black text-[var(--text-main)]">Bukti Pembayaran</p>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxProofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                >
                  <ExternalLink size={12} /> Buka Tab Baru
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxProofUrl(null)}
                  className="p-1 rounded-lg hover:bg-[var(--bg-app)] cursor-pointer text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  aria-label="Tutup pratinjau bukti"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="p-3 bg-black/90 flex items-center justify-center max-h-[78vh] overflow-auto">
              <img
                src={lightboxProofUrl}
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
