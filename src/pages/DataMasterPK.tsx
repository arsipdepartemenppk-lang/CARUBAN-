import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Building2, Plus, Search, Download, Trash2, Edit2, 
  MapPin, X, Eye, RefreshCw,
  BarChart3, PieChart as PieIcon, TrendingUp, Layers, Users, CheckCircle2,
  Navigation, Loader2, FolderKanban, ShieldCheck, FileText, Upload, ExternalLink, UserCheck, Network,
  AlertTriangle, GitMerge, FileCheck2, Calendar
} from 'lucide-react';
import { onSnapshot, query, collection, limit, where, getDocs, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { pkService, MasterPK, PkStrukturItem } from '../services/pkService';
import { syncAllData, SyncReport } from '../services/dataSyncService';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { FilePreviewModal } from '../components/FilePreviewModal';
import { PaginationFooter } from '../components/PaginationFooter';
import { MasterPkDetailModal } from '../components/MasterPkDetailModal';
import {
  PageHeaderToolbar,
  PageHeaderDivider,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import * as XLSX from 'xlsx';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { 
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, 
  Tooltip, Legend, XAxis, YAxis, CartesianGrid 
} from 'recharts';
import { isAdminOrDeveloper, isPKOrAbove } from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import MapPicker from '../components/MapPicker';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  geocodeAddress,
  getKecamatanBaseCoords,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  resolveEntityCoordinates,
} from '../utils/coordinateSync';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import {
  ensureMasterPkSyncedForWorkspace,
  proposePendingUpdate,
} from '../services/workspaceService';
import {
  evaluateSkActiveStatus,
  ParsedDrivePkRecord,
  saveParsedRecordsToMasterPK,
  scanKomisariatFromDriveFolder,
  TARGET_DRIVE_FOLDER_URL,
  uploadAndParseSpFile,
} from '../services/drivePkImport';
import {
  ALL_MASTER_PK_ZONAS,
  computeMasterPkStatusAktif,
  filterValidPkStrukturItems,
  flatStrukturToGrouped,
  formatPacInduk,
  groupedStrukturToFlat,
  inferJenisLembaga,
  isKonsideranOrNoiseStrukturEntry,
  JenisLembaga,
  KelengkapanArsipSk,
  mapStatusAktifToLegacyStatus,
  MasterPkPeriode,
  MasterPkStatusAktif,
  sanitizeGroupedStruktur,
} from '../utils/masterPkUtils';
import {
  matchPkToWorkspace,
  matchWorkspaceToPk,
} from '../utils/pkWorkspaceSync';
import type { Workspace } from '../types/workspace';

const INITIAL_PK_DATA = {
  pkId: '',
  namaPK: '',
  jenisLembaga: 'Sekolah' as JenisLembaga,
  statusArsipTerakhir: 'Arsip Susunan Pengurus' as KelengkapanArsipSk,
  alamat: '',
  zona: 'Zona 1',
  koorzon: 'Koorzon 1',
  status: 'Aktif' as const,
  organisasi: 'IPNU' as const,
  kecamatan: '',
  namaKetua: '',
  namaSekretaris: '',
  namaPembina: '',
  strukturKepengurusan: [] as PkStrukturItem[],
  nomor_sk: '',
  masaKhidmat: '',
  tgl_mulai_sk: '',
  tgl_berakhir_sk: '',
  driveFileName: '',
  driveFileUrl: '',
  fileSpUrl: '',
  fileLampiranUrl: '',
  noHp: '',
  emailKomisariat: '',
  tanggalBerdiri: '2020-01-01',
  jumlahAnggota: 0,
  statusVisitasi: 'Unvisited' as const,
  priority: 'Medium' as const,
  taskType: 'Regular Visit' as const,
  lat: DEFAULT_CIREBON_LAT,
  lng: DEFAULT_CIREBON_LNG
};

const getEffectiveStruktur = (pk: MasterPK): PkStrukturItem[] => {
  const filteredFlat = filterValidPkStrukturItems(pk.strukturKepengurusan || []);
  if (filteredFlat.length > 0) {
    return filteredFlat;
  }
  if (pk.struktur) {
    const fromGrouped = groupedStrukturToFlat(sanitizeGroupedStruktur(pk.struktur));
    if (fromGrouped.length > 0) {
      return fromGrouped;
    }
  }
  const fallback: PkStrukturItem[] = [];
  if (pk.namaPembina && !isKonsideranOrNoiseStrukturEntry('Dewan Pembina', pk.namaPembina)) {
    fallback.push({ jabatan: 'Dewan Pembina', nama: pk.namaPembina, kategori: 'Pelindung & Pembina' });
  }
  if (pk.namaKetua && !isKonsideranOrNoiseStrukturEntry('Ketua', pk.namaKetua)) {
    fallback.push({ jabatan: 'Ketua', nama: pk.namaKetua, kategori: 'Badan Pengurus Harian' });
  }
  if (pk.namaSekretaris && !isKonsideranOrNoiseStrukturEntry('Sekretaris', pk.namaSekretaris)) {
    fallback.push({ jabatan: 'Sekretaris', nama: pk.namaSekretaris, kategori: 'Badan Pengurus Harian' });
  }
  return fallback;
};

const resolveEffectivePkStatusAktif = (pk: MasterPK): MasterPkStatusAktif => {
  const end = pk.tanggalBerakhirTerakhir || pk.tgl_berakhir_sk;
  const mk = pk.periodeTerakhir || pk.masaKhidmat;
  if (end || mk) {
    return computeMasterPkStatusAktif(end, mk);
  }
  return pk.statusAktif || 'Perlu Revitalisasi';
};

const resolveEffectivePkStatus = (pk: MasterPK): 'Aktif' | 'Vakum' | 'Non Aktif' => {
  return mapStatusAktifToLegacyStatus(resolveEffectivePkStatusAktif(pk));
};

const doesPkMatchFilters = (
  p: MasterPK,
  filters: {
    searchTerm: string;
    selectedBanom?: string;
    selectedZona: string;
    selectedKecamatan: string;
    selectedStatus: string;
    selectedKelengkapan: string;
  }
): boolean => {
  const term = filters.searchTerm.toLowerCase().trim();
  const struktur = getEffectiveStruktur(p);
  const matchSearch =
    !term ||
    (p.namaPk || p.namaPK).toLowerCase().includes(term) ||
    (p.kecamatan || '').toLowerCase().includes(term) ||
    (p.pacInduk || '').toLowerCase().includes(term) ||
    (p.namaKetua || '').toLowerCase().includes(term) ||
    struktur.some(
      (s) => s.nama.toLowerCase().includes(term) || s.jabatan.toLowerCase().includes(term)
    );
  const normalizedSelectedBanom = String(filters.selectedBanom || '').trim().toUpperCase();
  const matchBanom =
    !normalizedSelectedBanom ||
    normalizedSelectedBanom === 'SEMUA' ||
    String(p.organisasi || '').trim().toUpperCase() === normalizedSelectedBanom;
  const matchZona = filters.selectedZona === 'Semua' || p.zona === filters.selectedZona;
  const matchKecamatan =
    filters.selectedKecamatan === 'Semua' ||
    (p.kecamatan || '').toLowerCase() === filters.selectedKecamatan.toLowerCase();
  const effectiveStatusAktif = resolveEffectivePkStatusAktif(p);
  const matchStatus =
    filters.selectedStatus === 'Semua' || effectiveStatusAktif === filters.selectedStatus;
  const arsipStatus: KelengkapanArsipSk =
    p.statusArsipTerakhir ||
    (p.fileSpUrl || (p.nomorSpTerakhir && p.nomorSpTerakhir !== '-')
      ? 'SK Lengkap'
      : 'Arsip Susunan Pengurus');
  const matchKelengkapan =
    filters.selectedKelengkapan === 'Semua' || arsipStatus === filters.selectedKelengkapan;
  return matchSearch && matchBanom && matchZona && matchKecamatan && matchStatus && matchKelengkapan;
};

export const DataMasterPK: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, availableWorkspaces, canPublishSk, capability } = useWorkspace();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canManageMasterPk = canEditDatabase || canPublishSk;
  const canProposePKUpdate =
    !canManageMasterPk &&
    capability.isWorkspaceMode &&
    capability.canProposeDirectoryUpdate &&
    Boolean(activeWorkspace);
  const canOpenPKForm = canManageMasterPk || canProposePKUpdate;
  
  const [searchParams] = useSearchParams();
  const [pks, setPks] = useState<MasterPK[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [pkServerSummary, setPkServerSummary] = useState<{
    total: number;
    aktif: number;
    masaTenggang: number;
    perluRevitalisasi: number;
  } | null>(null);
  const [memberTierCounts, setMemberTierCounts] = useState({ pr: 0, pk: 0, pac: 0 });
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [selectedBanom, setSelectedBanom] = useState<'Semua' | 'IPNU' | 'IPPNU'>('Semua');
  const [selectedZona, setSelectedZona] = useState<string>('Semua');
  const [selectedKecamatan, setSelectedKecamatan] = useState<string>('Semua');
  const [selectedStatus, setSelectedStatus] = useState<string>('Semua');
  const [selectedKelengkapan, setSelectedKelengkapan] = useState<string>('Semua');
  const [showChartAnalytics, setShowChartAnalytics] = useState(false);
  const [showZonaPanel, setShowZonaPanel] = useState(false);
  const [zonaPanelBanom, setZonaPanelBanom] = useState<'IPPNU' | 'IPNU'>('IPPNU');
  const [chartZonaBanom, setChartZonaBanom] = useState<'IPNU' | 'IPPNU'>('IPPNU');

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) {
      setSearchTerm(q);
    }
  }, [searchParams]);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<any>(INITIAL_PK_DATA);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [initialAlamat, setInitialAlamat] = useState('');
  const [hasManualPin, setHasManualPin] = useState(false);
  const [geocodeHint, setGeocodeHint] = useState<string | null>(null);

  // Sync & SK Drive Importer state
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [driveUrlInput, setDriveUrlInput] = useState(TARGET_DRIVE_FOLDER_URL);
  const [isDriveScanning, setIsDriveScanning] = useState(false);
  const [isDriveSaving, setIsDriveSaving] = useState(false);
  const [driveScanError, setDriveScanError] = useState<string | null>(null);
  const [driveScanProgress, setDriveScanProgress] = useState<{
    processed: number;
    total: number;
    folderName: string;
  } | null>(null);
  const [scannedDriveRecords, setScannedDriveRecords] = useState<ParsedDrivePkRecord[]>([]);
  const [scannedFolderMeta, setScannedFolderMeta] = useState<{
    folderName: string;
    totalFilesScanned: number;
    skippedWithoutStrukturCount: number;
  } | null>(null);
  const [selectedStrukturPk, setSelectedStrukturPk] = useState<MasterPK | null>(null);
  const [selectedDetailPreviewOnly, setSelectedDetailPreviewOnly] = useState(false);
  const [isParsingUpload, setIsParsingUpload] = useState(false);
  const [spUploadProgress, setSpUploadProgress] = useState<number | null>(null);
  const [previewSpModal, setPreviewSpModal] = useState<{
    url: string;
    fileName?: string;
    fileType?: string;
    title?: string;
  } | null>(null);
  const [uploadedSpFileType, setUploadedSpFileType] = useState<string>('');
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isMergeConfirmOpen, setIsMergeConfirmOpen] = useState(false);
  const [isMergingDuplicates, setIsMergingDuplicates] = useState(false);
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [isLoadingCleanupPreview, setIsLoadingCleanupPreview] = useState(false);
  const [isExecutingCleanup, setIsExecutingCleanup] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [cleanupIncludePengesahan, setCleanupIncludePengesahan] = useState(true);
  const [cleanupIncludeVakum, setCleanupIncludeVakum] = useState(true);
  const [cleanupIncludeRevitalisasi, setCleanupIncludeRevitalisasi] = useState(false);
  const [cleanupPreview, setCleanupPreview] = useState<
    Awaited<ReturnType<typeof pkService.previewAndCleanupPengesahanAndVakumPks>> | null
  >(null);

  const handleScanDriveFolder = async (forceRefresh = false) => {
    setIsDriveScanning(true);
    setDriveScanError(null);
    setDriveScanProgress(null);
    try {
      const result = await scanKomisariatFromDriveFolder(
        driveUrlInput.trim() || TARGET_DRIVE_FOLDER_URL,
        forceRefresh,
        (prog) => setDriveScanProgress(prog)
      );
      setScannedDriveRecords(result.records);
      setScannedFolderMeta({
        folderName: result.folderName,
        totalFilesScanned: result.totalFilesScanned,
        skippedWithoutStrukturCount: result.skippedWithoutStrukturCount,
      });
      const skipNote =
        result.skippedWithoutStrukturCount > 0
          ? ` (${result.skippedWithoutStrukturCount} dokumen Surat Pengesahan/tanpa struktur dilewati)`
          : '';
      showToast(
        `Berhasil membaca ${result.records.length} SP berkepengurusan dari Google Drive (${result.folderName})${skipNote}.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Gagal menghubungi server pemindai Google Drive';
      setDriveScanError(msg);
      showToast('Gagal membaca folder Google Drive: ' + msg, 'error');
    } finally {
      setIsDriveScanning(false);
      setDriveScanProgress(null);
    }
  };

  const handleSaveScannedDriveRecords = async () => {
    if (!canManageMasterPk) {
      showToast('Akses ditolak: Hanya Admin, Developer, atau Sekretaris PC yang dapat menyimpan hasil impor SP ke Master PK.', 'error');
      return;
    }
    if (scannedDriveRecords.length === 0) return;
    setIsDriveSaving(true);
    try {
      const res = await saveParsedRecordsToMasterPK(scannedDriveRecords, user?.uid || 'system');
      const syncExtras = [
        res.workspacesLinkedCount > 0 ? `${res.workspacesLinkedCount} ruang kerja ditautkan` : '',
        res.pimpinanSyncedCount > 0 ? `${res.pimpinanSyncedCount} database pimpinan diselaraskan` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      showToast(
        `Tersimpan ${res.importedCount} lembaga (${res.createdCount} baru, ${res.updatedCount} diperbarui · ${res.periodesSavedCount} periode SP · ${res.activeCount} Aktif, ${res.graceCount} Masa Tenggang, ${res.revitalisasiCount} Perlu Revitalisasi · ${res.cadreHistoryLinkedCount} jejak kader${syncExtras ? ` · ${syncExtras}` : ''}).`,
        'success'
      );
      setIsDriveModalOpen(false);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan data SP ke Master PK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsDriveSaving(false);
    }
  };

  const handleMergeDuplicateMasterPks = async () => {
    if (!canEditDatabase || !user?.uid) {
      showToast('Akses ditolak: Hanya Admin/Developer yang dapat menggabungkan duplikat Master PK.', 'error');
      setIsMergeConfirmOpen(false);
      return;
    }
    setIsMergingDuplicates(true);
    try {
      const res = await pkService.mergeDuplicateMasterPks(user.uid);
      const hasChanges =
        res.mergedGroups > 0 ||
        res.duplicateDocsRemoved > 0 ||
        res.legacyPksMigrated > 0 ||
        res.periodesConsolidated > 0;
      showToast(
        hasChanges
          ? `Konsolidasi selesai: ${res.mergedGroups} grup lembaga digabung, ${res.duplicateDocsRemoved} duplikat dibersihkan, ${res.legacyPksMigrated} arsip lama dimigrasi, ${res.periodesConsolidated} periode disatukan.`
          : 'Tidak ditemukan duplikat lembaga atau arsip lama yang perlu digabung.',
        hasChanges ? 'success' : 'info'
      );
      setIsMergeConfirmOpen(false);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menggabungkan duplikat Master PK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsMergingDuplicates(false);
    }
  };

  const refreshCleanupPreview = async (
    opts?: {
      includePengesahanOnly?: boolean;
      includeVakum?: boolean;
      includeNonAktifRevitalisasi?: boolean;
    }
  ) => {
    if (!canEditDatabase || !user?.uid) return;
    setIsLoadingCleanupPreview(true);
    try {
      const preview = await pkService.previewAndCleanupPengesahanAndVakumPks(user.uid, {
        dryRun: true,
        includePengesahanOnly: opts?.includePengesahanOnly ?? cleanupIncludePengesahan,
        includeVakum: opts?.includeVakum ?? cleanupIncludeVakum,
        includeNonAktifRevitalisasi:
          opts?.includeNonAktifRevitalisasi ?? cleanupIncludeRevitalisasi,
      });
      setCleanupPreview(preview);
    } catch (err: any) {
      showToast('Gagal memindai data Pengesahan & Vakum: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsLoadingCleanupPreview(false);
    }
  };

  const handleOpenCleanupModal = () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat membersihkan data Master PK.', 'error');
      return;
    }
    setCleanupPreview(null);
    setIsCleanupModalOpen(true);
    void refreshCleanupPreview();
  };

  const handleExecuteCleanup = async () => {
    if (!canEditDatabase || !user?.uid) return;
    setIsExecutingCleanup(true);
    try {
      const res = await pkService.previewAndCleanupPengesahanAndVakumPks(user.uid, {
        dryRun: false,
        includePengesahanOnly: cleanupIncludePengesahan,
        includeVakum: cleanupIncludeVakum,
        includeNonAktifRevitalisasi: cleanupIncludeRevitalisasi,
      });
      const totalDeleted =
        res.deletedParentsCount +
        res.deletedPeriodesCount +
        res.deletedLegacyCount +
        res.deletedPimpinanCount;
      showToast(
        totalDeleted > 0
          ? `Pembersihan selesai: ${res.deletedParentsCount} lembaga, ${res.deletedPeriodesCount} periode tanpa struktur, ${res.deletedLegacyCount} arsip lama, & ${res.deletedPimpinanCount} entri pimpinan PK dihapus.`
          : 'Tidak ada data hanya-pengesahan atau komisariat vakum yang perlu dihapus.',
        'success'
      );
      setIsCleanupModalOpen(false);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal membersihkan data: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsExecutingCleanup(false);
    }
  };

  const handleUploadSpFile = async (
    file: File,
    mode: 'fill_form' | 'preview_drive'
  ) => {
    setIsParsingUpload(true);
    setSpUploadProgress(0);
    try {
      const { uploaded, parsed } = await uploadAndParseSpFile(
        file,
        user?.uid || 'system',
        (progress) => setSpUploadProgress(progress)
      );

      if (mode === 'fill_form') {
        setFormData((prev: any) => {
          const parsedStruktur = Array.isArray(parsed.strukturKepengurusan)
            ? parsed.strukturKepengurusan
            : [];
          const nextNamaPk = editingId
            ? prev.namaPK || parsed.namaPK
            : parsed.namaPK || prev.namaPK;
          const nextNomorSp =
            parsed.nomor_sk && parsed.nomor_sk !== '-' ? parsed.nomor_sk : prev.nomor_sk;
          const nextEnd = parsed.tgl_berakhir_sk || prev.tgl_berakhir_sk;
          const nextStart = parsed.tgl_mulai_sk || prev.tgl_mulai_sk;
          const nextMasaKhidmat = parsed.masaKhidmat || prev.masaKhidmat;

          const nextOrg: 'IPNU' | 'IPPNU' =
            parsed.organisasi || prev.organisasi || 'IPNU';
          const nextKec =
            parsed.kecamatan && parsed.kecamatan !== 'Kab. Cirebon'
              ? parsed.kecamatan
              : prev.kecamatan;
          const nextZones = nextOrg === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
          const matchedZone = nextKec
            ? nextZones.find((z) =>
                z.kecamatan.some(
                  (k) => k.toLowerCase() === String(nextKec).trim().toLowerCase()
                )
              )
            : undefined;
          const nextPacInduk =
            formatPacInduk(nextKec, nextOrg) || parsed.pacInduk || prev.pacInduk;

          return {
            ...prev,
            namaPK: nextNamaPk,
            jenisLembaga:
              parsed.jenisLembaga ||
              prev.jenisLembaga ||
              inferJenisLembaga(nextNamaPk),
            statusArsipTerakhir: 'SK Lengkap',
            organisasi: nextOrg,
            kecamatan: nextKec,
            pacInduk: nextPacInduk,
            zona: matchedZone?.zona || parsed.zona || prev.zona,
            koorzon: matchedZone?.koorzon || parsed.koorzon || prev.koorzon,
            namaKetua: parsed.namaKetua || prev.namaKetua,
            namaSekretaris: parsed.namaSekretaris || prev.namaSekretaris,
            namaPembina: parsed.namaPembina || prev.namaPembina,
            strukturKepengurusan:
              parsedStruktur.length > 0 ? parsedStruktur : prev.strukturKepengurusan || [],
            nomor_sk: nextNomorSp,
            masaKhidmat: nextMasaKhidmat,
            tgl_mulai_sk: nextStart,
            tgl_berakhir_sk: nextEnd,
            driveFileName: uploaded.fileName || file.name,
            driveFileUrl: prev.driveFileUrl || uploaded.url,
            fileSpUrl: uploaded.url,
            fileLampiranUrl: prev.fileLampiranUrl || parsed.fileLampiranUrl || uploaded.url,
            status: nextEnd
              ? evaluateSkActiveStatus(nextStart, nextEnd, nextMasaKhidmat)
              : parsed.status || prev.status,
          };
        });
        setUploadedSpFileType(uploaded.fileType || file.type || '');

        if (parsed.isScanOnly) {
          showToast(
            'Surat Pengesahan (SP) berhasil diunggah & ditautkan. Silakan lengkapi/periksa Nomor SP dan tanggal masa berlaku.',
            'success'
          );
        } else if (parsed.strukturKepengurusan.length > 0) {
          showToast(
            `Surat Pengesahan (SP) "${parsed.namaPK || formData.namaPK}" berhasil diunggah & dibaca (${parsed.strukturKepengurusan.length} pengurus).`,
            'success'
          );
        } else {
          showToast(
            `Surat Pengesahan (SP) berhasil diunggah & ditautkan${parsed.nomor_sk && parsed.nomor_sk !== '-' ? ` (No. SP: ${parsed.nomor_sk})` : ''}.`,
            'success'
          );
        }
      } else {
        setScannedDriveRecords((prev) => {
          const filtered = prev.filter(
            (item) => item.namaPK.toLowerCase() !== parsed.namaPK.toLowerCase()
          );
          return [parsed, ...filtered];
        });
        showToast(
          `Surat Pengesahan (SP) "${parsed.namaPK || file.name}" berhasil diunggah & siap disimpan ke Master PK.`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(
        'Gagal mengunggah Surat Pengesahan (SP): ' + (err?.message || 'error'),
        'error'
      );
    } finally {
      setIsParsingUpload(false);
      setSpUploadProgress(null);
    }
  };

  const [members, setMembers] = useState<any[]>([]);
  const [pkWorkspaces, setPkWorkspaces] = useState<Workspace[]>([]);
  const [isReconcilingWorkspaces, setIsReconcilingWorkspaces] = useState(false);
  const [chartView, setChartView] = useState<'bar' | 'pie' | 'zona'>('bar');
  const [selectedTingkatHover, setSelectedTingkatHover] = useState<string | null>(null);

  const unlinkedPkWorkspaces = useMemo(() => {
    if (loading || pkWorkspaces.length === 0) return [];
    return pkWorkspaces.filter((ws) => !matchWorkspaceToPk(ws, pks));
  }, [loading, pkWorkspaces, pks]);

  const handleSyncUnlinkedPkWorkspaces = async () => {
    if (!(canEditDatabase || canPublishSk) || !user?.uid || unlinkedPkWorkspaces.length === 0) {
      return;
    }
    setIsReconcilingWorkspaces(true);
    try {
      let created = 0;
      let updated = 0;
      for (const ws of unlinkedPkWorkspaces) {
        const res = await ensureMasterPkSyncedForWorkspace({
          workspace: ws,
          actor: {
            uid: user.uid,
            actorName: userData?.displayName || user.displayName || user.email || 'Admin',
            actorEmail: user.email,
          },
          roleWorkspace: canEditDatabase ? 'ADMIN_UTAMA' : 'SEKRETARIS_PC',
          overwriteLeadership: true,
        });
        if (res.action === 'created') created++;
        else if (res.action === 'updated') updated++;
      }
      showToast(
        `${created + updated} SP Komisariat dari Ruang Kerja berhasil didata & disinkronkan ke Master PK.`,
        'success'
      );
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menyinkronkan SP Ruang Kerja ke Master PK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsReconcilingWorkspaces(false);
    }
  };

  const handleSyncData = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menyinkronkan basis data.', 'error');
      return;
    }
    setIsSyncing(true);
    showToast('Menyelaraskan data Anggota, Master PK, Pimpinan, dan Ruang Kerja PK...', 'info');
    try {
      const report = await syncAllData({ uid: user?.uid, email: user?.email || undefined });
      setSyncReport(report);
      setIsSyncModalOpen(true);
      await loadPksPage(true);
      showToast(
        `Sinkronisasi berhasil! Rekonsiliasi ${report.memberCountsUpdated} data kader & ${report.pkWorkspaceLinksUpdated} koneksi Ruang Kerja PK.`,
        'success'
      );
    } catch (err: any) {
      console.error('Error synchronizing:', err);
      showToast('Gagal melakukan sinkronisasi: ' + err.message, 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  const loadPksPage = async (reset: boolean) => {
    if (reset) {
      setLoading(true);
    } else {
      if (!lastDoc || loadingMore) return;
      setLoadingMore(true);
    }

    try {
      if (reset) {
        const [total, aktif, masaTenggang, perluRevitalisasi, prCount, pkCount, pacCount] = await Promise.all([
          safeGetCountFromServer(query(collection(db, 'master_pk'))),
          safeGetCountFromServer(query(collection(db, 'master_pk'), where('statusAktif', '==', 'Aktif'))),
          safeGetCountFromServer(query(collection(db, 'master_pk'), where('statusAktif', '==', 'Masa Tenggang'))),
          safeGetCountFromServer(query(collection(db, 'master_pk'), where('statusAktif', '==', 'Perlu Revitalisasi'))),
          isPKOrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'members'), where('statusPimpinan', '==', 'PR')))
            : Promise.resolve(null),
          isPKOrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'members'), where('statusPimpinan', '==', 'PK')))
            : Promise.resolve(null),
          isPKOrAbove(role)
            ? safeGetCountFromServer(query(collection(db, 'members'), where('statusPimpinan', '==', 'PAC')))
            : Promise.resolve(null),
        ]);
        setTotalCount(total);
        if (total !== null) {
          setPkServerSummary({
            total,
            aktif: aktif ?? 0,
            masaTenggang: masaTenggang ?? 0,
            perluRevitalisasi: perluRevitalisasi ?? 0,
          });
        }
        setMemberTierCounts({
          pr: prCount ?? 0,
          pk: pkCount ?? 0,
          pac: pacCount ?? 0,
        });
      }

      const page = await fetchFirestorePage<MasterPK>(
        pkService.getPKsBaseQuery(),
        (d) => pkService.mapDoc(d.id, d.data()),
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setPks((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        return Array.from(new Map(merged.map((item) => [item.id, item])).values());
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      console.error('Error fetching PKs:', err);
      showToast('Gagal memuat data PK', 'error');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadPksPage(true);

    const unsubPkWorkspaces = onSnapshot(
      query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(300)),
      (snapshot) => {
        setPkWorkspaces(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Workspace)));
      },
      (err) => {
        console.warn('Error fetching PK workspaces:', err);
      }
    );

    return () => {
      unsubPkWorkspaces();
    };
  }, [role]);

  // When any filter/search is active while pagination has only loaded the first page,
  // load the full Master PK directory so records (e.g. IPPNU past doc #50) are never hidden.
  useEffect(() => {
    const hasActiveFilter =
      selectedBanom !== 'Semua' ||
      selectedZona !== 'Semua' ||
      selectedKecamatan !== 'Semua' ||
      selectedStatus !== 'Semua' ||
      selectedKelengkapan !== 'Semua' ||
      searchTerm.trim().length > 0;
    if (!hasActiveFilter || !hasMore || loading || loadingMore) return;

    let cancelled = false;
    setLoadingMore(true);
    getDocs(pkService.getPKsBaseQuery())
      .then((snap) => {
        if (cancelled) return;
        const allItems = snap.docs.map((d) => pkService.mapDoc(d.id, d.data()));
        setPks(allItems);
        setLastDoc(snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null);
        setHasMore(false);
      })
      .catch((err) => {
        console.warn('Could not load full Master PK directory for filtering:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingMore(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    selectedBanom,
    selectedZona,
    selectedKecamatan,
    selectedStatus,
    selectedKelengkapan,
    searchTerm,
    hasMore,
    loading,
  ]);

  useEffect(() => {
    if (chartView !== 'zona' || members.length > 0 || !isPKOrAbove(role)) return;
    let cancelled = false;
    getDocs(query(collection(db, 'members'), limit(500)))
      .then((snapshot) => {
        if (!cancelled) {
          setMembers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
        }
      })
      .catch((err) => {
        console.warn('Error fetching members for zona chart:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [chartView, members.length, role]);

  // Aggregated distribution data across tingkatan (PR / PK / PAC) - Purely from actual database
  const distributionData = useMemo(() => {
    const prMembersCount = members.length > 0
      ? members.filter(m => {
          const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
          return t === 'PR' || t === 'RANTING';
        }).length
      : memberTierCounts.pr;

    const pkMembersCount = members.length > 0
      ? members.filter(m => {
          const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
          return t === 'PK' || t === 'KOMISARIAT';
        }).length
      : memberTierCounts.pk;

    const pacMembersCount = members.length > 0
      ? members.filter(m => {
          const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
          return t === 'PAC' || t === 'ANAK CABANG';
        }).length
      : memberTierCounts.pac;

    // Aggregate PK from Master PK database
    const pkFromMaster = pks.reduce((sum, p) => sum + (Number(p.jumlahAnggota) || 0), 0);
    const effectivePkCount = Math.max(pkMembersCount, pkFromMaster);
    const effectivePrCount = prMembersCount;
    const effectivePacCount = pacMembersCount;

    const total = effectivePrCount + effectivePkCount + effectivePacCount;

    const byTingkat = [
      {
        tingkat: 'PR',
        label: 'Pimpinan Ranting (Desa)',
        short: 'PR (Ranting)',
        jumlah: effectivePrCount,
        persentase: total > 0 ? Number(((effectivePrCount / total) * 100).toFixed(1)) : 0,
        color: '#f59e0b', // Amber
        badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/20'
      },
      {
        tingkat: 'PK',
        label: 'Pimpinan Komisariat (Sekolah/Pesantren)',
        short: 'PK (Komisariat)',
        jumlah: effectivePkCount,
        persentase: total > 0 ? Number(((effectivePkCount / total) * 100).toFixed(1)) : 0,
        color: '#14b8a6', // Teal
        badgeClass: 'bg-teal-500/10 text-teal-400 border-teal-500/20'
      },
      {
        tingkat: 'PAC',
        label: 'Pimpinan Anak Cabang (Kecamatan)',
        short: 'PAC (Anak Cabang)',
        jumlah: effectivePacCount,
        persentase: total > 0 ? Number(((effectivePacCount / total) * 100).toFixed(1)) : 0,
        color: '#3b82f6', // Blue
        badgeClass: 'bg-blue-500/10 text-blue-400 border-blue-500/20'
      }
    ];

    // Sebaran zona berdasarkan Banom aktif: IPNU (7 Zona) atau IPPNU (6 Zona)
    const activeZonesForChart = chartZonaBanom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
    const byZona = activeZonesForChart.map((zoneDef) => {
      const z = zoneDef.zona;
      const zoneKecamatans = zoneDef.kecamatan.map((k) => k.toLowerCase());

      const pksInZone = pks.filter((p) => p.organisasi === chartZonaBanom && p.zona === z);
      const pkMasterZoneCount = pksInZone.reduce((sum, p) => sum + (Number(p.jumlahAnggota) || 0), 0);

      const matchesBanom = (m: any) => {
        const org = String(m.organisasi || m.banom || '').toUpperCase();
        return !org || org === chartZonaBanom;
      };

      const pkMembersInZone = members.filter((m) => {
        if (!matchesBanom(m)) return false;
        const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
        if (t !== 'PK' && t !== 'KOMISARIAT') return false;
        if (m.zona === z) return true;
        const kec = (m.kecamatan || '').toLowerCase();
        return kec ? zoneKecamatans.includes(kec) : false;
      }).length;
      const pkZoneCount = Math.max(pkMasterZoneCount, pkMembersInZone);

      const prZoneCount = members.filter((m) => {
        if (!matchesBanom(m)) return false;
        const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
        if (t !== 'PR' && t !== 'RANTING') return false;
        if (m.zona === z) return true;
        const kec = (m.kecamatan || '').toLowerCase();
        return kec ? zoneKecamatans.includes(kec) : false;
      }).length;

      const pacZoneCount = members.filter((m) => {
        if (!matchesBanom(m)) return false;
        const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
        if (t !== 'PAC' && t !== 'ANAK CABANG') return false;
        if (m.zona === z) return true;
        const kec = (m.kecamatan || '').toLowerCase();
        return kec ? zoneKecamatans.includes(kec) : false;
      }).length;

      return {
        zona: z,
        'PR (Ranting)': prZoneCount,
        'PK (Komisariat)': pkZoneCount,
        'PAC (Kecamatan)': pacZoneCount,
        Total: prZoneCount + pkZoneCount + pacZoneCount,
      };
    });

    return {
      byTingkat,
      byZona,
      total,
      effectivePrCount,
      effectivePkCount,
      effectivePacCount
    };
  }, [members, pks, memberTierCounts, chartZonaBanom]);

  const isPkInKoorzonScope = (pkZona?: string, pkKecamatan?: string): boolean => {
    if (canManageMasterPk || capability.isWakilAdminInWindow) return true;
    if (!capability.isKoorzon) return false;
    if (capability.coveredKecamatan.length > 0 && pkKecamatan) {
      const kecLower = pkKecamatan.toLowerCase();
      if (capability.coveredKecamatan.some((k) => k.toLowerCase() === kecLower)) return true;
    }
    if (capability.assignedZona && pkZona) {
      return pkZona.toLowerCase() === capability.assignedZona.toLowerCase();
    }
    return true;
  };

  const handleOpenAdd = async () => {
    if (!canOpenPKForm) {
      showToast('Mode Baca: Hanya Admin/Developer, Wakil Admin aktif, atau Koorzon yang dapat menambah/mengajukan data PK.', 'error');
      return;
    }
    setEditingId(null);
    setInitialAlamat('');
    setHasManualPin(false);
    setGeocodeHint(null);
    setFormData({
      ...INITIAL_PK_DATA,
      zona: capability.assignedZona || INITIAL_PK_DATA.zona,
      organisasi: activeWorkspace?.banom || INITIAL_PK_DATA.organisasi,
    });
    setIsModalOpen(true);
  };

  const handleOpenEdit = (pk: MasterPK) => {
    if (!canOpenPKForm) {
      showToast('Mode Baca: Hanya Admin/Developer, Wakil Admin aktif, atau Koorzon yang dapat mengedit/mengajukan data PK.', 'error');
      return;
    }
    if (!isPkInKoorzonScope(pk.zona, pk.kecamatan)) {
      showToast(`Koorzon hanya berwenang mengusulkan pembaruan PK di wilayah ${capability.assignedZona}.`, 'error');
      return;
    }
    const resolved = resolveEntityCoordinates({
      primaryLat: pk.lat,
      primaryLng: pk.lng,
      kecamatan: pk.kecamatan,
      alamat: pk.alamat,
      organisasi: pk.organisasi || 'IPNU',
    });
    setEditingId(pk.id);
    setInitialAlamat(pk.alamat || '');
    setHasManualPin(false);
    setGeocodeHint(
      resolved.isApproximate && pk.kecamatan
        ? `Titik awal diarahkan ke pusat Kec. ${pk.kecamatan}. Gunakan "Cari Titik Alamat" atau klik peta untuk posisi presisi.`
        : null
    );
    setFormData({
      pkId: pk.pkId || '',
      namaPK: pk.namaPK || '',
      jenisLembaga: pk.jenisLembaga || inferJenisLembaga(pk.namaPK),
      statusArsipTerakhir: pk.statusArsipTerakhir || (pk.fileSpUrl || (pk.nomor_sk && pk.nomor_sk !== '-') ? 'SK Lengkap' : 'Arsip Susunan Pengurus'),
      alamat: pk.alamat || '',
      zona: pk.zona || 'Zona 1',
      koorzon: pk.koorzon || 'Koorzon 1',
      status: resolveEffectivePkStatus(pk),
      organisasi: pk.organisasi || 'IPNU',
      kecamatan: pk.kecamatan || '',
      pacInduk: pk.pacInduk || formatPacInduk(pk.kecamatan, pk.organisasi || 'IPNU'),
      namaKetua: pk.namaKetua || '',
      namaSekretaris: pk.namaSekretaris || '',
      namaPembina: pk.namaPembina || '',
      strukturKepengurusan: getEffectiveStruktur(pk),
      nomor_sk: pk.nomor_sk || '',
      masaKhidmat: pk.masaKhidmat || '',
      tgl_mulai_sk: pk.tgl_mulai_sk || '',
      tgl_berakhir_sk: pk.tgl_berakhir_sk || '',
      driveFileName: pk.driveFileName || '',
      driveFileUrl: pk.driveFileUrl || '',
      fileSpUrl: pk.fileSpUrl || '',
      fileLampiranUrl: pk.fileLampiranUrl || '',
      noHp: pk.noHp || '',
      emailKomisariat: pk.emailKomisariat || '',
      tanggalBerdiri: pk.tanggalBerdiri || '2020-01-01',
      jumlahAnggota: pk.jumlahAnggota || 0,
      statusVisitasi: pk.statusVisitasi || 'Unvisited',
      priority: pk.priority || 'Medium',
      taskType: pk.taskType || 'Regular Visit',
      lat: resolved.lat,
      lng: resolved.lng
    });
    setUploadedSpFileType('');
    setIsModalOpen(true);
  };

  const handleKecamatanChange = (kecamatan: string, organisasi: 'IPNU' | 'IPPNU') => {
    const zones = organisasi === 'IPNU' ? IPNU_ZONES : IPPNU_ZONES;
    const foundZone = zones.find(z => z.kecamatan.includes(kecamatan));
    const nextKecCoords = getKecamatanBaseCoords(kecamatan, formData.alamat);

    setFormData((prev: any) => {
      const prevKecCoords = getKecamatanBaseCoords(prev.kecamatan);
      const shouldUpdateCoords =
        !isValidLatLng(prev.lat, prev.lng) ||
        isDefaultCirebonPlaceholder(prev.lat, prev.lng) ||
        (prev.kecamatan &&
          Math.abs(Number(prev.lat) - prevKecCoords.lat) < 0.0005 &&
          Math.abs(Number(prev.lng) - prevKecCoords.lng) < 0.0005);

      return {
        ...prev,
        kecamatan,
        organisasi,
        pacInduk: formatPacInduk(kecamatan, organisasi),
        zona: foundZone ? foundZone.zona : (prev.zona || 'Zona 1'),
        koorzon: foundZone ? foundZone.koorzon : (prev.koorzon || 'Koorzon 1'),
        ...(shouldUpdateCoords && kecamatan ? { lat: nextKecCoords.lat, lng: nextKecCoords.lng } : {}),
      };
    });
  };

  const handleGeocodePK = async () => {
    if (!formData.alamat?.trim() && !formData.kecamatan?.trim() && !formData.namaPK?.trim()) {
      showToast('Isi alamat atau pilih kecamatan terlebih dahulu', 'error');
      return;
    }
    setIsGeocoding(true);
    try {
      const res = await geocodeAddress({
        address: formData.alamat,
        kecamatan: formData.kecamatan,
        namaLembaga: formData.namaPK,
      });
      setHasManualPin(true);
      setFormData((prev: any) => ({ ...prev, lat: res.lat, lng: res.lng }));
      if (res.precision === 'address' || res.precision === 'village') {
        setGeocodeHint(`Koordinat disinkronkan dari alamat: ${res.displayName}`);
        showToast('Titik peta berhasil disinkronkan dengan alamat', 'success');
      } else {
        setGeocodeHint(`Alamat detail belum terindeks, titik diarahkan ke pusat Kec. ${res.matchedKecamatan || formData.kecamatan || 'Cirebon'}. Klik peta untuk geser pin jika perlu.`);
        showToast('Titik diarahkan ke pusat kecamatan. Silakan sesuaikan pin di peta bila perlu.', 'info');
      }
    } finally {
      setIsGeocoding(false);
    }
  };

  const getAllKecamatan = (organisasi: 'IPNU' | 'IPPNU') => {
    const zones = organisasi === 'IPNU' ? IPNU_ZONES : IPPNU_ZONES;
    const allKec = zones.flatMap(z => z.kecamatan);
    return Array.from(new Set(allKec)).sort();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOpenPKForm) {
      showToast('Akses ditolak: Anda hanya memiliki mode baca untuk Master PK.', 'error');
      return;
    }
    if (!isPkInKoorzonScope(formData.zona, formData.kecamatan)) {
      showToast(`Koorzon hanya berwenang mengusulkan PK di wilayah ${capability.assignedZona}.`, 'error');
      return;
    }
    if (!formData.namaPK.trim()) {
      showToast('Nama PK/Komisariat wajib diisi', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const trimmedAlamat = (formData.alamat || '').trim();
      let payloadLat = formData.lat;
      let payloadLng = formData.lng;

      if (
        trimmedAlamat &&
        !hasManualPin &&
        (trimmedAlamat.toLowerCase() !== initialAlamat.trim().toLowerCase() ||
          !isValidLatLng(payloadLat, payloadLng) ||
          isDefaultCirebonPlaceholder(payloadLat, payloadLng))
      ) {
        const autoGeo = await geocodeAddress({
          address: trimmedAlamat,
          kecamatan: formData.kecamatan,
          namaLembaga: formData.namaPK,
        });
        payloadLat = autoGeo.lat;
        payloadLng = autoGeo.lng;
      }

      const resolvedSaveCoords = resolveEntityCoordinates({
        primaryLat: payloadLat,
        primaryLng: payloadLng,
        kecamatan: formData.kecamatan,
        alamat: trimmedAlamat,
        organisasi: formData.organisasi || 'IPNU',
      });

      const payloadData = {
        ...formData,
        lat: resolvedSaveCoords.lat,
        lng: resolvedSaveCoords.lng,
      };

      if (!canManageMasterPk && canProposePKUpdate && activeWorkspace) {
        const existingPk = editingId ? pks.find((item) => item.id === editingId) : null;
        let proposedId = payloadData.pkId;
        if (!editingId && !proposedId) {
          proposedId = await pkService.generatePkId(payloadData.namaPK, payloadData.zona);
        }
        await proposePendingUpdate({
          workspace: activeWorkspace,
          roleWorkspace: capability.isKoorzon && !capability.isWakilAdminInWindow ? 'KOORZON' : (capability.roleWorkspace || 'WAKIL_ADMIN'),
          target_collection: 'master_pk',
          target_doc_id: editingId || `new_${Date.now()}`,
          action_type: editingId ? 'update' : 'create',
          old_data: existingPk ? { ...existingPk } : {},
          new_data: {
            ...payloadData,
            pkId: proposedId,
          },
          reason: editingId
            ? `Usulan pembaruan Master PK "${payloadData.namaPK}" (${payloadData.zona})`
            : `Usulan penambahan Master PK "${payloadData.namaPK}" (${payloadData.zona})`,
          actor: {
            uid: user?.uid || 'system',
            actorName: userData?.displayName || user?.displayName || user?.email || 'Pengurus Workspace',
            actorEmail: user?.email,
          },
        });
        showToast('Usulan perubahan Master PK dikirim ke antrean Moderasi Admin Utama.', 'success');
        setIsModalOpen(false);
        setFormData(INITIAL_PK_DATA);
        return;
      }

      if (editingId) {
        await pkService.updatePK(editingId, payloadData, user?.uid || 'system');
        showToast('Data PK berhasil diperbarui', 'success');
      } else {
        let generatedId = payloadData.pkId;
        if (!generatedId) {
          generatedId = await pkService.generatePkId(payloadData.namaPK, payloadData.zona);
        }
        await pkService.addPK({ ...payloadData, pkId: generatedId }, user?.uid || 'system');
        showToast('Komisariat baru berhasil ditambahkan', 'success');
      }
      setIsModalOpen(false);
      setFormData(INITIAL_PK_DATA);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus data PK.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    if (!deleteConfirmId) return;
    try {
      await pkService.deletePK(deleteConfirmId);
      showToast('Komisariat berhasil dihapus', 'success');
      setDeleteConfirmId(null);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };

  const handleExportExcel = async () => {
    setIsExportingExcel(true);
    try {
      let sourcePks = pks;
      if (hasMore) {
        const allSnap = await getDocs(pkService.getPKsBaseQuery());
        sourcePks = allSnap.docs.map((d) => pkService.mapDoc(d.id, d.data()));
      }

      const targetPks = sourcePks.filter((p) =>
        doesPkMatchFilters(p, {
          searchTerm,
          selectedBanom,
          selectedZona,
          selectedKecamatan,
          selectedStatus,
          selectedKelengkapan,
        })
      );

      if (targetPks.length === 0) {
        showToast('Tidak ada data Master PK yang cocok untuk diekspor.', 'info');
        return;
      }

      const periodesByPkId = new Map<string, MasterPkPeriode[]>();
      for (let i = 0; i < targetPks.length; i += 10) {
        const chunk = targetPks.slice(i, i + 10);
        await Promise.all(
          chunk.map(async (pk) => {
            try {
              const list = await pkService.listPeriodes(pk.id);
              periodesByPkId.set(pk.id, list);
            } catch {
              periodesByPkId.set(pk.id, []);
            }
          })
        );
      }

      const masterRows: Record<string, any>[] = [];
      const periodeRows: Record<string, any>[] = [];

      let aktifCount = 0;
      let graceCount = 0;
      let revitalisasiCount = 0;
      let skLengkapCount = 0;
      let arsipSusunanCount = 0;
      const zonaCounts = new Map<string, number>();

      targetPks.forEach((p, idx) => {
        const periodes = periodesByPkId.get(p.id) || [];
        const latestPeriode = periodes[0];
        const latestStrukturFlat =
          latestPeriode?.struktur
            ? groupedStrukturToFlat(latestPeriode.struktur)
            : getEffectiveStruktur(p);

        const effectiveStatusAktif = resolveEffectivePkStatusAktif(p);
        if (effectiveStatusAktif === 'Aktif') aktifCount++;
        else if (effectiveStatusAktif === 'Masa Tenggang') graceCount++;
        else revitalisasiCount++;

        const arsipStatus: KelengkapanArsipSk =
          latestPeriode?.kelengkapanArsip ||
          p.statusArsipTerakhir ||
          (p.fileSpUrl || (p.nomorSpTerakhir && p.nomorSpTerakhir !== '-')
            ? 'SK Lengkap'
            : 'Arsip Susunan Pengurus');
        if (arsipStatus === 'SK Lengkap') skLengkapCount++;
        else arsipSusunanCount++;

        const zonaLabel = p.zona || 'Zona 1';
        zonaCounts.set(zonaLabel, (zonaCounts.get(zonaLabel) || 0) + 1);

        const namaKetua = latestPeriode?.namaKetua || p.namaKetua || '-';
        const namaSekretaris = latestPeriode?.namaSekretaris || p.namaSekretaris || '-';
        const namaPembina = latestPeriode?.namaPembina || p.namaPembina || '-';
        const fileSpUrl = latestPeriode?.fileSpUrl || p.fileSpUrl || '-';
        const fileLampiranUrl =
          latestPeriode?.fileLampiranUrl || p.fileLampiranUrl || p.driveFileUrl || '-';

        masterRows.push({
          No: idx + 1,
          'ID PK': p.pkId || p.id,
          'Nama Lembaga': p.namaPk || p.namaPK,
          'Jenis Lembaga': p.jenisLembaga || inferJenisLembaga(p.namaPk || p.namaPK),
          Organisasi: p.organisasi,
          Kecamatan: p.kecamatan || '-',
          'PAC Induk': p.pacInduk || formatPacInduk(p.kecamatan, p.organisasi) || '-',
          Zona: zonaLabel,
          Koorzon: p.koorzon || '-',
          'Periode Terakhir': latestPeriode?.masaKhidmat || p.periodeTerakhir || p.masaKhidmat || '-',
          'Nomor SP': latestPeriode?.nomorSp || p.nomorSpTerakhir || p.nomor_sk || '-',
          'Tanggal Ditetapkan':
            latestPeriode?.tanggalDitetapkan || p.tanggalMulaiTerakhir || p.tgl_mulai_sk || '-',
          'Tanggal Berakhir':
            latestPeriode?.tanggalBerakhir || p.tanggalBerakhirTerakhir || p.tgl_berakhir_sk || '-',
          'Status Aktif': effectiveStatusAktif,
          'Kelengkapan Arsip': arsipStatus,
          'Jumlah Periode': Math.max(periodes.length, p.periodesCount || 0, p.masaKhidmat ? 1 : 0),
          'Nama Ketua': namaKetua,
          'Nama Sekretaris': namaSekretaris,
          'Nama Pembina': namaPembina,
          'Jumlah Pengurus': latestStrukturFlat.length,
          'Jumlah Anggota': p.jumlahAnggota || 0,
          'Struktur Kepengurusan':
            latestStrukturFlat.map((s) => `${s.jabatan}: ${s.nama}`).join('; ') || '-',
          'Link File SP': fileSpUrl,
          'Link File Lampiran': fileLampiranUrl,
        });

        if (periodes.length > 0) {
          periodes.forEach((per) => {
            const perFlat = groupedStrukturToFlat(per.struktur);
            periodeRows.push({
              'Nama Lembaga': p.namaPk || p.namaPK,
              Organisasi: per.organisasi || p.organisasi,
              Zona: zonaLabel,
              Kecamatan: p.kecamatan || '-',
              'Masa Khidmat': per.masaKhidmat || '-',
              'Periode Terbaru': per.isPeriodeTerbaru ? 'Ya' : 'Tidak',
              'Nomor SP': per.nomorSp || '-',
              'Tanggal Ditetapkan': per.tanggalDitetapkan || '-',
              'Tanggal Berakhir': per.tanggalBerakhir || '-',
              'Kelengkapan Arsip': per.kelengkapanArsip,
              'Nama Ketua': per.namaKetua || '-',
              'Nama Sekretaris': per.namaSekretaris || '-',
              'Jumlah Pengurus': perFlat.length,
              'Link File SP': per.fileSpUrl || '-',
              'Link File Lampiran': per.fileLampiranUrl || '-',
            });
          });
        } else {
          periodeRows.push({
            'Nama Lembaga': p.namaPk || p.namaPK,
            Organisasi: p.organisasi,
            Zona: zonaLabel,
            Kecamatan: p.kecamatan || '-',
            'Masa Khidmat': p.periodeTerakhir || p.masaKhidmat || '-',
            'Periode Terbaru': 'Ya',
            'Nomor SP': p.nomorSpTerakhir || p.nomor_sk || '-',
            'Tanggal Ditetapkan': p.tanggalMulaiTerakhir || p.tgl_mulai_sk || '-',
            'Tanggal Berakhir': p.tanggalBerakhirTerakhir || p.tgl_berakhir_sk || '-',
            'Kelengkapan Arsip': arsipStatus,
            'Nama Ketua': namaKetua,
            'Nama Sekretaris': namaSekretaris,
            'Jumlah Pengurus': latestStrukturFlat.length,
            'Link File SP': fileSpUrl,
            'Link File Lampiran': fileLampiranUrl,
          });
        }
      });

      const summaryRows: Array<{ Kategori: string; Keterangan: string; Jumlah: number }> = [
        { Kategori: 'Ringkasan', Keterangan: 'Total Lembaga Komisariat Diekspor', Jumlah: targetPks.length },
        { Kategori: 'Ringkasan', Keterangan: 'Total Riwayat Periode SP', Jumlah: periodeRows.length },
        { Kategori: 'Status Aktif', Keterangan: 'Aktif', Jumlah: aktifCount },
        { Kategori: 'Status Aktif', Keterangan: 'Masa Tenggang (< 60 Hari)', Jumlah: graceCount },
        { Kategori: 'Status Aktif', Keterangan: 'Perlu Revitalisasi', Jumlah: revitalisasiCount },
        { Kategori: 'Kelengkapan Arsip', Keterangan: 'SP Lengkap', Jumlah: skLengkapCount },
        { Kategori: 'Kelengkapan Arsip', Keterangan: 'Arsip Susunan Pengurus', Jumlah: arsipSusunanCount },
        ...ALL_MASTER_PK_ZONAS.map((z) => ({
          Kategori: 'Distribusi Zona',
          Keterangan: z,
          Jumlah: zonaCounts.get(z) || 0,
        })),
      ];

      const wsMaster = XLSX.utils.json_to_sheet(masterRows);
      wsMaster['!cols'] = [
        { wch: 5 },  // No
        { wch: 24 }, // ID PK
        { wch: 36 }, // Nama Lembaga
        { wch: 18 }, // Jenis Lembaga
        { wch: 12 }, // Organisasi
        { wch: 18 }, // Kecamatan
        { wch: 24 }, // PAC Induk
        { wch: 10 }, // Zona
        { wch: 12 }, // Koorzon
        { wch: 16 }, // Periode Terakhir
        { wch: 24 }, // Nomor SP
        { wch: 16 }, // Tanggal Ditetapkan
        { wch: 16 }, // Tanggal Berakhir
        { wch: 18 }, // Status Aktif
        { wch: 24 }, // Kelengkapan Arsip
        { wch: 14 }, // Jumlah Periode
        { wch: 24 }, // Nama Ketua
        { wch: 24 }, // Nama Sekretaris
        { wch: 26 }, // Nama Pembina
        { wch: 15 }, // Jumlah Pengurus
        { wch: 14 }, // Jumlah Anggota
        { wch: 60 }, // Struktur Kepengurusan
        { wch: 40 }, // Link File SP
        { wch: 40 }, // Link File Lampiran
      ];

      const wsPeriodes = XLSX.utils.json_to_sheet(periodeRows);
      wsPeriodes['!cols'] = [
        { wch: 36 }, // Nama Lembaga
        { wch: 12 }, // Organisasi
        { wch: 10 }, // Zona
        { wch: 18 }, // Kecamatan
        { wch: 16 }, // Masa Khidmat
        { wch: 15 }, // Periode Terbaru
        { wch: 24 }, // Nomor SP
        { wch: 16 }, // Tanggal Ditetapkan
        { wch: 16 }, // Tanggal Berakhir
        { wch: 24 }, // Kelengkapan Arsip
        { wch: 24 }, // Nama Ketua
        { wch: 24 }, // Nama Sekretaris
        { wch: 15 }, // Jumlah Pengurus
        { wch: 40 }, // Link File SP
        { wch: 40 }, // Link File Lampiran
      ];

      const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
      wsSummary['!cols'] = [{ wch: 22 }, { wch: 38 }, { wch: 14 }];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, wsMaster, 'Master PK');
      XLSX.utils.book_append_sheet(workbook, wsPeriodes, 'Riwayat Periode SP');
      XLSX.utils.book_append_sheet(workbook, wsSummary, 'Rekapitulasi');
      XLSX.writeFile(
        workbook,
        `Master_PK_IPNU_IPPNU_${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      showToast(
        `Berhasil mengekspor ${targetPks.length} lembaga PK (${periodeRows.length} riwayat periode SP) ke Excel.`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal mengekspor Excel Master PK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const pkStatusSummary = useMemo(() => {
    if (pkServerSummary && hasMore) {
      return pkServerSummary;
    }
    let aktif = 0;
    let masaTenggang = 0;
    let perluRevitalisasi = 0;
    for (const p of pks) {
      const s = resolveEffectivePkStatusAktif(p);
      if (s === 'Aktif') aktif++;
      else if (s === 'Masa Tenggang') masaTenggang++;
      else perluRevitalisasi++;
    }
    return { total: pks.length, aktif, masaTenggang, perluRevitalisasi };
  }, [pks, pkServerSummary, hasMore]);

  const kecamatanFilterOptions = useMemo(() => {
    const set = new Set<string>();
    if (selectedBanom === 'IPPNU') {
      IPPNU_ZONES.forEach((z) => z.kecamatan.forEach((k) => set.add(k)));
    } else if (selectedBanom === 'IPNU') {
      IPNU_ZONES.forEach((z) => z.kecamatan.forEach((k) => set.add(k)));
    } else {
      IPNU_ZONES.forEach((z) => z.kecamatan.forEach((k) => set.add(k)));
      IPPNU_ZONES.forEach((z) => z.kecamatan.forEach((k) => set.add(k)));
    }
    pks.forEach((p) => {
      if (p.kecamatan && (selectedBanom === 'Semua' || p.organisasi === selectedBanom)) {
        set.add(p.kecamatan);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [pks, selectedBanom]);

  const activeZonaDropdownOptions = useMemo(() => {
    if (selectedBanom === 'IPPNU') return IPPNU_ZONES;
    if (selectedBanom === 'IPNU') return IPNU_ZONES;
    return ALL_MASTER_PK_ZONAS.map((z) => ({ zona: z, koorzon: '' }));
  }, [selectedBanom]);

  const filteredPks = useMemo(() => {
    return pks.filter((p) =>
      doesPkMatchFilters(p, {
        searchTerm,
        selectedBanom,
        selectedZona,
        selectedKecamatan,
        selectedStatus,
        selectedKelengkapan,
      })
    );
  }, [pks, searchTerm, selectedBanom, selectedZona, selectedKecamatan, selectedStatus, selectedKelengkapan]);

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <Building2 className="text-teal-400" />
            Master Pimpinan Komisariat (PK)
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            Direktori Induk Lembaga Komisariat, Riwayat Periode SP, &amp; Radar Revitalisasi.
          </p>
        </div>

        <PageHeaderToolbar label="Aksi Master PK">
          {canEditDatabase && (
            <HeaderIconButton
              icon={<RefreshCw size={17} className={cn(isSyncing && 'animate-spin')} />}
              label={isSyncing ? 'Menyingkronkan Basis Data...' : 'Sinkronkan Basis Data'}
              tone="emerald"
              onClick={handleSyncData}
              disabled={isSyncing}
            />
          )}

          {canEditDatabase && (
            <HeaderIconButton
              icon={<GitMerge size={17} className={cn(isMergingDuplicates && 'animate-spin')} />}
              label={isMergingDuplicates ? 'Menggabungkan Duplikat...' : 'Gabungkan Duplikat Master PK'}
              tone="amber"
              onClick={() => setIsMergeConfirmOpen(true)}
              disabled={isMergingDuplicates}
            />
          )}

          {canEditDatabase && (
            <HeaderIconButton
              icon={<Trash2 size={17} />}
              label={isExecutingCleanup ? 'Membersihkan SP & Vakum...' : 'Bersihkan SP & Vakum'}
              tone="rose"
              onClick={handleOpenCleanupModal}
              disabled={isExecutingCleanup}
            />
          )}

          {canManageMasterPk && (
            <HeaderIconButton
              icon={<FileText size={17} />}
              label="Sinkronisasi Drive SP"
              tone="teal"
              onClick={() => {
                setIsDriveModalOpen(true);
                if (scannedDriveRecords.length === 0 && !isDriveScanning) {
                  void handleScanDriveFolder(false);
                }
              }}
            />
          )}

          <HeaderIconButton
            icon={
              isExportingExcel ? (
                <Loader2 size={17} className="animate-spin" />
              ) : (
                <Download size={17} />
              )
            }
            label={isExportingExcel ? 'Menyiapkan Export Excel...' : 'Export Excel'}
            tone="teal"
            onClick={() => void handleExportExcel()}
            disabled={isExportingExcel}
          />

          {canOpenPKForm && (
            <>
              <PageHeaderDivider />
              <HeaderIconButton
                icon={<Plus size={18} />}
                label={canManageMasterPk ? 'Tambah Komisariat' : 'Ajukan Komisariat'}
                tone="primary-teal"
                onClick={handleOpenAdd}
              />
            </>
          )}
        </PageHeaderToolbar>
      </div>

      {canProposePKUpdate ? (
        <div className="bg-teal-500/10 border border-teal-500/30 rounded-2xl px-4 py-3 text-xs text-teal-700 dark:text-teal-300">
          <strong>Mode Pengajuan Ruang Kerja ({activeWorkspace?.nama_lembaga}):</strong> Penambahan/edit Master PK akan masuk ke antrean <strong>Moderasi Admin Utama</strong> sebelum diterapkan ke database induk.
        </div>
      ) : !canEditDatabase && capability.isWorkspaceMode && capability.isWakilAdmin && !capability.isWakilAdminInWindow ? (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          <strong>Jendela Akses Wakil Admin Berakhir / Belum Aktif:</strong> Saat ini mode <strong>Hanya Lihat</strong>; hubungi Admin Utama untuk memperpanjang akses.
        </div>
      ) : !canEditDatabase ? (
        <ReadOnlyBanner role={role} moduleName="Master Pimpinan Komisariat (PK)" />
      ) : null}

      {/* Compact 4-Column Hairline SK Status Summary Strip */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-[var(--border-main)] overflow-hidden">
        {[
          { label: 'Total Lembaga Unik', count: pkStatusSummary.total, statusKey: 'Semua', accent: 'text-teal-600 dark:text-teal-400' },
          { label: 'Aktif', count: pkStatusSummary.aktif, statusKey: 'Aktif', accent: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Masa Tenggang (<60h)', count: pkStatusSummary.masaTenggang, statusKey: 'Masa Tenggang', accent: 'text-amber-600 dark:text-amber-400' },
          { label: 'Perlu Revitalisasi', count: pkStatusSummary.perluRevitalisasi, statusKey: 'Perlu Revitalisasi', accent: 'text-rose-600 dark:text-rose-400' },
        ].map((card) => {
          const isSelected = selectedStatus === card.statusKey;
          return (
            <button
              key={card.statusKey}
              type="button"
              onClick={() => setSelectedStatus(card.statusKey)}
              className={cn(
                'text-left px-4 py-3 transition-colors cursor-pointer',
                isSelected ? 'bg-[var(--bg-app)]/80' : 'hover:bg-[var(--bg-app)]/40'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[var(--text-muted)]">{card.label}</p>
                {isSelected && <span className={cn('w-1.5 h-1.5 rounded-full bg-current', card.accent)} />}
              </div>
              <p className={cn('text-2xl font-black tabular-nums mt-0.5', isSelected ? card.accent : 'text-[var(--text-main)]')}>
                {card.count}
              </p>
            </button>
          );
        })}
      </div>

      {/* Radar Revitalisasi & Unlinked SK Notices (Quiet Hairline Strips) */}
      {(pkStatusSummary.perluRevitalisasi > 0 || pkStatusSummary.masaTenggang > 0) && (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertTriangle size={15} className="text-rose-500 shrink-0" />
            <p className="text-xs text-[var(--text-muted)] truncate">
              <strong className="text-[var(--text-main)]">Radar Revitalisasi:</strong>{' '}
              <strong className="text-rose-500 tabular-nums">{pkStatusSummary.perluRevitalisasi}</strong> Perlu Revitalisasi ·{' '}
              <strong className="text-amber-500 tabular-nums">{pkStatusSummary.masaTenggang}</strong> Masa Tenggang (&lt;60h)
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {pkStatusSummary.perluRevitalisasi > 0 && (
              <button
                type="button"
                onClick={() => setSelectedStatus('Perlu Revitalisasi')}
                className="h-8 px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Perlu Revitalisasi ({pkStatusSummary.perluRevitalisasi})
              </button>
            )}
            {pkStatusSummary.masaTenggang > 0 && (
              <button
                type="button"
                onClick={() => setSelectedStatus('Masa Tenggang')}
                className="h-8 px-2.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                Masa Tenggang ({pkStatusSummary.masaTenggang})
              </button>
            )}
          </div>
        </div>
      )}

      {unlinkedPkWorkspaces.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderKanban size={15} className="text-teal-500 shrink-0" />
            <p className="text-xs text-[var(--text-muted)] truncate">
              <strong className="text-[var(--text-main)]">{unlinkedPkWorkspaces.length} SP Komisariat Ruang Kerja</strong> belum masuk Master PK:{' '}
              {unlinkedPkWorkspaces.slice(0, 2).map((ws) => ws.nama_lembaga).join(', ')}
              {unlinkedPkWorkspaces.length > 2 ? ` +${unlinkedPkWorkspaces.length - 2} lainnya` : ''}
            </p>
          </div>
          {(canEditDatabase || canPublishSk) && (
            <button
              type="button"
              disabled={isReconcilingWorkspaces}
              onClick={handleSyncUnlinkedPkWorkspaces}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={12} className={isReconcilingWorkspaces ? 'animate-spin' : ''} />
              <span>{isReconcilingWorkspaces ? 'Mendaftarkan...' : 'Daftarkan ke Master PK'}</span>
            </button>
          )}
        </div>
      )}

      {/* Search, Quick Filters & Analytics Chart Toggle */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
        <div className="relative w-full xl:w-72 shrink-0">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari nama lembaga, ketua, PAC..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl pl-9 pr-3 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:border-teal-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedBanom}
            onChange={(e) => {
              const next = e.target.value as 'Semua' | 'IPNU' | 'IPPNU';
              setSelectedBanom(next);
              if (next === 'IPPNU' && selectedZona === 'Zona 7') {
                setSelectedZona('Semua');
              }
              setChartZonaBanom(next === 'IPPNU' ? 'IPPNU' : 'IPNU');
              if (next === 'IPPNU' || next === 'IPNU') {
                setZonaPanelBanom(next);
              }
            }}
            aria-label="Filter Banom"
            className="h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-teal-500 cursor-pointer"
          >
            <option value="Semua">Semua Banom</option>
            <option value="IPNU">IPNU (7 Zona)</option>
            <option value="IPPNU">IPPNU (6 Zona)</option>
          </select>

          <select
            value={selectedZona}
            onChange={(e) => setSelectedZona(e.target.value)}
            aria-label="Filter Zona"
            className="h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-teal-500 cursor-pointer"
          >
            <option value="Semua">
              {selectedBanom === 'IPPNU'
                ? 'Semua Zona IPPNU (1-6)'
                : 'Semua Zona (1-7)'}
            </option>
            {activeZonaDropdownOptions.map((item) => (
              <option key={item.zona} value={item.zona}>
                {item.koorzon && !item.koorzon.toLowerCase().includes('belum disinkronkan')
                  ? `${item.zona} · ${item.koorzon}`
                  : item.zona}
              </option>
            ))}
          </select>

          <select
            value={selectedKecamatan}
            onChange={(e) => setSelectedKecamatan(e.target.value)}
            aria-label="Filter Kecamatan atau PAC"
            className="h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-teal-500 cursor-pointer"
          >
            <option value="Semua">Semua Kecamatan/PAC</option>
            {kecamatanFilterOptions.map((k) => (
              <option key={k} value={k}>Kec. {k}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            aria-label="Filter Status Kepengurusan"
            className="h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-teal-500 cursor-pointer"
          >
            <option value="Semua">Semua Status</option>
            <option value="Aktif">Aktif</option>
            <option value="Masa Tenggang">Masa Tenggang</option>
            <option value="Perlu Revitalisasi">Perlu Revitalisasi</option>
          </select>

          <select
            value={selectedKelengkapan}
            onChange={(e) => setSelectedKelengkapan(e.target.value)}
            aria-label="Filter Kelengkapan Arsip SP"
            className="h-9 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-2.5 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-teal-500 cursor-pointer"
          >
            <option value="Semua">Semua Arsip SP</option>
            <option value="SK Lengkap">SP Lengkap</option>
            <option value="Arsip Susunan Pengurus">Arsip Susunan Pengurus</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setZonaPanelBanom('IPPNU');
              setShowZonaPanel((prev) => !prev);
            }}
            aria-expanded={showZonaPanel}
            className={cn(
              'h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap',
              showZonaPanel
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <Layers size={14} />
            <span>Zona IPPNU (6)</span>
          </button>

          <button
            type="button"
            onClick={() => setShowChartAnalytics((prev) => !prev)}
            aria-expanded={showChartAnalytics}
            className={cn(
              'h-9 px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap',
              showChartAnalytics
                ? 'bg-teal-500/10 border-teal-500/40 text-teal-600 dark:text-teal-400'
                : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            <BarChart3 size={14} />
            <span>{showChartAnalytics ? 'Tutup Grafik' : 'Grafik Sebaran'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Zone Directory: 6 Zona IPPNU & 7 Zona IPNU */}
      {showZonaPanel && (
        <div className="bg-[var(--bg-card)] p-4 sm:p-5 rounded-2xl border border-[var(--border-main)] shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-3">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[var(--text-main)] flex items-center gap-2">
                <Layers size={16} className="text-emerald-500" />
                {zonaPanelBanom === 'IPPNU'
                  ? 'Daftar 6 Zona PC IPPNU Kabupaten Cirebon'
                  : 'Daftar 7 Zona PC IPNU Kabupaten Cirebon'}
              </h2>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Klik salah satu kartu zona untuk memfilter daftar PK secara langsung.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setZonaPanelBanom('IPPNU')}
                className={cn(
                  'px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  zonaPanelBanom === 'IPPNU'
                    ? 'bg-emerald-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                IPPNU (6 Zona)
              </button>
              <button
                type="button"
                onClick={() => setZonaPanelBanom('IPNU')}
                className={cn(
                  'px-3 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  zonaPanelBanom === 'IPNU'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                IPNU (7 Zona)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(zonaPanelBanom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES).map((z) => {
              const countPk = pks.filter(
                (p) => p.organisasi === zonaPanelBanom && p.zona === z.zona
              ).length;
              const isSelected = selectedBanom === zonaPanelBanom && selectedZona === z.zona;
              return (
                <button
                  key={`${zonaPanelBanom}-${z.zona}`}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      setSelectedBanom('Semua');
                      setSelectedZona('Semua');
                    } else {
                      setSelectedBanom(zonaPanelBanom);
                      setSelectedZona(z.zona);
                      setChartZonaBanom(zonaPanelBanom);
                    }
                  }}
                  className={cn(
                    'text-left p-3.5 rounded-xl border transition-all space-y-1.5 cursor-pointer',
                    isSelected
                      ? 'bg-emerald-500/10 border-emerald-500/50 ring-1 ring-emerald-500/30'
                      : 'bg-[var(--bg-app)]/50 border-[var(--border-main)] hover:border-emerald-500/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-[var(--text-main)]">
                      {z.zona} · {zonaPanelBanom}
                    </span>
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {countPk} PK
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold text-[var(--text-main)]/85 truncate">
                    Koorzon: {z.koorzon}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] line-clamp-2">
                    {z.kecamatan.join(', ')}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Collapsible Recharts Visualization: Distribusi Kader PR / PK / PAC */}
      {showChartAnalytics && (
        <div className="bg-[var(--bg-card)] p-5 rounded-2xl border border-[var(--border-main)] shadow-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-3.5">
            <div>
              <p className="text-[11px] font-semibold text-teal-600 dark:text-teal-400 tabular-nums">
                Total {distributionData.total.toLocaleString('id-ID')} Kader
              </p>
              <h2 className="text-base md:text-lg font-bold text-[var(--text-main)] flex items-center gap-2">
                <TrendingUp className="text-teal-500" size={18} />
                Sebaran Anggota (PR / PK / PAC)
              </h2>
            </div>

            {/* Interactive Chart Mode Switcher */}
            <div className="flex items-center gap-1 p-1 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] shrink-0 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setChartView('bar')}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  chartView === 'bar'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <BarChart3 size={13} /> Batang
              </button>
              <button
                type="button"
                onClick={() => setChartView('pie')}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  chartView === 'pie'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <PieIcon size={13} /> Donut
              </button>
              <button
                type="button"
                onClick={() => setChartView('zona')}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  chartView === 'zona'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Layers size={13} /> Sebaran Zona
              </button>
            </div>
          </div>

          {chartView === 'zona' && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[var(--text-muted)]">
                Skema Zona: {chartZonaBanom === 'IPPNU' ? 'IPPNU (6 Zona)' : 'IPNU (7 Zona)'}
              </span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setChartZonaBanom('IPNU')}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer',
                    chartZonaBanom === 'IPNU'
                      ? 'bg-teal-600 text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  IPNU (7)
                </button>
                <button
                  type="button"
                  onClick={() => setChartZonaBanom('IPPNU')}
                  className={cn(
                    'px-2.5 py-1 rounded-md text-[11px] font-bold transition-colors cursor-pointer',
                    chartZonaBanom === 'IPPNU'
                      ? 'bg-emerald-600 text-white'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  )}
                >
                  IPPNU (6)
                </button>
              </div>
            </div>
          )}

          {/* 3-Column Hairline Breakdown Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 border border-[var(--border-main)] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-main)] bg-[var(--bg-app)]/50">
            {distributionData.byTingkat.map((item) => (
              <div
                key={item.tingkat}
                onMouseEnter={() => setSelectedTingkatHover(item.tingkat)}
                onMouseLeave={() => setSelectedTingkatHover(null)}
                className={cn(
                  'px-4 py-3 transition-colors cursor-pointer',
                  selectedTingkatHover === item.tingkat ? 'bg-teal-500/5' : ''
                )}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-bold text-[var(--text-main)]">{item.short}</span>
                  <span className="text-xs font-mono font-bold text-[var(--text-muted)] tabular-nums">
                    {item.persentase}%
                  </span>
                </div>
                <div className="text-xl font-black text-[var(--text-main)] tabular-nums">
                  {item.jumlah.toLocaleString('id-ID')}
                  <span className="text-xs font-normal text-[var(--text-muted)] ml-1">Kader</span>
                </div>
                <div className="w-full bg-[var(--border-main)] h-1 rounded-full overflow-hidden mt-2">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{ width: `${item.persentase}%`, backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Chart Container */}
          <div className="pt-2">
            {distributionData.total === 0 ? (
              <div className="h-60 w-full flex flex-col items-center justify-center text-center p-6 rounded-xl border border-dashed border-[var(--border-main)]">
                <BarChart3 className="text-teal-400 mb-2" size={22} />
                <h3 className="text-sm font-bold text-[var(--text-main)]">Belum ada data anggota terdaftar</h3>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {chartView === 'bar' ? (
                    <BarChart data={distributionData.byTingkat} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" opacity={0.2} />
                      <XAxis dataKey="short" tick={{ fill: '#888', fontSize: 11, fontWeight: 'bold' }} stroke="#555" />
                      <YAxis tick={{ fill: '#888', fontSize: 11 }} stroke="#555" tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v)} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '12px', color: '#fff', fontSize: '12px' }}
                        formatter={(value: any) => [`${Number(value).toLocaleString('id-ID')} Anggota`, 'Jumlah Kader']}
                      />
                      <Bar dataKey="jumlah" radius={[10, 10, 0, 0]} maxBarSize={64}>
                        {distributionData.byTingkat.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  ) : chartView === 'pie' ? (
                    <PieChart>
                      <Tooltip
                        contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '12px', color: '#fff', fontSize: '12px' }}
                        formatter={(value: any) => [`${Number(value).toLocaleString('id-ID')} Anggota`, 'Jumlah']}
                      />
                      <Legend verticalAlign="bottom" height={36} formatter={(value) => <span className="text-xs text-[var(--text-muted)] font-bold mx-1">{value}</span>} />
                      <Pie data={distributionData.byTingkat} dataKey="jumlah" nameKey="short" cx="50%" cy="48%" innerRadius={58} outerRadius={90} paddingAngle={4}>
                        {distributionData.byTingkat.map((entry, index) => (
                          <Cell key={`cell-pie-${index}`} fill={entry.color} stroke="#18181b" strokeWidth={2} />
                        ))}
                      </Pie>
                    </PieChart>
                  ) : (
                    <BarChart data={distributionData.byZona} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#333" opacity={0.2} />
                      <XAxis dataKey="zona" tick={{ fill: '#888', fontSize: 11, fontWeight: 'bold' }} stroke="#555" />
                      <YAxis tick={{ fill: '#888', fontSize: 11 }} stroke="#555" tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v)} />
                      <Tooltip contentStyle={{ backgroundColor: '#18181b', borderColor: '#27272a', borderRadius: '12px', color: '#fff', fontSize: '12px' }} />
                      <Legend verticalAlign="bottom" height={36} formatter={(value) => <span className="text-xs text-[var(--text-muted)] font-bold mx-1">{value}</span>} />
                      <Bar dataKey="PR (Ranting)" stackId="a" fill="#f59e0b" />
                      <Bar dataKey="PK (Komisariat)" stackId="a" fill="#14b8a6" />
                      <Bar dataKey="PAC (Kecamatan)" stackId="a" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between text-[11px] text-[var(--text-muted)] pt-3 border-t border-[var(--border-main)] mt-2">
              <span className="flex items-center gap-1.5">
                <Users size={13} className="text-teal-500" />
                Terintegrasi real-time dengan database keanggotaan
              </span>
              <span className="font-mono">PR (Ranting) · PK (Komisariat) · PAC (Kecamatan)</span>
            </div>
          </div>
        </div>
      )}

      {/* Compact Card Grid — 1 Card per Unique PK Institution (Anti-Duplikasi Antar-Periode) */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] py-16 text-center text-xs text-[var(--text-muted)]">
            <div className="w-8 h-8 border-3 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            Memuat data Master PK...
          </div>
        ) : filteredPks.length === 0 ? (
          <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] py-16 text-center text-xs text-[var(--text-muted)]">
            Tidak ada data pimpinan komisariat yang sesuai filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredPks.map((p) => {
              const struktur = getEffectiveStruktur(p);
              const statusAktif = resolveEffectivePkStatusAktif(p);
              const arsipStatus: KelengkapanArsipSk =
                p.statusArsipTerakhir ||
                (p.fileSpUrl || (p.nomorSpTerakhir && p.nomorSpTerakhir !== '-')
                  ? 'SK Lengkap'
                  : 'Arsip Susunan Pengurus');
              const linkedWs = matchPkToWorkspace(p, pkWorkspaces);
              const canEnterWs =
                Boolean(linkedWs) &&
                (canEditDatabase ||
                  availableWorkspaces.some((opt) => opt.workspace.id === linkedWs?.id));

              return (
                <div
                  key={p.id}
                  className={cn(
                    'bg-[var(--bg-card)] rounded-3xl border p-4 sm:p-5 shadow-md flex flex-col justify-between gap-3.5 transition-all hover:border-teal-500/40',
                    statusAktif === 'Perlu Revitalisasi'
                      ? 'border-rose-500/30'
                      : statusAktif === 'Masa Tenggang'
                        ? 'border-amber-500/30'
                        : 'border-[var(--border-main)]'
                  )}
                >
                  <div className="space-y-2.5">
                    {/* Top badges */}
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 text-[10px] font-black uppercase">
                          {p.organisasi}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)] text-[10px] font-bold">
                          {p.jenisLembaga || inferJenisLembaga(p.namaPk || p.namaPK)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bg-app)] text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold">
                          {p.zona}
                        </span>
                      </div>

                      <span
                        className={cn(
                          'px-2.5 py-0.5 rounded-lg text-[10px] font-black uppercase border',
                          statusAktif === 'Aktif'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                            : statusAktif === 'Masa Tenggang'
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
                        )}
                      >
                        {statusAktif}
                      </span>
                    </div>

                    {/* Title & PAC/Kecamatan */}
                    <div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedDetailPreviewOnly(false);
                          setSelectedStrukturPk(p);
                        }}
                        className="text-left font-black text-sm sm:text-base text-[var(--text-main)] hover:text-teal-500 dark:hover:text-teal-400 transition-colors line-clamp-2 cursor-pointer"
                      >
                        {p.namaPk || p.namaPK}
                      </button>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-1.5 flex-wrap">
                        <MapPin size={11} className="text-teal-500 shrink-0" />
                        <span>{p.kecamatan ? `Kec. ${p.kecamatan}` : 'Kab. Cirebon'}</span>
                        {p.pacInduk && <span>· {p.pacInduk}</span>}
                      </p>
                    </div>

                    {/* Ketua & Latest Period */}
                    <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                          <UserCheck size={12} className="text-teal-500" /> Ketua
                        </span>
                        <span className="font-bold text-[var(--text-main)] truncate max-w-[65%] text-right">
                          {p.namaKetua || '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                          <Calendar size={12} className="text-teal-500" /> Periode Terkini
                        </span>
                        <span className="font-mono font-bold text-[var(--text-main)] text-[11px]">
                          {p.periodeTerakhir || p.masaKhidmat || '-'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-main)]">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border',
                            arsipStatus === 'SK Lengkap'
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                          )}
                        >
                          {arsipStatus === 'SK Lengkap' ? <FileCheck2 size={11} /> : <FileText size={11} />}
                          {arsipStatus === 'SK Lengkap' ? 'SP Lengkap' : arsipStatus}
                        </span>
                        <span className="text-[10px] font-bold text-[var(--text-muted)]">
                          {p.periodesCount && p.periodesCount > 1
                            ? `${p.periodesCount} Periode`
                            : `${struktur.length} Pengurus`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card Action Bar */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-main)]">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDetailPreviewOnly(false);
                        setSelectedStrukturPk(p);
                      }}
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-2xl bg-teal-600/15 hover:bg-teal-600 hover:text-white text-teal-600 dark:text-teal-400 border border-teal-500/25 text-xs font-bold transition-all cursor-pointer"
                    >
                      <Network size={14} />
                      <span>Detail &amp; Struktur</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      {p.fileSpUrl?.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSpModal({
                              url: p.fileSpUrl!.trim(),
                              fileName:
                                p.driveFileName ||
                                `SP_${p.namaPK}_${p.masaKhidmat || p.periodeTerakhir || 'Terbaru'}`,
                              title: `Surat Pengesahan (SP) — ${p.namaPK}`,
                            })
                          }
                          className="min-w-[44px] min-h-[44px] rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition-colors cursor-pointer"
                          title="Pratinjau Surat Pengesahan (SP)"
                        >
                          <Eye size={15} />
                        </button>
                      )}
                      {linkedWs && canEnterWs && (
                        <Link
                          to={`/ruang-kerja?workspaceId=${encodeURIComponent(linkedWs.id)}&tab=profil`}
                          className="min-w-[44px] min-h-[44px] rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition-colors"
                          title="Buka Ruang Kerja PK"
                        >
                          <FolderKanban size={15} />
                        </Link>
                      )}
                      {canOpenPKForm && (
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(p)}
                          className="min-w-[44px] min-h-[44px] rounded-2xl bg-[var(--bg-app)] hover:bg-blue-500/20 text-blue-500 dark:text-blue-400 flex items-center justify-center transition-colors cursor-pointer"
                          title={canEditDatabase ? 'Edit' : 'Ajukan Pembaruan'}
                        >
                          <Edit2 size={15} />
                        </button>
                      )}
                      {canEditDatabase && (
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(p.id)}
                          className="min-w-[44px] min-h-[44px] rounded-2xl bg-[var(--bg-app)] hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 flex items-center justify-center transition-colors cursor-pointer"
                          title="Hapus"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-sm overflow-hidden">
          <PaginationFooter
            loadedCount={pks.length}
            totalCount={totalCount}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void loadPksPage(false)}
            entityLabel="komisariat"
          />
        </div>
      </div>

      {/* Add / Edit PK Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl space-y-3 p-4 sm:p-5 max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex flex-wrap justify-between items-center gap-2 pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <Building2 size={18} className="text-teal-500" />
                  {editingId ? 'Edit Data Lembaga & Struktur PK' : 'Tambah Data Lembaga & Struktur PK'}
                </h3>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 text-teal-600 dark:text-teal-400 border border-teal-500/30 text-[11px] font-bold cursor-pointer transition-colors">
                    {isParsingUpload ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                    <span>
                      {isParsingUpload
                        ? `Mengunggah SP${spUploadProgress !== null ? ` (${spUploadProgress}%)` : '...'}`
                        : 'Upload Surat SP'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp"
                      className="hidden"
                      disabled={isParsingUpload}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadSpFile(f, 'fill_form');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                    <X size={18} />
                  </button>
                </div>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2 lg:col-span-2">
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Lembaga</label>
                    <input
                      type="text"
                      required
                      value={formData.namaPK}
                      onChange={(e) => setFormData({ ...formData, namaPK: e.target.value })}
                      placeholder="PK IPNU SMK Nahdlatul Ulama"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Ketua</label>
                    <input
                      type="text"
                      value={formData.namaKetua}
                      onChange={(e) => setFormData({ ...formData, namaKetua: e.target.value })}
                      placeholder="Nama Ketua PK"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500 font-semibold"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Organisasi</label>
                    <select
                      value={formData.organisasi || 'IPNU'}
                      onChange={(e) => {
                        const org = e.target.value as 'IPNU' | 'IPPNU';
                        handleKecamatanChange(formData.kecamatan, org);
                      }}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500 font-bold"
                    >
                      <option value="IPNU">IPNU (Pelajar Putra)</option>
                      <option value="IPPNU">IPPNU (Pelajar Putri)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Kecamatan (Kab. Cirebon)</label>
                    <select
                      value={formData.kecamatan}
                      onChange={(e) => handleKecamatanChange(e.target.value, formData.organisasi || 'IPNU')}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    >
                      <option value="">-- Pilih Kecamatan --</option>
                      {getAllKecamatan(formData.organisasi || 'IPNU').map(kec => (
                        <option key={kec} value={kec}>{kec}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status Keaktifan SP</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    >
                      <option value="Aktif">Aktif</option>
                      <option value="Vakum">Vakum</option>
                      <option value="Non Aktif">Non Aktif</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nomor SP (Surat Pengesahan)</label>
                    <input
                      type="text"
                      value={formData.nomor_sk || ''}
                      onChange={(e) => setFormData({ ...formData, nomor_sk: e.target.value })}
                      placeholder="032/PC/SP/XIX/7354/VII/2022"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Mulai SP</label>
                    <input
                      type="date"
                      value={formData.tgl_mulai_sk || ''}
                      onChange={(e) => setFormData({ ...formData, tgl_mulai_sk: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Berakhir SP</label>
                    <input
                      type="date"
                      value={formData.tgl_berakhir_sk || ''}
                      onChange={(e) => {
                        const nextEnd = e.target.value;
                        const nextStatus = nextEnd
                          ? evaluateSkActiveStatus(formData.tgl_mulai_sk, nextEnd, formData.masaKhidmat)
                          : formData.status;
                        setFormData({ ...formData, tgl_berakhir_sk: nextEnd, status: nextStatus });
                      }}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>
                </div>

                {/* Dokumen Surat Pengesahan (SP) Attachment Box */}
                <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-black text-[var(--text-main)] flex items-center gap-1.5">
                      <FileCheck2 size={14} className={formData.fileSpUrl ? 'text-emerald-500' : 'text-teal-500'} />
                      Berkas Surat Pengesahan (SP)
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] truncate">
                      {formData.fileSpUrl
                        ? formData.driveFileName || 'Berkas Surat Pengesahan (SP) sudah terunggah dan terlampir.'
                        : 'Belum ada file SP diunggah. Unggah PDF, DOCX/DOC, atau scan gambar SP (maks. 15 MB).'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {formData.fileSpUrl && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewSpModal({
                              url: formData.fileSpUrl,
                              fileName: formData.driveFileName || `SP_${formData.namaPK || 'PK'}`,
                              fileType: uploadedSpFileType || undefined,
                              title: `Surat Pengesahan (SP) — ${formData.namaPK || 'Komisariat'}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 text-[11px] font-bold transition-colors cursor-pointer"
                        >
                          <Eye size={12} /> Pratinjau SP
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUploadedSpFileType('');
                            setFormData((prev: any) => ({
                              ...prev,
                              fileSpUrl: '',
                              driveFileName: '',
                              statusArsipTerakhir:
                                prev.nomor_sk && prev.nomor_sk !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus',
                            }));
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/25 text-[11px] font-bold transition-colors cursor-pointer"
                          title="Lepas berkas SP"
                        >
                          <Trash2 size={12} /> Hapus SP
                        </button>
                      </>
                    )}
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold cursor-pointer transition-colors">
                      {isParsingUpload ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}
                      <span>
                        {isParsingUpload
                          ? `Mengunggah${spUploadProgress !== null ? ` ${spUploadProgress}%` : '...'}`
                          : formData.fileSpUrl
                            ? 'Ganti File SP'
                            : 'Upload File SP'}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp"
                        className="hidden"
                        disabled={isParsingUpload}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadSpFile(f, 'fill_form');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                {/* Struktur Kepengurusan Editor */}
                <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black text-[var(--text-main)] flex items-center gap-1.5">
                        <Network size={14} className="text-teal-500" />
                        Struktur Kepengurusan ({(formData.strukturKepengurusan || []).length} Entri)
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Susunan Pelindung, Pembina, BPH, Departemen, dan Lembaga dari SP / Lampiran.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData((prev: any) => ({
                          ...prev,
                          strukturKepengurusan: [
                            ...(prev.strukturKepengurusan || []),
                            { jabatan: '', nama: '', kategori: 'Badan Pengurus Harian' },
                          ],
                        }))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-bold"
                    >
                      <Plus size={12} /> Tambah Pengurus
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                    {(formData.strukturKepengurusan || []).length === 0 ? (
                      <p className="text-[11px] text-[var(--text-muted)] text-center py-4">
                        Belum ada daftar struktur kepengurusan. Klik &quot;Upload Surat SP&quot; atau &quot;Tambah Pengurus&quot;.
                      </p>
                    ) : (
                      (formData.strukturKepengurusan || []).map((row: PkStrukturItem, idx: number) => (
                        <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                          <select
                            value={row.kategori || 'Badan Pengurus Harian'}
                            onChange={(e) => {
                              const next = [...(formData.strukturKepengurusan || [])];
                              next[idx] = { ...next[idx], kategori: e.target.value as any };
                              setFormData({ ...formData, strukturKepengurusan: next });
                            }}
                            className="col-span-12 sm:col-span-3 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1.5 text-[11px] text-[var(--text-main)]"
                          >
                            <option value="Pelindung & Pembina">Pelindung & Pembina</option>
                            <option value="Badan Pengurus Harian">BPH</option>
                            <option value="Departemen">Departemen</option>
                            <option value="Lembaga">Lembaga</option>
                          </select>
                          <input
                            type="text"
                            value={row.jabatan}
                            onChange={(e) => {
                              const next = [...(formData.strukturKepengurusan || [])];
                              next[idx] = { ...next[idx], jabatan: e.target.value };
                              setFormData({ ...formData, strukturKepengurusan: next });
                            }}
                            placeholder="Jabatan (mis. Sekretaris / Dept. Kaderisasi)"
                            className="col-span-5 sm:col-span-4 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-[11px] text-[var(--text-main)]"
                          />
                          <input
                            type="text"
                            value={row.nama}
                            onChange={(e) => {
                              const next = [...(formData.strukturKepengurusan || [])];
                              next[idx] = { ...next[idx], nama: e.target.value };
                              const updates: any = { strukturKepengurusan: next };
                              if (/^ketua$/i.test(next[idx].jabatan.trim())) {
                                updates.namaKetua = e.target.value;
                              } else if (/^sekretaris$/i.test(next[idx].jabatan.trim())) {
                                updates.namaSekretaris = e.target.value;
                              }
                              setFormData({ ...formData, ...updates });
                            }}
                            placeholder="Nama Pengurus"
                            className="col-span-6 sm:col-span-4 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-1.5 text-[11px] text-[var(--text-main)] font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = (formData.strukturKepengurusan || []).filter((_: any, i: number) => i !== idx);
                              setFormData({ ...formData, strukturKepengurusan: next });
                            }}
                            className="col-span-1 p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 flex items-center justify-center"
                            title="Hapus baris"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Collapsible Optional Contact & Map Fields */}
                <details className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)]/50 p-3">
                  <summary className="text-[11px] font-bold text-[var(--text-muted)] cursor-pointer select-none">
                    Detail Tambahan (Kontak, Alamat & Koordinat Peta — Opsional)
                  </summary>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-3">
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Sekretaris</label>
                      <input
                        type="text"
                        value={formData.namaSekretaris || ''}
                        onChange={(e) => setFormData({ ...formData, namaSekretaris: e.target.value })}
                        placeholder="Nama Sekretaris PK"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Pembina / Kepala Sekolah</label>
                      <input
                        type="text"
                        value={formData.namaPembina || ''}
                        onChange={(e) => setFormData({ ...formData, namaPembina: e.target.value })}
                        placeholder="Nama Pembina"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Zona & Koorzon (Otomatis)</label>
                      <input
                        type="text"
                        readOnly
                        value={formData.zona ? `${formData.zona} (${formData.koorzon || 'Koorzon'})` : '-'}
                        className="w-full bg-[var(--bg-card)]/60 border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-bold text-teal-500 cursor-not-allowed"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">No. WhatsApp / HP</label>
                      <input
                        type="text"
                        value={formData.noHp}
                        onChange={(e) => setFormData({ ...formData, noHp: e.target.value })}
                        placeholder="08xxxxxxxxxx"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Email Komisariat</label>
                      <input
                        type="email"
                        value={formData.emailKomisariat || ''}
                        onChange={(e) => setFormData({ ...formData, emailKomisariat: e.target.value })}
                        placeholder="pk.ipnu@sekolah.sch.id"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Masa Khidmat</label>
                      <input
                        type="text"
                        value={formData.masaKhidmat || ''}
                        onChange={(e) => setFormData({ ...formData, masaKhidmat: e.target.value })}
                        placeholder="2023-2024"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-[var(--text-muted)]">Alamat Lengkap</label>
                        <button
                          type="button"
                          onClick={handleGeocodePK}
                          disabled={isGeocoding}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-500/10 hover:bg-teal-500/20 text-teal-600 dark:text-teal-400 border border-teal-500/30 text-[10px] font-bold transition-all disabled:opacity-50"
                        >
                          {isGeocoding ? <Loader2 size={12} className="animate-spin" /> : <Navigation size={12} />}
                          <span>{isGeocoding ? 'Mencari titik...' : 'Cari Titik dari Alamat'}</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        value={formData.alamat}
                        onChange={(e) => setFormData({ ...formData, alamat: e.target.value })}
                        placeholder="Alamat sekolah / pesantren"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-3 space-y-2 pt-1 border-t border-[var(--border-main)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[var(--text-main)] flex items-center gap-1.5">
                          <MapPin size={13} className="text-teal-500" />
                          Titik Koordinat Peta
                        </span>
                        <div className="flex items-center gap-2 text-[10px]">
                          <input
                            type="number"
                            step="0.000001"
                            value={formData.lat ?? DEFAULT_CIREBON_LAT}
                            onChange={(e) => {
                              setHasManualPin(true);
                              setFormData({ ...formData, lat: parseFloat(e.target.value) || 0 });
                            }}
                            aria-label="Latitude"
                            className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)]"
                          />
                          <input
                            type="number"
                            step="0.000001"
                            value={formData.lng ?? DEFAULT_CIREBON_LNG}
                            onChange={(e) => {
                              setHasManualPin(true);
                              setFormData({ ...formData, lng: parseFloat(e.target.value) || 0 });
                            }}
                            aria-label="Longitude"
                            className="w-28 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)]"
                          />
                        </div>
                      </div>
                      {geocodeHint && (
                        <p className="text-[10px] text-[var(--text-muted)] leading-snug">{geocodeHint}</p>
                      )}
                      <MapPicker
                        lat={formData.lat}
                        lng={formData.lng}
                        heightClassName="h-44"
                        initialQuery={formData.alamat || ''}
                        contextKecamatan={formData.kecamatan}
                        contextNamaLembaga={formData.namaPK}
                        searchPlaceholder="Cari alamat lengkap..."
                        onChange={(newLat, newLng, resolvedAddr) => {
                          setHasManualPin(true);
                          setFormData((prev: any) => ({
                            ...prev,
                            lat: newLat,
                            lng: newLng,
                            ...(!prev.alamat?.trim() && resolvedAddr ? { alamat: resolvedAddr } : {}),
                          }));
                          setGeocodeHint(null);
                        }}
                      />
                    </div>
                  </div>
                </details>

                <div className="flex justify-end gap-2.5 pt-3 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] text-xs font-bold whitespace-nowrap shrink-0"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-md shadow-teal-600/20 active:scale-95 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isSaving ? 'Menyimpan...' : 'Simpan Data'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Master PK Detail & Period Switcher Modal */}
      <MasterPkDetailModal
        pk={selectedStrukturPk}
        onClose={() => {
          setSelectedStrukturPk(null);
          setSelectedDetailPreviewOnly(false);
        }}
        canEdit={canOpenPKForm}
        onEdit={handleOpenEdit}
        onSynced={() => {
          void loadPksPage(true);
        }}
        isPreviewOnly={selectedDetailPreviewOnly}
      />

      {/* Google Drive SK Reader & Importer Modal */}
      <AnimatePresence>
        {isDriveModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl p-4 sm:p-5 space-y-4 max-h-[92dvh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-main)] shrink-0">
                <div>
                  <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                    <FileText size={18} className="text-teal-500" />
                    Sinkronisasi Drive SP Komisariat &amp; Arsip Pengurus
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    Mendukung <strong>Surat Pengesahan (SP)</strong> (dengan Nomor SP) maupun file <strong>Arsip Susunan Pengurus</strong> (tanpa halaman SP / dari folder <em>SP Komisariat - Susunan Kepengurusan</em>) dan otomatis menyatukan riwayat periode ke lembaga induk yang sama.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDriveModalOpen(false)}
                  className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                <input
                  type="text"
                  value={driveUrlInput}
                  onChange={(e) => setDriveUrlInput(e.target.value)}
                  placeholder="Tempel link folder Google Drive SP Komisariat..."
                  className="flex-1 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <button
                  type="button"
                  disabled={isDriveScanning}
                  onClick={() => void handleScanDriveFolder(true)}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-50"
                >
                  {isDriveScanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  <span>{isDriveScanning ? 'Membaca SP...' : 'Pindai Ulang Drive'}</span>
                </button>
                <label className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-teal-500/10 cursor-pointer whitespace-nowrap">
                  {isParsingUpload ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} className="text-teal-500" />}
                  <span>Unggah 1 File SP</span>
                  <input
                    type="file"
                    accept=".pdf,.docx,.doc,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    disabled={isParsingUpload}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadSpFile(f, 'preview_drive');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {scannedFolderMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-teal-500/5 border border-teal-500/20 text-[11px] shrink-0">
                  <span className="font-bold text-[var(--text-main)]">
                    Folder: {scannedFolderMeta.folderName} · {scannedDriveRecords.length} berkas berkepengurusan terbaca
                    {scannedFolderMeta.skippedWithoutStrukturCount > 0 && (
                      <span className="font-normal text-[var(--text-muted)]">
                        {' '}
                        (dari {scannedFolderMeta.totalFilesScanned} file, {scannedFolderMeta.skippedWithoutStrukturCount} tanpa daftar struktur dilewati)
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Aktif: {scannedDriveRecords.filter((r) => (r.statusAktif || 'Aktif') === 'Aktif').length}
                    </span>
                    <span>·</span>
                    <span className="text-amber-600 dark:text-amber-400">
                      Masa Tenggang: {scannedDriveRecords.filter((r) => r.statusAktif === 'Masa Tenggang').length}
                    </span>
                    <span>·</span>
                    <span className="text-rose-600 dark:text-rose-400">
                      Perlu Revitalisasi: {scannedDriveRecords.filter((r) => r.statusAktif === 'Perlu Revitalisasi').length}
                    </span>
                  </div>
                </div>
              )}

              {driveScanError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-400 flex items-start justify-between gap-3 shrink-0">
                  <div className="space-y-0.5">
                    <p className="font-bold">Gagal memindai folder Google Drive</p>
                    <p className="text-[11px] opacity-90">{driveScanError}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleScanDriveFolder(true)}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-bold text-[11px] shrink-0 cursor-pointer"
                  >
                    Coba Lagi
                  </button>
                </div>
              )}

              <div className="flex-1 overflow-y-auto border border-[var(--border-main)] rounded-2xl">
                {isDriveScanning ? (
                  <div className="py-16 text-center text-xs text-[var(--text-muted)] space-y-2">
                    <Loader2 size={28} className="animate-spin text-teal-500 mx-auto" />
                    <p className="font-bold text-[var(--text-main)]">
                      {driveScanProgress
                        ? `Membaca SP Google Drive (${driveScanProgress.processed}/${driveScanProgress.total} berkas)...`
                        : 'Membaca dokumen SP Komisariat & Susunan Pengurus dari Google Drive...'}
                    </p>
                    <p>Mengekstrak Nama Lembaga, Periode Masa Khidmat, Nomor SP (bila ada), dan Struktur Kepengurusan.</p>
                  </div>
                ) : scannedDriveRecords.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Belum ada SP terbaca. Klik &quot;Pindai Ulang Drive&quot; atau unggah 1 file Surat Pengesahan (SP) (.pdf/.docx/gambar).
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                      <tr>
                        <th className="py-2.5 px-3.5">Nama Lembaga &amp; Periode</th>
                        <th className="py-2.5 px-3.5">Kelengkapan Arsip</th>
                        <th className="py-2.5 px-3.5">Struktur Kepengurusan</th>
                        <th className="py-2.5 px-3.5">Status Masa Khidmat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {scannedDriveRecords.map((rec, idx) => {
                        const statusAktifLabel: MasterPkStatusAktif =
                          rec.statusAktif ||
                          computeMasterPkStatusAktif(rec.tgl_berakhir_sk, rec.masaKhidmat);
                        const kelengkapanLabel: KelengkapanArsipSk =
                          rec.kelengkapanArsip ||
                          (rec.fileSpUrl || (rec.nomor_sk && rec.nomor_sk !== '-')
                            ? 'SK Lengkap'
                            : 'Arsip Susunan Pengurus');

                        return (
                          <tr key={idx} className="hover:bg-[var(--bg-app)]/40">
                            <td className="py-2.5 px-3.5">
                              <p className="font-bold text-[var(--text-main)]">{rec.namaPK}</p>
                              <p className="text-[10px] text-[var(--text-muted)]">
                                {rec.organisasi} · {rec.kecamatan || 'Kab. Cirebon'} · {rec.masaKhidmat || '-'}
                              </p>
                              <p className="text-[10px] text-[var(--text-muted)] font-semibold">
                                Ketua: {rec.namaKetua || '-'}
                              </p>
                            </td>
                            <td className="py-2.5 px-3.5">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border',
                                  kelengkapanLabel === 'SK Lengkap'
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                                    : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                                )}
                              >
                                {kelengkapanLabel === 'SK Lengkap' ? 'SP Lengkap' : kelengkapanLabel}
                              </span>
                              <p className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                                SP: {rec.nomor_sk || '-'}
                              </p>
                            </td>
                            <td className="py-2.5 px-3.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDetailPreviewOnly(true);
                                  setSelectedStrukturPk({
                                    id: `preview-${rec.driveFileId || idx}`,
                                    pkId: '',
                                    namaPk: rec.namaPK,
                                    namaPK: rec.namaPK,
                                    jenisLembaga: rec.jenisLembaga || inferJenisLembaga(rec.namaPK),
                                    pacInduk: rec.pacInduk ?? formatPacInduk(rec.kecamatan, rec.organisasi),
                                    periodeTerakhir: rec.masaKhidmat,
                                    nomorSpTerakhir: rec.nomor_sk || '-',
                                    tanggalMulaiTerakhir: rec.tgl_mulai_sk || '',
                                    tanggalBerakhirTerakhir: rec.tgl_berakhir_sk || '',
                                    statusAktif: statusAktifLabel,
                                    statusArsipTerakhir: kelengkapanLabel,
                                    alamat: '',
                                    zona: rec.zona,
                                    koorzon: rec.koorzon,
                                    status: rec.status,
                                    organisasi: rec.organisasi,
                                    kecamatan: rec.kecamatan,
                                    namaKetua: rec.namaKetua,
                                    namaSekretaris: rec.namaSekretaris,
                                    namaPembina: rec.namaPembina,
                                    strukturKepengurusan: filterValidPkStrukturItems(rec.strukturKepengurusan),
                                    struktur: sanitizeGroupedStruktur(rec.struktur || flatStrukturToGrouped(rec.strukturKepengurusan)),
                                    nomor_sk: rec.nomor_sk,
                                    masaKhidmat: rec.masaKhidmat,
                                    tgl_mulai_sk: rec.tgl_mulai_sk,
                                    tgl_berakhir_sk: rec.tgl_berakhir_sk,
                                    driveFileUrl: rec.driveFileUrl,
                                    fileSpUrl: rec.fileSpUrl || '',
                                    fileLampiranUrl: rec.fileLampiranUrl || rec.driveFileUrl,
                                    noHp: '',
                                    emailKomisariat: '',
                                    tanggalBerdiri: rec.tgl_mulai_sk,
                                    jumlahAnggota: 0,
                                    statusVisitasi: 'Unvisited',
                                    priority: 'Medium',
                                    taskType: 'Regular Visit',
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/25 text-[10px] font-bold hover:bg-teal-500/20"
                              >
                                <Network size={11} />{' '}
                                {rec.strukturKepengurusan.length > 0
                                  ? `Lihat (${rec.strukturKepengurusan.length} Pengurus)`
                                  : 'Surat Pengesahan (SP)'}
                              </button>
                            </td>
                            <td className="py-2.5 px-3.5">
                              <span
                                className={cn(
                                  'px-2 py-0.5 rounded text-[10px] font-bold uppercase',
                                  statusAktifLabel === 'Aktif'
                                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                    : statusAktifLabel === 'Masa Tenggang'
                                      ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                )}
                              >
                                {statusAktifLabel}
                              </span>
                              {rec.tgl_berakhir_sk && (
                                <p className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                                  s.d. {rec.tgl_berakhir_sk}
                                </p>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)] shrink-0">
                <button
                  type="button"
                  onClick={() => setIsDriveModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-app)] text-xs font-bold text-[var(--text-muted)]"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={isDriveScanning || isDriveSaving || scannedDriveRecords.length === 0}
                  onClick={handleSaveScannedDriveRecords}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-lg shadow-teal-600/20 disabled:opacity-50"
                >
                  {isDriveSaving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>
                    {isDriveSaving
                      ? 'Menyimpan ke Master PK...'
                      : `Simpan Semua ke Master PK (${scannedDriveRecords.length})`}
                  </span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sync Result Modal */}
      <AnimatePresence>
        {isSyncModalOpen && syncReport && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl p-4 sm:p-5 space-y-3.5 max-h-[92dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-[var(--border-main)]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                    <CheckCircle2 size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-[var(--text-main)]">Sinkronisasi Basis Data Selesai</h3>
                    <p className="text-[11px] text-[var(--text-muted)]">Data Anggota, Master PK, dan Database Pimpinan telah diselaraskan</p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors"
                >
                  <X size={18} />
                </button>
              </div>

              {/* 3 Overview Stat Cards */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-2.5 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-center">
                  <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold tracking-wider">Total Anggota</p>
                  <p className="text-lg font-black tabular-nums text-emerald-400 mt-0.5">{syncReport.totalMembers}</p>
                </div>
                <div className="p-2.5 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-center">
                  <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold tracking-wider">Master PK</p>
                  <p className="text-lg font-black tabular-nums text-teal-400 mt-0.5">{syncReport.totalPKs}</p>
                </div>
                <div className="p-2.5 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-center">
                  <p className="text-[10px] text-[var(--text-muted)] uppercase font-bold tracking-wider">Pimpinan</p>
                  <p className="text-lg font-black tabular-nums text-blue-400 mt-0.5">{syncReport.totalPimpinan}</p>
                </div>
              </div>

              {/* Synchronization Metrics */}
              <div className="space-y-2 bg-[var(--bg-app)] p-3 rounded-xl border border-[var(--border-main)] text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)] flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    PK disinkronkan ke Database Pimpinan:
                  </span>
                  <span className="font-bold text-[var(--text-main)] font-mono shrink-0">{syncReport.pksToPimpinanCount} entri</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)] flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-teal-400 shrink-0" />
                    Pimpinan PK disinkronkan ke Master PK:
                  </span>
                  <span className="font-bold text-[var(--text-main)] font-mono shrink-0">{syncReport.pimpinanToPksCount} entri</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)] flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-blue-400 shrink-0" />
                    Jumlah anggota direkonsiliasi:
                  </span>
                  <span className="font-bold text-[var(--text-main)] font-mono shrink-0">{syncReport.memberCountsUpdated} lembaga</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)] flex items-center gap-2">
                    <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                    Master PK ↔ Ruang Kerja PK tersinkron:
                  </span>
                  <span className="font-bold text-[var(--text-main)] font-mono shrink-0">{syncReport.pkWorkspaceLinksUpdated} lembaga</span>
                </div>
              </div>

              {/* Activity Details List */}
              {syncReport.details.length > 0 && (
                <div className="space-y-1 max-h-32 overflow-y-auto custom-scrollbar p-2.5 bg-[var(--bg-app)] rounded-xl border border-[var(--border-main)] text-[11px] text-[var(--text-muted)]">
                  {syncReport.details.map((d, i) => (
                    <div key={i} className="flex items-start gap-1.5">
                      <span className="text-emerald-500 font-bold">•</span>
                      <span>{d}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setIsSyncModalOpen(false)}
                  className="w-full sm:w-auto px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-lg shadow-teal-600/20 active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  Tutup & Terapkan
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Komisariat"
        message="Yakin ingin menghapus data komisariat beserta seluruh riwayat periode SP-nya?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />

      <FilePreviewModal
        isOpen={Boolean(previewSpModal)}
        onClose={() => setPreviewSpModal(null)}
        fileUrl={previewSpModal?.url || ''}
        fileName={previewSpModal?.fileName}
        fileType={previewSpModal?.fileType}
        title={previewSpModal?.title || 'Pratinjau Surat Pengesahan (SP)'}
      />

      {/* Merge Duplicate Master PK Confirmation */}
      <ConfirmDialog
        isOpen={isMergeConfirmOpen}
        title="Gabungkan Duplikat Master PK"
        message="Proses ini akan menyatukan lembaga komisariat yang memiliki nama sama ke satu dokumen induk unik di master_pk, memindahkan seluruh riwayat periodenya ke subkoleksi periodes, dan memigrasi sisa arsip dari koleksi lama."
        confirmLabel="Gabungkan Sekarang"
        isDestructive={false}
        onConfirm={handleMergeDuplicateMasterPks}
        onCancel={() => setIsMergeConfirmOpen(false)}
      />

      {/* Cleanup Pengesahan-Only & Vakum Modal */}
      <AnimatePresence>
        {isCleanupModalOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90dvh] flex flex-col"
            >
              <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-main)] shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 shrink-0">
                    <Trash2 size={18} />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-[var(--text-main)]">
                      Bersihkan Data Pengesahan &amp; Komisariat Vakum
                    </h3>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Menghapus data yang hanya berisi Surat Pengesahan (tanpa susunan pengurus) serta komisariat yang vakum.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCleanupModalOpen(false)}
                  className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]"
                >
                  <X size={18} />
                </button>
              </div>

              {isLoadingCleanupPreview ? (
                <div className="py-12 text-center space-y-2 text-xs text-[var(--text-muted)]">
                  <Loader2 size={24} className="animate-spin text-teal-500 mx-auto" />
                  <p className="font-semibold text-[var(--text-main)]">Memindai seluruh koleksi Master PK &amp; Pimpinan...</p>
                </div>
              ) : cleanupPreview ? (
                <div className="space-y-3.5 overflow-y-auto pr-1 flex-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Lembaga Hanya SP</p>
                      <p className="text-lg font-black text-amber-500 mt-0.5">
                        {cleanupPreview.pengesahanOnlyParentsCount + cleanupPreview.legacyPengesahanCount}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Periode Hanya SP</p>
                      <p className="text-lg font-black text-amber-500 mt-0.5">
                        {cleanupPreview.pengesahanOnlyPeriodesCount}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">PK Vakum</p>
                      <p className="text-lg font-black text-rose-500 mt-0.5">
                        {cleanupPreview.vakumMasterPkCount}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                      <p className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Pimpinan PK Vakum</p>
                      <p className="text-lg font-black text-rose-500 mt-0.5">
                        {cleanupPreview.vakumPimpinanCount}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2 p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs">
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleanupIncludePengesahan}
                        onChange={(e) => {
                          const v = e.target.checked;
                          setCleanupIncludePengesahan(v);
                          void refreshCleanupPreview({ includePengesahanOnly: v });
                        }}
                        className="rounded border-[var(--border-main)] text-teal-600 focus:ring-teal-500"
                      />
                      <span className="font-semibold text-[var(--text-main)]">
                        Hapus data yang hanya menyertakan Surat Pengesahan (tanpa daftar kepengurusan)
                      </span>
                    </label>
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleanupIncludeVakum}
                        onChange={(e) => {
                          const v = e.target.checked;
                          setCleanupIncludeVakum(v);
                          void refreshCleanupPreview({ includeVakum: v });
                        }}
                        className="rounded border-[var(--border-main)] text-teal-600 focus:ring-teal-500"
                      />
                      <span className="font-semibold text-[var(--text-main)]">
                        Hapus data komisariat berstatus Vakum / Masa Tenggang
                      </span>
                    </label>
                    <label className="flex items-center gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cleanupIncludeRevitalisasi}
                        onChange={(e) => {
                          const v = e.target.checked;
                          setCleanupIncludeRevitalisasi(v);
                          void refreshCleanupPreview({ includeNonAktifRevitalisasi: v });
                        }}
                        className="rounded border-[var(--border-main)] text-teal-600 focus:ring-teal-500"
                      />
                      <span className="font-semibold text-[var(--text-main)]">
                        Sertakan komisariat Non-Aktif / Perlu Revitalisasi (SP kedaluwarsa: {cleanupPreview.revitalisasiCount} lembaga)
                      </span>
                    </label>
                  </div>

                  {cleanupPreview.samples.length > 0 ? (
                    <div className="border border-[var(--border-main)] rounded-xl overflow-hidden">
                      <div className="px-3 py-2 bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                        Pratinjau Data yang Akan Dihapus ({cleanupPreview.samples.length} item ditampilkan)
                      </div>
                      <div className="max-h-56 overflow-y-auto divide-y divide-[var(--border-main)] text-xs">
                        {cleanupPreview.samples.map((item, idx) => (
                          <div key={`${item.collection}-${item.id}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-[var(--text-main)] truncate">{item.nama}</p>
                              <p className="text-[10px] text-[var(--text-muted)]">
                                {item.organisasi} · Koleksi {item.collection} · {item.reason}
                              </p>
                            </div>
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded text-[10px] font-bold shrink-0',
                                item.category === 'pengesahan_only'
                                  ? 'bg-amber-500/10 text-amber-500'
                                  : 'bg-rose-500/10 text-rose-500'
                              )}
                            >
                              {item.category === 'pengesahan_only'
                                ? 'Hanya SP'
                                : item.category === 'vakum'
                                  ? 'Vakum'
                                  : 'Non-Aktif'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 text-center rounded-xl border border-dashed border-[var(--border-main)] text-xs text-[var(--text-muted)]">
                      Tidak ditemukan data hanya-pengesahan atau komisariat vakum sesuai filter yang dipilih.
                    </div>
                  )}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)] shrink-0">
                <button
                  type="button"
                  onClick={() => setIsCleanupModalOpen(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-app)] text-xs font-bold text-[var(--text-muted)]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={
                    isLoadingCleanupPreview ||
                    isExecutingCleanup ||
                    !cleanupPreview ||
                    cleanupPreview.samples.length === 0
                  }
                  onClick={() => void handleExecuteCleanup()}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-600/20 disabled:opacity-50"
                >
                  {isExecutingCleanup ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                  <span>{isExecutingCleanup ? 'Menghapus...' : 'Hapus Data Terpilih'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default DataMasterPK;
