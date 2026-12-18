import React, { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  collection,
  doc,
  documentId,
  orderBy,
  query,
  writeBatch,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useTheme } from '../components/ThemeProvider';
import { useToast } from '../components/Toast';
import {
  PageHeaderToolbar,
  PageHeaderDivider,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import { 
  Plus, Search, Trash2, Edit2, Building2, Phone, MapPin, Calendar, Activity, 
  Layers, Users, Mail, RefreshCw, CheckCircle2, ArrowRight, X, Navigation, Loader2 
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { cn } from '../lib/utils';
import { logActivity } from '../utils/activityLogger';
import { encryptData, decryptData } from '../utils/securityEncryption';
import { syncAllData, SyncReport } from '../services/dataSyncService';
import { isAdminOrDeveloper, isPKOrAbove } from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { makeDocRef } from '../utils/firestoreBatch';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PaginationFooter } from '../components/PaginationFooter';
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
import { proposePendingUpdate } from '../services/workspaceService';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import {
  formatPacInduk,
  inferJenisLembaga,
  sanitizeMasterPkParentPayload,
} from '../utils/masterPkUtils';

interface Pimpinan {
  id: string;
  namaLembaga: string;
  jenis: 'PAC' | 'PR' | 'PK';
  namaKetua: string;
  noHp: string;
  email?: string;
  alamatDomisili: string;
  masaKhidmat: string;
  statusPimpinan: 'Aktif' | 'Non Aktif' | 'Vakum';
  logoUrl?: string;
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  zona: string;
  koorzon: string;
  jumlahAnggota?: number;
  pkDocId?: string;
  pkId?: string;
  lat?: number;
  lng?: number;
}

const STATUS_OPTIONS = ['Aktif', 'Non Aktif', 'Vakum'];

const INITIAL_PIMPINAN_FORM = {
  namaLembaga: '',
  jenis: 'PAC' as 'PAC' | 'PR' | 'PK',
  namaKetua: '',
  noHp: '',
  email: '',
  alamatDomisili: '',
  masaKhidmat: '',
  statusPimpinan: 'Aktif' as 'Aktif' | 'Non Aktif' | 'Vakum',
  logoUrl: '',
  organisasi: 'IPNU' as 'IPNU' | 'IPPNU',
  kecamatan: '',
  zona: '',
  koorzon: '',
  lat: DEFAULT_CIREBON_LAT,
  lng: DEFAULT_CIREBON_LNG,
};

const DatabasePimpinan: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { activeWorkspace, capability } = useWorkspace();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canProposePimpinanUpdate =
    !canEditDatabase &&
    capability.isWorkspaceMode &&
    capability.canProposeDirectoryUpdate &&
    Boolean(activeWorkspace);
  const canOpenPimpinanForm = canEditDatabase || canProposePimpinanUpdate;
  const { theme } = useTheme();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const isDark = theme === 'dark';
  const [pimpinan, setPimpinan] = useState<Pimpinan[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('pk') || searchParams.get('search') || '');
  const [filterJenis, setFilterJenis] = useState<'Semua' | 'PAC' | 'PK' | 'PR'>('Semua');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [isGeocoding, setIsGeocoding] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [initialAlamat, setInitialAlamat] = useState('');
  const [hasManualPin, setHasManualPin] = useState(false);
  const [geocodeHint, setGeocodeHint] = useState<string | null>(null);

  useEffect(() => {
    const q = searchParams.get('pk') || searchParams.get('search');
    if (q !== null) {
      setSearchTerm(q);
    }
  }, [searchParams]);

  // Sync state
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);

  const handleSyncData = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menyinkronkan basis data.', 'error');
      return;
    }
    setIsSyncing(true);
    showToast('Menyelaraskan data Pimpinan dengan Master PK dan Anggota...', 'info');
    try {
      const report = await syncAllData({ uid: user?.uid, email: user?.email || undefined });
      setSyncReport(report);
      setIsSyncModalOpen(true);
      await loadPimpinanPage(true);
      showToast(`Sinkronisasi selesai! ${report.totalMembers} kader & ${report.totalPKs} PK tersinkron.`, 'success');
    } catch (err: any) {
      console.error('Error synchronizing in DatabasePimpinan:', err);
      showToast('Gagal melakukan sinkronisasi: ' + err.message, 'error');
    } finally {
      setIsSyncing(false);
    }
  };
  const [formData, setFormData] = useState(INITIAL_PIMPINAN_FORM);

  const loadPimpinanPage = async (reset: boolean) => {
    if (!user || !isPKOrAbove(role)) {
      setPimpinan([]);
      setHasMore(false);
      setTotalCount(0);
      return;
    }
    if (!reset && (!lastDoc || loadingMore)) return;
    if (!reset) setLoadingMore(true);

    try {
      const baseQuery = query(collection(db, 'pimpinan'), orderBy(documentId()));
      if (reset) {
        const count = await safeGetCountFromServer(baseQuery);
        setTotalCount(count);
      }

      const page = await fetchFirestorePage<Pimpinan>(
        baseQuery,
        (docSnap) => {
          const raw = docSnap.data();
          const item = { id: docSnap.id, ...raw } as any;
          if (raw._isEncrypted) {
            ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
              if (raw[f]) item[f] = decryptData(raw[f]);
            });
          }
          return item as Pimpinan;
        },
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setPimpinan((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        const deduped = Array.from(new Map(merged.map((p) => [p.id, p])).values());
        deduped.sort((a, b) => (a.namaLembaga || '').localeCompare(b.namaLembaga || ''));
        return deduped;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (error) {
      console.warn('Pimpinan load notice:', error);
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    void loadPimpinanPage(true);
  }, [user?.uid, role]);

  const handleKecamatanChange = (kecamatan: string, organisasi: 'IPNU' | 'IPPNU') => {
    const zones = organisasi === 'IPNU' ? IPNU_ZONES : IPPNU_ZONES;
    const foundZone = zones.find(z => z.kecamatan.includes(kecamatan));
    const nextKecCoords = getKecamatanBaseCoords(kecamatan, formData.alamatDomisili);

    setFormData((prev) => {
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

  const isPimpinanInKoorzonScope = (pZona?: string, pKecamatan?: string): boolean => {
    if (canEditDatabase || capability.isWakilAdminInWindow) return true;
    if (!capability.isKoorzon) return false;
    if (capability.coveredKecamatan.length > 0 && pKecamatan) {
      const kecLower = pKecamatan.toLowerCase();
      if (capability.coveredKecamatan.some((k) => k.toLowerCase() === kecLower)) return true;
    }
    if (capability.assignedZona && pZona) {
      return pZona.toLowerCase() === capability.assignedZona.toLowerCase();
    }
    return true;
  };

  const handleOpenAddModal = () => {
    if (!canOpenPimpinanForm) {
      showToast('Mode Baca: Hanya Admin/Developer, Wakil Admin aktif, atau Koorzon yang dapat menambah/mengajukan pimpinan.', 'error');
      return;
    }
    setEditingId(null);
    setFormErrors({});
    setInitialAlamat('');
    setHasManualPin(false);
    setGeocodeHint(null);
    setFormData({
      ...INITIAL_PIMPINAN_FORM,
      zona: capability.assignedZona || INITIAL_PIMPINAN_FORM.zona,
      organisasi: activeWorkspace?.banom || INITIAL_PIMPINAN_FORM.organisasi,
      masaKhidmat: computeDefaultMasaKhidmatPeriod(INITIAL_PIMPINAN_FORM.jenis),
    });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (p: Pimpinan) => {
    if (!canOpenPimpinanForm) {
      showToast('Mode Baca: Hanya Admin/Developer, Wakil Admin aktif, atau Koorzon yang dapat mengedit/mengajukan pimpinan.', 'error');
      return;
    }
    if (!isPimpinanInKoorzonScope(p.zona, p.kecamatan)) {
      showToast(`Koorzon hanya berwenang mengusulkan pembaruan pimpinan di wilayah ${capability.assignedZona}.`, 'error');
      return;
    }
    const resolved = resolveEntityCoordinates({
      primaryLat: p.lat,
      primaryLng: p.lng,
      kecamatan: p.kecamatan,
      alamat: p.alamatDomisili,
      organisasi: p.organisasi || 'IPNU',
    });
    setEditingId(p.id);
    setFormErrors({});
    setInitialAlamat(p.alamatDomisili || '');
    setHasManualPin(false);
    setGeocodeHint(
      resolved.isApproximate && p.kecamatan
        ? `Titik awal diarahkan ke pusat Kec. ${p.kecamatan}. Klik "Cari Titik dari Alamat" atau klik peta untuk lokasi presisi.`
        : null
    );
    setFormData({
      namaLembaga: p.namaLembaga || '',
      jenis: p.jenis || 'PAC',
      namaKetua: p.namaKetua || '',
      noHp: p.noHp || '',
      email: p.email || '',
      alamatDomisili: p.alamatDomisili || '',
      masaKhidmat: p.masaKhidmat || '',
      statusPimpinan: p.statusPimpinan || 'Aktif',
      logoUrl: p.logoUrl || '',
      organisasi: p.organisasi || 'IPNU',
      kecamatan: p.kecamatan || '',
      zona: p.zona || '',
      koorzon: p.koorzon || '',
      lat: resolved.lat,
      lng: resolved.lng,
    });
    setIsModalOpen(true);
  };

  const handleGeocodePimpinan = async () => {
    if (!formData.alamatDomisili?.trim() && !formData.kecamatan?.trim() && !formData.namaLembaga?.trim()) {
      showToast('Isi alamat domisili atau pilih kecamatan terlebih dahulu', 'error');
      return;
    }
    setIsGeocoding(true);
    try {
      const res = await geocodeAddress({
        address: formData.alamatDomisili,
        kecamatan: formData.kecamatan,
        namaLembaga: formData.namaLembaga,
      });
      setHasManualPin(true);
      setFormData((prev) => ({ ...prev, lat: res.lat, lng: res.lng }));
      if (res.precision === 'address' || res.precision === 'village') {
        setGeocodeHint(`Koordinat disinkronkan dari alamat: ${res.displayName}`);
        showToast('Titik peta berhasil disinkronkan dengan alamat', 'success');
      } else {
        setGeocodeHint(`Alamat detail belum ditemukan di peta, titik diarahkan ke pusat Kec. ${res.matchedKecamatan || formData.kecamatan || 'Cirebon'}.`);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOpenPimpinanForm) {
      showToast('Akses ditolak: Anda hanya memiliki akses baca pada database pimpinan.', 'error');
      return;
    }
    if (!isPimpinanInKoorzonScope(formData.zona, formData.kecamatan)) {
      showToast(`Koorzon hanya berwenang mengusulkan pimpinan di wilayah ${capability.assignedZona}.`, 'error');
      return;
    }
    
    const errors: Record<string, string> = {};
    if (formData.noHp) {
      const phoneRegex = /^[0-9]{10,15}$/;
      if (!phoneRegex.test(formData.noHp)) {
        errors.noHp = 'Nomor HP harus berupa angka dan panjang 10-15 karakter';
      }
    } else {
      errors.noHp = 'Nomor HP harus diisi';
    }

    if (formData.email) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email)) {
        errors.email = 'Format email tidak valid';
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setIsSaving(true);
    try {
      const trimmedAlamat = (formData.alamatDomisili || '').trim();
      let candidateLat = formData.lat;
      let candidateLng = formData.lng;

      if (
        trimmedAlamat &&
        !hasManualPin &&
        (trimmedAlamat.toLowerCase() !== initialAlamat.trim().toLowerCase() ||
          !isValidLatLng(candidateLat, candidateLng) ||
          isDefaultCirebonPlaceholder(candidateLat, candidateLng))
      ) {
        const autoGeo = await geocodeAddress({
          address: trimmedAlamat,
          kecamatan: formData.kecamatan,
          namaLembaga: formData.namaLembaga,
        });
        candidateLat = autoGeo.lat;
        candidateLng = autoGeo.lng;
      }

      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: candidateLat,
        primaryLng: candidateLng,
        kecamatan: formData.kecamatan,
        alamat: trimmedAlamat,
        organisasi: formData.organisasi,
      });

      const pData = {
        ...formData,
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
      } as any;

      const existingItem = editingId ? pimpinan.find((p) => p.id === editingId) : null;

      if (!canEditDatabase && canProposePimpinanUpdate && activeWorkspace) {
        await proposePendingUpdate({
          workspace: activeWorkspace,
          roleWorkspace: capability.isKoorzon && !capability.isWakilAdminInWindow ? 'KOORZON' : (capability.roleWorkspace || 'WAKIL_ADMIN'),
          target_collection: 'pimpinan',
          target_doc_id: editingId || `new_${Date.now()}`,
          action_type: editingId ? 'update' : 'create',
          old_data: existingItem ? { ...existingItem } : {},
          new_data: pData,
          reason: editingId
            ? `Usulan pembaruan data pimpinan "${pData.namaLembaga}" (${pData.jenis})`
            : `Usulan penambahan data pimpinan "${pData.namaLembaga}" (${pData.jenis})`,
          actor: {
            uid: user?.uid || 'system',
            actorName: userData?.displayName || user?.displayName || user?.email || 'Pengurus Workspace',
            actorEmail: user?.email,
          },
        });
        showToast('Usulan data pimpinan berhasil dikirim ke antrean Moderasi Admin Utama.', 'success');
        setIsModalOpen(false);
        setEditingId(null);
        setGeocodeHint(null);
        setFormData(INITIAL_PIMPINAN_FORM);
        setFormErrors({});
        return;
      }

      if (editingId) {
        const batch = writeBatch(db);
        const nowIso = new Date().toISOString();

        const mappedStatusAktif =
          formData.statusPimpinan === 'Aktif'
            ? 'Aktif'
            : formData.statusPimpinan === 'Vakum'
              ? 'Masa Tenggang'
              : 'Perlu Revitalisasi';

        if (formData.jenis === 'PK' && existingItem?.pkDocId) {
          batch.update(
            doc(db, 'master_pk', existingItem.pkDocId),
            sanitizeMasterPkParentPayload({
              namaPk: formData.namaLembaga,
              jenisLembaga: inferJenisLembaga(formData.namaLembaga),
              pacInduk: formatPacInduk(formData.kecamatan, formData.organisasi),
              alamat: formData.alamatDomisili || '',
              zona: formData.zona || 'Zona 1',
              koorzon: formData.koorzon || 'Koorzon 1',
              statusAktif: mappedStatusAktif,
              status_sk: mappedStatusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
              organisasi: formData.organisasi || 'IPNU',
              kecamatan: formData.kecamatan || '',
              namaKetua: formData.namaKetua || '',
              noHp: formData.noHp || '',
              emailKomisariat: formData.email || '',
              lat: resolvedCoords.lat,
              lng: resolvedCoords.lng,
              updatedAt: nowIso,
              updatedBy: user?.uid || 'system',
            })
          );
        }

        ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach(f => {
          if (pData[f]) {
            const { encrypted } = encryptData(pData[f]);
            pData[f] = encrypted;
          }
        });
        pData._isEncrypted = true;

        batch.update(doc(db, 'pimpinan', editingId), {
          ...pData,
          updatedAt: nowIso,
          updatedBy: user?.uid || 'system',
        });
        await batch.commit();
        await logActivity(user?.uid, user?.email, 'UPDATE_PIMPINAN', 'Pimpinan', editingId, { namaLembaga: formData.namaLembaga, jenis: formData.jenis });
        showToast(`Data ${formData.namaLembaga} (${formData.jenis}) & titik peta berhasil diperbarui`, 'success');
      } else {
        const batch = writeBatch(db);
        const nowIso = new Date().toISOString();
        const mappedStatusAktif =
          formData.statusPimpinan === 'Aktif'
            ? 'Aktif'
            : formData.statusPimpinan === 'Vakum'
              ? 'Masa Tenggang'
              : 'Perlu Revitalisasi';

        // If adding PK (non-Vakum), also ensure it exists in Master PK (master_pk)
        if (formData.jenis === 'PK' && formData.statusPimpinan !== 'Vakum') {
          const cleanNama = formData.namaLembaga.replace(/\s+/g, '').toUpperCase().slice(0, 10);
          const cleanZona = (formData.zona || 'ZONA1').replace(/\s+/g, '').toUpperCase();
          const generatedPkId = `${cleanNama}_${cleanZona}_${Math.floor(100 + Math.random() * 900)}`;

          const pkRef = makeDocRef(db, 'master_pk');
          batch.set(
            pkRef,
            sanitizeMasterPkParentPayload({
              pkId: generatedPkId,
              namaPk: formData.namaLembaga,
              jenisLembaga: inferJenisLembaga(formData.namaLembaga),
              kecamatan: formData.kecamatan || '',
              pacInduk: formatPacInduk(formData.kecamatan, formData.organisasi),
              zona: formData.zona || 'Zona 1',
              koorzon: formData.koorzon || 'Koorzon 1',
              periodeTerakhir: formData.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
              nomorSpTerakhir: '-',
              tanggalMulaiTerakhir: '',
              tanggalBerakhirTerakhir: '',
              statusAktif: mappedStatusAktif,
              statusArsipTerakhir: 'Arsip Susunan Pengurus',
              status_sk: mappedStatusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
              organisasi: formData.organisasi || 'IPNU',
              alamat: formData.alamatDomisili || '',
              namaKetua: formData.namaKetua || '',
              namaSekretaris: '',
              namaPembina: '',
              noHp: formData.noHp || '',
              emailKomisariat: formData.email || '',
              tanggalBerdiri: '2024-01-01',
              jumlahAnggota: 0,
              statusVisitasi: 'Unvisited',
              priority: 'Medium',
              taskType: 'Regular Visit',
              periodesCount: 0,
              lat: resolvedCoords.lat,
              lng: resolvedCoords.lng,
              createdAt: nowIso,
              createdBy: user?.uid || 'system',
              updatedAt: nowIso,
              updatedBy: user?.uid || 'system',
            })
          );

          pData.pkDocId = pkRef.id;
          pData.pkId = generatedPkId;
        }

        ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach(f => {
          if (pData[f]) {
            const { encrypted } = encryptData(pData[f]);
            pData[f] = encrypted;
          }
        });
        pData._isEncrypted = true;

        const docRef = makeDocRef(db, 'pimpinan');
        batch.set(docRef, {
          ...pData,
          createdAt: nowIso,
          createdBy: user?.uid
        });
        await batch.commit();
        await logActivity(user?.uid, user?.email, 'CREATE_PIMPINAN', 'Pimpinan', docRef.id, { namaLembaga: formData.namaLembaga, jenis: formData.jenis });
        showToast(`Pimpinan ${formData.namaLembaga} (${formData.jenis}) berhasil ditambahkan dan disinkronkan`, 'success');
      }

      setIsModalOpen(false);
      setEditingId(null);
      setGeocodeHint(null);
      setFormData(INITIAL_PIMPINAN_FORM);
      setFormErrors({});
      await loadPimpinanPage(true);
    } catch (error) {
      console.error('Error saving pimpinan:', error);
      handleFirestoreError(error, editingId ? OperationType.UPDATE : OperationType.CREATE, 'pimpinan', auth);
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirmId) return;
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus data pimpinan.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    const id = deleteConfirmId;
    const pimpinanToDelete = pimpinan.find(p => p.id === id);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'pimpinan', id));
      if (pimpinanToDelete?.jenis === 'PK' && pimpinanToDelete.pkDocId) {
        batch.delete(doc(db, 'master_pk', pimpinanToDelete.pkDocId));
      }
      await batch.commit();
      await logActivity(user?.uid, user?.email, 'DELETE_PIMPINAN', 'Pimpinan', id, { namaLembaga: pimpinanToDelete?.namaLembaga });
      showToast('Data pimpinan berhasil dihapus', 'success');
      setDeleteConfirmId(null);
      await loadPimpinanPage(true);
    } catch (error) {
      console.error('Error deleting pimpinan:', error);
      handleFirestoreError(error, OperationType.DELETE, `pimpinan/${id}`, auth);
    }
  };

  const filtered = pimpinan.filter((p) => {
    const matchesJenis = filterJenis === 'Semua' || p.jenis === filterJenis;
    const matchesSearch =
      (p.namaLembaga || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (p.namaKetua || '').toLowerCase().includes(searchTerm.toLowerCase());
    return matchesJenis && matchesSearch;
  });

  return (
    <div className="font-sans transition-colors duration-500 text-[var(--text-main)] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black tracking-tighter uppercase text-[var(--text-main)]">Database Pimpinan</h1>
          <p className="text-[var(--text-muted)] text-sm mt-1">PAC, PR, dan PK Kab. Cirebon.</p>
        </div>
        {(canEditDatabase || canOpenPimpinanForm) && (
          <PageHeaderToolbar label="Aksi Database Pimpinan">
            {canEditDatabase && (
              <HeaderIconButton
                icon={<RefreshCw size={17} className={cn(isSyncing && 'animate-spin')} />}
                label={isSyncing ? 'Menyingkronkan Basis Data...' : 'Sinkronkan Basis Data'}
                tone="teal"
                onClick={handleSyncData}
                disabled={isSyncing}
              />
            )}

            {canEditDatabase && canOpenPimpinanForm && <PageHeaderDivider />}

            {canOpenPimpinanForm && (
              <HeaderIconButton
                icon={<Plus size={18} />}
                label={canEditDatabase ? 'Tambah Pimpinan' : 'Ajukan Pimpinan'}
                tone="primary"
                onClick={handleOpenAddModal}
              />
            )}
          </PageHeaderToolbar>
        )}
      </div>

      {canProposePimpinanUpdate ? (
        <div className="mb-6 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          <strong>Mode Pengajuan Ruang Kerja ({activeWorkspace?.nama_lembaga}):</strong> Penambahan/edit database pimpinan akan masuk ke antrean <strong>Moderasi Admin Utama</strong> sebelum diterapkan ke data induk.
        </div>
      ) : !canEditDatabase && capability.isWorkspaceMode && capability.isWakilAdmin && !capability.isWakilAdminInWindow ? (
        <div className="mb-6 bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          <strong>Jendela Akses Wakil Admin Berakhir / Belum Aktif:</strong> Saat ini mode <strong>Hanya Lihat</strong>; hubungi Admin Utama untuk memperpanjang akses.
        </div>
      ) : !canEditDatabase ? (
        <div className="mb-6">
          <ReadOnlyBanner role={role} moduleName="Database Pimpinan" />
        </div>
      ) : null}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-1">
        <div className="flex items-center gap-5 overflow-x-auto no-scrollbar">
          {(['Semua', 'PAC', 'PK', 'PR'] as const).map((j) => (
            <button
              key={j}
              type="button"
              onClick={() => setFilterJenis(j)}
              className={cn(
                'pb-2.5 text-xs font-bold transition-colors whitespace-nowrap border-b-2 -mb-[5px] cursor-pointer',
                filterJenis === j
                  ? 'border-[var(--accent-primary)] text-[var(--text-main)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              {j === 'Semua' ? 'Semua Tingkatan' : j}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72 pb-2 sm:pb-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={14} />
          <input
            type="text"
            placeholder="Cari lembaga atau ketua..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-9 border rounded-xl pl-9 pr-3 focus:outline-none focus:border-[var(--accent-primary)] transition-colors text-xs bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((p) => (
          <motion.div
            layout
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            key={p.id}
            className="border rounded-2xl p-5 relative overflow-hidden hover:border-[var(--accent-primary)]/40 transition-colors flex flex-col justify-between bg-[var(--bg-card)] border-[var(--border-main)] shadow-sm"
          >
            <div>
              <div className="flex justify-between items-start mb-4 gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={cn(
                    'w-11 h-11 rounded-xl flex items-center justify-center border shrink-0',
                    p.statusPimpinan === 'Aktif'
                      ? 'bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] border-[var(--accent-primary)]/20'
                      : p.statusPimpinan === 'Vakum'
                        ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                        : 'bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)]'
                  )}>
                    <Building2 size={20} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm leading-tight truncate text-[var(--text-main)]">
                      {p.namaLembaga} <span className="text-[var(--accent-primary)] text-xs font-semibold">({p.jenis})</span>
                    </h3>
                    <p className="text-[var(--text-muted)] text-xs mt-0.5 truncate">{p.namaKetua}</p>
                  </div>
                </div>
                {canOpenPimpinanForm && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => handleOpenEditModal(p)}
                      title={canEditDatabase ? 'Edit Pimpinan & Titik Peta' : 'Ajukan Pembaruan ke Moderasi'}
                      className="w-8 h-8 border rounded-lg flex items-center justify-center transition-colors shrink-0 bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-blue-500 cursor-pointer"
                    >
                      <Edit2 size={14} />
                    </button>
                    {canEditDatabase && (
                      <button
                        onClick={() => setDeleteConfirmId(p.id)}
                        title="Hapus Pimpinan"
                        className="w-8 h-8 border rounded-lg flex items-center justify-center transition-colors shrink-0 bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 mb-3 text-[11px] font-medium text-[var(--text-muted)]">
                <div className="flex items-center gap-2 truncate">
                  <Phone size={13} className="text-[var(--accent-primary)] shrink-0" /> <span className="truncate">{p.noHp}</span>
                </div>
                {p.email && (
                  <div className="flex items-center gap-2 truncate">
                    <Mail size={13} className="text-[var(--accent-primary)] shrink-0" /> <span className="truncate">{p.email}</span>
                  </div>
                )}
                <div className="flex items-center gap-2 truncate">
                  <Calendar size={13} className="text-[var(--accent-primary)] shrink-0" /> <span className="truncate">{p.masaKhidmat}</span>
                </div>
                <div className="flex items-center gap-2 truncate">
                  <Users size={13} className="text-[var(--accent-primary)] shrink-0" /> <span className="truncate">{p.organisasi}</span>
                </div>
                <div className="flex items-center gap-2 truncate col-span-2">
                  <Layers size={13} className="text-[var(--accent-primary)] shrink-0" /> <span className="truncate">{p.zona}</span>
                </div>
              </div>

              <div className="flex items-start gap-2 text-[var(--text-muted)] text-[11px] mb-4">
                <MapPin size={13} className="text-[var(--accent-primary)] shrink-0 mt-0.5" />
                <span className="line-clamp-2">{p.kecamatan}, {p.alamatDomisili}</span>
              </div>
            </div>

            <div className="space-y-3">
              {p.koorzon && (
                <div className="pt-2.5 border-t border-[var(--border-main)] flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-[var(--text-muted)]">Koorzon</span>
                  <span className="font-semibold text-[var(--text-main)] truncate">{p.koorzon}</span>
                </div>
              )}

              <div className={cn(
                'pt-3 border-t flex flex-wrap justify-between items-center gap-2',
                isDark ? 'border-zinc-800' : 'border-zinc-200'
              )}>
                <div className="flex items-center gap-2">
                  <Activity size={13} className="text-[var(--text-muted)]" />
                  <span className={cn(
                    'text-[11px] font-bold',
                    p.statusPimpinan === 'Aktif' ? 'text-[var(--accent-primary)]' :
                    p.statusPimpinan === 'Vakum' ? 'text-rose-500' : 'text-[var(--text-muted)]'
                  )}>
                    {p.statusPimpinan}
                  </span>
                  <span className="text-[11px] font-mono font-semibold text-emerald-500 tabular-nums">
                    · {p.jumlahAnggota || 0} Kader
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <Link
                    to={`/anggota?search=${encodeURIComponent(p.namaLembaga)}`}
                    className="text-[11px] text-[var(--text-muted)] hover:text-emerald-500 flex items-center gap-1 font-semibold"
                    title="Lihat anggota terdaftar"
                  >
                    <Users size={12} className="text-emerald-500" /> Anggota
                  </Link>
                  {p.jenis === 'PK' && (
                    <Link
                      to={`/master-pk?search=${encodeURIComponent(p.namaLembaga)}`}
                      className="text-[11px] text-teal-500 hover:underline flex items-center gap-1 font-semibold"
                      title="Buka data di Master PK"
                    >
                      Master PK <ArrowRight size={11} />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden">
        <PaginationFooter
          loadedCount={pimpinan.length}
          totalCount={totalCount}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={() => void loadPimpinanPage(false)}
          entityLabel="pimpinan"
        />
      </div>

      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-2 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className={cn(
                "relative w-full max-w-2xl rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 max-h-[92dvh] overflow-y-auto no-scrollbar border shadow-2xl transition-colors",
                isDark ? "bg-zinc-950 border-zinc-900" : "bg-white border-zinc-200"
              )}
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-[var(--border-main)]">
                <h2 className={cn(
                  "text-lg font-black transition-colors",
                  isDark ? "text-white" : "text-zinc-900"
                )}>{editingId ? 'Edit Data Pimpinan & Lokasi' : 'Tambah Pimpinan'}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingId(null);
                  }}
                  className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X size={18} />
                </button>
              </div>
              
              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Nama Lembaga</label>
                    <input
                      required
                      type="text"
                      placeholder="PAC / PK / Ranting..."
                      value={formData.namaLembaga}
                      onChange={(e) => setFormData({...formData, namaLembaga: e.target.value})}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                      )}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Logo URL</label>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={formData.logoUrl}
                      onChange={(e) => setFormData({...formData, logoUrl: e.target.value})}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                      )}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Organisasi</label>
                    <select
                      required
                      value={formData.organisasi}
                      onChange={(e) => {
                        const org = e.target.value as 'IPNU' | 'IPPNU';
                        setFormData({ ...formData, organisasi: org, kecamatan: '', zona: '', koorzon: '' });
                      }}
                      className={cn(
                        "w-full border rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-zinc-200" : "bg-zinc-50 border-zinc-200 text-zinc-700"
                      )}
                    >
                      <option value="IPNU">IPNU</option>
                      <option value="IPPNU">IPPNU</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Jenis</label>
                    <select
                      value={formData.jenis}
                      onChange={(e) => {
                        const nextJenis = e.target.value as 'PAC' | 'PR' | 'PK';
                        const prevDefault = computeDefaultMasaKhidmatPeriod(formData.jenis);
                        const shouldAutoUpdate =
                          !formData.masaKhidmat.trim() || formData.masaKhidmat.trim() === prevDefault;
                        setFormData({
                          ...formData,
                          jenis: nextJenis,
                          masaKhidmat: shouldAutoUpdate
                            ? computeDefaultMasaKhidmatPeriod(nextJenis)
                            : formData.masaKhidmat,
                        });
                      }}
                      className={cn(
                        "w-full border rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-zinc-200" : "bg-zinc-50 border-zinc-200 text-zinc-700"
                      )}
                    >
                      <option value="PAC">PAC</option>
                      <option value="PR">PR</option>
                      <option value="PK">PK</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Kecamatan</label>
                    <select
                      required
                      value={formData.kecamatan}
                      onChange={(e) => handleKecamatanChange(e.target.value, formData.organisasi)}
                      className={cn(
                        "w-full border rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-zinc-200" : "bg-zinc-50 border-zinc-200 text-zinc-700"
                      )}
                    >
                      <option value="" disabled>Pilih Kecamatan</option>
                      {getAllKecamatan(formData.organisasi).map(kec => (
                        <option key={kec} value={kec}>{kec}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Status</label>
                    <select
                      required
                      value={formData.statusPimpinan}
                      onChange={(e) => setFormData({...formData, statusPimpinan: e.target.value as any})}
                      className={cn(
                        "w-full border rounded-xl px-2.5 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-zinc-200" : "bg-zinc-50 border-zinc-200 text-zinc-700"
                      )}
                    >
                      {STATUS_OPTIONS.map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Zona</label>
                    <input
                      readOnly
                      type="text"
                      value={formData.zona}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs",
                        isDark ? "bg-zinc-900/50 border-zinc-800 text-zinc-400" : "bg-zinc-100 border-zinc-200 text-zinc-600"
                      )}
                      placeholder="Otomatis..."
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Koorzon</label>
                    <input
                      readOnly
                      type="text"
                      value={formData.koorzon}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs",
                        isDark ? "bg-zinc-900/50 border-zinc-800 text-zinc-400" : "bg-zinc-100 border-zinc-200 text-zinc-600"
                      )}
                      placeholder="Otomatis..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Nama Ketua</label>
                    <input
                      required
                      type="text"
                      placeholder="Nama lengkap ketua..."
                      value={formData.namaKetua}
                      onChange={(e) => setFormData({...formData, namaKetua: e.target.value})}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                      )}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Masa Khidmat</label>
                    <input
                      required
                      type="text"
                      placeholder={computeDefaultMasaKhidmatPeriod(formData.jenis)}
                      value={formData.masaKhidmat}
                      onChange={(e) => setFormData({...formData, masaKhidmat: e.target.value})}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                      )}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">No. HP</label>
                    <input
                      required
                      type="tel"
                      placeholder="08..."
                      value={formData.noHp}
                      onChange={(e) => {
                        setFormData({...formData, noHp: e.target.value});
                        if (formErrors.noHp) setFormErrors({...formErrors, noHp: ''});
                      }}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900",
                        formErrors.noHp ? "border-rose-500" : ""
                      )}
                    />
                    {formErrors.noHp && <p className="text-rose-500 text-[11px]">{formErrors.noHp}</p>}
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Email</label>
                    <input
                      type="email"
                      placeholder="email@example.com"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData({...formData, email: e.target.value});
                        if (formErrors.email) setFormErrors({...formErrors, email: ''});
                      }}
                      className={cn(
                        "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all",
                        isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900",
                        formErrors.email ? "border-rose-500" : ""
                      )}
                    />
                    {formErrors.email && <p className="text-rose-500 text-[11px]">{formErrors.email}</p>}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">Alamat Domisili</label>
                    <button
                      type="button"
                      onClick={handleGeocodePimpinan}
                      disabled={isGeocoding}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 text-[10px] font-bold transition-all disabled:opacity-50"
                    >
                      {isGeocoding ? <Loader2 size={12} className="animate-spin" /> : <Navigation size={12} />}
                      <span>{isGeocoding ? 'Mencari titik...' : 'Cari Titik dari Alamat'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    required
                    placeholder="Contoh: Jl. Raya Palimanan No. 10, Blok Pon, RT 02 RW 01, Desa Kepuh, Kec. Palimanan, Patokan Sebelah Masjid"
                    value={formData.alamatDomisili}
                    onChange={(e) => setFormData({...formData, alamatDomisili: e.target.value})}
                    className={cn(
                      "w-full border rounded-xl px-3 py-2 text-xs outline-none focus:border-[var(--accent-primary)] transition-all resize-none",
                      isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                    )}
                  />
                </div>

                <div className="space-y-2 pt-2 border-t border-[var(--border-main)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-black text-zinc-500 uppercase tracking-wider flex items-center gap-1.5">
                      <MapPin size={12} className="text-[var(--accent-primary)]" />
                      Koordinat Peta (Sinkron ke Maps)
                    </span>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step="0.000001"
                        value={formData.lat ?? DEFAULT_CIREBON_LAT}
                        onChange={(e) => {
                          setHasManualPin(true);
                          setFormData({ ...formData, lat: parseFloat(e.target.value) || 0 });
                        }}
                        aria-label="Latitude"
                        className={cn(
                          "w-28 border rounded-lg px-2 py-1 font-mono text-[11px] outline-none focus:border-[var(--accent-primary)]",
                          isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                        )}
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
                        className={cn(
                          "w-28 border rounded-lg px-2 py-1 font-mono text-[11px] outline-none focus:border-[var(--accent-primary)]",
                          isDark ? "bg-zinc-900 border-zinc-800 text-white" : "bg-zinc-50 border-zinc-200 text-zinc-900"
                        )}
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
                    initialQuery={formData.alamatDomisili || ''}
                    contextKecamatan={formData.kecamatan}
                    contextNamaLembaga={formData.namaLembaga}
                    searchPlaceholder="Cari alamat lengkap (Jl/Gg, No, Blok, RT/RW, Desa, Kec, atau Patokan)..."
                    onChange={(newLat, newLng, resolvedAddr) => {
                      setHasManualPin(true);
                      setFormData((prev) => ({
                        ...prev,
                        lat: newLat,
                        lng: newLng,
                        ...(!prev.alamatDomisili?.trim() && resolvedAddr ? { alamatDomisili: resolvedAddr } : {}),
                      }));
                      setGeocodeHint(null);
                    }}
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => setIsModalOpen(false)}
                    className={cn(
                      "px-4 py-2 rounded-xl text-xs font-black transition-all whitespace-nowrap shrink-0",
                      isDark ? "text-zinc-400 hover:bg-zinc-900" : "text-zinc-500 hover:bg-zinc-100"
                    )}
                  >
                    BATAL
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-black shadow-lg shadow-[var(--accent-primary)]/20 active:scale-95 transition-all whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isSaving ? 'MENYIMPAN...' : 'SIMPAN DATA'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Data Pimpinan"
        message="Apakah Anda yakin ingin menghapus data pimpinan ini secara permanen?"
        confirmLabel="Hapus"
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteConfirmId(null)}
      />
    </div>
  );
};

export default DatabasePimpinan;
