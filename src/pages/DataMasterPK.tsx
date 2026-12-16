import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Building2, Plus, Search, Filter, Download, Trash2, Edit2, 
  MapPin, Phone, Mail, Award, CheckCircle, X, ChevronRight, Eye, RefreshCw,
  BarChart3, PieChart as PieIcon, TrendingUp, Layers, Users, School, CheckCircle2,
  Navigation, Loader2, FolderKanban, ShieldCheck
} from 'lucide-react';
import { onSnapshot, query, collection, limit, orderBy, where } from 'firebase/firestore';
import { db } from '../firebase';
import { pkService, MasterPK } from '../services/pkService';
import { syncAllData, SyncReport } from '../services/dataSyncService';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import * as XLSX from 'xlsx';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { 
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, 
  Tooltip, Legend, XAxis, YAxis, CartesianGrid 
} from 'recharts';
import { isAdminOrDeveloper } from '../utils/rbac';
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
import { importKomisariatFromDriveFolder, TARGET_DRIVE_FOLDER_URL } from '../services/drivePkImport';
import {
  evaluatePkCompleteness,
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

  // Sync state
  const [isSyncing, setIsSyncing] = useState(false);
  const [isDriveImporting, setIsDriveImporting] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  const handleDriveImport = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mengimpor data SK Google Drive.', 'error');
      return;
    }
    setIsDriveImporting(true);
    showToast('Mengimpor data Komisariat dari Google Drive & mengevaluasi masa aktif SK...', 'info');
    try {
      const res = await importKomisariatFromDriveFolder(user?.uid || 'system');
      showToast(`Berhasil mengimpor ${res.importedCount} Komisariat (${res.activeCount} Aktif, ${res.vakumCount} Vakum) sesuai masa berlaku SK!`, 'success');
    } catch (err: any) {
      showToast('Gagal mengimpor dari Google Drive: ' + (err?.message || 'error'), 'error');
    } finally {
      setIsDriveImporting(false);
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

  useEffect(() => {
    const q = pkService.getPKsQuery();
    const unsub = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as MasterPK));
      setPks(data);
      setLoading(false);
    }, (err) => {
      console.error('Error fetching PKs:', err);
      showToast('Gagal memuat data PK', 'error');
      setLoading(false);
    });

    const unsubMembers = onSnapshot(query(collection(db, 'members'), limit(500)), (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
      setMembers(data);
    }, (err) => {
      console.warn('Error fetching members for distribution chart:', err);
    });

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
      unsub();
      unsubMembers();
      unsubPkWorkspaces();
    };
  }, []);

  // Aggregated distribution data across tingkatan (PR / PK / PAC) - Purely from actual database
  const distributionData = useMemo(() => {
    // Count real members from members collection by tingkat / statusPimpinan
    const prMembersCount = members.filter(m => {
      const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
      return t === 'PR' || t === 'RANTING';
    }).length;

    const pkMembersCount = members.filter(m => {
      const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
      return t === 'PK' || t === 'KOMISARIAT';
    }).length;

    const pacMembersCount = members.filter(m => {
      const t = (m.statusPimpinan || m.tingkat || m.level || '').toUpperCase();
      return t === 'PAC' || t === 'ANAK CABANG';
    }).length;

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
  }, [members, pks]);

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
      status: pk.status || 'Aktif',
      organisasi: pk.organisasi || 'IPNU',
      kecamatan: pk.kecamatan || '',
      namaKetua: pk.namaKetua || '',
      namaSekretaris: pk.namaSekretaris || '',
      namaPembina: pk.namaPembina || '',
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
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };

  const handleExportExcel = () => {
    const exportData = pks.map(p => ({
      'ID PK': p.pkId,
      'Nama Komisariat': p.namaPK,
      'Kecamatan': p.kecamatan,
      'Zona': p.zona,
      'Koordinator Zona': p.koorzon,
      'Nama Ketua': p.namaKetua,
      'Nama Sekretaris': p.namaSekretaris || '-',
      'Nama Pembina': p.namaPembina || '-',
      'No. Telepon / WA': p.noHp,
      'Email Komisariat': p.emailKomisariat || '-',
      'Nomor SK': p.nomor_sk || '-',
      'Status SK': p.status_sk || '-',
      'Status': p.status,
      'Status Visitasi': p.statusVisitasi,
      'Jumlah Anggota': p.jumlahAnggota || 0,
      'Alamat': p.alamat
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Master PK');
    XLSX.writeFile(workbook, `Data_Master_PK_IPNU_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('File Excel Master PK berhasil diunduh', 'success');
  };

  const filteredPks = pks.filter(p => {
    const matchSearch = p.namaPK.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        p.kecamatan.toLowerCase().includes(searchTerm.toLowerCase()) ||
                        p.namaKetua.toLowerCase().includes(searchTerm.toLowerCase());
    const matchZona = selectedZona === 'Semua' || p.zona === selectedZona;
    const matchStatus = selectedStatus === 'Semua' || p.status === selectedStatus;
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
            Basis data Pimpinan Komisariat Kab. Cirebon.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
              onClick={handleDriveImport}
              disabled={isDriveImporting}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-teal-500/40 text-xs font-bold text-teal-400 hover:bg-teal-500/10 transition-all shadow-sm disabled:opacity-50"
              title="Impor Data Komisariat & SK dari Google Drive dengan status Aktif/Vakum dinamis"
            >
              <FolderKanban size={16} className={cn(isDriveImporting && "animate-spin")} />
              <span>{isDriveImporting ? 'Mengimpor SK...' : 'Impor SK Google Drive'}</span>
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

      {/* Search and Filters */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari komisariat, kecamatan, ketua..."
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
            <option value="Non Aktif">Non Aktif</option>
            <option value="Vakum">Vakum</option>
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

      {/* PK Table */}
      <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                <th className="py-4 px-6">ID & Komisariat</th>
                <th className="py-4 px-6">Zona & Kecamatan</th>
                <th className="py-4 px-6">Ketua & Kontak</th>
                <th className="py-4 px-6">Status & Anggota</th>
                {canOpenPKForm && <th className="py-4 px-6 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)] text-xs">
              {loading ? (
                <tr>
                  <td colSpan={canOpenPKForm ? 5 : 4} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="w-8 h-8 border-3 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Memuat data Master PK...
                  </td>
                </tr>
              ) : filteredPks.length === 0 ? (
                <tr>
                  <td colSpan={canOpenPKForm ? 5 : 4} className="py-12 text-center text-[var(--text-muted)]">
                    Tidak ada data pimpinan komisariat yang ditemukan.
                  </td>
                </tr>
              ) : (
                filteredPks.map((p) => {
                  const linkedWs = matchPkToWorkspace(p, pkWorkspaces);
                  const completeness = evaluatePkCompleteness(p, linkedWs);
                  const allGaps = [
                    ...completeness.missingMasterFields,
                    ...completeness.missingWorkspaceFields,
                  ];
                  const canEnterWs =
                    Boolean(linkedWs) &&
                    (canEditDatabase ||
                      availableWorkspaces.some((opt) => opt.workspace.id === linkedWs?.id));

                  return (
                  <tr key={p.id} className="hover:bg-[var(--bg-app)]/40 transition-colors group">
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-center shrink-0">
                          <Building2 size={18} className="text-teal-400" />
                        </div>
                        <div>
                          <p className="font-bold text-[var(--text-main)] text-sm group-hover:text-teal-400 transition-colors">
                            {p.namaPK}
                          </p>
                          <span className="font-mono text-[10px] text-teal-400 bg-teal-500/10 px-1.5 py-0.5 rounded">
                            {p.pkId || '-'}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="py-4 px-6">
                      <p className="font-bold text-[var(--text-main)]">{p.zona}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{p.kecamatan}</p>
                    </td>

                    <td className="py-4 px-6">
                      <p className="font-bold text-[var(--text-main)]">{p.namaKetua || '-'}</p>
                      {p.namaSekretaris && (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Sek: {p.namaSekretaris}
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mt-0.5">
                        <Phone size={11} /> {p.noHp || '-'}
                      </p>
                    </td>

                    <td className="py-4 px-6">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn(
                            "px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase",
                            p.status === 'Aktif' ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" :
                            p.status === 'Non Aktif' ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" :
                            "bg-amber-500/10 text-amber-400 border border-amber-500/20"
                          )}>
                            {p.status}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-teal-400 bg-teal-500/10 px-2 py-0.5 rounded border border-teal-500/20 tabular-nums">
                            {p.jumlahAnggota || 0} Kader
                          </span>
                          <span
                            title={
                              allGaps.length > 0
                                ? `Perlu dilengkapi: ${allGaps.join(', ')}`
                                : 'Data Master PK & Ruang Kerja PK sudah lengkap'
                            }
                            className={cn(
                              'px-2 py-0.5 rounded text-[10px] font-bold tabular-nums border',
                              completeness.statusLabel === 'Lengkap'
                                ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20'
                                : completeness.statusLabel === 'Perlu Dilengkapi'
                                  ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                  : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                            )}
                          >
                            {completeness.score}% Lengkap
                          </span>
                        </div>
                        {(p.nomor_sk || linkedWs?.nomor_sk) && (
                          <p className="text-[10px] font-mono text-[var(--text-muted)] truncate">
                            SK: {p.nomor_sk || linkedWs?.nomor_sk}
                          </p>
                        )}
                        {allGaps.length > 0 && (
                          <p className="text-[10px] text-[var(--text-muted)] line-clamp-1">
                            Kurang: {allGaps.slice(0, 2).join(', ')}
                            {allGaps.length > 2 ? ` (+${allGaps.length - 2} lagi)` : ''}
                          </p>
                        )}
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            to={`/anggota?search=${encodeURIComponent(p.namaPK)}`}
                            className="text-[10px] text-zinc-400 hover:text-teal-400 flex items-center gap-1 font-medium hover:underline"
                            title="Buka data anggota di komisariat ini"
                          >
                            <Users size={11} className="text-teal-400" /> Lihat Anggota
                          </Link>
                          <span className="text-[9px] text-zinc-600">•</span>
                          {linkedWs ? (
                            canEnterWs ? (
                              <Link
                                to={`/ruang-kerja?workspaceId=${encodeURIComponent(linkedWs.id)}&tab=profil`}
                                className="text-[10px] text-emerald-500 hover:text-emerald-400 flex items-center gap-1 font-bold hover:underline"
                                title={`Buka Ruang Kerja PK (${linkedWs.nomor_sk})`}
                              >
                                <FolderKanban size={11} /> Ruang Kerja ({linkedWs.status_sk === 'active' ? 'SK Aktif' : linkedWs.status_sk})
                              </Link>
                            ) : (
                              <span className="text-[10px] text-emerald-500 flex items-center gap-1 font-medium">
                                <ShieldCheck size={11} /> Terhubung SK
                              </span>
                            )
                          ) : canPublishSk ? (
                            <Link
                              to={`/ruang-kerja?createPkId=${encodeURIComponent(p.id)}`}
                              className="text-[10px] text-amber-500 hover:text-amber-400 flex items-center gap-1 font-bold hover:underline"
                              title="Terbitkan SK Kepengurusan & buat Ruang Kerja PK untuk komisariat ini"
                            >
                              <FolderKanban size={11} /> Buat SK / Ruang Kerja
                            </Link>
                          ) : (
                            <span className="text-[10px] text-zinc-500 flex items-center gap-1 font-medium">
                              Belum ada SK
                            </span>
                          )}
                        </div>
                      </div>
                    </td>

                    {canOpenPKForm && (
                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleOpenEdit(p)}
                            className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-blue-500/20 text-blue-400 transition-colors"
                            title={canEditDatabase ? 'Edit' : 'Ajukan Pembaruan ke Moderasi'}
                          >
                            <Edit2 size={15} />
                          </button>
                          {canEditDatabase && (
                            <button
                              onClick={() => setDeleteConfirmId(p.id)}
                              className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-rose-500/20 text-rose-400 transition-colors"
                              title="Hapus"
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );})
              )}
            </tbody>
          </table>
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
              <div className="flex justify-between items-center pb-2.5 border-b border-[var(--border-main)]">
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <Building2 size={18} className="text-teal-400" />
                  {editingId ? 'Edit Pimpinan Komisariat' : 'Tambah Pimpinan Komisariat Baru'}
                </h3>
                <button onClick={() => setIsModalOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSave} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Komisariat</label>
                    <input
                      type="text"
                      required
                      value={formData.namaPK}
                      onChange={(e) => setFormData({ ...formData, namaPK: e.target.value })}
                      placeholder="PK IPNU SMK Nahdlatul Ulama"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Badan Organisasi</label>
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
                      required
                      value={formData.kecamatan}
                      onChange={(e) => handleKecamatanChange(e.target.value, formData.organisasi || 'IPNU')}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    >
                      <option value="">-- Pilih Kecamatan (40 Kecamatan) --</option>
                      {getAllKecamatan(formData.organisasi || 'IPNU').map(kec => (
                        <option key={kec} value={kec}>{kec}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Zona & Koorzon (Otomatis)</label>
                    <input
                      type="text"
                      readOnly
                      value={formData.zona ? `${formData.zona} (${formData.koorzon || 'Koorzon'})` : 'Pilih kecamatan terlebih dahulu'}
                      className="w-full bg-[var(--bg-app)]/60 border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs font-bold text-teal-400 cursor-not-allowed focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Status Keaktifan</label>
                    <select
                      value={formData.status}
                      onChange={(e) => setFormData({ ...formData, status: e.target.value as any })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    >
                      <option value="Aktif">Aktif</option>
                      <option value="Non Aktif">Non Aktif</option>
                      <option value="Vakum">Vakum</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Ketua</label>
                    <input
                      type="text"
                      value={formData.namaKetua}
                      onChange={(e) => setFormData({ ...formData, namaKetua: e.target.value })}
                      placeholder="Nama Ketua PK"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Nama Sekretaris</label>
                    <input
                      type="text"
                      value={formData.namaSekretaris || ''}
                      onChange={(e) => setFormData({ ...formData, namaSekretaris: e.target.value })}
                      placeholder="Nama Sekretaris PK"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Pembina / Kepala Sekolah</label>
                    <input
                      type="text"
                      value={formData.namaPembina || ''}
                      onChange={(e) => setFormData({ ...formData, namaPembina: e.target.value })}
                      placeholder="Nama Pembina / Kamabik"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">No. WhatsApp / HP</label>
                    <input
                      type="text"
                      value={formData.noHp}
                      onChange={(e) => setFormData({ ...formData, noHp: e.target.value })}
                      placeholder="08xxxxxxxxxx"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-[var(--text-muted)] block mb-1">Email Komisariat</label>
                    <input
                      type="email"
                      value={formData.emailKomisariat || ''}
                      onChange={(e) => setFormData({ ...formData, emailKomisariat: e.target.value })}
                      placeholder="pk.ipnu@sekolah.sch.id"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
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
                      placeholder="Contoh: Jl. Raya Weru No. 12, Blok Manis, RT 01 RW 02, Desa Weru Kidul, Kec. Weru, Patokan Depan MAN 1"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3 space-y-2 pt-1 border-t border-[var(--border-main)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[var(--text-main)] flex items-center gap-1.5">
                        <MapPin size={13} className="text-teal-500" />
                        Titik Koordinat Peta (Sinkron Otomatis ke Maps)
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
                          className="w-28 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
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
                          className="w-28 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-lg px-2 py-1 font-mono text-[11px] text-[var(--text-main)] focus:outline-none focus:ring-1 focus:ring-teal-500"
                        />
                      </div>
                    </div>
                    {geocodeHint && (
                      <p className="text-[10px] text-[var(--text-muted)] leading-snug">{geocodeHint}</p>
                    )}
                    <MapPicker
                      lat={formData.lat}
                      lng={formData.lng}
                      heightClassName="h-48"
                      initialQuery={formData.alamat || ''}
                      contextKecamatan={formData.kecamatan}
                      contextNamaLembaga={formData.namaPK}
                      searchPlaceholder="Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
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
