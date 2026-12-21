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
} from 'lucide-react';
import {
  collection,
  onSnapshot,
  query,
  orderBy,
  limit,
  where,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  getDoc,
} from 'firebase/firestore';
import { useSearchParams } from 'react-router-dom';
import { db, auth } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { isAdminOrDeveloper, isPROrAbove } from '../utils/rbac';
import { authFetch } from '../utils/authFetch';
import { cn } from '../lib/utils';
import { MarketplaceCheckoutModal } from '../components/marketplace/MarketplaceCheckoutModal';
import { MarketplacePaymentSettingsModal } from '../components/marketplace/MarketplacePaymentSettingsModal';
import { MarketplaceOrdersPanel } from '../components/marketplace/MarketplaceOrdersPanel';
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

const STATUS_OPTIONS: MarketplaceStatus[] = ['Tersedia', 'Pre-Order', 'Habis'];
const TINGKAT_OPTIONS: MarketplaceTingkat[] = ['PC', 'PAC', 'PK', 'PR'];
const BANOM_OPTIONS: MarketplaceBanom[] = ['IPNU', 'IPPNU', 'Bersama'];

const EMPTY_FORM = {
  title: '',
  category: 'Atribut & Seragam' as MarketplaceCategory,
  price: '',
  unit: 'pcs',
  stock: '',
  status: 'Tersedia' as MarketplaceStatus,
  description: '',
  imageUrl: '',
  sellerName: '',
  pimpinanName: '',
  tingkat: 'PAC' as MarketplaceTingkat,
  banom: 'Bersama' as MarketplaceBanom,
  whatsapp: '',
};

const isSafeImageUrl = isSafeHttpUrl;

export default function MarketplacePimpinan() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const isAdmin = isAdminOrDeveloper(role);
  const canSell = Boolean(user) && isPROrAbove(role);

  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'Semua' | MarketplaceCategory>('Semua');
  const [selectedTingkat, setSelectedTingkat] = useState<'Semua' | MarketplaceTingkat>('Semua');
  const [selectedBanom, setSelectedBanom] = useState<'Semua' | MarketplaceBanom>('Semua');
  const [sortBy, setSortBy] = useState<'terbaru' | 'termurah' | 'tertinggi'>('terbaru');

  const [selectedDetail, setSelectedDetail] = useState<MarketplaceItem | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MarketplaceItem | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MarketplaceItem | null>(null);

  // Payment Gateway & Orders State
  const [activeTab, setActiveTab] = useState<'katalog' | 'pesanan_saya' | 'pesanan_masuk'>('katalog');
  const [paymentConfig, setPaymentConfig] = useState<MarketplacePaymentConfig | null>(null);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayConfigStatus>({
    activeProvider: 'manual',
    providers: {
      midtrans: { configured: false, isProduction: false },
      xendit: { configured: false },
    },
  });
  const [myOrders, setMyOrders] = useState<MarketplaceOrder[]>([]);
  const [myOrdersLoading, setMyOrdersLoading] = useState(false);
  const [incomingOrders, setIncomingOrders] = useState<MarketplaceOrder[]>([]);
  const [incomingOrdersLoading, setIncomingOrdersLoading] = useState(false);
  const [checkoutItem, setCheckoutItem] = useState<MarketplaceItem | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<MarketplaceOrder | null>(null);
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

  // Handle redirect return from Midtrans/Xendit (?order=CC-MKT-...)
  useEffect(() => {
    const orderParam = searchParams.get('order');
    if (!orderParam || myOrders.length === 0) return;
    const found = myOrders.find((o) => o.orderId === orderParam);
    if (found) {
      setActiveTab('pesanan_saya');
      setCheckoutItem(null);
      setInvoiceOrder(found);
      setIsCheckoutOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('order');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, myOrders, setSearchParams]);

  const openCheckoutForItem = (item: MarketplaceItem) => {
    if (!user) {
      showToast('Silakan masuk terlebih dahulu untuk melakukan pembelian.', 'info');
      return;
    }
    if (item.status === 'Habis') {
      showToast('Produk ini sedang habis.', 'info');
      return;
    }
    setSelectedDetail(null);
    setInvoiceOrder(null);
    setCheckoutItem(item);
    setIsCheckoutOpen(true);
  };

  const openInvoiceForOrder = (order: MarketplaceOrder) => {
    setCheckoutItem(null);
    setInvoiceOrder(order);
    setIsCheckoutOpen(true);
  };

  const patchLocalOrder = (orderId: string, patch: Partial<MarketplaceOrder>) => {
    setMyOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, ...patch } : o)));
    setIncomingOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, ...patch } : o)));
  };

  const pendingBuyerCount = useMemo(
    () => myOrders.filter((o) => o.status === 'menunggu_pembayaran').length,
    [myOrders]
  );

  const pendingIncomingCount = useMemo(
    () =>
      incomingOrders.filter(
        (o) => o.status === 'menunggu_pembayaran' || o.status === 'menunggu_verifikasi'
      ).length,
    [incomingOrders]
  );

  const filteredItems = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const list = items.filter((item) => {
      if (selectedCategory !== 'Semua' && item.category !== selectedCategory) return false;
      if (selectedTingkat !== 'Semua' && item.tingkat !== selectedTingkat) return false;
      if (selectedBanom !== 'Semua' && item.banom !== selectedBanom) return false;
      if (!term) return true;
      return (
        item.title.toLowerCase().includes(term) ||
        item.pimpinanName.toLowerCase().includes(term) ||
        item.sellerName.toLowerCase().includes(term) ||
        item.category.toLowerCase().includes(term) ||
        (item.description || '').toLowerCase().includes(term)
      );
    });
    if (sortBy === 'termurah') return [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'tertinggi') return [...list].sort((a, b) => b.price - a.price);
    return [...list].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [items, searchTerm, selectedCategory, selectedTingkat, selectedBanom, sortBy]);

  const stats = useMemo(() => {
    const tersedia = items.filter((i) => i.status === 'Tersedia').length;
    const pimpinanCount = new Set(items.map((i) => i.pimpinanName.toLowerCase())).size;
    return { total: items.length, tersedia, pimpinanCount };
  }, [items]);

  const openCreateModal = () => {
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

    setEditingItem(null);
    setForm({
      ...EMPTY_FORM,
      sellerName: userData?.displayName || user?.displayName || '',
      pimpinanName: userData?.asalPimpinan || '',
      tingkat: defaultTingkat,
      banom: defaultBanom,
      whatsapp: userData?.phoneNumber || userData?.noHp || '',
    });
    setIsFormOpen(true);
  };

  const openEditModal = (item: MarketplaceItem) => {
    setEditingItem(item);
    setForm({
      title: item.title,
      category: item.category,
      price: String(item.price),
      unit: item.unit || 'pcs',
      stock: item.stock !== undefined ? String(item.stock) : '',
      status: item.status,
      description: item.description || '',
      imageUrl: item.imageUrl || '',
      sellerName: item.sellerName,
      pimpinanName: item.pimpinanName,
      tingkat: item.tingkat,
      banom: item.banom,
      whatsapp: item.whatsapp,
    });
    setIsFormOpen(true);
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
      const now = new Date().toISOString();
      const stockNum = form.stock.trim() === '' ? undefined : Math.max(0, Math.round(Number(form.stock)));
      const payload: Record<string, any> = {
        title: title.slice(0, 160),
        category: form.category,
        price,
        unit: form.unit.trim().slice(0, 40) || 'pcs',
        status: form.status,
        description: form.description.trim().slice(0, 2000),
        imageUrl: isSafeImageUrl(form.imageUrl) ? form.imageUrl.trim().slice(0, 1000) : '',
        sellerUid: editingItem ? editingItem.sellerUid : user.uid,
        sellerName: sellerName.slice(0, 140),
        pimpinanName: pimpinanName.slice(0, 180),
        tingkat: form.tingkat,
        banom: form.banom,
        whatsapp: waClean.slice(0, 30),
        createdAt: editingItem ? editingItem.createdAt : now,
        updatedAt: now,
      };
      if (stockNum !== undefined && Number.isFinite(stockNum)) {
        payload.stock = Math.min(100000, stockNum);
      }

      if (editingItem) {
        await updateDoc(doc(db, 'marketplace_items', editingItem.id), payload);
        showToast('Produk marketplace berhasil diperbarui.', 'success');
      } else {
        await addDoc(collection(db, 'marketplace_items'), payload);
        showToast('Produk berhasil ditambahkan ke Marketplace Pimpinan.', 'success');
      }
      setIsFormOpen(false);
      setEditingItem(null);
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

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'marketplace_items', deleteTarget.id));
      showToast('Produk berhasil dihapus.', 'success');
      if (selectedDetail?.id === deleteTarget.id) setSelectedDetail(null);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, `marketplace_items/${deleteTarget.id}`, auth);
      } catch {
        showToast('Gagal menghapus produk.', 'error');
      }
    } finally {
      setDeleteTarget(null);
    }
  };

  const buildOrderUrl = (item: MarketplaceItem) => {
    const wa = normalizeWhatsApp(item.whatsapp);
    const text = encodeURIComponent(
      `Assalamu'alaikum, saya tertarik memesan *${item.title}* (${formatRupiah(item.price)}${item.unit ? `/${item.unit}` : ''}) dari ${item.pimpinanName} melalui Marketplace Pimpinan Caruban Core. Apakah masih tersedia?`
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
          {isAdmin && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="h-10 px-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              title="Pengaturan Gateway Pembayaran"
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
          <p className="text-xl sm:text-2xl font-black text-emerald-500 tabular-nums mt-0.5">{stats.tersedia}</p>
        </div>
        <div className="p-3.5 sm:p-4">
          <p className="text-[11px] font-semibold text-[var(--text-muted)]">Unit Pimpinan</p>
          <p className="text-xl sm:text-2xl font-black tabular-nums mt-0.5">{stats.pimpinanCount}</p>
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
        </div>
      )}

      {activeTab === 'pesanan_saya' && user ? (
        <MarketplaceOrdersPanel
          mode="buyer"
          orders={myOrders}
          loading={myOrdersLoading}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
        />
      ) : activeTab === 'pesanan_masuk' && (canSell || isAdmin) ? (
        <MarketplaceOrdersPanel
          mode="seller"
          orders={incomingOrders}
          loading={incomingOrdersLoading}
          onOpenInvoice={openInvoiceForOrder}
          onOrderUpdated={patchLocalOrder}
        />
      ) : (
        <>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row gap-2.5 lg:items-center">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari atribut, buku, jasa desain, atau nama pimpinan..."
            className="w-full h-9 pl-9 pr-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value as 'Semua' | MarketplaceCategory)}
            aria-label="Filter Kategori"
            className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
          >
            <option value="Semua">Semua Kategori</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            value={selectedTingkat}
            onChange={(e) => setSelectedTingkat(e.target.value as 'Semua' | MarketplaceTingkat)}
            aria-label="Filter Tingkat Pimpinan"
            className="h-9 px-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] cursor-pointer"
          >
            <option value="Semua">Semua Tingkat</option>
            {TINGKAT_OPTIONS.map((t) => (
              <option key={t} value={t}>{t}</option>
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
              <option key={b} value={b}>{b}</option>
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
        </div>
      </div>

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
                ? 'Mulai tambahkan produk atribut, buku, merchandise, atau jasa dari pimpinan Anda.'
                : 'Produk dari unit usaha PC, PAC, PK, dan PR akan tampil di sini.'}
            </p>
          </div>
          {canSell && (
            <button
              type="button"
              onClick={openCreateModal}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={14} /> Tambah Produk Pertama
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredItems.map((item) => {
            const canManage = isAdmin || (user && item.sellerUid === user.uid);
            return (
              <div
                key={item.id}
                className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden flex flex-col hover:border-emerald-500/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => setSelectedDetail(item)}
                  className="aspect-[4/3] w-full bg-[var(--bg-app)] relative overflow-hidden flex items-center justify-center cursor-pointer"
                >
                  {isSafeImageUrl(item.imageUrl) ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package size={36} className="text-[var(--text-muted)] opacity-35" />
                  )}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1">
                    <span className="px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-bold backdrop-blur-sm">
                      {item.tingkat} · {item.banom}
                    </span>
                  </div>
                </button>

                <div className="p-4 flex-1 flex flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                      <Tag size={11} /> {item.category}
                    </span>
                    {renderStatusBadge(item.status)}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedDetail(item)}
                    className="text-left cursor-pointer"
                  >
                    <h3 className="text-sm font-bold text-[var(--text-main)] line-clamp-2 leading-snug hover:text-emerald-500 transition-colors">
                      {item.title}
                    </h3>
                  </button>

                  <div>
                    <p className="text-base font-black text-[var(--text-main)] tabular-nums">
                      {formatRupiah(item.price)}
                      {item.unit && (
                        <span className="text-[11px] font-medium text-[var(--text-muted)]">
                          {' '}/ {item.unit}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-1 truncate">
                      <Building2 size={11} className="shrink-0" />
                      <span className="truncate">{item.pimpinanName}</span>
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
      {selectedDetail && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelectedDetail(null)}
        >
          <div
            className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="aspect-[16/9] bg-[var(--bg-app)] relative flex items-center justify-center shrink-0">
              {isSafeImageUrl(selectedDetail.imageUrl) ? (
                <img
                  src={selectedDetail.imageUrl}
                  alt={selectedDetail.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package size={48} className="text-[var(--text-muted)] opacity-35" />
              )}
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="Tutup detail"
                className="absolute top-3 right-3 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-emerald-500">{selectedDetail.category}</span>
                {renderStatusBadge(selectedDetail.status)}
              </div>
              <h2 className="text-lg font-black text-[var(--text-main)]">{selectedDetail.title}</h2>
              <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatRupiah(selectedDetail.price)}
                {selectedDetail.unit && (
                  <span className="text-xs font-medium text-[var(--text-muted)]"> / {selectedDetail.unit}</span>
                )}
              </p>
              {selectedDetail.description && (
                <p className="text-xs text-[var(--text-muted)] leading-relaxed whitespace-pre-line">
                  {selectedDetail.description}
                </p>
              )}
              <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs space-y-1">
                <p className="font-bold text-[var(--text-main)]">{selectedDetail.pimpinanName}</p>
                <p className="text-[var(--text-muted)]">
                  Penjual: {selectedDetail.sellerName} · {selectedDetail.tingkat} · {selectedDetail.banom}
                </p>
                {selectedDetail.stock !== undefined && (
                  <p className="text-[var(--text-muted)]">Stok: {selectedDetail.stock}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectedDetail.status === 'Habis'}
                  onClick={() => openCheckoutForItem(selectedDetail)}
                  className={cn(
                    'flex-1 h-10 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors',
                    selectedDetail.status === 'Habis'
                      ? 'bg-[var(--bg-app)] text-[var(--text-muted)] cursor-not-allowed opacity-60'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  )}
                >
                  <ShoppingBag size={15} />
                  <span>{selectedDetail.status === 'Habis' ? 'Stok Habis' : 'Beli & Bayar Sekarang'}</span>
                </button>
                <a
                  href={buildOrderUrl(selectedDetail)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  <MessageCircle size={15} className="text-emerald-500" />
                  <span>Chat WA</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isFormOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsFormOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl shadow-2xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between">
              <h2 className="text-base font-black">
                {editingItem ? 'Edit Produk Marketplace' : 'Tambah Produk Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--bg-app)] text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 overflow-y-auto text-xs">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Nama Produk / Jasa *</label>
                <input
                  required
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Contoh: Jas Almamater IPNU Bordir"
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Kategori</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as MarketplaceCategory })}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Status Ketersediaan</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as MarketplaceStatus })}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Harga (Rp) *</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                    placeholder="75000"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Satuan</label>
                  <input
                    type="text"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    placeholder="pcs / paket"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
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
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Asal Pimpinan *</label>
                  <input
                    required
                    type="text"
                    value={form.pimpinanName}
                    onChange={(e) => setForm({ ...form, pimpinanName: e.target.value })}
                    placeholder="Contoh: PAC IPNU Kec. Weru"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Nama Penjual / PJ *</label>
                  <input
                    required
                    type="text"
                    value={form.sellerName}
                    onChange={(e) => setForm({ ...form, sellerName: e.target.value })}
                    placeholder="Nama penanggung jawab"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Tingkat</label>
                  <select
                    value={form.tingkat}
                    onChange={(e) => setForm({ ...form, tingkat: e.target.value as MarketplaceTingkat })}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {TINGKAT_OPTIONS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Banom</label>
                  <select
                    value={form.banom}
                    onChange={(e) => setForm({ ...form, banom: e.target.value as MarketplaceBanom })}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {BANOM_OPTIONS.map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">No. WhatsApp *</label>
                  <input
                    required
                    type="tel"
                    value={form.whatsapp}
                    onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                    placeholder="081234567890"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">URL Foto Produk (opsional)</label>
                <input
                  type="url"
                  value={form.imageUrl}
                  onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">Deskripsi Produk / Jasa</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Rincian ukuran, bahan, estimasi pengerjaan, atau ketentuan pemesanan..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="h-9 px-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Publikasikan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-black">Hapus Produk?</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Produk <strong className="text-[var(--text-main)]">{deleteTarget.title}</strong> akan dihapus permanen dari Marketplace Pimpinan.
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
        onClose={() => setIsCheckoutOpen(false)}
        item={checkoutItem}
        existingOrder={invoiceOrder}
        user={user}
        userData={userData}
        paymentConfig={paymentConfig}
        gatewayStatus={gatewayStatus}
        onOrderCreated={(newOrder) => {
          setMyOrders((prev) => [newOrder, ...prev.filter((o) => o.orderId !== newOrder.orderId)]);
        }}
        onOrderUpdated={patchLocalOrder}
      />

      {/* Admin Payment Gateway Settings Modal */}
      {isAdmin && user && (
        <MarketplacePaymentSettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          userUid={user.uid}
          currentConfig={paymentConfig}
          gatewayStatus={gatewayStatus}
          onSaved={(cfg) => setPaymentConfig(cfg)}
        />
      )}
    </div>
  );
}
