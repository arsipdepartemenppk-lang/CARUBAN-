import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Building2, Plus, Search, Download, Trash2, Edit2, 
  MapPin, X, Eye, RefreshCw,
  BarChart3, PieChart as PieIcon, TrendingUp, Layers, Users, CheckCircle2,
  Navigation, Loader2, FolderKanban, ShieldCheck, FileText, Upload, ExternalLink, UserCheck, Network
} from 'lucide-react';
import { onSnapshot, query, collection, limit, where, getDocs, QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { db } from '../firebase';
import { pkService, MasterPK, PkStrukturItem } from '../services/pkService';
import { syncAllData, SyncReport } from '../services/dataSyncService';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationFooter } from '../components/PaginationFooter';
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
  parseUploadedSkFile,
  saveParsedRecordsToMasterPK,
  scanKomisariatFromDriveFolder,
  TARGET_DRIVE_FOLDER_URL,
} from '../services/drivePkImport';
import {
  matchPkToWorkspace,
  matchWorkspaceToPk,
} from '../utils/pkWorkspaceSync';
import type { Workspace } from '../types/workspace';

const INITIAL_PK_DATA = {
  pkId: '',
  namaPK: '',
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
  if (Array.isArray(pk.strukturKepengurusan) && pk.strukturKepengurusan.length > 0) {
    return pk.strukturKepengurusan;
  }
  const fallback: PkStrukturItem[] = [];
  if (pk.namaPembina) {
    fallback.push({ jabatan: 'Dewan Pembina', nama: pk.namaPembina, kategori: 'Pelindung & Pembina' });
  }
  if (pk.namaKetua) {
    fallback.push({ jabatan: 'Ketua', nama: pk.namaKetua, kategori: 'Badan Pengurus Harian' });
  }
  if (pk.namaSekretaris) {
    fallback.push({ jabatan: 'Sekretaris', nama: pk.namaSekretaris, kategori: 'Badan Pengurus Harian' });
  }
  return fallback;
};

const resolveEffectivePkStatus = (pk: MasterPK): 'Aktif' | 'Vakum' | 'Non Aktif' => {
  if (pk.tgl_berakhir_sk || pk.masaKhidmat) {
    return evaluateSkActiveStatus(pk.tgl_mulai_sk, pk.tgl_berakhir_sk, pk.masaKhidmat);
  }
  return pk.status || 'Aktif';
};

export const DataMasterPK: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, availableWorkspaces, canPublishSk, capability } = useWorkspace();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canProposePKUpdate =
    !canEditDatabase &&
    capability.isWorkspaceMode &&
    capability.canProposeDirectoryUpdate &&
    Boolean(activeWorkspace);
  const canOpenPKForm = canEditDatabase || canProposePKUpdate;
  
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
    vakum: number;
    nonAktif: number;
  } | null>(null);
  const [memberTierCounts, setMemberTierCounts] = useState({ pr: 0, pk: 0, pac: 0 });
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [selectedZona, setSelectedZona] = useState<string>('Semua');
  const [selectedStatus, setSelectedStatus] = useState<string>('Semua');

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
  const [scannedDriveRecords, setScannedDriveRecords] = useState<ParsedDrivePkRecord[]>([]);
  const [scannedFolderMeta, setScannedFolderMeta] = useState<{
    folderName: string;
    totalFilesScanned: number;
    skippedWithoutStrukturCount: number;
  } | null>(null);
  const [selectedStrukturPk, setSelectedStrukturPk] = useState<MasterPK | null>(null);
  const [isParsingUpload, setIsParsingUpload] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  const handleScanDriveFolder = async (forceRefresh = false) => {
    setIsDriveScanning(true);
    try {
      const result = await scanKomisariatFromDriveFolder(driveUrlInput.trim() || TARGET_DRIVE_FOLDER_URL, forceRefresh);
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
        `Berhasil membaca ${result.records.length} SK berkepengurusan dari Google Drive (${result.folderName})${skipNote}.`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal membaca folder Google Drive: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsDriveScanning(false);
    }
  };

  const handleSaveScannedDriveRecords = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menyimpan hasil impor SK ke Master PK.', 'error');
      return;
    }
    if (scannedDriveRecords.length === 0) return;
    setIsDriveSaving(true);
    try {
      const res = await saveParsedRecordsToMasterPK(scannedDriveRecords, user?.uid || 'system');
      showToast(
        `Tersimpan ${res.importedCount} komisariat (${res.createdCount} baru, ${res.updatedCount} diperbarui · ${res.activeCount} Aktif, ${res.vakumCount} Vakum, ${res.nonAktifCount} Non Aktif).`,
        'success'
      );
      setIsDriveModalOpen(false);
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menyimpan data SK ke Master PK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsDriveSaving(false);
    }
  };

  const handleReadLocalSkFile = async (
    file: File,
    mode: 'fill_form' | 'preview_drive'
  ) => {
    setIsParsingUpload(true);
    try {
      const parsed = await parseUploadedSkFile(file);
      if (mode === 'fill_form') {
        setFormData((prev: any) => ({
          ...prev,
          namaPK: parsed.namaPK || prev.namaPK,
          organisasi: parsed.organisasi || prev.organisasi,
          kecamatan: parsed.kecamatan || prev.kecamatan,
          zona: parsed.zona || prev.zona,
          koorzon: parsed.koorzon || prev.koorzon,
          namaKetua: parsed.namaKetua || prev.namaKetua,
          namaSekretaris: parsed.namaSekretaris || prev.namaSekretaris,
          namaPembina: parsed.namaPembina || prev.namaPembina,
          strukturKepengurusan: parsed.strukturKepengurusan || [],
          nomor_sk: parsed.nomor_sk || prev.nomor_sk,
          masaKhidmat: parsed.masaKhidmat || prev.masaKhidmat,
          tgl_mulai_sk: parsed.tgl_mulai_sk || prev.tgl_mulai_sk,
          tgl_berakhir_sk: parsed.tgl_berakhir_sk || prev.tgl_berakhir_sk,
          status: parsed.status || prev.status,
        }));
        showToast(
          `Berhasil membaca SK "${parsed.namaPK}" (Ketua: ${parsed.namaKetua || '-'}, ${parsed.strukturKepengurusan.length} pengurus).`,
          'success'
        );
      } else {
        setScannedDriveRecords((prev) => {
          const filtered = prev.filter((item) => item.namaPK.toLowerCase() !== parsed.namaPK.toLowerCase());
          return [parsed, ...filtered];
        });
        showToast(`SK "${parsed.namaPK}" berhasil dibaca dan siap disimpan ke Master PK.`, 'success');
      }
    } catch (err: any) {
      showToast('Gagal membaca berkas SK: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsParsingUpload(false);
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
        `${created + updated} SK Komisariat dari Ruang Kerja berhasil didata & disinkronkan ke Master PK.`,
        'success'
      );
      await loadPksPage(true);
    } catch (err: any) {
      showToast('Gagal menyinkronkan SK Ruang Kerja ke Master PK: ' + (err?.message || 'error'), 'error');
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
        const [total, aktif, vakum, nonAktif, prCount, pkCount, pacCount] = await Promise.all([
          safeGetCountFromServer(query(collection(db, 'pks'))),
          safeGetCountFromServer(query(collection(db, 'pks'), where('status', '==', 'Aktif'))),
          safeGetCountFromServer(query(collection(db, 'pks'), where('status', '==', 'Vakum'))),
          safeGetCountFromServer(query(collection(db, 'pks'), where('status', '==', 'Non Aktif'))),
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
            vakum: vakum ?? 0,
            nonAktif: nonAktif ?? 0,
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
        (d) => ({ id: d.id, ...d.data() } as MasterPK),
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

    // Sebaran per 6 Zona Kabupaten Cirebon berdasarkan data aktual
    const byZona = ['Zona 1', 'Zona 2', 'Zona 3', 'Zona 4', 'Zona 5', 'Zona 6'].map((z) => {
      const zoneKecamatans = (IPNU_ZONES.find(iz => iz.zona === z)?.kecamatan || []).map(k => k.toLowerCase());

      const pksInZone = pks.filter(p => p.zona === z);
      const pkMasterZoneCount = pksInZone.reduce((sum, p) => sum + (Number(p.jumlahAnggota) || 0), 0);
      
      const pkMembersInZone = members.filter(m => {
        const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
        if (t !== 'PK' && t !== 'KOMISARIAT') return false;
        if (m.zona === z) return true;
        const kec = (m.kecamatan || '').toLowerCase();
        return kec ? zoneKecamatans.includes(kec) : false;
      }).length;
      const pkZoneCount = Math.max(pkMasterZoneCount, pkMembersInZone);

      const prZoneCount = members.filter(m => {
        const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
        if (t !== 'PR' && t !== 'RANTING') return false;
        if (m.zona === z) return true;
        const kec = (m.kecamatan || '').toLowerCase();
        return kec ? zoneKecamatans.includes(kec) : false;
      }).length;

      const pacZoneCount = members.filter(m => {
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
        Total: prZoneCount + pkZoneCount + pacZoneCount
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
  }, [members, pks, memberTierCounts]);

  const isPkInKoorzonScope = (pkZona?: string, pkKecamatan?: string): boolean => {
    if (canEditDatabase || capability.isWakilAdminInWindow) return true;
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
      alamat: pk.alamat || '',
      zona: pk.zona || 'Zona 1',
      koorzon: pk.koorzon || 'Koorzon 1',
      status: resolveEffectivePkStatus(pk),
      organisasi: pk.organisasi || 'IPNU',
      kecamatan: pk.kecamatan || '',
      namaKetua: pk.namaKetua || '',
      namaSekretaris: pk.namaSekretaris || '',
      namaPembina: pk.namaPembina || '',
      strukturKepengurusan: getEffectiveStruktur(pk),
      nomor_sk: pk.nomor_sk || '',
      masaKhidmat: pk.masaKhidmat || '',
      tgl_mulai_sk: pk.tgl_mulai_sk || '',
      tgl_berakhir_sk: pk.tgl_berakhir_sk || '',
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
        zona: foundZone ? foundZone.zona : '',
        koorzon: foundZone ? foundZone.koorzon : '',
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

      if (!canEditDatabase && canProposePKUpdate && activeWorkspace) {
        const existingPk = editingId ? pks.find((item) => item.id === editingId) : null;
        let proposedId = payloadData.pkId;
        if (!editingId && !proposedId) {
          proposedId = await pkService.generatePkId(payloadData.namaPK, payloadData.zona);
        }
        await proposePendingUpdate({
          workspace: activeWorkspace,
          roleWorkspace: capability.isKoorzon && !capability.isWakilAdminInWindow ? 'KOORZON' : (capability.roleWorkspace || 'WAKIL_ADMIN'),
          target_collection: 'pks',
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

  const handleExportExcel = () => {
    const exportData = pks.map(p => {
      const struktur = getEffectiveStruktur(p);
      const effectiveStatus = resolveEffectivePkStatus(p);
      return {
        'Nama Lembaga': p.namaPK,
        'Organisasi': p.organisasi,
        'Nama Ketua': p.namaKetua || '-',
        'Struktur Kepengurusan': struktur.map(s => `${s.jabatan}: ${s.nama}`).join('; ') || '-',
        'Kecamatan': p.kecamatan || '-',
        'Zona': p.zona || '-',
        'Nomor SK': p.nomor_sk || '-',
        'Masa Khidmat': p.masaKhidmat || '-',
        'Mulai SK': p.tgl_mulai_sk || '-',
        'Berakhir SK': p.tgl_berakhir_sk || '-',
        'Status SK': effectiveStatus,
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Master PK');
    XLSX.writeFile(workbook, `Data_Master_PK_IPNU_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('File Excel Master PK berhasil diunduh', 'success');
  };

  const pkStatusSummary = useMemo(() => {
    if (pkServerSummary && !hasMore) {
      let aktif = 0;
      let vakum = 0;
      let nonAktif = 0;
      for (const p of pks) {
        const s = resolveEffectivePkStatus(p);
        if (s === 'Aktif') aktif++;
        else if (s === 'Vakum') vakum++;
        else nonAktif++;
      }
      return { total: pks.length, aktif, vakum, nonAktif };
    }
    if (pkServerSummary) {
      return pkServerSummary;
    }
    let aktif = 0;
    let vakum = 0;
    let nonAktif = 0;
    for (const p of pks) {
      const s = resolveEffectivePkStatus(p);
      if (s === 'Aktif') aktif++;
      else if (s === 'Vakum') vakum++;
      else nonAktif++;
    }
    return { total: pks.length, aktif, vakum, nonAktif };
  }, [pks, pkServerSummary, hasMore]);

  const filteredPks = pks.filter(p => {
    const term = searchTerm.toLowerCase().trim();
    const struktur = getEffectiveStruktur(p);
    const matchSearch = !term ||
      p.namaPK.toLowerCase().includes(term) ||
      (p.kecamatan || '').toLowerCase().includes(term) ||
      (p.namaKetua || '').toLowerCase().includes(term) ||
      struktur.some(s => s.nama.toLowerCase().includes(term) || s.jabatan.toLowerCase().includes(term));
    const matchZona = selectedZona === 'Semua' || p.zona === selectedZona;
    const effectiveStatus = resolveEffectivePkStatus(p);
    const matchStatus = selectedStatus === 'Semua' || effectiveStatus === selectedStatus;
    return matchSearch && matchZona && matchStatus;
  });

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
            Direktori Nama Lembaga, Nama Ketua, dan Struktur Kepengurusan berdasarkan SK Komisariat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canEditDatabase && (
            <button
              onClick={handleSyncData}
              disabled={isSyncing}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-lg shadow-teal-600/20 active:scale-95 transition-all disabled:opacity-50"
              title="Sinkronkan basis data Anggota, Master PK, dan Database Pimpinan"
            >
              <RefreshCw size={15} className={cn("text-white", isSyncing && "animate-spin")} />
              <span>{isSyncing ? 'Menyingkronkan...' : 'Sinkronkan Basis Data'}</span>
            </button>
          )}

          {canEditDatabase && (
            <button
              onClick={() => {
                setIsDriveModalOpen(true);
                if (scannedDriveRecords.length === 0 && !isDriveScanning) {
                  void handleScanDriveFolder(false);
                }
              }}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-teal-500/40 text-xs font-bold text-teal-600 dark:text-teal-400 hover:bg-teal-500/10 transition-all shadow-sm"
              title="Baca Nama Lembaga, Ketua & Struktur Kepengurusan langsung dari file SK di Google Drive"
            >
              <FileText size={16} />
              <span>Baca SK Google Drive</span>
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <Download size={16} className="text-teal-400" />
            Export Excel
          </button>

          {canOpenPKForm && (
            <button
              onClick={handleOpenAdd}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs shadow-lg shadow-teal-600/20 active:scale-95 transition-all"
            >
              <Plus size={16} /> {canEditDatabase ? 'Tambah Komisariat' : 'Ajukan Komisariat'}
            </button>
          )}
        </div>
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

      {/* Interactive Recharts Visualization: Distribusi Kader PR / PK / PAC */}
      <div className="bg-[var(--bg-card)] p-6 rounded-3xl border border-[var(--border-main)] shadow-xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-teal-600 dark:text-teal-400 mb-1">
              Total {distributionData.total.toLocaleString('id-ID')} Kader
            </p>
            <h2 className="text-lg md:text-xl font-black text-[var(--text-main)] flex items-center gap-2">
              <TrendingUp className="text-teal-400" size={20} />
              Sebaran Anggota (PR / PK / PAC)
            </h2>
          </div>

          {/* Interactive Chart Mode Switcher */}
          <div className="flex items-center gap-1.5 p-1 bg-[var(--bg-app)] rounded-2xl border border-[var(--border-main)] shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setChartView('bar')}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all",
                chartView === 'bar'
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
              )}
            >
              <BarChart3 size={14} /> Batang
            </button>
            <button
              type="button"
              onClick={() => setChartView('pie')}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all",
                chartView === 'pie'
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
              )}
            >
              <PieIcon size={14} /> Donut
            </button>
            <button
              type="button"
              onClick={() => setChartView('zona')}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all",
                chartView === 'zona'
                  ? "bg-teal-600 text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
              )}
            >
              <Layers size={14} /> Sebaran Zona
            </button>
          </div>
        </div>

        {/* 3 Interactive KPI Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {distributionData.byTingkat.map((item) => (
            <div
              key={item.tingkat}
              onMouseEnter={() => setSelectedTingkatHover(item.tingkat)}
              onMouseLeave={() => setSelectedTingkatHover(null)}
              className={cn(
                "p-4 rounded-2xl border transition-all cursor-pointer",
                selectedTingkatHover === item.tingkat
                  ? "border-teal-500 bg-teal-500/5 scale-[1.02]"
                  : "bg-[var(--bg-app)] border-[var(--border-main)] hover:border-zinc-700"
              )}
            >
              <div className="flex items-center justify-between mb-2">
                <span className={cn("px-2.5 py-0.5 rounded-md text-[10px] font-black border", item.badgeClass)}>
                  {item.short}
                </span>
                <span className="text-xs font-mono font-bold text-zinc-400">
                  {item.persentase}%
                </span>
              </div>
              <div className="text-2xl font-black text-[var(--text-main)] tracking-tight">
                {item.jumlah.toLocaleString('id-ID')}
                <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">Kader</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 truncate">
                {item.label}
              </p>
              {/* Progress bar */}
              <div className="w-full bg-zinc-800 h-1.5 rounded-full overflow-hidden mt-3">
                <div 
                  className="h-full rounded-full transition-all duration-500" 
                  style={{ width: `${item.persentase}%`, backgroundColor: item.color }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Interactive Chart Container */}
        <div className="p-4 bg-[var(--bg-app)] rounded-2xl border border-[var(--border-main)]">
          {distributionData.total === 0 ? (
            <div className="h-64 sm:h-72 w-full flex flex-col items-center justify-center text-center p-6 bg-zinc-900/20 rounded-2xl border border-dashed border-zinc-800">
              <div className="w-12 h-12 rounded-2xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center mb-3">
                <BarChart3 className="text-teal-400" size={24} />
              </div>
              <h3 className="text-sm font-bold text-[var(--text-main)]">Belum ada data anggota terdaftar</h3>
            </div>
          ) : (
            <div className="h-64 sm:h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartView === 'bar' ? (
                <BarChart data={distributionData.byTingkat} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#333" opacity={0.3} />
                  <XAxis 
                    dataKey="short" 
                    tick={{ fill: '#888', fontSize: 11, fontWeight: 'bold' }} 
                    stroke="#555" 
                  />
                  <YAxis 
                    tick={{ fill: '#888', fontSize: 11 }} 
                    stroke="#555"
                    tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(1)}k` : v}
                  />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#18181b', 
                      borderColor: '#27272a', 
                      borderRadius: '16px', 
                      color: '#fff', 
                      fontSize: '12px',
                      boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)'
                    }}
                    formatter={(value: any) => [`${Number(value).toLocaleString('id-ID')} Anggota`, 'Jumlah Kader']}
                  />
                  <Bar dataKey="jumlah" radius={[12, 12, 0, 0]} maxBarSize={70}>
                    {distributionData.byTingkat.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              ) : chartView === 'pie' ? (
                <PieChart>
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#18181b', 
                      borderColor: '#27272a', 
                      borderRadius: '16px', 
                      color: '#fff', 
                      fontSize: '12px' 
                    }}
                    formatter={(value: any) => [`${Number(value).toLocaleString('id-ID')} Anggota`, 'Jumlah']}
                  />
                  <Legend 
                    verticalAlign="bottom" 
                    height={36} 
                    formatter={(value) => <span className="text-xs text-zinc-300 font-bold mx-1">{value}</span>}
                  />
                  <Pie
                    data={distributionData.byTingkat}
                    dataKey="jumlah"
                    nameKey="short"
                    cx="50%"
                    cy="48%"
                    innerRadius={60}
                    outerRadius={95}
                    paddingAngle={5}
                  >
                    {distributionData.byTingkat.map((entry, index) => (
                      <Cell key={`cell-pie-${index}`} fill={entry.color} stroke="#18181b" strokeWidth={2} />
                    ))}
                  </Pie>
                </PieChart>
              ) : (
                <BarChart data={distributionData.byZona} margin={{ top: 15, right: 20, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#333" opacity={0.3} />
                  <XAxis dataKey="zona" tick={{ fill: '#888', fontSize: 11, fontWeight: 'bold' }} stroke="#555" />
                  <YAxis tick={{ fill: '#888', fontSize: 11 }} stroke="#555" tickFormatter={(v) => v >= 1000 ? `${(v/1000).toFixed(1)}k` : v} />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: '#18181b', 
                      borderColor: '#27272a', 
                      borderRadius: '16px', 
                      color: '#fff', 
                      fontSize: '12px' 
                    }}
                  />
                  <Legend verticalAlign="bottom" height={36} formatter={(value) => <span className="text-xs text-zinc-300 font-bold mx-1">{value}</span>} />
                  <Bar dataKey="PR (Ranting)" stackId="a" fill="#f59e0b" />
                  <Bar dataKey="PK (Komisariat)" stackId="a" fill="#14b8a6" />
                  <Bar dataKey="PAC (Kecamatan)" stackId="a" fill="#3b82f6" radius={[8, 8, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
          )}
          <div className="flex flex-wrap items-center justify-between text-[11px] text-[var(--text-muted)] pt-3 border-t border-[var(--border-main)] mt-2">
            <span className="flex items-center gap-1.5">
              <Users size={13} className="text-teal-400" />
              Data terintegrasi real-time dengan database keanggotaan Caruban CORE
            </span>
            <span className="font-mono text-zinc-500">
              * Proporsi: PR (Ranting Desa), PK (Komisariat), PAC (Anak Cabang)
            </span>
          </div>
        </div>
      </div>

      {/* Compact SK Status Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Total Lembaga PK', count: pkStatusSummary.total, statusKey: 'Semua', tone: 'text-teal-600 dark:text-teal-400 border-teal-500/25 bg-teal-500/5' },
          { label: 'SK Aktif', count: pkStatusSummary.aktif, statusKey: 'Aktif', tone: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/25 bg-emerald-500/5' },
          { label: 'Vakum', count: pkStatusSummary.vakum, statusKey: 'Vakum', tone: 'text-amber-600 dark:text-amber-400 border-amber-500/25 bg-amber-500/5' },
          { label: 'Non Aktif', count: pkStatusSummary.nonAktif, statusKey: 'Non Aktif', tone: 'text-rose-600 dark:text-rose-400 border-rose-500/25 bg-rose-500/5' },
        ].map((card) => (
          <button
            key={card.statusKey}
            type="button"
            onClick={() => setSelectedStatus(card.statusKey)}
            className={cn(
              'text-left px-4 py-3 rounded-2xl border transition-all cursor-pointer',
              selectedStatus === card.statusKey
                ? 'ring-2 ring-teal-500/60 ' + card.tone
                : 'bg-[var(--bg-card)] border-[var(--border-main)] hover:border-teal-500/40'
            )}
          >
            <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">{card.label}</p>
            <p className={cn('text-2xl font-black tabular-nums mt-0.5', selectedStatus === card.statusKey ? card.tone.split(' ')[0] : 'text-[var(--text-main)]')}>
              {card.count}
            </p>
          </button>
        ))}
      </div>

      {/* Search and Filters */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari nama lembaga, nama ketua, atau pengurus..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/50"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0 scrollbar-none">
          <select
            value={selectedZona}
            onChange={(e) => setSelectedZona(e.target.value)}
            className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-bold text-[var(--text-main)] focus:outline-none"
          >
            <option value="Semua">Semua Zona</option>
            {IPNU_ZONES.map(z => (
              <option key={z.zona} value={z.zona}>{z.zona}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-bold text-[var(--text-main)] focus:outline-none"
          >
            <option value="Semua">Semua Status</option>
            <option value="Aktif">Aktif</option>
            <option value="Vakum">Vakum</option>
            <option value="Non Aktif">Non Aktif</option>
          </select>
        </div>
      </div>

      {/* Unlinked PK Workspaces Integration Notice */}
      {unlinkedPkWorkspaces.length > 0 && (
        <div className="rounded-2xl border border-teal-500/35 bg-teal-500/5 px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-black text-[var(--text-main)] flex items-center gap-2">
              <FolderKanban size={15} className="text-teal-500 shrink-0" />
              <span>
                Terdapat {unlinkedPkWorkspaces.length} SK Komisariat dari Ruang Kerja yang belum masuk ke Master PK
              </span>
            </p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {unlinkedPkWorkspaces
                .slice(0, 4)
                .map((ws) => `${ws.nama_lembaga} (${ws.nomor_sk})`)
                .join(' · ')}
              {unlinkedPkWorkspaces.length > 4
                ? ` · +${unlinkedPkWorkspaces.length - 4} komisariat lainnya`
                : ''}
            </p>
          </div>
          {(canEditDatabase || canPublishSk) && (
            <button
              type="button"
              disabled={isReconcilingWorkspaces}
              onClick={handleSyncUnlinkedPkWorkspaces}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isReconcilingWorkspaces ? 'animate-spin' : ''} />
              <span>
                {isReconcilingWorkspaces
                  ? 'Mendaftarkan...'
                  : 'Daftarkan Semua ke Master PK'}
              </span>
            </button>
          )}
        </div>
      )}

      {/* PK Table — Focused cleanly on Nama Lembaga, Nama Ketua, Struktur Kepengurusan & Status SK */}
      <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                <th className="py-4 px-5">Nama Lembaga</th>
                <th className="py-4 px-5">Nama Ketua</th>
                <th className="py-4 px-5">Struktur Kepengurusan</th>
                <th className="py-4 px-5">Status SK</th>
                <th className="py-4 px-5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="w-8 h-8 border-3 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat data Master PK...
                  </td>
                </tr>
              ) : filteredPks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                    Tidak ada data pimpinan komisariat yang ditemukan.
                  </td>
                </tr>
              ) : (
                filteredPks.map((p) => {
                  const struktur = getEffectiveStruktur(p);
                  const effectiveStatus = resolveEffectivePkStatus(p);
                  const bphPreview = struktur
                    .filter((s) => !/ketua$/i.test(s.jabatan) && (s.kategori === 'Badan Pengurus Harian' || /sekretaris|bendahara|wakil/i.test(s.jabatan)))
                    .slice(0, 2);
                  const linkedWs = matchPkToWorkspace(p, pkWorkspaces);
                  const canEnterWs =
                    Boolean(linkedWs) &&
                    (canEditDatabase ||
                      availableWorkspaces.some((opt) => opt.workspace.id === linkedWs?.id));

                  return (
                  <tr key={p.id} className="hover:bg-[var(--bg-app)]/40 transition-colors group">
                    <td className="py-4 px-5">
                      <div className="flex items-start gap-3">
                        <div className="w-9 h-9 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center shrink-0 mt-0.5">
                          <Building2 size={17} className="text-teal-500 dark:text-teal-400" />
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedStrukturPk(p)}
                            className="text-left font-bold text-[var(--text-main)] text-sm group-hover:text-teal-500 dark:group-hover:text-teal-400 transition-colors cursor-pointer"
                          >
                            {p.namaPK}
                          </button>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px] text-[var(--text-muted)]">
                            <span className="font-bold px-1.5 py-0.5 rounded bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20">
                              {p.organisasi}
                            </span>
                            {p.kecamatan && <span>Kec. {p.kecamatan}</span>}
                            {p.masaKhidmat && <span>· Masa Khidmat {p.masaKhidmat}</span>}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex items-center gap-2">
                        <UserCheck size={14} className="text-teal-500 shrink-0" />
                        <span className="font-bold text-[var(--text-main)] text-xs sm:text-sm">
                          {p.namaKetua || '-'}
                        </span>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <div className="space-y-1.5">
                        {bphPreview.length > 0 ? (
                          <div className="space-y-0.5 text-[11px] text-[var(--text-muted)]">
                            {bphPreview.map((item, idx) => (
                              <p key={idx} className="truncate max-w-[260px]">
                                <span className="font-semibold text-[var(--text-main)]">{item.jabatan}:</span> {item.nama}
                              </p>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            {struktur.length > 0 ? `${struktur.length} jabatan tercatat` : 'Struktur belum diisi'}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedStrukturPk(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-500/10 hover:bg-teal-500/20 text-teal-600 dark:text-teal-400 border border-teal-500/25 text-[10px] font-bold transition-colors cursor-pointer"
                          >
                            <Network size={11} />
                            <span>Baca Struktur ({struktur.length})</span>
                          </button>
                          {linkedWs && canEnterWs && (
                            <Link
                              to={`/ruang-kerja?workspaceId=${encodeURIComponent(linkedWs.id)}&tab=profil`}
                              className="text-[10px] text-emerald-600 dark:text-emerald-400 hover:underline font-bold flex items-center gap-1"
                            >
                              <FolderKanban size={11} /> Ruang Kerja
                            </Link>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-5">
                      <div className="flex flex-col gap-1">
                        <span className={cn(
                          "w-fit px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase",
                          effectiveStatus === 'Aktif' ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20" :
                          effectiveStatus === 'Non Aktif' ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20" :
                          "bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20"
                        )}>
                          {effectiveStatus}
                        </span>
                        {(p.tgl_mulai_sk || p.tgl_berakhir_sk) && (
                          <p className="text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                            {p.tgl_mulai_sk || '?'} s.d. {p.tgl_berakhir_sk || '?'}
                          </p>
                        )}
                        {p.nomor_sk && (
                          <p className="text-[10px] font-mono text-[var(--text-muted)] truncate max-w-[180px]" title={p.nomor_sk}>
                            {p.nomor_sk}
                          </p>
                        )}
                      </div>
                    </td>

                    <td className="py-4 px-5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedStrukturPk(p)}
                          className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-teal-500/20 text-teal-600 dark:text-teal-400 transition-colors cursor-pointer"
                          title="Baca Struktur Kepengurusan"
                        >
                          <Eye size={15} />
                        </button>
                        {canOpenPKForm && (
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-blue-500/20 text-blue-500 dark:text-blue-400 transition-colors cursor-pointer"
                            title={canEditDatabase ? 'Edit' : 'Ajukan Pembaruan ke Moderasi'}
                          >
                            <Edit2 size={15} />
                          </button>
                        )}
                        {canEditDatabase && (
                          <button
                            onClick={() => setDeleteConfirmId(p.id)}
                            className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-rose-500/20 text-rose-500 dark:text-rose-400 transition-colors cursor-pointer"
                            title="Hapus"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );})
              )}
            </tbody>
          </table>
        </div>
        <PaginationFooter
          loadedCount={pks.length}
          totalCount={totalCount}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadPksPage(false)}
          entityLabel="komisariat"
        />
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
                    <span>{isParsingUpload ? 'Membaca SK...' : 'Baca dari File SK'}</span>
                    <input
                      type="file"
                      accept=".docx,.doc,.pdf"
                      className="hidden"
                      disabled={isParsingUpload}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleReadLocalSkFile(f, 'fill_form');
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
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status Keaktifan SK</label>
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
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nomor SK</label>
                    <input
                      type="text"
                      value={formData.nomor_sk || ''}
                      onChange={(e) => setFormData({ ...formData, nomor_sk: e.target.value })}
                      placeholder="032/PC/SP/XIX/7354/VII/2022"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Mulai SK</label>
                    <input
                      type="date"
                      value={formData.tgl_mulai_sk || ''}
                      onChange={(e) => setFormData({ ...formData, tgl_mulai_sk: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Tanggal Berakhir SK</label>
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

                {/* Struktur Kepengurusan Editor */}
                <div className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-black text-[var(--text-main)] flex items-center gap-1.5">
                        <Network size={14} className="text-teal-500" />
                        Struktur Kepengurusan ({(formData.strukturKepengurusan || []).length} Entri)
                      </p>
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Susunan Pelindung, Pembina, BPH, Departemen, dan Lembaga dari SK.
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
                        Belum ada daftar struktur kepengurusan. Klik &quot;Baca dari File SK&quot; atau &quot;Tambah Pengurus&quot;.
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

      {/* Struktur Kepengurusan Reader Modal */}
      <AnimatePresence>
        {selectedStrukturPk && (() => {
          const strukturList = getEffectiveStruktur(selectedStrukturPk);
          const effectiveStatus = resolveEffectivePkStatus(selectedStrukturPk);
          const groups: { title: string; items: PkStrukturItem[] }[] = [
            {
              title: 'Pelindung & Dewan Pembina',
              items: strukturList.filter((s) => (s.kategori || '').includes('Pelindung')),
            },
            {
              title: 'Badan Pengurus Harian (BPH)',
              items: strukturList.filter(
                (s) => !s.kategori || s.kategori === 'Badan Pengurus Harian'
              ),
            },
            {
              title: 'Departemen-Departemen',
              items: strukturList.filter((s) => s.kategori === 'Departemen'),
            },
            {
              title: 'Lembaga-Lembaga',
              items: strukturList.filter((s) => s.kategori === 'Lembaga'),
            },
          ].filter((g) => g.items.length > 0);

          return (
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl p-4 sm:p-5 space-y-4 max-h-[90dvh] flex flex-col"
              >
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-main)] shrink-0">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/20 text-[10px] font-black">
                        {selectedStrukturPk.organisasi}
                      </span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded text-[10px] font-bold uppercase border',
                          effectiveStatus === 'Aktif'
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                            : effectiveStatus === 'Vakum'
                              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                        )}
                      >
                        {effectiveStatus}
                      </span>
                      {selectedStrukturPk.masaKhidmat && (
                        <span className="text-[11px] font-mono text-[var(--text-muted)]">
                          Masa Khidmat {selectedStrukturPk.masaKhidmat}
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-black text-[var(--text-main)] leading-snug">
                      {selectedStrukturPk.namaPK}
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      {selectedStrukturPk.kecamatan ? `Kec. ${selectedStrukturPk.kecamatan} · ` : ''}
                      {selectedStrukturPk.nomor_sk ? `SK: ${selectedStrukturPk.nomor_sk}` : 'Susunan Pengurus Komisariat'}
                      {(selectedStrukturPk.tgl_mulai_sk || selectedStrukturPk.tgl_berakhir_sk) &&
                        ` (${selectedStrukturPk.tgl_mulai_sk || '?'} s.d. ${selectedStrukturPk.tgl_berakhir_sk || '?'})`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStrukturPk(null)}
                    className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-app)]"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Highlight Nama Ketua */}
                <div className="px-4 py-3 rounded-2xl bg-teal-500/10 border border-teal-500/25 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <UserCheck size={18} className="text-teal-500 shrink-0" />
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-teal-600 dark:text-teal-400">
                        Ketua Komisariat
                      </p>
                      <p className="text-sm font-black text-[var(--text-main)]">
                        {selectedStrukturPk.namaKetua || '-'}
                      </p>
                    </div>
                  </div>
                  {selectedStrukturPk.driveFileUrl && (
                    <a
                      href={selectedStrukturPk.driveFileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-[11px] font-bold text-teal-600 dark:text-teal-400 hover:bg-[var(--bg-app)]"
                    >
                      <ExternalLink size={12} /> Buka File SK (Drive)
                    </a>
                  )}
                </div>

                {/* Full Struktur Kepengurusan */}
                <div className="overflow-y-auto space-y-3 pr-1 flex-1">
                  {groups.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                      Struktur kepengurusan belum tercatat pada lembaga ini.
                    </div>
                  ) : (
                    groups.map((grp) => (
                      <div
                        key={grp.title}
                        className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-2"
                      >
                        <p className="text-[11px] font-black uppercase tracking-wider text-teal-600 dark:text-teal-400">
                          {grp.title}
                        </p>
                        <div className="divide-y divide-[var(--border-main)]">
                          {grp.items.map((item, idx) => (
                            <div
                              key={idx}
                              className="py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                            >
                              <span className="font-semibold text-[var(--text-muted)] sm:w-1/2">
                                {item.jabatan}
                              </span>
                              <span className="font-bold text-[var(--text-main)] sm:w-1/2 sm:text-right">
                                {item.nama}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)] shrink-0">
                  {canOpenPKForm && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = selectedStrukturPk;
                        setSelectedStrukturPk(null);
                        handleOpenEdit(target);
                      }}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                    >
                      Edit Struktur
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedStrukturPk(null)}
                    className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)]"
                  >
                    Tutup
                  </button>
                </div>
              </motion.div>
            </div>
          );
        })()}
      </AnimatePresence>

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
                    Pembaca SK Komisariat Google Drive
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-1">
                    Hanya mengambil berkas SK yang memiliki data <strong>Struktur Kepengurusan</strong> (dokumen Surat Pengesahan saja tanpa struktur tidak dimasukkan), beserta <strong>Nama Lembaga</strong>, <strong>Nama Ketua</strong>, dan status keaktifan (Aktif / Vakum / Non Aktif).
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
                  placeholder="Tempel link folder Google Drive SK Komisariat..."
                  className="flex-1 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] font-mono focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                <button
                  type="button"
                  disabled={isDriveScanning}
                  onClick={() => void handleScanDriveFolder(true)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold whitespace-nowrap disabled:opacity-50"
                >
                  {isDriveScanning ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  <span>{isDriveScanning ? 'Membaca SK...' : 'Pindai Ulang Drive'}</span>
                </button>
                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-teal-500/10 cursor-pointer whitespace-nowrap">
                  {isParsingUpload ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} className="text-teal-500" />}
                  <span>Unggah 1 File SK</span>
                  <input
                    type="file"
                    accept=".docx,.doc,.pdf"
                    className="hidden"
                    disabled={isParsingUpload}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleReadLocalSkFile(f, 'preview_drive');
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {scannedFolderMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-teal-500/5 border border-teal-500/20 text-[11px] shrink-0">
                  <span className="font-bold text-[var(--text-main)]">
                    Folder: {scannedFolderMeta.folderName} · {scannedDriveRecords.length} SK dengan struktur kepengurusan
                    {scannedFolderMeta.skippedWithoutStrukturCount > 0 && (
                      <span className="font-normal text-[var(--text-muted)]">
                        {' '}
                        (dari {scannedFolderMeta.totalFilesScanned} file, {scannedFolderMeta.skippedWithoutStrukturCount} Surat Pengesahan / tanpa struktur dilewati)
                      </span>
                    )}
                  </span>
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Aktif: {scannedDriveRecords.filter((r) => r.status === 'Aktif').length}
                    </span>
                    <span>·</span>
                    <span className="text-amber-600 dark:text-amber-400">
                      Vakum: {scannedDriveRecords.filter((r) => r.status === 'Vakum').length}
                    </span>
                    <span>·</span>
                    <span className="text-rose-600 dark:text-rose-400">
                      Non Aktif: {scannedDriveRecords.filter((r) => r.status === 'Non Aktif').length}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex-1 overflow-y-auto border border-[var(--border-main)] rounded-2xl">
                {isDriveScanning ? (
                  <div className="py-16 text-center text-xs text-[var(--text-muted)] space-y-2">
                    <Loader2 size={28} className="animate-spin text-teal-500 mx-auto" />
                    <p className="font-bold text-[var(--text-main)]">Membaca dokumen SK Komisariat dari Google Drive...</p>
                    <p>Mengekstrak Nama Lembaga, Ketua, dan Struktur Kepengurusan.</p>
                  </div>
                ) : scannedDriveRecords.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Belum ada SK terbaca. Klik &quot;Pindai Ulang Drive&quot; atau unggah 1 file SK (.docx/.pdf).
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[10px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                      <tr>
                        <th className="py-2.5 px-3.5">Nama Lembaga</th>
                        <th className="py-2.5 px-3.5">Nama Ketua</th>
                        <th className="py-2.5 px-3.5">Struktur Kepengurusan</th>
                        <th className="py-2.5 px-3.5">Status SK</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {scannedDriveRecords.map((rec, idx) => (
                        <tr key={idx} className="hover:bg-[var(--bg-app)]/40">
                          <td className="py-2.5 px-3.5">
                            <p className="font-bold text-[var(--text-main)]">{rec.namaPK}</p>
                            <p className="text-[10px] text-[var(--text-muted)]">
                              {rec.organisasi} · {rec.kecamatan || 'Kab. Cirebon'}
                            </p>
                          </td>
                          <td className="py-2.5 px-3.5 font-bold text-[var(--text-main)]">
                            {rec.namaKetua || '-'}
                          </td>
                          <td className="py-2.5 px-3.5">
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedStrukturPk({
                                  id: rec.driveFileId || `preview-${idx}`,
                                  pkId: '',
                                  namaPK: rec.namaPK,
                                  alamat: '',
                                  zona: rec.zona,
                                  koorzon: rec.koorzon,
                                  status: rec.status,
                                  organisasi: rec.organisasi,
                                  kecamatan: rec.kecamatan,
                                  namaKetua: rec.namaKetua,
                                  namaSekretaris: rec.namaSekretaris,
                                  namaPembina: rec.namaPembina,
                                  strukturKepengurusan: rec.strukturKepengurusan,
                                  nomor_sk: rec.nomor_sk,
                                  masaKhidmat: rec.masaKhidmat,
                                  tgl_mulai_sk: rec.tgl_mulai_sk,
                                  tgl_berakhir_sk: rec.tgl_berakhir_sk,
                                  driveFileUrl: rec.driveFileUrl,
                                  noHp: '',
                                  emailKomisariat: '',
                                  tanggalBerdiri: rec.tgl_mulai_sk,
                                  jumlahAnggota: 0,
                                  statusVisitasi: 'Unvisited',
                                  priority: 'Medium',
                                  taskType: 'Regular Visit',
                                })
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/25 text-[10px] font-bold hover:bg-teal-500/20"
                            >
                              <Network size={11} /> Lihat ({rec.strukturKepengurusan.length} Pengurus)
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5">
                            <span
                              className={cn(
                                'px-2 py-0.5 rounded text-[10px] font-bold uppercase',
                                rec.status === 'Aktif'
                                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                  : rec.status === 'Vakum'
                                    ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                              )}
                            >
                              {rec.status}
                            </span>
                            {rec.tgl_berakhir_sk && (
                              <p className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                                s.d. {rec.tgl_berakhir_sk}
                              </p>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)] shrink-0">
                <button
                  type="button"
                  onClick={() => setIsDriveModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] text-xs font-bold text-[var(--text-muted)]"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={isDriveScanning || isDriveSaving || scannedDriveRecords.length === 0}
                  onClick={handleSaveScannedDriveRecords}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold shadow-lg shadow-teal-600/20 disabled:opacity-50"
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
                  onClick={() => setIsSyncModalOpen(false)}
                  className="p-1.5 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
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
                <div className="space-y-1 max-h-32 overflow-y-auto custom-scrollbar p-2.5 bg-zinc-950/40 rounded-xl border border-zinc-800 text-[11px] text-zinc-400">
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
        message="Yakin ingin menghapus data komisariat ini dari master data?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
    </div>
  );
};

export default DataMasterPK;
