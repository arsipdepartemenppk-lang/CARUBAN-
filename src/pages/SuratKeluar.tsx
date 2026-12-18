import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Plus, Search, Download, Trash2, Edit2, 
  Calendar, CheckCircle, X, Send, Eye, Camera, Upload, Star, QrCode, Copy, Check
} from 'lucide-react';
import QRCode from 'react-qr-code';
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
import { sendAdminNotification } from '../utils/adminNotificationService';
import { isAdminOrDeveloper } from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { useFavorites } from '../hooks/useFavorites';
import { downloadAuthenticatedFile } from '../utils/safeDownload';
import { downloadSuratSummaryPdf } from '../utils/letterPdfExport';
import { buildFavoriteRoute } from '../utils/favoriteNavigation';
import { copyToClipboard } from '../utils/clipboardUtils';
import {
  buildPublicVerificationSlug,
  deletePublicVerificationRecord,
  syncPublicVerificationRecord,
} from '../utils/publicVerification';

export interface SuratKeluarItem {
  id: string;
  nomorSurat: string;
  tanggalKirim: string;
  tujuanSurat: string;
  perihal: string;
  penandatangan: string;
  status: 'Terkirim' | 'Konfirmasi' | 'Diarsipkan';
  fileUrl?: string;
  fileName?: string;
  fileType?: string;
  createdAt?: string;
}

export const SuratKeluar: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, role } = useFirebase();
  const { activeWorkspace, capability, recordWorkspaceAudit } = useWorkspace();
  const { showToast } = useToast();
  const { isFavorite, toggleFavorite } = useFavorites();
  const isGlobalAdmin = isAdminOrDeveloper(role);
  const canEditDatabase = isGlobalAdmin || (capability.isWorkspaceMode && capability.canManageLettersLockedTier);
  const [suratList, setSuratList] = useState<SuratKeluarItem[]>([]);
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
  const [detailSurat, setDetailSurat] = useState<SuratKeluarItem | null>(null);
  const [qrSurat, setQrSurat] = useState<SuratKeluarItem | null>(null);
  const [copiedQrUrl, setCopiedQrUrl] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    fileUrl: string;
    fileName?: string;
    fileType?: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState<{
    nomorSurat: string;
    tanggalKirim: string;
    tujuanSurat: string;
    perihal: string;
    penandatangan: string;
    status: SuratKeluarItem['status'];
    fileUrl: string;
    fileName: string;
    fileType: string;
  }>({
    nomorSurat: '',
    tanggalKirim: new Date().toISOString().slice(0, 10),
    tujuanSurat: '',
    perihal: '',
    penandatangan: 'Ketua Cabang & Sekretaris',
    status: 'Terkirim',
    fileUrl: '',
    fileName: '',
    fileType: ''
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
              collection(db, 'suratKeluar'),
              where('workspace_id', '==', activeWorkspace.id),
              orderBy('tanggalKirim', 'desc')
            )
          : query(collection(db, 'suratKeluar'), orderBy('tanggalKirim', 'desc'));

      if (reset) {
        const count = await safeGetCountFromServer(baseQuery);
        setTotalCount(count);
      }

      const page = await fetchFirestorePage<SuratKeluarItem>(
        baseQuery,
        (d) => ({ id: d.id, ...d.data() } as SuratKeluarItem),
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setSuratList((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        const deduped = Array.from(new Map(merged.map((item) => [item.id, item])).values());
        deduped.sort((a, b) => String(b.tanggalKirim || '').localeCompare(String(a.tanggalKirim || '')));
        return deduped;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('Error fetching suratKeluar:', err);
      showToast('Gagal memuat surat keluar', 'error');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadSuratPage(true);
  }, [role, activeWorkspace?.id, capability.isWorkspaceMode, isGlobalAdmin]);

  // Auto-open starred or deep-linked surat keluar (?open=<id>)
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
          title: `Surat Keluar • ${found.nomorSurat}`,
          subtitle: found.tujuanSurat,
        });
      } else {
        setDetailSurat(found);
      }
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('open');
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, setSearchParams, suratList, loading]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mencatat atau mengubah surat keluar.', 'error');
      return;
    }
    if (!formData.nomorSurat.trim() || !formData.tujuanSurat.trim()) {
      showToast('Nomor surat dan tujuan surat wajib diisi', 'error');
      return;
    }

    try {
      const workspaceMeta = activeWorkspace?.id
        ? { workspace_id: activeWorkspace.id, tingkatan: activeWorkspace.tingkatan, banom: activeWorkspace.banom }
        : {};
      if (editingId) {
        await updateDoc(doc(db, 'suratKeluar', editingId), {
          ...formData,
          ...workspaceMeta,
          updatedAt: new Date().toISOString()
        });
        if (user?.uid) {
          void syncPublicVerificationRecord({
            source: 'suratKeluar',
            jenisSurat: 'Surat Keluar',
            nomorSurat: formData.nomorSurat,
            perihal: formData.perihal || '-',
            tujuan: formData.tujuanSurat,
            tanggal: formData.tanggalKirim,
            status: formData.status,
            penandatangan: formData.penandatangan,
            sourceDocId: editingId,
            workspace_id: activeWorkspace?.id,
            updatedBy: user.uid,
          });
        }
        await recordWorkspaceAudit(
          'SURAT_KELUAR_UPDATED',
          `Memperbarui arsip surat keluar no. ${formData.nomorSurat} (${formData.perihal}).`,
          'suratKeluar',
          editingId
        );
        showToast('Data surat keluar diperbarui', 'success');

        sendAdminNotification({
          title: `Pembaruan Surat Keluar: ${formData.perihal}`,
          message: `Data surat keluar no. ${formData.nomorSurat} tujuan ${formData.tujuanSurat} telah diperbarui ke status: ${formData.status}.`,
          category: 'PERSURATAN',
          statusTag: 'INFORMASI',
          targetRole: 'pengurus',
          targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'],
          letterNumber: formData.nomorSurat,
          senderName: user?.displayName || 'Sekretariat',
          senderRole: role || 'PC',
          createdBy: user?.uid || 'system',
          link: '/surat-keluar',
        });
      } else {
        const added = await addDoc(collection(db, 'suratKeluar'), {
          ...formData,
          ...workspaceMeta,
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || 'system'
        });
        if (user?.uid) {
          void syncPublicVerificationRecord({
            source: 'suratKeluar',
            jenisSurat: 'Surat Keluar',
            nomorSurat: formData.nomorSurat,
            perihal: formData.perihal || '-',
            tujuan: formData.tujuanSurat,
            tanggal: formData.tanggalKirim,
            status: formData.status,
            penandatangan: formData.penandatangan,
            sourceDocId: added.id,
            workspace_id: activeWorkspace?.id,
            updatedBy: user.uid,
          });
        }
        await recordWorkspaceAudit(
          'SURAT_KELUAR_CREATED',
          `Mencatat surat keluar baru no. ${formData.nomorSurat} tujuan ${formData.tujuanSurat}.`,
          'suratKeluar',
          added.id
        );
        showToast('Surat keluar baru berhasil dicatat', 'success');

        sendAdminNotification({
          title: `Surat Keluar Diterbitkan: ${formData.perihal}`,
          message: `Surat keluar no. ${formData.nomorSurat} tujuan ${formData.tujuanSurat} telah diterbitkan dan teragenda. Penandatangan: ${formData.penandatangan}`,
          category: 'PERSURATAN',
          statusTag: 'DISETUJUI',
          targetRole: 'pengurus',
          targetRoles: ['admin', 'developer', 'PC', 'PAC', 'PK', 'PR'],
          letterNumber: formData.nomorSurat,
          senderName: user?.displayName || 'Sekretariat',
          senderRole: role || 'PC',
          createdBy: user?.uid || 'system',
          link: '/surat-keluar',
        });
      }
      setIsModalOpen(false);
      setEditingId(null);
      await loadSuratPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan: ' + err.message, 'error');
    }
  };

  const handleOpenQrModal = (s: SuratKeluarItem) => {
    setCopiedQrUrl(false);
    setQrSurat(s);
    if (user?.uid) {
      void syncPublicVerificationRecord({
        source: 'suratKeluar',
        jenisSurat: 'Surat Keluar',
        nomorSurat: s.nomorSurat,
        perihal: s.perihal || '-',
        tujuan: s.tujuanSurat,
        tanggal: s.tanggalKirim,
        status: s.status,
        penandatangan: s.penandatangan,
        sourceDocId: s.id,
        workspace_id: (s as any).workspace_id || activeWorkspace?.id,
        updatedBy: user.uid,
      });
    }
  };

  const handleDelete = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus surat keluar.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    if (!deleteConfirmId) return;
    try {
      const targetItem = suratList.find((item) => item.id === deleteConfirmId);
      await deleteDoc(doc(db, 'suratKeluar', deleteConfirmId));
      if (targetItem?.nomorSurat) {
        void deletePublicVerificationRecord(targetItem.nomorSurat);
      }
      showToast('Surat keluar berhasil dihapus', 'success');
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
      const uploaded = await uploadDocumentFile(blob, 'surat_keluar', user.uid, (progress) => {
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
      const uploaded = await uploadDocumentFile(file, 'surat_keluar', user.uid, (progress) => {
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
      'Tanggal Kirim': s.tanggalKirim,
      'Tujuan Surat': s.tujuanSurat,
      'Perihal': s.perihal,
      'Penandatangan': s.penandatangan || '-',
      'Status': s.status
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Surat Keluar');
    XLSX.writeFile(wb, `Buku_Agenda_Surat_Keluar_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Buku agenda surat keluar diunduh', 'success');
  };

  const favoriteCount = suratList.filter((s) => isFavorite('surat_keluar', s.id)).length;

  const filtered = suratList.filter(s => {
    const matchSearch =
      s.nomorSurat.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.tujuanSurat.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.perihal.toLowerCase().includes(searchTerm.toLowerCase());
    const matchFavorite = filterMode === 'all' || isFavorite('surat_keluar', s.id);
    return matchSearch && matchFavorite;
  });

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <Send className="text-rose-400" />
            Buku Agenda Surat Keluar
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Arsip &amp; penomoran surat keluar.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <Download size={16} className="text-rose-400" />
            Export Excel
          </button>

          {canEditDatabase && (
            <button
              onClick={() => {
                setEditingId(null);
                setFormData({
                  nomorSurat: '',
                  tanggalKirim: new Date().toISOString().slice(0, 10),
                  tujuanSurat: '',
                  perihal: '',
                  penandatangan: 'Ketua Cabang & Sekretaris',
                  status: 'Terkirim',
                  fileUrl: '',
                  fileName: '',
                  fileType: ''
                });
                setIsModalOpen(true);
              }}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/20 active:scale-95 transition-all"
            >
              <Plus size={16} /> Catat Surat Keluar
            </button>
          )}
        </div>
      </div>

      {!canEditDatabase && (
        <ReadOnlyBanner role={role} moduleName="Buku Agenda Surat Keluar" />
      )}

      {/* Search Bar & Favorite Filter */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari nomor surat, tujuan, atau perihal..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-rose-500/50"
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
                <th className="py-4 px-6">Nomor & Tanggal Kirim</th>
                <th className="py-4 px-6">Tujuan Surat</th>
                <th className="py-4 px-6">Perihal</th>
                <th className="py-4 px-6">Status & Penandatangan</th>
                <th className="py-4 px-6 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="w-8 h-8 border-3 border-rose-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat arsip surat keluar...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    Tidak ada surat keluar yang sesuai pencarian.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-[var(--bg-app)]/40 transition-colors group">
                    <td className="py-4 px-6">
                      <span className="font-mono font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded text-[11px]">
                        {s.nomorSurat}
                      </span>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-1">
                        <Calendar size={11} /> {s.tanggalKirim}
                      </p>
                    </td>

                    <td className="py-4 px-6 font-bold text-[var(--text-main)]">
                      {s.tujuanSurat}
                    </td>

                    <td className="py-4 px-6 text-[var(--text-main)]">
                      <p className="line-clamp-2">{s.perihal}</p>
                    </td>

                    <td className="py-4 px-6">
                      <span className={cn(
                        "px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase",
                        s.status === 'Diarsipkan' ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                        s.status === 'Konfirmasi' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                        "bg-rose-500/10 text-rose-400 border border-rose-500/20"
                      )}>
                        {s.status}
                      </span>
                      <p className="text-[10px] text-[var(--text-muted)] mt-1">{s.penandatangan}</p>
                    </td>

                    <td className="py-4 px-6 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            const added = await toggleFavorite({
                              itemId: s.id,
                              type: 'surat_keluar',
                              title: s.perihal || s.nomorSurat,
                              subtitle: `${s.nomorSurat} • ${s.tujuanSurat}`,
                              route: buildFavoriteRoute('/surat-keluar', s.id),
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
                            isFavorite('surat_keluar', s.id)
                              ? 'bg-amber-500/15 border-amber-500/35 text-amber-500'
                              : 'bg-[var(--bg-app)] border-transparent text-[var(--text-muted)] hover:text-amber-500'
                          )}
                          title={isFavorite('surat_keluar', s.id) ? 'Hapus dari Favorite' : 'Tandai Favorite'}
                        >
                          <Star
                            size={14}
                            className={isFavorite('surat_keluar', s.id) ? 'fill-amber-500 text-amber-500' : ''}
                          />
                        </button>
                        {s.fileUrl ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  fileUrl: s.fileUrl!,
                                  fileName: s.fileName,
                                  fileType: s.fileType,
                                  title: `Surat Keluar • ${s.nomorSurat}`,
                                  subtitle: s.tujuanSurat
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
                                  s.fileName || `Surat_Keluar_${s.nomorSurat}`,
                                  s.fileType
                                ).catch(() => {
                                  const fname = downloadSuratSummaryPdf({
                                    jenis: 'Surat Keluar',
                                    nomorSurat: s.nomorSurat,
                                    tanggalUtamaLabel: 'Tanggal Kirim',
                                    tanggalUtamaValue: s.tanggalKirim || '-',
                                    pihakLabel: 'Tujuan Surat',
                                    pihakValue: s.tujuanSurat,
                                    perihal: s.perihal,
                                    status: s.status,
                                    keteranganLabel: 'Penandatangan',
                                    keteranganValue: s.penandatangan || '-',
                                  });
                                  showToast(`Lampiran lama tidak ditemukan; ringkasan arsip ${fname} diunduh.`, 'info');
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-rose-500/40 hover:text-rose-400 text-[10px] font-bold text-[var(--text-main)] flex items-center gap-1 transition-colors cursor-pointer"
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
                              title="Lihat Detail Surat Keluar"
                            >
                              <Eye size={13} />
                              <span className="hidden sm:inline">Detail</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const fname = downloadSuratSummaryPdf({
                                  jenis: 'Surat Keluar',
                                  nomorSurat: s.nomorSurat,
                                  tanggalUtamaLabel: 'Tanggal Kirim',
                                  tanggalUtamaValue: s.tanggalKirim || '-',
                                  pihakLabel: 'Tujuan Surat',
                                  pihakValue: s.tujuanSurat,
                                  perihal: s.perihal,
                                  status: s.status,
                                  keteranganLabel: 'Penandatangan',
                                  keteranganValue: s.penandatangan || '-',
                                });
                                showToast(`Berhasil mengunduh ${fname}`, 'success');
                              }}
                              className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-rose-500/40 hover:text-rose-400 text-[10px] font-bold text-[var(--text-main)] flex items-center gap-1 transition-colors cursor-pointer"
                              title="Unduh Lembar Arsip Surat (PDF)"
                              aria-label="Unduh Lembar Arsip Surat"
                            >
                              <Download size={13} />
                              <span className="hidden sm:inline">Unduh PDF</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenQrModal(s)}
                          className="p-2 rounded-xl bg-[var(--bg-app)] border border-transparent hover:border-emerald-500/30 text-[var(--text-muted)] hover:text-emerald-400 transition-colors cursor-pointer"
                          title="QR Verifikasi Publik Surat"
                          aria-label="QR Verifikasi Publik Surat"
                        >
                          <QrCode size={14} />
                        </button>
                        {canEditDatabase && (
                          <>
                            <button
                              onClick={() => {
                                setEditingId(s.id);
                                setFormData({
                                  nomorSurat: s.nomorSurat,
                                  tanggalKirim: s.tanggalKirim,
                                  tujuanSurat: s.tujuanSurat,
                                  perihal: s.perihal,
                                  penandatangan: s.penandatangan || '',
                                  status: s.status,
                                  fileUrl: s.fileUrl || '',
                                  fileName: s.fileName || '',
                                  fileType: s.fileType || ''
                                });
                                setIsModalOpen(true);
                              }}
                              className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-rose-400 text-xs font-bold text-[var(--text-muted)] transition-colors"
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
          entityLabel="surat keluar"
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
                  <Send size={18} className="text-rose-400" />
                  {editingId ? 'Edit Surat Keluar' : 'Pencatatan Surat Keluar Baru'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nomor Surat Resmi</label>
                    <input
                      type="text"
                      required
                      value={formData.nomorSurat}
                      onChange={(e) => setFormData({ ...formData, nomorSurat: e.target.value })}
                      placeholder="Contoh: 042/PC/SM/V/2026"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tujuan Surat / Penerima</label>
                    <input
                      type="text"
                      required
                      value={formData.tujuanSurat}
                      onChange={(e) => setFormData({ ...formData, tujuanSurat: e.target.value })}
                      placeholder="Contoh: PW IPNU Jawa Barat / Seluruh Ketua PAC"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Kirim</label>
                    <input
                      type="date"
                      required
                      value={formData.tanggalKirim}
                      onChange={(e) => setFormData({ ...formData, tanggalKirim: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                    >
                      <option value="Terkirim">Terkirim</option>
                      <option value="Konfirmasi">Konfirmasi</option>
                      <option value="Diarsipkan">Diarsipkan</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Penandatangan</label>
                    <input
                      type="text"
                      value={formData.penandatangan}
                      onChange={(e) => setFormData({ ...formData, penandatangan: e.target.value })}
                      placeholder="Ketua Cabang & Sekretaris"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Perihal / Hal</label>
                  <textarea
                    rows={2}
                    required
                    value={formData.perihal}
                    onChange={(e) => setFormData({ ...formData, perihal: e.target.value })}
                    placeholder="Contoh: Undangan Rapat Kerja Cabang II"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-rose-500"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-[11px] font-bold text-[var(--text-muted)] block">
                    Upload / Scan File Surat (PDF, Gambar, DOC/DOCX)
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,image/*,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={handleFileInputChange}
                    className="hidden"
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-dashed border-rose-500/40 bg-rose-500/5 text-rose-400 hover:bg-rose-500/10 hover:border-rose-500 transition-all text-[10px] font-black uppercase tracking-wider disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Upload size={15} /> {formData.fileUrl ? 'Ganti File Surat' : 'Upload File Surat'}
                    </button>
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => setIsScannerOpen(true)}
                      className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border border-dashed border-[var(--border-main)] text-[var(--text-muted)] hover:border-rose-500 hover:text-rose-400 transition-all text-[10px] font-black uppercase tracking-wider disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Camera size={15} /> Scan Kamera
                    </button>
                  </div>

                  {uploading && (
                    <div className="space-y-1">
                      <div className="flex justify-between text-[10px] text-[var(--text-muted)] font-bold">
                        <span>Mengunggah lampiran surat...</span>
                        <span>{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-zinc-800 rounded-full overflow-hidden">
                        <div 
                          className="h-full bg-rose-500 transition-all duration-300" 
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
                              title: `Pratinjau • ${formData.nomorSurat || 'Draft Surat Keluar'}`,
                              subtitle: formData.tujuanSurat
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
                </div>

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
                    className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-bold shadow-md shadow-rose-600/20 active:scale-95 whitespace-nowrap shrink-0"
                  >
                    Simpan Surat Keluar
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Surat Keluar"
        message="Yakin ingin menghapus arsip surat keluar ini?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
      <DocumentScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onUpload={handleScanUpload}
        title="Scan Surat Keluar"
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
                <span className="font-mono text-[11px] font-bold text-rose-400 bg-rose-500/10 px-2 py-0.5 rounded">
                  {detailSurat.nomorSurat}
                </span>
                <h3 className="text-base font-black text-[var(--text-main)] mt-1.5">
                  {detailSurat.perihal}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Tujuan: {detailSurat.tujuanSurat}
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
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Tanggal Kirim</p>
                <p className="font-semibold text-[var(--text-main)]">{detailSurat.tanggalKirim || '-'}</p>
              </div>
              <div>
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Status</p>
                <p className="font-semibold text-emerald-400">{detailSurat.status}</p>
              </div>
              <div className="col-span-2">
                <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold">Penandatangan</p>
                <p className="font-semibold text-[var(--text-main)]">{detailSurat.penandatangan || '-'}</p>
              </div>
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
                  const target = detailSurat;
                  setDetailSurat(null);
                  handleOpenQrModal(target);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 text-emerald-400 text-xs font-bold cursor-pointer"
              >
                <QrCode size={14} /> QR Verifikasi
              </button>
              <button
                type="button"
                onClick={() => {
                  const fname = downloadSuratSummaryPdf({
                    jenis: 'Surat Keluar',
                    nomorSurat: detailSurat.nomorSurat,
                    tanggalUtamaLabel: 'Tanggal Kirim',
                    tanggalUtamaValue: detailSurat.tanggalKirim || '-',
                    pihakLabel: 'Tujuan Surat',
                    pihakValue: detailSurat.tujuanSurat,
                    perihal: detailSurat.perihal,
                    status: detailSurat.status,
                    keteranganLabel: 'Penandatangan',
                    keteranganValue: detailSurat.penandatangan || '-',
                  });
                  showToast(`Berhasil mengunduh ${fname}`, 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                <Download size={14} /> Unduh Lembar Arsip PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {qrSurat && (
        <div className="fixed inset-0 z-[845] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-[var(--text-main)] flex items-center gap-2">
                  <QrCode size={16} className="text-emerald-400" />
                  QR Verifikasi Surat Resmi
                </h3>
                <p className="text-[11px] font-mono text-rose-400 mt-0.5 break-all">
                  {qrSurat.nomorSurat}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrSurat(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={16} />
              </button>
            </div>

            {(() => {
              const slug = buildPublicVerificationSlug(qrSurat.nomorSurat);
              const verifyUrl = `${window.location.origin}/verify/${encodeURIComponent(slug || qrSurat.id)}`;
              return (
                <>
                  <div className="bg-white p-4 rounded-2xl flex items-center justify-center mx-auto w-fit border border-zinc-200">
                    <QRCode value={verifyUrl} size={172} />
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] text-center leading-relaxed">
                    Pindai QR ini untuk memverifikasi keaslian surat secara publik tanpa perlu login.
                  </p>
                  <div className="flex items-center gap-2 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-2">
                    <input
                      type="text"
                      readOnly
                      value={verifyUrl}
                      className="flex-1 bg-transparent text-[10px] font-mono text-[var(--text-main)] outline-none min-w-0"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyToClipboard(verifyUrl);
                        if (ok) {
                          setCopiedQrUrl(true);
                          showToast('Tautan verifikasi QR disalin', 'success');
                          setTimeout(() => setCopiedQrUrl(false), 2000);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-1 shrink-0"
                    >
                      {copiedQrUrl ? <Check size={12} /> : <Copy size={12} />}
                      {copiedQrUrl ? 'Disalin' : 'Salin'}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};

export default SuratKeluar;
