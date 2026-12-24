import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import {
  Link2,
  ExternalLink,
  Copy,
  Check,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  RefreshCw,
  Save,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Sparkles,
  Globe,
  QrCode,
  Download,
  Share2,
  Calendar,
  X,
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, auth } from '../../firebase';
import { handleFirestoreError, OperationType } from '../../utils/firebaseUtils';
import { authFetch } from '../../utils/authFetch';
import { useToast } from '../Toast';
import { safeLocalStorage } from '../../utils/safeStorage';
import { cn } from '../../lib/utils';
import {
  CollaboratedAgendaSummary,
  CollaboratedDiklatSummary,
  DEFAULT_LINKTREE_CONFIG,
  KaderisasiLinktreeConfig,
  LINKTREE_CATEGORIES,
  LINKTREE_DOC_ID,
  LINKTREE_DOC_PATH,
  LINKTREE_JENJANG_TAGS,
  LINKTREE_STORAGE_KEY,
  LinktreeButtonStyle,
  LinktreeCategory,
  LinktreeItem,
  LinktreeJenjangTag,
  LinktreeTheme,
  buildFirestoreLinktreePayload,
  buildKaderisasiWhatsappShareText,
  inferJenjangFromLink,
  isSafeExternalUrl,
  normalizeLinktreeConfig,
  normalizeUrlInput,
  syncInternalDiklatsAndAgendas,
} from '../../utils/kaderisasiLinktreeCollab';

export type {
  KaderisasiLinktreeConfig,
  LinktreeButtonStyle,
  LinktreeCategory,
  LinktreeItem,
  LinktreeJenjangTag,
  LinktreeTheme,
};

const THEME_STYLES: Record<
  LinktreeTheme,
  { label: string; swatch: string; cardBg: string; headerAccent: string; buttonClass: string; badgeClass: string }
> = {
  emerald: {
    label: 'Emerald NU',
    swatch: 'bg-emerald-600',
    cardBg: 'from-emerald-950/90 via-emerald-900/80 to-zinc-950 text-white border-emerald-500/30',
    headerAccent: 'ring-emerald-400/50 bg-emerald-500/20 text-emerald-100',
    buttonClass: 'bg-white/12 hover:bg-white/20 border-white/20 text-white',
    badgeClass: 'bg-emerald-400/20 text-emerald-200 border-emerald-300/25',
  },
  teal: {
    label: 'Teal Caruban',
    swatch: 'bg-teal-600',
    cardBg: 'from-teal-950/90 via-cyan-950/85 to-slate-950 text-white border-teal-500/30',
    headerAccent: 'ring-teal-400/50 bg-teal-500/20 text-teal-100',
    buttonClass: 'bg-white/12 hover:bg-white/20 border-white/20 text-white',
    badgeClass: 'bg-teal-400/20 text-teal-200 border-teal-300/25',
  },
  midnight: {
    label: 'Midnight',
    swatch: 'bg-zinc-900',
    cardBg: 'from-zinc-950 via-slate-900 to-zinc-950 text-white border-zinc-700/70',
    headerAccent: 'ring-zinc-500/50 bg-zinc-800 text-zinc-100',
    buttonClass: 'bg-zinc-800/90 hover:bg-zinc-700 border-zinc-600/60 text-white',
    badgeClass: 'bg-zinc-700/70 text-zinc-200 border-zinc-600/60',
  },
  amber: {
    label: 'Amber Khidmat',
    swatch: 'bg-amber-600',
    cardBg: 'from-amber-950/90 via-stone-900 to-zinc-950 text-white border-amber-500/30',
    headerAccent: 'ring-amber-400/50 bg-amber-500/20 text-amber-100',
    buttonClass: 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-300/25 text-amber-50',
    badgeClass: 'bg-amber-400/20 text-amber-200 border-amber-300/25',
  },
  rose: {
    label: 'Rose Pelajar',
    swatch: 'bg-rose-600',
    cardBg: 'from-rose-950/90 via-zinc-900 to-zinc-950 text-white border-rose-500/30',
    headerAccent: 'ring-rose-400/50 bg-rose-500/20 text-rose-100',
    buttonClass: 'bg-white/12 hover:bg-white/20 border-rose-200/25 text-white',
    badgeClass: 'bg-rose-400/20 text-rose-200 border-rose-300/25',
  },
};

interface KaderisasiLinktreeTabProps {
  canEdit: boolean;
  userUid?: string;
  sharedConfig?: KaderisasiLinktreeConfig;
  loadingShared?: boolean;
  onSaveConfig?: (nextConfig: KaderisasiLinktreeConfig) => Promise<boolean>;
  diklatList?: CollaboratedDiklatSummary[];
  kaderisasiAgendas?: CollaboratedAgendaSummary[];
  onSelectDiklat?: (diklatId: string) => void;
}

export const KaderisasiLinktreeTab: React.FC<KaderisasiLinktreeTabProps> = ({
  canEdit,
  userUid,
  sharedConfig,
  loadingShared,
  onSaveConfig,
  diklatList = [],
  kaderisasiAgendas = [],
  onSelectDiklat,
}) => {
  const { showToast } = useToast();
  const [localConfig, setLocalConfig] = useState<KaderisasiLinktreeConfig>(() => {
    if (sharedConfig) return sharedConfig;
    try {
      const cached = safeLocalStorage.getItem(LINKTREE_STORAGE_KEY);
      if (cached) return normalizeLinktreeConfig(JSON.parse(cached));
    } catch {
      // ignore invalid cache
    }
    return DEFAULT_LINKTREE_CONFIG;
  });

  const [localLoading, setLocalLoading] = useState(!sharedConfig);
  const [importUrl, setImportUrl] = useState(() => sharedConfig?.sourceUrl || '');
  const [isImporting, setIsImporting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showEditor, setShowEditor] = useState(false);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | LinktreeCategory>('Semua');
  const [jenjangFilter, setJenjangFilter] = useState<LinktreeJenjangTag>('Semua');
  const [copiedSource, setCopiedSource] = useState(false);
  const [copiedWa, setCopiedWa] = useState(false);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const [newLink, setNewLink] = useState<{
    label: string;
    url: string;
    description: string;
    category: LinktreeCategory;
    jenjang: LinktreeJenjangTag;
  }>({
    label: '',
    url: '',
    description: '',
    category: 'Pendaftaran',
    jenjang: 'Semua',
  });

  // Sync draft editor whenever parent sharedConfig loads/updates cleanly
  useEffect(() => {
    if (!sharedConfig) return;
    setLocalConfig(sharedConfig);
    setImportUrl(sharedConfig.sourceUrl || '');
    setLocalLoading(false);
  }, [sharedConfig]);

  // Fallback self-fetch if rendered standalone without sharedConfig
  useEffect(() => {
    if (sharedConfig) return;
    let cancelled = false;
    const load = async () => {
      try {
        const snap = await getDoc(doc(db, LINKTREE_DOC_PATH, LINKTREE_DOC_ID));
        if (!cancelled && snap.exists()) {
          const normalized = normalizeLinktreeConfig(snap.data());
          setLocalConfig(normalized);
          setImportUrl(normalized.sourceUrl || '');
          safeLocalStorage.setItem(LINKTREE_STORAGE_KEY, JSON.stringify(normalized));
        }
      } catch (err) {
        console.warn('Linktree config load notice:', err);
      } finally {
        if (!cancelled) setLocalLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [sharedConfig]);

  const config = localConfig;
  const loading = loadingShared !== undefined ? loadingShared : localLoading;

  const activeTheme = THEME_STYLES[config.theme] || THEME_STYLES.emerald;
  const buttonRadiusClass =
    config.buttonStyle === 'pill'
      ? 'rounded-full'
      : config.buttonStyle === 'soft'
        ? 'rounded-2xl border-dashed'
        : 'rounded-xl';

  const visibleLinks = useMemo(() => {
    return config.links.filter((item) => {
      if (!item.enabled || !isSafeExternalUrl(item.url)) return false;
      const matchCat = categoryFilter === 'Semua' || item.category === categoryFilter;
      const itemJenjang = inferJenjangFromLink(item);
      const matchJenjang =
        jenjangFilter === 'Semua' || itemJenjang === jenjangFilter || itemJenjang === 'Semua';
      return matchCat && matchJenjang;
    });
  }, [config.links, categoryFilter, jenjangFilter]);

  const availableCategories = useMemo(() => {
    const used = new Set<LinktreeCategory>();
    config.links.forEach((l) => {
      if (l.enabled) used.add(l.category);
    });
    return LINKTREE_CATEGORIES.filter((c) => used.has(c));
  }, [config.links]);

  const availableJenjangs = useMemo(() => {
    const used = new Set<LinktreeJenjangTag>();
    config.links.forEach((l) => {
      if (!l.enabled) return;
      const j = inferJenjangFromLink(l);
      if (j !== 'Semua') used.add(j);
    });
    return LINKTREE_JENJANG_TAGS.filter((j) => j !== 'Semua' && used.has(j));
  }, [config.links]);

  const internalOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://caruban.app';
  const hubShareUrl =
    config.sourceUrl && isSafeExternalUrl(config.sourceUrl)
      ? config.sourceUrl
      : `${internalOrigin}/kaderisasi?tab=linktree`;

  const handleImportFromLinktree = async () => {
    const target = importUrl.trim() || config.sourceUrl.trim();
    if (!target) {
      showToast('Masukkan URL Linktree (contoh: https://linktr.ee/namaakun) terlebih dahulu.', 'error');
      return;
    }
    setIsImporting(true);
    try {
      const res = await authFetch('/api/linktree/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.profile) {
        showToast(data?.error || 'Gagal menarik isi dari Linktree.', 'error');
        return;
      }
      const imported = data.profile;
      const importedLinks: LinktreeItem[] = Array.isArray(imported.links)
        ? imported.links.map((item: any) => ({
            ...item,
            jenjang: inferJenjangFromLink(item),
            sourceType: 'linktree' as const,
          }))
        : [];
      // Preserve existing Diklat/Agenda internal links when importing external Linktree
      const existingInternal = config.links.filter(
        (l) => l.sourceType === 'diklat' || l.sourceType === 'agenda'
      );
      const seenUrlSet = new Set(importedLinks.map((l) => l.url.trim().toLowerCase()));
      const mergedLinks = [
        ...existingInternal.filter((l) => !seenUrlSet.has(l.url.trim().toLowerCase())),
        ...importedLinks,
      ];

      const merged = normalizeLinktreeConfig({
        ...config,
        title: imported.title || config.title,
        handle: imported.handle || config.handle,
        bio: imported.bio || config.bio,
        sourceUrl: imported.sourceUrl || target,
        avatarUrl: imported.avatarUrl || config.avatarUrl,
        links: mergedLinks.length > 0 ? mergedLinks : config.links,
      });
      setLocalConfig(merged);
      setImportUrl(merged.sourceUrl);
      setShowEditor(true);
      if (importedLinks.length > 0) {
        showToast(
          `Berhasil menarik ${importedLinks.length} tautan dari Linktree. Klik "Simpan" untuk menerapkan ke seluruh tab Kaderisasi.`,
          'success'
        );
      } else {
        showToast(
          'Profil Linktree berhasil ditarik, tetapi belum ada tombol tautan publik yang terbaca. Anda dapat menambahkannya secara manual lalu klik "Simpan".',
          'info'
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghubungi server impor Linktree.', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  const handleSyncInternalKaderisasi = () => {
    const res = syncInternalDiklatsAndAgendas({
      config,
      diklats: diklatList,
      agendas: kaderisasiAgendas,
      origin: internalOrigin,
    });
    if (res.addedCount === 0) {
      showToast(
        diklatList.length === 0 && kaderisasiAgendas.length === 0
          ? 'Belum ada Diklat aktif (dengan Agenda QR) atau Agenda Kaderisasi yang siap disinkronkan.'
          : 'Semua Diklat aktif & Agenda Kaderisasi sudah ada di daftar Linktree.',
        'info'
      );
      return;
    }
    setLocalConfig(res.nextConfig);
    setShowEditor(true);
    showToast(
      `${res.addedCount} tautan Diklat/Agenda internal ditambahkan ke Linktree. Klik "Simpan" untuk menerbitkan.`,
      'success'
    );
  };

  const handleSave = async () => {
    if (!canEdit || !userUid) {
      showToast('Hanya Admin/Developer yang dapat menyimpan perubahan Linktree resmi.', 'error');
      return;
    }
    if (!config.title.trim()) {
      showToast('Judul profil Linktree wajib diisi.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      if (onSaveConfig) {
        const ok = await onSaveConfig(config);
        if (ok) {
          showToast('Linktree Kaderisasi berhasil disimpan & dikolaborasikan ke seluruh menu.', 'success');
        }
        return;
      }

      const payload = buildFirestoreLinktreePayload(config, userUid);
      await setDoc(doc(db, LINKTREE_DOC_PATH, LINKTREE_DOC_ID), payload);
      const savedConfig = normalizeLinktreeConfig(payload);
      setLocalConfig(savedConfig);
      safeLocalStorage.setItem(LINKTREE_STORAGE_KEY, JSON.stringify(savedConfig));
      showToast('Linktree Kaderisasi berhasil disimpan & disinkronkan.', 'success');
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `${LINKTREE_DOC_PATH}/${LINKTREE_DOC_ID}`, auth);
      } catch (formatted: any) {
        let msg = 'Gagal menyimpan Linktree Kaderisasi.';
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

  const handleAddLink = () => {
    const label = newLink.label.trim();
    const url = newLink.url.trim();
    if (!label || !url) {
      showToast('Label dan URL tautan wajib diisi.', 'error');
      return;
    }
    const normalizedUrl = normalizeUrlInput(url, internalOrigin);
    if (!isSafeExternalUrl(normalizedUrl)) {
      showToast('Format URL tautan tidak valid.', 'error');
      return;
    }
    setLocalConfig((prev) => ({
      ...prev,
      links: [
        ...prev.links,
        {
          id: `lt_${Date.now()}`,
          label: label.slice(0, 120),
          url: normalizedUrl.slice(0, 500),
          description: newLink.description.trim().slice(0, 160),
          category: newLink.category,
          enabled: true,
          jenjang: newLink.jenjang,
          sourceType: 'manual',
        },
      ],
    }));
    setNewLink({
      label: '',
      url: '',
      description: '',
      category: newLink.category,
      jenjang: 'Semua',
    });
  };

  const moveLink = (index: number, direction: -1 | 1) => {
    setLocalConfig((prev) => {
      const nextIdx = index + direction;
      if (nextIdx < 0 || nextIdx >= prev.links.length) return prev;
      const copy = [...prev.links];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return { ...prev, links: copy };
    });
  };

  const updateLinkField = <K extends keyof LinktreeItem>(
    index: number,
    field: K,
    value: LinktreeItem[K]
  ) => {
    setLocalConfig((prev) => {
      const copy = [...prev.links];
      copy[index] = { ...copy[index], [field]: value };
      return { ...prev, links: copy };
    });
  };

  const removeLink = (index: number) => {
    setLocalConfig((prev) => ({
      ...prev,
      links: prev.links.filter((_, idx) => idx !== index),
    }));
  };

  const handleCopySource = async () => {
    try {
      await navigator.clipboard.writeText(hubShareUrl);
      setCopiedSource(true);
      showToast('Tautan Hub Linktree berhasil disalin.', 'success');
      setTimeout(() => setCopiedSource(false), 2000);
    } catch {
      showToast('Gagal menyalin tautan.', 'error');
    }
  };

  const handleCopyWhatsappSummary = async () => {
    try {
      const text = buildKaderisasiWhatsappShareText({
        config,
        hubUrl: `${internalOrigin}/kaderisasi?tab=linktree`,
        sectionLabel: 'Direktori Resmi Pendaftaran, Modul & Info Kaderisasi',
      });
      await navigator.clipboard.writeText(text);
      setCopiedWa(true);
      showToast('Pesan informasi Linktree untuk WhatsApp berhasil disalin.', 'success');
      setTimeout(() => setCopiedWa(false), 2000);
    } catch {
      showToast('Gagal menyalin ringkasan WhatsApp.', 'error');
    }
  };

  const handleDownloadHubQrPng = () => {
    try {
      const svg = qrContainerRef.current?.querySelector('svg');
      if (!svg) return;
      const svgData = new XMLSerializer().serializeToString(svg);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const img = new Image();
      canvas.width = 600;
      canvas.height = 700;

      img.onload = () => {
        if (!ctx) return;
        ctx.fillStyle = '#064e3b';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('HUB LINKTREE KADERISASI', 300, 52);

        ctx.font = 'bold 15px sans-serif';
        ctx.fillStyle = '#a7f3d0';
        ctx.fillText(config.title.slice(0, 44), 300, 84);

        ctx.fillStyle = '#FFFFFF';
        if (typeof ctx.roundRect === 'function') {
          ctx.beginPath();
          ctx.roundRect(105, 118, 390, 390, 24);
          ctx.fill();
        } else {
          ctx.fillRect(105, 118, 390, 390);
        }
        ctx.drawImage(img, 135, 148, 330, 330);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText('PINDAI UNTUK PENDAFTARAN & MODUL DIKLAT', 300, 558);

        ctx.font = '12px monospace';
        ctx.fillStyle = '#6ee7b7';
        ctx.fillText(hubShareUrl.slice(0, 56), 300, 594);

        ctx.font = '12px sans-serif';
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText('Caruban CORE · PC IPNU IPPNU Kabupaten Cirebon', 300, 646);

        const a = document.createElement('a');
        a.download = `QR_Linktree_${(config.handle || 'kaderisasi').replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
        a.href = canvas.toDataURL('image/png');
        a.click();
        showToast('Gambar QR Hub Linktree berhasil diunduh.', 'success');
      };

      img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
    } catch {
      showToast('Gagal mengunduh QR Hub Linktree.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-[var(--text-main)] flex items-center gap-2">
            <Link2 size={18} className="text-emerald-500 shrink-0" />
            Hub Linktree Kaderisasi
          </h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            Terintegrasi langsung dengan Statistik Jenjang, Manajemen Diklat, Syahadah, dan RTL Kaderisasi.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopySource}
            className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 hover:bg-[var(--bg-card)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedSource ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
            <span>{copiedSource ? 'Tersalin' : 'Salin Link'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopyWhatsappSummary}
            className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 hover:border-emerald-500/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedWa ? <Check size={14} className="text-emerald-500" /> : <Share2 size={14} className="text-emerald-500" />}
            <span>{copiedWa ? 'WA Tersalin' : 'Info WA'}</span>
          </button>
          <button
            type="button"
            onClick={() => setIsQrModalOpen(true)}
            className="h-9 px-3 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 hover:border-emerald-500/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <QrCode size={14} className="text-emerald-500" />
            <span>QR Hub</span>
          </button>
          {config.sourceUrl && isSafeExternalUrl(config.sourceUrl) && (
            <a
              href={config.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 hover:bg-emerald-500/20 transition-colors whitespace-nowrap shrink-0"
            >
              <ExternalLink size={14} />
              <span>Buka Asli</span>
            </a>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowEditor((prev) => !prev)}
              className={cn(
                'h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0',
                showEditor
                  ? 'bg-emerald-600 text-white'
                  : 'border border-[var(--border-main)] bg-[var(--bg-app)] text-[var(--text-main)] hover:border-emerald-500/40'
              )}
            >
              <SlidersHorizontal size={14} />
              <span>{showEditor ? 'Tutup Editor' : 'Atur & Sinkron'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Split View: Live Linktree Preview + Optional Admin Customizer */}
      <div className={cn('grid gap-5 items-start', canEdit && showEditor ? 'lg:grid-cols-12' : 'grid-cols-1')}>
        {/* Live Interactive Linktree Card */}
        <div className={cn(canEdit && showEditor ? 'lg:col-span-5' : 'max-w-xl mx-auto w-full')}>
          <div
            className={cn(
              'rounded-3xl border bg-gradient-to-b p-6 sm:p-7 shadow-xl space-y-5',
              activeTheme.cardBg
            )}
          >
            {/* Profile Header */}
            <div className="flex flex-col items-center text-center space-y-2.5">
              {config.avatarUrl && isSafeExternalUrl(config.avatarUrl) ? (
                <img
                  src={config.avatarUrl}
                  alt={config.title}
                  referrerPolicy="no-referrer"
                  className={cn('w-20 h-20 rounded-full object-cover ring-4', activeTheme.headerAccent)}
                />
              ) : (
                <div
                  className={cn(
                    'w-20 h-20 rounded-full flex items-center justify-center ring-4 font-black text-2xl',
                    activeTheme.headerAccent
                  )}
                >
                  <Sparkles size={28} />
                </div>
              )}

              <div className="space-y-1">
                <h3 className="text-lg font-black tracking-tight leading-snug">{config.title}</h3>
                {config.handle && (
                  <p className="text-xs font-mono opacity-75">@{config.handle}</p>
                )}
                {config.bio && (
                  <p className="text-xs opacity-85 leading-relaxed max-w-sm mx-auto pt-0.5">
                    {config.bio}
                  </p>
                )}
              </div>
            </div>

            {/* Category Filter */}
            {availableCategories.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('Semua')}
                  className={cn(
                    'px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer',
                    categoryFilter === 'Semua'
                      ? 'bg-white text-zinc-900 border-white'
                      : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/15'
                  )}
                >
                  Semua
                </button>
                {availableCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={cn(
                      'px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer',
                      categoryFilter === cat
                        ? 'bg-white text-zinc-900 border-white'
                        : 'bg-white/10 text-white/80 border-white/15 hover:bg-white/15'
                    )}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {/* Jenjang Filter */}
            {availableJenjangs.length > 0 && (
              <div className="flex items-center justify-center gap-1 flex-wrap text-[10px]">
                <button
                  type="button"
                  onClick={() => setJenjangFilter('Semua')}
                  className={cn(
                    'px-2 py-0.5 rounded-md border font-semibold transition-colors cursor-pointer',
                    jenjangFilter === 'Semua'
                      ? 'bg-emerald-400 text-zinc-950 border-emerald-300'
                      : 'bg-white/5 text-white/75 border-white/15 hover:bg-white/10'
                  )}
                >
                  Semua Jenjang
                </button>
                {availableJenjangs.map((j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => setJenjangFilter(j)}
                    className={cn(
                      'px-2 py-0.5 rounded-md border font-semibold transition-colors cursor-pointer',
                      jenjangFilter === j
                        ? 'bg-emerald-400 text-zinc-950 border-emerald-300'
                        : 'bg-white/5 text-white/75 border-white/15 hover:bg-white/10'
                    )}
                  >
                    {j}
                  </button>
                ))}
              </div>
            )}

            {/* Links List */}
            <div className="space-y-2.5">
              {loading ? (
                <div className="py-8 text-center text-xs opacity-75">Memuat daftar tautan...</div>
              ) : visibleLinks.length === 0 ? (
                <div className="py-8 text-center text-xs opacity-75 border border-dashed border-white/20 rounded-2xl">
                  Belum ada tautan aktif pada filter ini.
                </div>
              ) : (
                visibleLinks.map((item) => {
                  const tagJenjang = inferJenjangFromLink(item);
                  const matchedDiklat =
                    item.linkedDiklatId && onSelectDiklat
                      ? diklatList.find((d) => d.id === item.linkedDiklatId)
                      : undefined;

                  return (
                    <div key={item.id} className="space-y-1">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(
                          'block w-full px-4 py-3.5 border transition-all group hover:scale-[1.01]',
                          buttonRadiusClass,
                          activeTheme.buttonClass
                        )}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 text-left">
                            <div className="text-[10px] font-semibold opacity-70 mb-0.5">
                              {item.category}
                              {tagJenjang !== 'Semua' ? ` · ${tagJenjang}` : ''}
                              {matchedDiklat ? ' · Terhubung Diklat' : ''}
                            </div>
                            <p className="text-sm font-bold leading-snug break-words">{item.label}</p>
                            {item.description && (
                              <p className="text-[11px] opacity-75 mt-0.5 line-clamp-2">
                                {item.description}
                              </p>
                            )}
                          </div>
                          <ExternalLink
                            size={15}
                            className="shrink-0 opacity-70 group-hover:opacity-100 transition-opacity"
                          />
                        </div>
                      </a>

                      {matchedDiklat && onSelectDiklat && (
                        <div className="flex justify-end px-1">
                          <button
                            type="button"
                            onClick={() => onSelectDiklat(matchedDiklat.id)}
                            className="text-[11px] font-semibold text-emerald-200/90 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Calendar size={11} />
                            <span>Buka Detail {matchedDiklat.namaDiklat} →</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {config.updatedAt && (
              <p className="text-[10px] text-center opacity-55 pt-1">
                Diperbarui{' '}
                {new Date(config.updatedAt).toLocaleDateString('id-ID', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </p>
            )}
          </div>
        </div>

        {/* Admin Importer & Customization Panel */}
        {canEdit && showEditor && (
          <div className="lg:col-span-7 space-y-4">
            {/* Auto Import from Linktree URL + Sync Internal Kaderisasi */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe size={16} className="text-emerald-500" />
                  <h3 className="text-sm font-bold text-[var(--text-main)]">
                    Impor Linktree &amp; Sinkronisasi Diklat Internal
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleSyncInternalKaderisasi}
                  className="h-8 px-3 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold inline-flex items-center gap-1.5 hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                >
                  <Calendar size={13} />
                  <span>Tarik Diklat &amp; Agenda Internal</span>
                </button>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Tempel alamat resmi <span className="font-mono">https://linktr.ee/...</span> untuk menyinkronkan profil Linktree, atau klik <strong>Tarik Diklat &amp; Agenda Internal</strong> agar kegiatan dari tab Manajemen Diklat &amp; Agenda otomatis muncul di Linktree.
              </p>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                  placeholder="https://linktr.ee/ipnuippnucirebon"
                  className="flex-1 h-10 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={handleImportFromLinktree}
                  className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw size={14} className={isImporting ? 'animate-spin' : ''} />
                  <span>{isImporting ? 'Menarik Data...' : 'Tarik Isi Linktree'}</span>
                </button>
              </div>
            </div>

            {/* Profile & Visual Style Settings */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3.5">
              <h3 className="text-sm font-bold text-[var(--text-main)]">
                Identitas &amp; Gaya Tampilan
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Judul Profil</label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => setLocalConfig({ ...config, title: e.target.value })}
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Handle (@)</label>
                  <input
                    type="text"
                    value={config.handle}
                    onChange={(e) => setLocalConfig({ ...config, handle: e.target.value.replace(/^@/, '') })}
                    placeholder="kaderisasi.cirebon"
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold text-[var(--text-muted)] block mb-1">Deskripsi / Bio</label>
                  <textarea
                    rows={2}
                    value={config.bio}
                    onChange={(e) => setLocalConfig({ ...config, bio: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">URL Linktree Sumber</label>
                  <input
                    type="url"
                    value={config.sourceUrl}
                    onChange={(e) => setLocalConfig({ ...config, sourceUrl: e.target.value })}
                    placeholder="https://linktr.ee/..."
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">URL Foto Profil (opsional)</label>
                  <input
                    type="url"
                    value={config.avatarUrl}
                    onChange={(e) => setLocalConfig({ ...config, avatarUrl: e.target.value })}
                    placeholder="https://..."
                    className="w-full h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-[var(--text-muted)]">Tema Warna</p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(Object.keys(THEME_STYLES) as LinktreeTheme[]).map((themeKey) => (
                      <button
                        key={themeKey}
                        type="button"
                        onClick={() => setLocalConfig({ ...config, theme: themeKey })}
                        title={THEME_STYLES[themeKey].label}
                        className={cn(
                          'w-7 h-7 rounded-full transition-transform cursor-pointer border-2',
                          THEME_STYLES[themeKey].swatch,
                          config.theme === themeKey
                            ? 'border-[var(--text-main)] scale-110'
                            : 'border-transparent opacity-75 hover:opacity-100'
                        )}
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-[var(--text-muted)]">Bentuk Tombol</p>
                  <div className="flex items-center gap-1 p-0.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                    {(
                      [
                        { id: 'rounded', label: 'Rounded' },
                        { id: 'pill', label: 'Pill' },
                        { id: 'soft', label: 'Garis' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setLocalConfig({ ...config, buttonStyle: s.id })}
                        className={cn(
                          'px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors',
                          config.buttonStyle === s.id
                            ? 'bg-emerald-600 text-white'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Links Editor */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[var(--text-main)]">
                  Daftar Tautan (<span className="tabular-nums">{config.links.length}</span>)
                </h3>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSave}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  <Save size={14} />
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan'}</span>
                </button>
              </div>

              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1 custom-scrollbar">
                {config.links.map((item, idx) => (
                  <div
                    key={item.id}
                    className={cn(
                      'p-3 rounded-xl border bg-[var(--bg-app)]/60 space-y-2',
                      item.enabled ? 'border-[var(--border-main)]' : 'border-dashed border-[var(--border-main)] opacity-60'
                    )}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) => updateLinkField(idx, 'label', e.target.value)}
                        placeholder="Judul tombol tautan"
                        className="sm:col-span-2 h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] font-semibold"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updateLinkField(idx, 'category', e.target.value as LinktreeCategory)
                        }
                        className="h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                      >
                        {LINKTREE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                      <select
                        value={item.jenjang || 'Semua'}
                        onChange={(e) =>
                          updateLinkField(idx, 'jenjang', e.target.value as LinktreeJenjangTag)
                        }
                        className="h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]"
                        title="Target Jenjang Kaderisasi"
                      >
                        {LINKTREE_JENJANG_TAGS.map((j) => (
                          <option key={j} value={j}>{j === 'Semua' ? 'Semua Jenjang' : j}</option>
                        ))}
                      </select>
                      <input
                        type="url"
                        value={item.url}
                        onChange={(e) => updateLinkField(idx, 'url', e.target.value)}
                        placeholder="https://..."
                        className="sm:col-span-4 h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)] font-mono text-[11px]"
                      />
                      <input
                        type="text"
                        value={item.description || ''}
                        onChange={(e) => updateLinkField(idx, 'description', e.target.value)}
                        placeholder="Keterangan singkat (opsional)"
                        className="sm:col-span-4 h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] text-[11px]"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {item.linkedDiklatId
                          ? 'Terhubung ke Diklat internal'
                          : item.sourceType === 'agenda'
                            ? 'Dari Agenda Kaderisasi'
                            : item.sourceType === 'linktree'
                              ? 'Diimpor dari Linktree'
                              : 'Tautan Manual'}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateLinkField(idx, 'enabled', !item.enabled)}
                          title={item.enabled ? 'Sembunyikan tautan' : 'Tampilkan tautan'}
                          className="p-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                        >
                          {item.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLink(idx, -1)}
                          disabled={idx === 0}
                          title="Geser ke atas"
                          className="p-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveLink(idx, 1)}
                          disabled={idx === config.links.length - 1}
                          title="Geser ke bawah"
                          className="p-1.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:text-[var(--text-main)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLink(idx)}
                          title="Hapus tautan"
                          className="p-1.5 rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add New Link Row */}
              <div className="pt-3 border-t border-[var(--border-main)] space-y-2">
                <p className="text-[11px] font-bold text-[var(--text-muted)]">Tambah Tautan Baru</p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                  <input
                    type="text"
                    value={newLink.label}
                    onChange={(e) => setNewLink({ ...newLink, label: e.target.value })}
                    placeholder="Contoh: Juknis LAKMUD 2026"
                    className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                  <select
                    value={newLink.category}
                    onChange={(e) =>
                      setNewLink({ ...newLink, category: e.target.value as LinktreeCategory })
                    }
                    className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {LINKTREE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={newLink.jenjang}
                    onChange={(e) =>
                      setNewLink({ ...newLink, jenjang: e.target.value as LinktreeJenjangTag })
                    }
                    className="h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  >
                    {LINKTREE_JENJANG_TAGS.map((j) => (
                      <option key={j} value={j}>{j === 'Semua' ? 'Semua Jenjang' : j}</option>
                    ))}
                  </select>
                  <input
                    type="url"
                    value={newLink.url}
                    onChange={(e) => setNewLink({ ...newLink, url: e.target.value })}
                    placeholder="https://..."
                    className="sm:col-span-4 h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                  <input
                    type="text"
                    value={newLink.description}
                    onChange={(e) => setNewLink({ ...newLink, description: e.target.value })}
                    placeholder="Deskripsi singkat (opsional)"
                    className="sm:col-span-2 h-9 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-main)]"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    className="sm:col-span-2 h-9 px-4 rounded-xl bg-[var(--bg-app)] hover:bg-emerald-500/10 border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Tambah Tautan</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* QR Code & WhatsApp Share Modal */}
      {isQrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-main)] bg-[var(--bg-app)]/40">
              <div className="flex items-center gap-2.5 min-w-0">
                <QrCode size={18} className="text-emerald-500 shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-[var(--text-main)]">
                    QR Hub Linktree Kaderisasi
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    Cocok dicetak pada pamflet &amp; spanduk kegiatan diklat
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsQrModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 flex flex-col items-center text-center space-y-4">
              <div
                ref={qrContainerRef}
                className="p-4 bg-white rounded-3xl border-4 border-emerald-500/35 shadow-lg"
              >
                <QRCode value={hubShareUrl} size={210} level="M" fgColor="#022c22" />
              </div>

              <div className="space-y-1 max-w-full">
                <p className="text-sm font-bold text-[var(--text-main)]">{config.title}</p>
                <p className="text-[11px] font-mono text-[var(--text-muted)] break-all">
                  {hubShareUrl}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 w-full pt-2 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={handleCopySource}
                  className="py-2.5 px-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold text-[var(--text-main)] inline-flex items-center justify-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                >
                  {copiedSource ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                  <span>Salin</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyWhatsappSummary}
                  className="py-2.5 px-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold text-[var(--text-main)] inline-flex items-center justify-center gap-1.5 hover:border-emerald-500/40 cursor-pointer"
                >
                  <Share2 size={14} className="text-emerald-500" />
                  <span>Info WA</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHubQrPng}
                  className="py-2.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download size={14} />
                  <span>Unduh PNG</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default KaderisasiLinktreeTab;
