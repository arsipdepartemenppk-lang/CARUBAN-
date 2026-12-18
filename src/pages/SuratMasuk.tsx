import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  FileText, Plus, Search, Download, Trash2, Edit2, 
  Calendar, CheckCircle, X, Eye, Upload, Camera, Send, Mail, Star
} from 'lucide-react';
import { collection, query, orderBy, where, addDoc, updateDoc, deleteDoc, doc, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationFooter } from '../components/PaginationFooter';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import * as XLSX from 'xlsx';
import { DocumentScanner } from '../components/DocumentScanner';
import { uploadDocumentFile } from '../utils/uploadUtils';
import { FilePreviewModal, getDownloadHref } from '../components/FilePreviewModal';
import { formatDisplayDate } from '../utils/dateUtils';
import {
  sendSuratMasukNewNotification,
  sendSuratReviewNotification,
} from '../utils/adminNotificationService';
import { isAdminOrDeveloper } from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { useFavorites } from '../hooks/useFavorites';
import { downloadAuthenticatedFile } from '../utils/safeDownload';
import { downloadSuratSummaryPdf } from '../utils/letterPdfExport';
import { buildFavoriteRoute } from '../utils/favoriteNavigation';
import {
  deletePublicVerificationRecord,
  syncPublicVerificationRecord,
} from '../utils/publicVerification';

export interface SuratMasukItem {
  id: string;
  nomorSurat: string;
  tanggalSurat: string;
  tanggalTerima: string;
  asalSurat: string;
  perihal: string;
  disposisi?: string;
  status: 'Diterima' | 'Ditolak' | 'Revisi' | 'Diproses' | 'Diarsipkan';
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  emailPengirim?: string;
  noHpPengirim?: string;
  alasanCatatan?: string;
  createdBy?: string;
  createdAt?: string;
}

export const SuratMasuk: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, role } = useFirebase();
  const { activeWorkspace, capability, recordWorkspaceAudit } = useWorkspace();
  const { showToast } = useToast();
  const { isFavorite, toggleFavorite } = useFavorites();
  const isGlobalAdmin = isAdminOrDeveloper(role);
  const canEditDatabase = isGlobalAdmin || (capability.isWorkspaceMode && capability.canManageLettersLockedTier);
  const [suratList, setSuratList] = useState<SuratMasukItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'favorite'>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [detailSurat, setDetailSurat] = useState<SuratMasukItem | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    fileUrl: string;
    fileName?: string;
    fileType?: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Status Review & Notification Modal state
  const [reviewItem, setReviewItem] = useState<SuratMasukItem | null>(null);
  const [reviewStatus, setReviewStatus] = useState<'Diterima' | 'Ditolak' | 'Revisi'>('Diterima');
  const [reviewEmail, setReviewEmail] = useState('');
  const [reviewPhone, setReviewPhone] = useState('');
  const [reviewAlasan, setReviewAlasan] = useState('');
  const [isSendingReview, setIsSendingReview] = useState(false);
  const [pendingExternalReview, setPendingExternalReview] = useState<{
    nomorSurat: string;
    waUrl?: string;
    mailtoUrl?: string;
  } | null>(null);

  const [formData, setFormData] = useState<{
    nomorSurat: string;
    tanggalSurat: string;
    tanggalTerima: string;
    asalSurat: string;
    perihal: string;
    disposisi: string;
    status: SuratMasukItem['status'];
    fileUrl: string;
    fileName: string;
    fileType: string;
    emailPengirim: string;
    noHpPengirim: string;
    alasanCatatan: string;
  }>({
    nomorSurat: '',
    tanggalSurat: new Date().toISOString().slice(0, 10),
    tanggalTerima: new Date().toISOString().slice(0, 10),
    asalSurat: '',
    perihal: '',
    disposisi: 'Ketua Cabang / Sekretaris',
    status: 'Diterima',
    fileUrl: '',
    fileName: '',
    fileType: '',
    emailPengirim: '',
    noHpPengirim: '',
    alasanCatatan: ''
  });

  const loadSuratPage = async (reset: boolean) => {
    if (reset) {
      setLoading(true);
    } else {
      if (!lastDoc || loadingMore) return;
      setLoadingMore(true);
    }

    try {
      const isPersonalPrOrAbove = ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'].includes(role || '');
      const useWorkspaceScope = ((capability.isWorkspaceMode && !isGlobalAdmin) || !isPersonalPrOrAbove) && Boolean(activeWorkspace?.id);
      const baseQuery =
        useWorkspaceScope && activeWorkspace?.id
          ? query(
              collection(db, 'suratMasuk'),
              where('workspace_id', '==', activeWorkspace.id),
              orderBy('tanggalTerima', 'desc')
            )
          : query(collection(db, 'suratMasuk'), orderBy('tanggalTerima', 'desc'));

      if (reset) {
        const count = await safeGetCountFromServer(baseQuery);
        setTotalCount(count);
      }

      const page = await fetchFirestorePage<SuratMasukItem>(
        baseQuery,
        (d) => ({ id: d.id, ...d.data() } as SuratMasukItem),
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setSuratList((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        const deduped = Array.from(new Map(merged.map((item) => [item.id, item])).values());
        deduped.sort((a, b) => String(b.tanggalTerima || '').localeCompare(String(a.tanggalTerima || '')));
        return deduped;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('Error fetching suratMasuk:', err);
      showToast('Gagal memuat surat masuk', 'error');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadSuratPage(true);
  }, [role, activeWorkspace?.id, capability.isWorkspaceMode, isGlobalAdmin]);

  // Auto-open starred or deep-linked surat masuk (?open=<id>)
  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId || loading || suratList.length === 0) return;
    const found = suratList.find((item) => item.id === openId);
    if (found) {
      if (found.fileUrl) {
        setPreviewDoc({
          fileUrl: found.fileUrl,
          fileName: found.fileName,
          fileType: found.fileType,
          title: `Surat Masuk • ${found.nomorSurat}`,
          subtitle: found.asalSurat,
        });
      } else {
        setDetailSurat(found);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('open');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, suratList, loading]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat meninjau atau mengubah status surat.', 'error');
      return;
    }
    if (!reviewItem) return;
    if (!reviewAlasan.trim()) {
      showToast('Wajib menyertakan alasan/catatan peninjauan', 'error');
      return;
    }

    setIsSendingReview(true);
    try {
      // 1. Update status, email, and WA phone in Firestore
      await updateDoc(doc(db, 'suratMasuk', reviewItem.id), {
        status: reviewStatus,
        emailPengirim: reviewEmail,
        noHpPengirim: reviewPhone,
        alasanCatatan: reviewAlasan,
        updatedAt: new Date().toISOString()
      });

      if (user?.uid) {
        void syncPublicVerificationRecord({
          source: 'suratMasuk',
          jenisSurat: 'Surat Masuk',
          nomorSurat: reviewItem.nomorSurat,
          perihal: reviewItem.perihal || '-',
          tujuan: reviewItem.asalSurat,
          tanggal: reviewItem.tanggalSurat || reviewItem.tanggalTerima,
          status: reviewStatus,
          penandatangan: reviewItem.disposisi || 'Sekretariat Cabang',
          sourceDocId: reviewItem.id,
          workspace_id: (reviewItem as any).workspace_id || activeWorkspace?.id,
          updatedBy: user.uid,
        });
      }

      // 2. Dispatch in-app, optional email (SMTP / mailto fallback), and WhatsApp notification to sender
      const targetSenderUid =
        reviewItem.createdBy && reviewItem.createdBy !== 'system'
          ? reviewItem.createdBy
          : undefined;

      const result = await sendSuratReviewNotification({
        status: reviewStatus,
        nomorSurat: reviewItem.nomorSurat,
        perihal: reviewItem.perihal,
        emailPengirim: reviewEmail || undefined,
        noHpPengirim: reviewPhone || undefined,
        targetUserId: targetSenderUid,
        namaPengirim: reviewItem.asalSurat,
        alasan: reviewAlasan,
        createdBy: user?.uid || 'system',
      });

      const channels: string[] = ['notifikasi aplikasi'];
      if (result.emailSent) channels.push('email SMTP');
      if (result.whatsappSent) channels.push('WhatsApp');

      const needsWaFallback = !result.whatsappSent && Boolean(result.waUrl);
      const needsMailFallback = !result.emailSent && Boolean(result.mailtoUrl);

      if (needsWaFallback || needsMailFallback) {
        setPendingExternalReview({
          nomorSurat: reviewItem.nomorSurat,
          waUrl: needsWaFallback ? result.waUrl : undefined,
          mailtoUrl: needsMailFallback ? result.mailtoUrl : undefined,
        });
      } else {
        setPendingExternalReview(null);
      }

      showToast(
        `Status "${reviewStatus}" disimpan & dikirim via ${channels.join(' + ')}.${
          needsMailFallback ? ' (Tautan email manual siap)' : ''
        }`,
        'success'
      );
      setReviewItem(null);
      await loadSuratPage(true);
    } catch (err: any) {
      showToast('Gagal mengirim notifikasi peninjauan: ' + err.message, 'error');
    } finally {
      setIsSendingReview(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mencatat atau mengubah surat masuk.', 'error');
      return;
    }
    if (!formData.nomorSurat.trim() || !formData.asalSurat.trim()) {
      showToast('Nomor surat dan asal surat wajib diisi', 'error');
      return;
    }

    try {
      const workspaceMeta = activeWorkspace?.id
        ? { workspace_id: activeWorkspace.id, tingkatan: activeWorkspace.tingkatan, banom: activeWorkspace.banom }
        : {};
      if (editingId) {
        await updateDoc(doc(db, 'suratMasuk', editingId), {
          ...formData,
          ...workspaceMeta,
          updatedAt: new Date().toISOString()
        });
        if (user?.uid) {
          void syncPublicVerificationRecord({
            source: 'suratMasuk',
            jenisSurat: 'Surat Masuk',
            nomorSurat: formData.nomorSurat,
            perihal: formData.perihal || '-',
            tujuan: formData.asalSurat,
            tanggal: formData.tanggalSurat || formData.tanggalTerima,
            status: formData.status,
            penandatangan: formData.disposisi || 'Sekretariat Cabang',
            sourceDocId: editingId,
            workspace_id: activeWorkspace?.id,
            updatedBy: user.uid,
          });
        }
        await recordWorkspaceAudit(
          'SURAT_MASUK_UPDATED',
          `Memperbarui surat masuk no. ${formData.nomorSurat} (${formData.perihal}).`,
          'suratMasuk',
          editingId
        );
        showToast('Data surat masuk diperbarui', 'success');
      } else {
        const added = await addDoc(collection(db, 'suratMasuk'), {
          ...formData,
          ...workspaceMeta,
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || 'system'
        });
        if (user?.uid) {
          void syncPublicVerificationRecord({
            source: 'suratMasuk',
            jenisSurat: 'Surat Masuk',
            nomorSurat: formData.nomorSurat,
            perihal: formData.perihal || '-',
            tujuan: formData.asalSurat,
            tanggal: formData.tanggalSurat || formData.tanggalTerima,
            status: formData.status,
            penandatangan: formData.disposisi || 'Sekretariat Cabang',
            sourceDocId: added.id,
            workspace_id: activeWorkspace?.id,
            updatedBy: user.uid,
          });
        }
        await recordWorkspaceAudit(
          'SURAT_MASUK_CREATED',
          `Mencatat surat masuk baru no. ${formData.nomorSurat} dari ${formData.asalSurat}.`,
          'suratMasuk',
          added.id
        );
        sendSuratMasukNewNotification({
          nomorSurat: formData.nomorSurat,
          asalSurat: formData.asalSurat,
          perihal: formData.perihal,
          createdBy: user?.uid || 'system',
          senderName: user?.displayName || formData.asalSurat,
          senderRole: role || 'PC',
        }).catch(() => {});
        showToast('Surat masuk baru berhasil dicatat', 'success');
      }
      setIsModalOpen(false);
      setEditingId(null);
      await loadSuratPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan: ' + err.message, 'error');
    }
  };

  const handleDelete = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus surat masuk.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    if (!deleteConfirmId) return;
    try {
      const targetItem = suratList.find((item) => item.id === deleteConfirmId);
      await deleteDoc(doc(db, 'suratMasuk', deleteConfirmId));
      if (targetItem?.nomorSurat) {
        void deletePublicVerificationRecord(targetItem.nomorSurat);
      }
      showToast('Surat berhasil dihapus', 'success');
      setDeleteConfirmId(null);
      await loadSuratPage(true);
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };

  const handleScanUpload = async (blob: Blob) => {
    if (!user) return;
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadDocumentFile(blob, 'surat_masuk', user.uid, (progress) => {
        setUploadProgress(progress);
      });
      setFormData(prev => ({
        ...prev,
        fileUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileType: uploaded.fileType
      }));
      showToast('Scan dokumen berhasil diunggah', 'success');
    } catch (err: any) {
      showToast('Gagal mengunggah scan: ' + err.message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    if (file.size > 25 * 1024 * 1024) {
      showToast('Ukuran file maksimal 25 MB', 'error');
      e.target.value = '';
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadDocumentFile(file, 'surat_masuk', user.uid, (progress) => {
        setUploadProgress(progress);
      });
      setFormData(prev => ({
        ...prev,
        fileUrl: uploaded.url,
        fileName: uploaded.fileName,
        fileType: uploaded.fileType
      }));
      showToast(`File "${uploaded.fileName}" berhasil diunggah`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Gagal mengunggah file surat', 'error');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleExport = () => {
    const exportData = suratList.map(s => ({
      'Nomor Surat': s.nomorSurat,
      'Tanggal Surat': s.tanggalSurat,
      'Tanggal Terima': s.tanggalTerima,
      'Asal Surat / Pengirim': s.asalSurat,
      'Perihal': s.perihal,
      'Email Pengirim': s.emailPengirim || '-',
      'Alasan / Catatan Peninjauan': s.alasanCatatan || '-',
      'Disposisi': s.disposisi || '-',
      'Status': s.status
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Surat Masuk');
    XLSX.writeFile(wb, `Buku_Agenda_Surat_Masuk_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Buku agenda surat masuk diunduh', 'success');
  };

  const favoriteCount = suratList.filter((s) => isFavorite('surat_masuk', s.id)).length;

  const filtered = suratList.filter(s => {
    const matchSearch =
      s.nomorSurat.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.asalSurat.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.perihal.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (s.emailPengirim && s.emailPengirim.toLowerCase().includes(searchTerm.toLowerCase()));
    const matchFavorite = filterMode === 'all' || isFavorite('surat_masuk', s.id);
    return matchSearch && matchFavorite;
  });

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <FileText className="text-teal-600 dark:text-teal-400" />
            Buku Agenda Surat Masuk
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Arsip &amp; disposisi surat masuk.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <Download size={16} className="text-teal-600 dark:text-teal-400" />
            Export Excel
          </button>

          {canEditDatabase && (
            <button
              onClick={() => {
                setEditingId(null);
                setFormData({
                  nomorSurat: '',
                  tanggalSurat: new Date().toISOString().slice(0, 10),
                  tanggalTerima: new Date().toISOString().slice(0, 10),
                  asalSurat: '',
                  perihal: '',
                  disposisi: 'Ketua Cabang / Sekretaris',
                  status: 'Diterima',
                  fileUrl: '',
                  fileName: '',
                  fileType: '',
                  emailPengirim: '',
                  noHpPengirim: '',
                  alasanCatatan: ''
                });
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
            >
              <Plus size={16} /> Catat Surat Masuk
            </button>
          )}
        </div>
      </div>

      {pendingExternalReview && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-emerald-400">
            Notifikasi status surat <strong>{pendingExternalReview.nomorSurat}</strong> siap diteruskan secara manual ke pengirim.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {pendingExternalReview.waUrl && (
              <a
                href={pendingExternalReview.waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                Kirim via WhatsApp
              </a>
            )}
            {pendingExternalReview.mailtoUrl && (
              <a
                href={pendingExternalReview.mailtoUrl}
                className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Mail size={13} /> Kirim via Email
              </a>
            )}
            <button
              type="button"
              onClick={() => setPendingExternalReview(null)}
              className="p-1 text-zinc-400 hover:text-white"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {!canEditDatabase && (
        <ReadOnlyBanner role={role} moduleName="Buku Agenda Surat Masuk" />
      )}

      {/* Search Bar & Favorite Filter */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari nomor surat, pengirim, email, atau perihal..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/50"
          />
        </div>

        <div className="inline-flex items-center p-1 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] self-start md:self-auto">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer',
              filterMode === 'all'
                ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Semua ({suratList.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('favorite')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer',
              filterMode === 'favorite'
                ? 'bg-amber-500/15 text-amber-500 border border-amber-500/30 shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Star size={13} className={filterMode === 'favorite' ? 'fill-amber-500 text-amber-500' : ''} />
            <span>Favorite ({favoriteCount})</span>
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                <th className="py-4 px-6">Nomor & Tanggal</th>
                <th className="py-4 px-6">Asal Surat & Email Pengirim</th>
                <th className="py-4 px-6">Perihal</th>
                <th className="py-4 px-6">Status & Catatan Alasan</th>
                <th className="py-4 px-6 text-right">Aksi & Notifikasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="w-8 h-8 border-3 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat arsip surat masuk...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    Tidak ada surat masuk yang sesuai pencarian.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--bg-app)]/40 transition-colors group">
                    <td className="py-4 px-6">
                      <span className="font-mono font-bold text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded text-[11px]">
                        {s.nomorSurat}
                      </span>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-1">
                        <Calendar size={11} /> Terima: {formatDisplayDate(s.tanggalTerima)}
                      </p>
                    </td>

                    <td className="py-4 px-6">
                      <p className="font-bold text-[var(--text-main)]">{s.asalSurat}</p>
                      {s.emailPengirim && (
                        <p className="text-[10px] text-zinc-400 flex items-center gap-1 font-mono mt-0.5">
                          <Mail size={10} className="text-teal-400" /> {s.emailPengirim}
                        </p>
                      )}
                    </td>

                    <td className="py-4 px-6 text-[var(--text-main)]">
                      <p className="line-clamp-2">{s.perihal}</p>
                    </td>

                    <td className="py-4 px-6">
                      <span className={cn(
                        "px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase inline-block mb-1",
                        s.status === 'Diterima' ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30" :
                        s.status === 'Ditolak' ? "bg-rose-500/20 text-rose-400 border border-rose-500/30" :
                        s.status === 'Revisi' ? "bg-amber-500/20 text-amber-400 border border-amber-500/30" :
                        s.status === 'Diarsipkan' ? "bg-emerald-500/10 text-emerald-300 border border-emerald-500/20" :
                        "bg-teal-500/10 text-teal-400 border border-teal-500/20"
                      )}>
                        {s.status}
                      </span>
                      {s.alasanCatatan && (
                        <p className="text-[10px] text-zinc-300 bg-black/30 p-1.5 rounded-lg border border-zinc-800 line-clamp-2">
                          Catatan: {s.alasanCatatan}
                        </p>
                      )}
                      <p className="text-[9.5px] text-[var(--text-muted)] mt-0.5">Disposisi: {s.disposisi || '-'}</p>
                    </td>

                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const added = await toggleFavorite({
                              itemId: s.id,
                              type: 'surat_masuk',
                              title: s.perihal || s.nomorSurat,
                              subtitle: `${s.nomorSurat} • ${s.asalSurat}`,
                              route: buildFavoriteRoute('/surat-masuk', s.id),
                              fileUrl: s.fileUrl,
                              fileName: s.fileName,
                              fileType: s.fileType,
                            });
                            showToast(
                              added
                                ? 'Surat ditambahkan ke Favorite'
                                : 'Surat dihapus dari Favorite',
                              'success'
                            );
                          }}
                          className={cn(
                            'p-2 rounded-xl border transition-colors cursor-pointer',
                            isFavorite('surat_masuk', s.id)
                              ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                              : 'bg-[var(--bg-app)] border-transparent text-[var(--text-muted)] hover:text-amber-500'
                          )}
                          title={isFavorite('surat_masuk', s.id) ? 'Hapus dari Favorite' : 'Tandai Favorite'}
                        >
                          <Star
                            size={14}
                            className={isFavorite('surat_masuk', s.id) ? 'fill-amber-500 text-amber-500' : ''}
                          />
                        </button>
                        {canEditDatabase && (
                          <button
                            onClick={() => {
                              setReviewItem(s);
                              setReviewStatus(s.status === 'Ditolak' ? 'Ditolak' : s.status === 'Revisi' ? 'Revisi' : 'Diterima');
                              setReviewEmail(s.emailPengirim || '');
                              setReviewPhone(s.noHpPengirim || '');
                              setReviewAlasan(s.alasanCatatan || '');
                            }}
                            className="px-2.5 py-1.5 rounded-xl bg-teal-600/20 hover:bg-teal-600 text-teal-300 hover:text-white border border-teal-500/30 text-[10px] font-bold flex items-center gap-1 transition-all"
                            title="Tinjau Status & Kirim Notifikasi (Diterima / Ditolak / Revisi)"
                          >
                            <Send size={12} />
                            <span className="hidden sm:inline">Kirim Notif</span>
                          </button>
                        )}

                        {s.fileUrl ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  fileUrl: s.fileUrl!,
                                  fileName: s.fileName,
                                  fileType: s.fileType,
                                  title: `Surat Masuk • ${s.nomorSurat}`,
                                  subtitle: s.asalSurat
                                })
                              }
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Lihat / Pratinjau File Surat"
                            >
                              <Eye size={13} />
                              <span className="hidden sm:inline">Pratinjau</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                downloadAuthenticatedFile(
                                  getDownloadHref(s.fileUrl!),
                                  s.fileName || `Surat_Masuk_${s.nomorSurat}`,
                                  s.fileType
                                ).catch(() => {
                                  const fname = downloadSuratSummaryPdf({
                                    jenis: 'Surat Masuk',
                                    nomorSurat: s.nomorSurat,
                                    tanggalUtamaLabel: 'Tanggal Surat',
                                    tanggalUtamaValue: formatDisplayDate(s.tanggalSurat),
                                    tanggalSekunderLabel: 'Tanggal Diterima',
                                    tanggalSekunderValue: formatDisplayDate(s.tanggalTerima),
                                    pihakLabel: 'Asal Surat / Pengirim',
                                    pihakValue: s.asalSurat,
                                    perihal: s.perihal,
                                    status: s.status,
                                    keteranganLabel: 'Disposisi',
                                    keteranganValue: s.disposisi || '-',
                                    catatan: s.alasanCatatan,
                                    emailPengirim: s.emailPengirim,
                                  });
                                  showToast(`Lampiran lama tidak ditemukan; ringkasan arsip ${fname} diunduh.`, 'info');
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-teal-500/40 hover:text-teal-400 text-[10px] font-bold text-[var(--text-main)] flex items-center gap-1 transition-colors cursor-pointer"
                              title="Unduh File Surat"
                              aria-label="Unduh File Surat"
                            >
                              <Download size={13} />
                              <span className="hidden sm:inline">Unduh</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setDetailSurat(s)}
                              className="px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-400 text-[10px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                              title="Lihat Detail Surat Masuk"
                            >
                              <Eye size={13} />
                              <span className="hidden sm:inline">Detail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const fname = downloadSuratSummaryPdf({
                                  jenis: 'Surat Masuk',
                                  nomorSurat: s.nomorSurat,
                                  tanggalUtamaLabel: 'Tanggal Surat',
                                  tanggalUtamaValue: formatDisplayDate(s.tanggalSurat),
                                  tanggalSekunderLabel: 'Tanggal Diterima',
                                  tanggalSekunderValue: formatDisplayDate(s.tanggalTerima),
                                  pihakLabel: 'Asal Surat / Pengirim',
                                  pihakValue: s.asalSurat,
                                  perihal: s.perihal,
                                  status: s.status,
                                  keteranganLabel: 'Disposisi',
                                  keteranganValue: s.disposisi || '-',
                                  catatan: s.alasanCatatan,
                                  emailPengirim: s.emailPengirim,
                                });
                                showToast(`Berhasil mengunduh ${fname}`, 'success');
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-teal-500/40 hover:text-teal-400 text-[10px] font-bold text-[var(--text-main)] flex items-center gap-1 transition-colors cursor-pointer"
                              title="Unduh Lembar Arsip Surat (PDF)"
                              aria-label="Unduh Lembar Arsip Surat"
                            >
                              <Download size={13} />
                              <span className="hidden sm:inline">Unduh PDF</span>
                            </button>
                          </>
                        )}
                        {canEditDatabase && (
                          <>
                            <button
                              onClick={() => {
                                setEditingId(s.id);
                                setFormData({
                                  nomorSurat: s.nomorSurat,
                                  tanggalSurat: s.tanggalSurat,
                                  tanggalTerima: s.tanggalTerima,
                                  asalSurat: s.asalSurat,
                                  perihal: s.perihal,
                                  disposisi: s.disposisi || '',
                                  status: s.status,
                                  fileUrl: s.fileUrl || '',
                                  fileName: s.fileName || '',
                                  fileType: s.fileType || '',
                                  emailPengirim: s.emailPengirim || '',
                                  noHpPengirim: s.noHpPengirim || '',
                                  alasanCatatan: s.alasanCatatan || ''
                                });
                                setIsModalOpen(true);
                              }}
                              className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-teal-400 text-xs font-bold text-[var(--text-muted)] transition-colors"
                              title="Edit Surat"
                            >
                              <Edit2 size={14} />
                            </button>
                            <button
                              onClick={() => setDeleteConfirmId(s.id)}
                              className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-rose-400 text-xs font-bold text-[var(--text-muted)] transition-colors"
                              title="Hapus Surat"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationFooter
          loadedCount={suratList.length}
          totalCount={totalCount}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadSuratPage(false)}
          entityLabel="surat masuk"
        />
      </div>

      {/* Modal Add / Edit */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <FileText size={18} className="text-teal-400" />
                  {editingId ? 'Edit Surat Masuk' : 'Pencatatan Surat Masuk Baru'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nomor Surat Asli</label>
                    <input
                      type="text"
                      required
                      value={formData.nomorSurat}
                      onChange={(e) => setFormData({ ...formData, nomorSurat: e.target.value })}
                      placeholder="Contoh: 015/PAC-IPNU/SR/IV/2026"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Asal Surat / Instansi Pengirim</label>
                    <input
                      type="text"
                      required
                      value={formData.asalSurat}
                      onChange={(e) => setFormData({ ...formData, asalSurat: e.target.value })}
                      placeholder="Contoh: PAC IPNU Kecamatan Sumber / Dinas Pendidikan"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Surat</label>
                    <input
                      type="date"
                      required
                      value={formData.tanggalSurat}
                      onChange={(e) => setFormData({ ...formData, tanggalSurat: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Diterima</label>
                    <input
                      type="date"
                      required
                      value={formData.tanggalTerima}
                      onChange={(e) => setFormData({ ...formData, tanggalTerima: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Disposisi</label>
                    <input
                      type="text"
                      value={formData.disposisi}
                      onChange={(e) => setFormData({ ...formData, disposisi: e.target.value })}
                      placeholder="Ketua / Sekretaris"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    >
                      <option value="Diterima">Diterima</option>
                      <option value="Revisi">Revisi</option>
                      <option value="Ditolak">Ditolak</option>
                      <option value="Diproses">Diproses</option>
                      <option value="Diarsipkan">Diarsipkan</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Perihal / Isi Ringkas</label>
                    <textarea
                      rows={2}
                      required
                      value={formData.perihal}
                      onChange={(e) => setFormData({ ...formData, perihal: e.target.value })}
                      placeholder="Contoh: Permohonan Pengesahan Struktur Kepengurusan PAC"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Catatan / Alasan Peninjauan</label>
                    <textarea
                      rows={2}
                      value={formData.alasanCatatan}
                      onChange={(e) => setFormData({ ...formData, alasanCatatan: e.target.value })}
                      placeholder="Contoh: Berkas pengesahan lengkap, SK dapat diterbitkan."
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Email Pengirim</label>
                    <input
                      type="email"
                      value={formData.emailPengirim}
                      onChange={(e) => setFormData({ ...formData, emailPengirim: e.target.value })}
                      placeholder="pac@gmail.com"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">No. WA Pengirim</label>
                    <input
                      type="tel"
                      value={formData.noHpPengirim}
                      onChange={(e) => setFormData({ ...formData, noHpPengirim: e.target.value })}
                      placeholder="0812xxxx"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div className="sm:col-span-6">
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">
                      Lampiran Surat (PDF / Gambar / DOCX)
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,image/*,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border border-dashed border-teal-500/40 bg-teal-500/5 text-teal-400 hover:bg-teal-500/10 hover:border-teal-500 transition-all text-[10px] font-black uppercase tracking-wider disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Upload size={14} /> {formData.fileUrl ? 'Ganti File' : 'Upload File'}
                      </button>
                      <button
                        type="button"
                        disabled={uploading}
                        onClick={() => setIsScannerOpen(true)}
                        className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl border border-dashed border-[var(--border-main)] text-[var(--text-muted)] hover:border-teal-500 hover:text-teal-400 transition-all text-[10px] font-black uppercase tracking-wider disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Camera size={14} /> Scan Kamera
                      </button>
                    </div>
                  </div>
                </div>

                  {uploading && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-bold">
                        <span>Mengunggah lampiran surat...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-teal-500 transition-all duration-300" 
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {formData.fileUrl && !uploading && (
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle size={15} className="text-emerald-400 shrink-0" />
                        <span className="font-bold text-[var(--text-main)] truncate">
                          {formData.fileName || 'Berkas surat terlampir'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewDoc({
                              fileUrl: formData.fileUrl,
                              fileName: formData.fileName,
                              fileType: formData.fileType,
                              title: `Pratinjau • ${formData.nomorSurat || 'Draft Surat Masuk'}`,
                              subtitle: formData.asalSurat
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          <Eye size={12} /> Pratinjau
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, fileUrl: '', fileName: '', fileType: '' }))}
                          className="p-1 rounded-lg text-zinc-400 hover:text-rose-400"
                          title="Hapus lampiran"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    </div>
                  )}

                <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={uploading}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-emerald-600/20 active:scale-95 whitespace-nowrap shrink-0"
                  >
                    Simpan Surat
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Dedicated Review & Notification Modal for Surat Masuk */}
      <AnimatePresence>
        {reviewItem && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-xl p-4 sm:p-5 space-y-3 shadow-2xl max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex justify-between items-center pb-3 border-b border-[var(--border-main)]">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-teal-500/20 text-teal-400">
                    <Send size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-[var(--text-main)]">
                      Kirim Notifikasi Status Persuratan
                    </h3>
                    <p className="text-[11px] text-zinc-400">
                      Disetujui / Ditolak / Revisi kepada Pembuat Surat
                    </p>
                  </div>
                </div>
                <button onClick={() => setReviewItem(null)} className="text-zinc-400 hover:text-white">
                  <X size={18} />
                </button>
              </div>

              <div className="p-3 bg-black/40 rounded-2xl border border-zinc-800 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-zinc-400 font-bold text-[10px] uppercase">DOKUMEN TERDOKUMENTASI:</p>
                  {reviewItem.fileUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDoc({
                          fileUrl: reviewItem.fileUrl!,
                          fileName: reviewItem.fileName,
                          fileType: reviewItem.fileType,
                          title: `Surat Masuk • ${reviewItem.nomorSurat}`,
                          subtitle: reviewItem.asalSurat
                        })
                      }
                      className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-400 text-[10px] font-bold flex items-center gap-1"
                    >
                      <Eye size={11} /> Pratinjau File
                    </button>
                  )}
                </div>
                <p className="font-mono font-bold text-teal-300">{reviewItem.nomorSurat}</p>
                <p className="text-zinc-200 font-semibold">{reviewItem.asalSurat}</p>
                <p className="text-zinc-400 text-[11px] truncate">{reviewItem.perihal}</p>
              </div>

              <form onSubmit={handleReviewSubmit} className="space-y-4 text-xs">
                {/* Status Selection Cards */}
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-1.5 uppercase">
                    Pilih Keputusan Peninjauan:
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'Diterima', label: '✓ Diterima', color: 'bg-emerald-600 border-emerald-500 text-white' },
                      { id: 'Revisi', label: '⚠ Revisi', color: 'bg-amber-600 border-amber-500 text-white' },
                      { id: 'Ditolak', label: '✕ Ditolak', color: 'bg-rose-600 border-rose-500 text-white' },
                    ].map(st => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setReviewStatus(st.id as any)}
                        className={cn(
                          "py-2 px-3 rounded-xl border font-black text-center text-xs transition-all",
                          reviewStatus === st.id
                            ? st.color + " shadow-md"
                            : "bg-[var(--bg-app)] border-[var(--border-main)] text-zinc-400 hover:text-white"
                        )}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Email & WhatsApp Pengirim */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-zinc-400 block mb-1">
                      Email Pengirim (Opsional)
                    </label>
                    <input
                      type="email"
                      value={reviewEmail}
                      onChange={(e) => setReviewEmail(e.target.value)}
                      placeholder="pengaju.surat@gmail.com"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-zinc-400 block mb-1">
                      No. WhatsApp Pengirim (Disarankan)
                    </label>
                    <input
                      type="tel"
                      value={reviewPhone}
                      onChange={(e) => setReviewPhone(e.target.value)}
                      placeholder="081234567890"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2.5 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Alasan / Catatan Detail */}
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 block mb-1">
                    Informasi & Alasan Detail (Wajib Disertakan)
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={reviewAlasan}
                    onChange={(e) => setReviewAlasan(e.target.value)}
                    placeholder={
                      reviewStatus === 'Diterima' ? 'Contoh: Berkas lengkap dan memenuhi syarat Pedoman Administrasi IPNU-IPPNU. Surat disetujui.' :
                      reviewStatus === 'Revisi' ? 'Contoh: Mohon perbaiki penomoran surat sesuai Indeks A/B dan lengkapi stempel basah pimpinan.' :
                      'Contoh: Permohonan ditolak karena melanggar hierarki kewenangan Pimpinan Cabang.'
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3 text-xs leading-relaxed text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                  />
                  <p className="text-[9.5px] text-zinc-400 mt-1">
                    * Pesan dan alasan di atas akan dikirimkan langsung ke email pengirim dan sistem notifikasi akun.
                  </p>
                </div>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setReviewItem(null)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-zinc-400 hover:text-white font-bold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSendingReview}
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black shadow-lg shadow-emerald-900 flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    {isSendingReview ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Send size={13} />
                    )}
                    <span>Kirim Notifikasi Status</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Surat Masuk"
        message="Yakin ingin menghapus arsip surat masuk ini?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
      <DocumentScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onUpload={handleScanUpload}
        title="Scan Surat Masuk"
      />
      <FilePreviewModal
        isOpen={!!previewDoc}
        onClose={() => setPreviewDoc(null)}
        fileUrl={previewDoc?.fileUrl || ''}
        fileName={previewDoc?.fileName}
        fileType={previewDoc?.fileType}
        title={previewDoc?.title}
        subtitle={previewDoc?.subtitle}
      />

      {detailSurat && (
        <div className="fixed inset-0 z-[840] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3">
              <div>
                <span className="font-mono text-[11px] font-bold text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded">
                  {detailSurat.nomorSurat}
                </span>
                <h3 className="text-base font-black text-[var(--text-main)] mt-1.5">
                  {detailSurat.perihal}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Pengirim: {detailSurat.asalSurat}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailSurat(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[var(--bg-app)] p-3.5 rounded-xl border border-[var(--border-main)]">
              <div>
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Tanggal Surat</p>
                <p className="font-semibold text-[var(--text-main)]">{formatDisplayDate(detailSurat.tanggalSurat)}</p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Tanggal Terima</p>
                <p className="font-semibold text-[var(--text-main)]">{formatDisplayDate(detailSurat.tanggalTerima)}</p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Status</p>
                <p className="font-semibold text-emerald-400">{detailSurat.status}</p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Disposisi</p>
                <p className="font-semibold text-[var(--text-main)]">{detailSurat.disposisi || '-'}</p>
              </div>
              {detailSurat.alasanCatatan && (
                <div className="col-span-2">
                  <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Catatan Peninjauan</p>
                  <p className="text-[var(--text-main)] mt-0.5">{detailSurat.alasanCatatan}</p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setDetailSurat(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-bold text-[var(--text-muted)] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const fname = downloadSuratSummaryPdf({
                    jenis: 'Surat Masuk',
                    nomorSurat: detailSurat.nomorSurat,
                    tanggalUtamaLabel: 'Tanggal Surat',
                    tanggalUtamaValue: formatDisplayDate(detailSurat.tanggalSurat),
                    tanggalSekunderLabel: 'Tanggal Diterima',
                    tanggalSekunderValue: formatDisplayDate(detailSurat.tanggalTerima),
                    pihakLabel: 'Asal Surat / Pengirim',
                    pihakValue: detailSurat.asalSurat,
                    perihal: detailSurat.perihal,
                    status: detailSurat.status,
                    keteranganLabel: 'Disposisi',
                    keteranganValue: detailSurat.disposisi || '-',
                    catatan: detailSurat.alasanCatatan,
                    emailPengirim: detailSurat.emailPengirim,
                  });
                  showToast(`Berhasil mengunduh ${fname}`, 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Download size={14} /> Unduh Lembar Arsip PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SuratMasuk;
