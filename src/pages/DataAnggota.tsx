import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { 
  Users, UserPlus, Search, Filter, Download, Upload, MapPin, 
  Trash2, Edit, Eye, QrCode, Phone, Mail, Award, School, Map as MapIcon, 
  List, RefreshCw, X, Check, ShieldCheck, Wifi, WifiOff, HardDrive, Database, Loader2, Activity, Link2
} from 'lucide-react';
import {
  collection,
  query,
  orderBy,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  where,
  getDocs,
  limit,
  documentId,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MemberForm } from '../components/MemberForm';
import MemberMap from '../components/MemberMap';
import { CSVImportModal } from '../components/CSVImportModal';
import { MemberQRModal } from '../components/MemberQRModal';
import { PaginationFooter } from '../components/PaginationFooter';
import QRCode from 'react-qr-code';
import * as XLSX from 'xlsx';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { logActivity } from '../utils/activityLogger';
import { cacheCriticalMemberData, getCachedMemberData, getOfflineCacheStatus } from '../utils/offlineMemberCache';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, 
  ResponsiveContainer, Cell, AreaChart, Area 
} from 'recharts';
import { generateAutomaticNIA, resolveMemberDualNia } from '../utils/niaGenerator';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { auth } from '../firebase';
import {
  decryptMemberRecord,
  encryptMemberRecord,
  syncMemberToLinkedUser,
} from '../utils/memberUserSync';
import { isAdminOrDeveloper, isPKOrAbove } from '../utils/rbac';
import { fetchFirestorePage, safeGetCountFromServer } from '../utils/firestorePagination';
import { BatchedWriteOp, commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { FirstTimeHint } from '../components/FirstTimeHint';
import { LOGO_IPNU, LOGO_IPPNU } from '../utils/pdfUtils';
import {
  DEFAULT_CIREBON_LAT,
  DEFAULT_CIREBON_LNG,
  geocodeAddress,
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  resolveEntityCoordinates,
} from '../utils/coordinateSync';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { proposePendingUpdate } from '../services/workspaceService';
import { FilePreviewModal } from '../components/FilePreviewModal';
import type { RiwayatJabatanKader } from '../utils/memberHistorySync';

export interface MemberKaderisasiEntry {
  diikuti?: boolean;
  waktu?: string;
  tempat?: string;
  sertifikatUrl?: string;
  sertifikatName?: string;
  sertifikatType?: string;
  sertifikatUploadedAt?: string;
}

export interface Member {
  id: string;
  namaLengkap: string;
  nomorIndukAnggota: string;
  niaCabang?: string;
  niaPusat?: string;
  noHp: string;
  email: string;
  namaSekolah: string;
  alamatSekolah: string;
  alamatLengkap: string;
  statusPimpinan: 'PAC' | 'PR' | 'PK' | 'PC' | 'Anggota';
  organisasi?: 'IPNU' | 'IPPNU';
  jenjangKaderisasi?: 'MAKESTA' | 'LAKMUD' | 'LAKUT' | 'LAKNAS' | 'LATIN' | 'Belum Kaderisasi';
  waktuKaderisasi?: string;
  tempatKaderisasi?: string;
  riwayatKaderisasi?: Record<string, MemberKaderisasiEntry>;
  riwayatJabatan?: RiwayatJabatanKader[];
  kelasTingkat: string;
  tanggalLahir: string;
  minatBakat?: string[];
  foto?: string;
  lat?: number;
  lng?: number;
  statusKeanggotaan?: 'Aktif' | 'Alumni' | 'Pengurus';
  userId?: string;
  linkedEmailMasked?: string;
  createdAt?: string;
}

const INITIAL_FORM_DATA = {
  namaLengkap: '',
  nomorIndukAnggota: '',
  niaCabang: '',
  niaPusat: '',
  noHp: '',
  email: '',
  namaSekolah: '',
  alamatSekolah: '',
  alamatLengkap: '',
  statusPimpinan: 'PK' as const,
  organisasi: 'IPNU' as 'IPNU' | 'IPPNU',
  jenjangKaderisasi: 'Belum Kaderisasi' as 'MAKESTA' | 'LAKMUD' | 'LAKUT' | 'LAKNAS' | 'LATIN' | 'Belum Kaderisasi',
  waktuKaderisasi: '',
  tempatKaderisasi: '',
  riwayatKaderisasi: {
    makesta: { diikuti: false, waktu: '', tempat: '', sertifikatUrl: '', sertifikatName: '', sertifikatType: '' },
    lakmud: { diikuti: false, waktu: '', tempat: '', sertifikatUrl: '', sertifikatName: '', sertifikatType: '' },
    lakut: { diikuti: false, waktu: '', tempat: '', sertifikatUrl: '', sertifikatName: '', sertifikatType: '' },
    laknas: { diikuti: false, waktu: '', tempat: '', sertifikatUrl: '', sertifikatName: '', sertifikatType: '' },
    latin: { diikuti: false, waktu: '', tempat: '', sertifikatUrl: '', sertifikatName: '', sertifikatType: '' }
  },
  kelasTingkat: '',
  tanggalLahir: '',
  minatBakat: ['Jurnalistik'],
  foto: '',
  lat: DEFAULT_CIREBON_LAT,
  lng: DEFAULT_CIREBON_LNG,
  statusKeanggotaan: 'Aktif'
};

const encryptMemberData = (data: any) => encryptMemberRecord(data);

const decryptMemberData = (data: any) => decryptMemberRecord(data) || data;

export const DataAnggota: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, capability } = useWorkspace();
  const canEditDatabase = isAdminOrDeveloper(role);
  const canProposeMemberUpdate =
    !canEditDatabase &&
    capability.isWorkspaceMode &&
    capability.isWakilAdminInWindow &&
    Boolean(activeWorkspace);
  const canOpenMemberForm = canEditDatabase || canProposeMemberUpdate;
  
  const [searchParams] = useSearchParams();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState(searchParams.get('search') || '');
  const [filterStatus, setFilterStatus] = useState<string>('Semua');
  const [filterOrg, setFilterOrg] = useState<string>('Semua');
  const [viewMode, setViewMode] = useState<'table' | 'map'>('table');
  
  // Modals
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isQRModalOpen, setIsQRModalOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<any>(INITIAL_FORM_DATA);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [isSavingMember, setIsSavingMember] = useState(false);
  const [initialMemberAddress, setInitialMemberAddress] = useState('');
  const [hasManualMemberPin, setHasManualMemberPin] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(!navigator.onLine);
  const [offlineCacheCount, setOfflineCacheCount] = useState<number>(0);
  const [activeDetailTab, setActiveDetailTab] = useState<'kta' | 'aktivitas'>('kta');
  const [activityData, setActivityData] = useState<any[]>([]);
  const [isActivityLoading, setIsActivityLoading] = useState(false);
  const [previewCert, setPreviewCert] = useState<{
    url: string;
    name?: string;
    type?: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null) {
      setSearchTerm(q);
    }
  }, [searchParams]);

  useEffect(() => {
    if (isDetailOpen && selectedMember) {
      fetchMemberActivity(selectedMember.id, selectedMember.nomorIndukAnggota);
    } else {
      setActiveDetailTab('kta');
    }
  }, [isDetailOpen, selectedMember]);

  const fetchMemberActivity = async (memberId: string, memberNia?: string) => {
    setIsActivityLoading(true);
    try {
      const snapById = await getDocs(
        query(
          collection(db, 'attendances'),
          where('memberId', '==', memberId),
          orderBy('scannedAt', 'desc'),
          limit(100)
        )
      );
      let docs: any[] = snapById.docs.map(d => ({ id: d.id, ...d.data() }));

      if (docs.length === 0 && memberNia) {
        const snapByNia = await getDocs(
          query(
            collection(db, 'attendances'),
            where('memberNia', '==', memberNia),
            orderBy('scannedAt', 'desc'),
            limit(100)
          )
        );
        docs = snapByNia.docs.map(d => ({ id: d.id, ...d.data() }));
      }

      docs.sort((a, b) => {
        const dateA = new Date(a.scannedAt || a.createdAt || 0).getTime();
        const dateB = new Date(b.scannedAt || b.createdAt || 0).getTime();
        return dateB - dateA;
      });
      
      // Group by month/year for chart
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const currentYear = new Date().getFullYear();
      const initialData = months.map(m => ({ name: m, count: 0 }));
      
      docs.forEach((doc: any) => {
        const rawDate = doc.scannedAt || doc.createdAt;
        if (!rawDate) return;
        const date = rawDate?.toDate ? rawDate.toDate() : new Date(rawDate);
        if (!isNaN(date.getTime()) && date.getFullYear() === currentYear) {
          initialData[date.getMonth()].count += 1;
        }
      });
      
      setActivityData(initialData);
    } catch (err) {
      console.error('Failed to fetch member activity:', err);
    } finally {
      setIsActivityLoading(false);
    }
  };

  const loadOfflineFallback = async () => {
    const cached = await getCachedMemberData();
    if (cached.members.length > 0) {
      setMembers(cached.members as Member[]);
      setOfflineCacheCount(cached.members.length);
      setIsOfflineMode(true);
      setLoading(false);
      showToast(`Memuat ${cached.members.length} data anggota dari cache offline`, 'info');
    }
  };

  const loadMembersPage = async (reset: boolean) => {
    if (!user) return;
    if (reset) {
      setLoading(true);
    } else {
      if (!lastDoc || loadingMore) return;
      setLoadingMore(true);
    }

    try {
      const baseQuery = isPKOrAbove(role)
        ? query(collection(db, 'members'), orderBy(documentId()))
        : query(collection(db, 'members'), where('userId', '==', user.uid));

      if (reset) {
        const count = await safeGetCountFromServer(baseQuery);
        setTotalCount(count);
      }

      const page = await fetchFirestorePage<Member>(
        baseQuery,
        (d) => decryptMemberData({ id: d.id, ...d.data() }) as Member,
        { pageSize: 50, cursor: reset ? null : lastDoc }
      );

      setMembers((prev) => {
        const merged = reset ? page.items : [...prev, ...page.items];
        const deduped = Array.from(new Map(merged.map((m) => [m.id, m])).values());
        deduped.sort((a, b) => (a.namaLengkap || '').localeCompare(b.namaLengkap || ''));
        cacheCriticalMemberData(deduped).then(() => {
          setOfflineCacheCount(deduped.length);
        });
        return deduped;
      });
      setLastDoc(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (error) {
      console.warn('Network / permission issue fetching members, loading offline cache:', error);
      if (reset) {
        await loadOfflineFallback();
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    getOfflineCacheStatus().then(status => {
      setOfflineCacheCount(status.count);
    });

    const handleOnline = () => setIsOfflineMode(false);
    const handleOffline = () => {
      setIsOfflineMode(true);
      void loadOfflineFallback();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (user) {
      void loadMembersPage(true);
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [user?.uid, role]);

  const handleManualOfflineSync = async () => {
    if (members.length === 0) {
      showToast('Tidak ada data anggota untuk disimpan offline', 'info');
      return;
    }
    const success = await cacheCriticalMemberData(members);
    if (success) {
      setOfflineCacheCount(members.length);
      showToast(`${members.length} data anggota tersimpan di memori offline untuk visitasi`, 'success');
      
      // Attempt to register background sync if supported
      if ('serviceWorker' in navigator && 'SyncManager' in window) {
        try {
          const registration = await navigator.serviceWorker.ready;
          await (registration as any).sync.register('sync-members');
          console.log('Background sync registered');
        } catch (err) {
          console.warn('Background sync registration failed', err);
        }
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      setUploading(true);
      reader.onload = (uploadEvent) => {
        setFormData({ ...formData, foto: uploadEvent.target?.result as string });
        setUploading(false);
        showToast('Foto profil berhasil diunggah', 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleOpenAddForm = () => {
    if (!canOpenMemberForm) {
      showToast('Mode Baca: Hanya Admin/Developer atau Wakil Admin dalam masa aktif yang dapat menambah/mengajukan data anggota.', 'error');
      return;
    }
    const defaultStatusPimpinan =
      activeWorkspace?.tingkatan === 'PAR'
        ? 'PR'
        : activeWorkspace?.tingkatan || 'PK';
    const autoNia = generateAutomaticNIA({
      statusPimpinan: defaultStatusPimpinan as any,
      existingNias: members.flatMap(m => [m.nomorIndukAnggota, m.niaCabang, m.niaPusat]).filter(Boolean) as string[]
    });
    setEditingId(null);
    setInitialMemberAddress('');
    setHasManualMemberPin(false);
    setFormData({
      ...INITIAL_FORM_DATA,
      statusPimpinan: defaultStatusPimpinan,
      organisasi: activeWorkspace?.banom || 'IPNU',
      nomorIndukAnggota: autoNia,
      niaCabang: autoNia,
      niaPusat: '',
    });
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canOpenMemberForm) {
      showToast('Akses ditolak: Anda hanya memiliki akses baca untuk database anggota.', 'error');
      return;
    }
    setIsSavingMember(true);
    try {
      // Pastikan foto profil tersimpan konsisten
      const photoValue = formData.foto || formData.fotoUrl || '';
      const trimmedAlamat = (formData.alamatLengkap || '').trim();
      let finalLat = formData.lat;
      let finalLng = formData.lng;

      if (
        trimmedAlamat &&
        !hasManualMemberPin &&
        (trimmedAlamat.toLowerCase() !== initialMemberAddress.trim().toLowerCase() ||
          !isValidLatLng(finalLat, finalLng) ||
          isDefaultCirebonPlaceholder(finalLat, finalLng))
      ) {
        const autoGeo = await geocodeAddress({
          address: trimmedAlamat,
          kecamatan: formData.kecamatan,
        });
        finalLat = autoGeo.lat;
        finalLng = autoGeo.lng;
      }

      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: finalLat,
        primaryLng: finalLng,
        kecamatan: formData.kecamatan,
        alamat: trimmedAlamat,
        organisasi: formData.organisasi || 'IPNU',
      });

      const niaCabangClean = (formData.niaCabang || '').trim();
      const niaPusatClean = (formData.niaPusat || '').trim();
      const primaryNia = niaCabangClean || niaPusatClean || (formData.nomorIndukAnggota || '').trim();

      const cleanedData = {
        ...formData,
        niaCabang: niaCabangClean,
        niaPusat: niaPusatClean,
        nomorIndukAnggota: primaryNia,
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        foto: photoValue,
        fotoUrl: photoValue,
      };

      if (!canEditDatabase && canProposeMemberUpdate && activeWorkspace) {
        const existingMember = editingId ? members.find((m) => m.id === editingId) : null;
        await proposePendingUpdate({
          workspace: activeWorkspace,
          roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
          target_collection: 'members',
          target_doc_id: editingId || `new_${Date.now()}`,
          action_type: editingId ? 'update' : 'create',
          old_data: existingMember ? { ...existingMember } : {},
          new_data: {
            ...cleanedData,
            workspace_id: activeWorkspace.id,
          },
          reason: editingId
            ? `Usulan pembaruan anggota "${cleanedData.namaLengkap}" oleh Sekretaris/Wakil Admin ${activeWorkspace.nama_lembaga}`
            : `Usulan penambahan anggota baru "${cleanedData.namaLengkap}" oleh Sekretaris/Wakil Admin ${activeWorkspace.nama_lembaga}`,
          actor: {
            uid: user?.uid || 'system',
            actorName: userData?.displayName || user?.displayName || user?.email || 'Wakil Admin',
            actorEmail: user?.email,
          },
        });
        showToast('Usulan data anggota berhasil dikirim ke antrean Moderasi Admin Utama.', 'success');
        setIsFormOpen(false);
        setEditingId(null);
        setFormData(INITIAL_FORM_DATA);
        return;
      }

      if (editingId) {
        const existingMember = members.find((m) => m.id === editingId);
        await updateDoc(doc(db, 'members', editingId), encryptMemberData({
          ...cleanedData,
          updatedAt: new Date().toISOString(),
          updatedBy: user?.uid || 'system'
        }));
        syncMemberToLinkedUser({
          memberId: editingId,
          memberPlainData: {
            userId: existingMember?.userId,
            ...cleanedData,
          },
        }).catch(() => {});
        showToast('Data anggota berhasil diperbarui & disinkronkan (AES-256 Secured)', 'success');
        logActivity(user?.uid, user?.email, 'UPDATE_MEMBER', 'members', editingId, { nama: formData.namaLengkap });
      } else {
        const docRef = await addDoc(collection(db, 'members'), encryptMemberData({
          ...cleanedData,
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || 'system'
        }));
        syncMemberToLinkedUser({
          memberId: docRef.id,
          memberPlainData: cleanedData,
        }).catch(() => {});
        showToast('Anggota baru berhasil ditambahkan dengan NIA ' + (cleanedData.nomorIndukAnggota || '') + ' (AES-256 Secured)', 'success');
        logActivity(user?.uid, user?.email, 'ADD_MEMBER', 'members', docRef.id, { nama: formData.namaLengkap });
      }
      setIsFormOpen(false);
      setEditingId(null);
      setFormData(INITIAL_FORM_DATA);
      await loadMembersPage(true);
    } catch (err: any) {
      console.error('Error saving member:', err);
      try {
        handleFirestoreError(err, editingId ? OperationType.UPDATE : OperationType.CREATE, 'members', auth);
      } catch (fErr: any) {
        const msg = (fErr.message && fErr.message.startsWith('{')) ? (JSON.parse(fErr.message)?.userFriendlyMessage || err.message) : err.message;
        showToast('Gagal menyimpan anggota: ' + msg, 'error');
      }
    } finally {
      setIsSavingMember(false);
    }
  };

  const handleDeleteMember = async () => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus data anggota.', 'error');
      setDeleteConfirmId(null);
      return;
    }
    if (!deleteConfirmId) return;
    try {
      await deleteDoc(doc(db, 'members', deleteConfirmId));
      showToast('Data anggota telah dihapus', 'success');
      setDeleteConfirmId(null);
      await loadMembersPage(true);
    } catch (err: any) {
      showToast('Gagal menghapus: ' + err.message, 'error');
    }
  };

  const handleBatchImport = async (importedList: any[]) => {
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mengimpor data ke database.', 'error');
      return;
    }
    try {
      const currentNias = [
        ...members.flatMap((m) => [m.nomorIndukAnggota, m.niaCabang, m.niaPusat]).filter(Boolean) as string[],
      ];
      const batchOps: BatchedWriteOp[] = [];
      for (const item of importedList) {
        if (item.namaLengkap || item.Nama) {
          const pimpinan = item.statusPimpinan || 'PK';
          const importedCabang = String(item.niaCabang || item['NIA Cabang'] || item.nomorIndukAnggota || item.NIA || '').trim();
          const importedPusat = String(item.niaPusat || item['NIA Pusat'] || '').trim();
          const memberNia = importedCabang || importedPusat || generateAutomaticNIA({
            statusPimpinan: pimpinan,
            existingNias: currentNias
          });
          currentNias.push(memberNia);

          const alamatVal = item.alamatLengkap || item.Alamat || 'Kabupaten Cirebon';
          const importedCoords = resolveEntityCoordinates({
            primaryLat: item.lat ?? item.Latitude,
            primaryLng: item.lng ?? item.Longitude,
            kecamatan: item.kecamatan || item.Kecamatan,
            alamat: alamatVal,
            organisasi: item.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
          });

          batchOps.push({
            type: 'set',
            ref: makeDocRef(db, 'members'),
            data: encryptMemberData({
              namaLengkap: item.namaLengkap || item.Nama || 'Anggota',
              nomorIndukAnggota: memberNia,
              niaCabang: importedCabang || (!importedPusat ? memberNia : ''),
              niaPusat: importedPusat,
              noHp: item.noHp || item.Telepon || item.HP || '',
              email: item.email || item.Email || '',
              namaSekolah: item.namaSekolah || item.Sekolah || 'Sekolah/Pesantren',
              alamatSekolah: item.alamatSekolah || '',
              alamatLengkap: alamatVal,
              statusPimpinan: pimpinan,
              kelasTingkat: item.kelasTingkat || 'X',
              tanggalLahir: item.tanggalLahir || '2005-01-01',
              minatBakat: item.minatBakat ? String(item.minatBakat).split(',') : ['Organisasi'],
              foto: item.foto || item.fotoUrl || '',
              fotoUrl: item.foto || item.fotoUrl || '',
              lat: importedCoords.lat,
              lng: importedCoords.lng,
              statusKeanggotaan: 'Aktif',
              createdAt: new Date().toISOString()
            }),
          });
        }
      }
      const count = await commitBatchedWrites(db, batchOps);
      showToast(`Berhasil mengimpor ${count} data anggota`, 'success');
      setIsImportOpen(false);
      await loadMembersPage(true);
    } catch (err: any) {
      showToast('Gagal import: ' + err.message, 'error');
    }
  };

  const handleExportExcel = () => {
    const exportData = members.map(m => {
      const { niaCabang, niaPusat, primaryNia } = resolveMemberDualNia(m);
      return {
        'Nama Lengkap': m.namaLengkap,
        'Organisasi': m.organisasi || 'IPNU',
        'Nomor Induk Anggota (NIA Utama)': primaryNia || '-',
        'NIA Kab. Cirebon (Caruban Core)': niaCabang || '-',
        'NIA Pusat (PP)': niaPusat || '-',
        'Jenjang Kaderisasi': m.jenjangKaderisasi || 'Belum Kaderisasi',
        'Waktu Pelaksanaan': m.waktuKaderisasi || '-',
        'Tempat Pelaksanaan': m.tempatKaderisasi || '-',
        'No. Telepon / WA': m.noHp,
        'Email': m.email,
        'Sekolah / Madrasah / Pesantren': m.namaSekolah,
        'Tingkat / Kelas': m.kelasTingkat,
        'Status Pimpinan': m.statusPimpinan,
        'Alamat Domisili': m.alamatLengkap,
        'Minat & Bakat': (m.minatBakat || []).join(', '),
        'Status': m.statusKeanggotaan || 'Aktif'
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Anggota');
    XLSX.writeFile(workbook, `Data_Kader_IPNU_IPPNU_Kab_Cirebon_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('File Excel berhasil diunduh', 'success');
  };

  const filteredMembers = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    return members.filter(m => {
      const queryMatch = 
        !query ||
        m.namaLengkap.toLowerCase().includes(query) ||
        (m.nomorIndukAnggota || '').toLowerCase().includes(query) ||
        (m.niaCabang || '').toLowerCase().includes(query) ||
        (m.niaPusat || '').toLowerCase().includes(query) ||
        m.namaSekolah.toLowerCase().includes(query);
      const statusMatch = filterStatus === 'Semua' || m.statusPimpinan === filterStatus;
      const orgMatch = filterOrg === 'Semua' || (m.organisasi || 'IPNU') === filterOrg;
      return queryMatch && statusMatch && orgMatch;
    });
  }, [members, searchTerm, filterStatus, filterOrg]);

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <Users className="text-emerald-500" />
            Data Anggota & Kader Pelajar
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {members.length} anggota terdaftar se-Kabupaten Cirebon.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleManualOfflineSync}
            title="Simpan data anggota ke memori PWA offline untuk kunjungan ke pelosok tanpa sinyal"
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/30 text-xs font-bold text-emerald-400 hover:bg-emerald-500/10 transition-all shadow-sm"
          >
            <HardDrive size={15} />
            <span>Cache Offline ({offlineCacheCount})</span>
          </button>

          <button
            onClick={() => setViewMode(viewMode === 'table' ? 'map' : 'table')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            {viewMode === 'table' ? <MapIcon size={16} className="text-emerald-400" /> : <List size={16} className="text-blue-400" />}
            {viewMode === 'table' ? 'Peta Sebaran' : 'Tampilan Tabel'}
          </button>

          {canEditDatabase && (
            <button
              onClick={() => setIsImportOpen(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
            >
              <Upload size={16} className="text-teal-600 dark:text-teal-400" />
              Import CSV
            </button>
          )}

          <button
            onClick={handleExportExcel}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-all shadow-sm"
          >
            <Download size={16} className="text-teal-400" />
            Export Excel
          </button>

          {canOpenMemberForm && (
            <button
              onClick={handleOpenAddForm}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-lg shadow-emerald-600/20 active:scale-95 transition-all"
            >
              <UserPlus size={16} /> {canEditDatabase ? 'Tambah Anggota' : 'Ajukan Anggota Baru'}
            </button>
          )}
        </div>
      </div>

      {canProposeMemberUpdate ? (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2.5">
          <ShieldCheck size={16} className="shrink-0 text-emerald-500" />
          <span>
            <strong>Mode Wakil Admin Aktif ({activeWorkspace?.nama_lembaga}):</strong> Penambahan dan pengeditan anggota akan masuk ke antrean <strong>Moderasi Admin Utama</strong> sebelum memperbarui database induk.
          </span>
        </div>
      ) : !canEditDatabase && capability.isWorkspaceMode && capability.isWakilAdmin && !capability.isWakilAdminInWindow ? (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2.5">
          <ShieldCheck size={16} className="shrink-0 text-amber-500" />
          <span>
            <strong>Masa Akses Wakil Admin Berakhir / Belum Aktif:</strong> Batas waktu input Wakil Admin di luar jendela izin. Saat ini mode <strong>Hanya Lihat</strong>; hubungi Admin Utama untuk perpanjangan.
          </span>
        </div>
      ) : !canEditDatabase ? (
        <ReadOnlyBanner role={role} moduleName="Data Anggota & Kader" />
      ) : null}

      <FirstTimeHint
        hintKey="anggota_offline_sync"
        text="Gunakan tombol Cache Offline di atas untuk akses biodata & NIA saat tanpa sinyal."
      />

      {/* Offline Status Alert Banner */}
      {isOfflineMode && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs text-amber-300">
          <div className="flex items-center gap-2.5">
            <WifiOff size={16} className="text-amber-400 shrink-0" />
            <span className="font-semibold">
              Mode Offline aktif ({offlineCacheCount} data tersimpan).
            </span>
          </div>
          <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-[10px] font-mono font-bold uppercase shrink-0">
            Offline
          </span>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-96">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            placeholder="Cari nama, NIA, atau nama sekolah..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
          />
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto overflow-x-auto pb-1 md:pb-0 scrollbar-none flex-wrap sm:flex-nowrap">
          <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider whitespace-nowrap">
            Organisasi:
          </span>
          {['Semua', 'IPNU', 'IPPNU'].map((org) => (
            <button
              key={org}
              onClick={() => setFilterOrg(org)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                filterOrg === org
                  ? (org === 'IPPNU' ? "bg-teal-600 text-white shadow-md shadow-teal-600/20" : "bg-emerald-600 text-white shadow-md shadow-emerald-600/20")
                  : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
              )}
            >
              {org}
            </button>
          ))}

          <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider whitespace-nowrap ml-2">
            Tingkatan:
          </span>
          {['Semua', 'PC', 'PAC', 'PK', 'PR', 'Anggota'].map((st) => (
            <button
              key={st}
              onClick={() => setFilterStatus(st)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap",
                filterStatus === st
                  ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/20"
                  : "bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-main)]"
              )}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Content View */}
      {viewMode === 'map' ? (
        <div className="bg-[var(--bg-card)] p-4 rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
          <MemberMap members={filteredMembers} />
        </div>
      ) : (
        <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                  <th className="py-4 px-6">Anggota / Pelajar</th>
                  <th className="py-4 px-6">NIA & Organisasi</th>
                  <th className="py-4 px-6">Sekolah & Kaderisasi</th>
                  <th className="py-4 px-6">Tingkatan</th>
                  <th className="py-4 px-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-main)] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                      <div className="w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                      Memuat data anggota...
                    </td>
                  </tr>
                ) : filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 text-center text-[var(--text-muted)]">
                      Tidak ada data anggota yang sesuai pencarian.
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((m) => (
                    <tr key={m.id} className="hover:bg-[var(--bg-app)]/40 transition-colors group">
                      <td className="py-4 px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 overflow-hidden flex items-center justify-center shrink-0">
                            {m.foto ? (
                              <img src={m.foto} alt={m.namaLengkap} className="w-full h-full object-cover" />
                            ) : (
                              <Users size={18} className="text-emerald-400" />
                            )}
                          </div>
                          <div>
                            <p className="font-bold text-[var(--text-main)] text-sm group-hover:text-emerald-400 transition-colors">
                              {m.namaLengkap}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{m.alamatLengkap}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-6">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(() => {
                            const { niaCabang: cabangVal, niaPusat: pusatVal, primaryNia } = resolveMemberDualNia(m);
                            if (cabangVal && pusatVal && cabangVal !== pusatVal) {
                              return (
                                <>
                                  <span className="font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md text-[10px]" title="NIA Kab. Cirebon (Otomatis Caruban Core)">
                                    Kab. Cirebon: {cabangVal}
                                  </span>
                                  <span className="font-mono font-bold text-sky-400 bg-sky-500/10 px-2 py-0.5 rounded-md text-[10px]" title="NIA Resmi Pimpinan Pusat (PP)">
                                    Pusat (PP): {pusatVal}
                                  </span>
                                </>
                              );
                            }
                            return (
                              <span
                                className="font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md text-[11px]"
                                title={pusatVal && !cabangVal ? 'NIA Resmi Pimpinan Pusat (PP)' : 'NIA Kab. Cirebon (Caruban Core)'}
                              >
                                {pusatVal && !cabangVal ? `Pusat (PP): ${pusatVal}` : (cabangVal || primaryNia || '-')}
                              </span>
                            );
                          })()}
                          <span className={cn(
                            "px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider",
                            (m.organisasi || 'IPNU') === 'IPPNU' 
                              ? "bg-teal-500/10 text-teal-400 border border-teal-500/20"
                              : "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                          )}>
                            {m.organisasi || 'IPNU'}
                          </span>
                          {m.userId && (
                            <span
                              className="px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-400 border border-sky-500/25 text-[9px] font-bold inline-flex items-center gap-1"
                              title={m.linkedEmailMasked ? `Terhubung ke akun: ${m.linkedEmailMasked}` : 'Terhubung ke akun pengguna'}
                            >
                              <Link2 size={9} /> Akun
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] mt-1 flex items-center gap-1">
                          <Phone size={11} /> {m.noHp || '-'}
                        </p>
                      </td>

                      <td className="py-4 px-6">
                        <p className="font-bold text-[var(--text-main)]">{m.namaSekolah}</p>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="text-[10px] text-[var(--text-muted)]">{m.kelasTingkat || '-'}</span>
                          {m.jenjangKaderisasi && m.jenjangKaderisasi !== 'Belum Kaderisasi' && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[9px] font-bold">
                              {m.jenjangKaderisasi}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-4 px-6">
                        <span className={cn(
                          "px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider",
                          m.statusPimpinan === 'PC' ? "bg-rose-500/10 text-rose-400 border border-rose-500/20" :
                          m.statusPimpinan === 'PAC' ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" :
                          m.statusPimpinan === 'PK' ? "bg-teal-500/10 text-teal-400 border border-teal-500/20" :
                          m.statusPimpinan === 'PR' ? "bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20" :
                          "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                        )}>
                          {m.statusPimpinan}
                        </span>
                      </td>

                      <td className="py-4 px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setSelectedMember(m);
                              setIsDetailOpen(true);
                            }}
                            className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-emerald-500/20 text-emerald-400 transition-colors"
                            title="Lihat KTA Digital"
                          >
                            <QrCode size={15} />
                          </button>
                          {canOpenMemberForm && (
                            <>
                              <button
                                onClick={() => {
                                  setEditingId(m.id);
                                  setInitialMemberAddress(m.alamatLengkap || '');
                                  setHasManualMemberPin(false);
                                  const resolvedMemberCoords = resolveEntityCoordinates({
                                    primaryLat: m.lat,
                                    primaryLng: m.lng,
                                    kecamatan: (m as any).kecamatan,
                                    alamat: m.alamatLengkap,
                                    organisasi: m.organisasi || 'IPNU',
                                  });
                                  setFormData({
                                    namaLengkap: m.namaLengkap,
                                    nomorIndukAnggota: m.nomorIndukAnggota,
                                    niaCabang: m.niaCabang ?? (m.nomorIndukAnggota !== m.niaPusat ? m.nomorIndukAnggota : ''),
                                    niaPusat: m.niaPusat ?? '',
                                    noHp: m.noHp,
                                    email: m.email,
                                    namaSekolah: m.namaSekolah,
                                    alamatSekolah: m.alamatSekolah,
                                    alamatLengkap: m.alamatLengkap,
                                    statusPimpinan: m.statusPimpinan,
                                    organisasi: m.organisasi || 'IPNU',
                                    jenjangKaderisasi: m.jenjangKaderisasi || 'Belum Kaderisasi',
                                    waktuKaderisasi: m.waktuKaderisasi || '',
                                    tempatKaderisasi: m.tempatKaderisasi || '',
                                    riwayatKaderisasi: m.riwayatKaderisasi || {
                                      makesta: { diikuti: m.jenjangKaderisasi === 'MAKESTA', waktu: m.waktuKaderisasi || '', tempat: m.tempatKaderisasi || '' },
                                      lakmud: { diikuti: m.jenjangKaderisasi === 'LAKMUD', waktu: '', tempat: '' },
                                      lakut: { diikuti: m.jenjangKaderisasi === 'LAKUT', waktu: '', tempat: '' },
                                      laknas: { diikuti: m.jenjangKaderisasi === 'LAKNAS', waktu: '', tempat: '' },
                                      latin: { diikuti: m.jenjangKaderisasi === 'LATIN', waktu: '', tempat: '' }
                                    },
                                    kelasTingkat: m.kelasTingkat,
                                    tanggalLahir: m.tanggalLahir,
                                    minatBakat: m.minatBakat || ['Organisasi'],
                                    foto: m.foto || '',
                                    lat: resolvedMemberCoords.lat,
                                    lng: resolvedMemberCoords.lng,
                                    statusKeanggotaan: m.statusKeanggotaan || 'Aktif'
                                  });
                                  setIsFormOpen(true);
                                }}
                                className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-blue-500/20 text-blue-400 transition-colors"
                                title={canEditDatabase ? 'Edit Data' : 'Ajukan Pembaruan Data'}
                              >
                                <Edit size={15} />
                              </button>
                              {canEditDatabase && (
                                <button
                                  onClick={() => setDeleteConfirmId(m.id)}
                                  className="p-2 rounded-xl bg-[var(--bg-app)] hover:bg-rose-500/20 text-rose-400 transition-colors"
                                  title="Hapus Data"
                                >
                                  <Trash2 size={15} />
                                </button>
                              )}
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
            loadedCount={members.length}
            totalCount={totalCount}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMembersPage(false)}
            entityLabel="anggota"
          />
        </div>
      )}

      {/* Form Modal (Add / Edit) */}
      <AnimatePresence>
        {isFormOpen && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex justify-between items-center px-4 py-3 sm:px-5 border-b border-[var(--border-main)] shrink-0">
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <UserPlus size={18} className="text-emerald-500" />
                  {editingId ? 'Edit Data Anggota' : 'Registrasi Anggota Baru'}
                </h3>
                <button onClick={() => setIsFormOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 sm:p-5 flex-1 overflow-y-auto custom-scrollbar">
                <MemberForm
                  formData={formData}
                  setFormData={setFormData}
                  onSubmit={handleFormSubmit}
                  onCancel={() => {
                    setIsFormOpen(false);
                    setEditingId(null);
                  }}
                  resetForm={() => {
                    setFormData(INITIAL_FORM_DATA);
                    setEditingId(null);
                  }}
                  uploading={uploading}
                  handleFileChange={handleFileChange}
                  existingNias={members.flatMap(m => [m.nomorIndukAnggota, m.niaCabang, m.niaPusat]).filter(Boolean) as string[]}
                  membersList={members}
                  editingId={editingId}
                  onManualPinChange={() => setHasManualMemberPin(true)}
                  submitting={isSavingMember}
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* KTA / Detail Member Modal */}
      <AnimatePresence>
        {isDetailOpen && selectedMember && (
          <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl w-full max-w-lg max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl"
            >
              <div className="flex justify-between items-center px-4 py-3 border-b border-[var(--border-main)] shrink-0">
                <h3 className="font-black text-sm text-[var(--text-main)] flex items-center gap-2">
                  <ShieldCheck size={18} className="text-emerald-400" />
                  KTA Digital Pelajar NU
                </h3>
                <button onClick={() => setIsDetailOpen(false)} className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]">
                  <X size={18} />
                </button>
              </div>

              {/* Tabs for Detail */}
              <div className="flex px-4 pt-1 border-b border-[var(--border-main)] shrink-0">
                <button
                  onClick={() => setActiveDetailTab('kta')}
                  className={cn(
                    "flex-1 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 transition-all",
                    activeDetailTab === 'kta' ? "border-emerald-500 text-emerald-400" : "border-transparent text-[var(--text-muted)]"
                  )}
                >
                  KTA Digital
                </button>
                <button
                  onClick={() => setActiveDetailTab('aktivitas')}
                  className={cn(
                    "flex-1 py-2.5 text-[10px] font-black uppercase tracking-widest border-b-2 transition-all",
                    activeDetailTab === 'aktivitas' ? "border-emerald-500 text-emerald-400" : "border-transparent text-[var(--text-muted)]"
                  )}
                >
                  Aktivitas & Partisipasi
                </button>
              </div>

              {/* Content Based on Tab */}
              <div className="p-4 sm:p-5 overflow-y-auto custom-scrollbar">
                {activeDetailTab === 'kta' ? (
                  <div className="space-y-3.5">
                    <div className="bg-gradient-to-br from-emerald-900 via-teal-950 to-slate-950 p-4 sm:p-5 rounded-2xl border border-emerald-500/30 text-white shadow-xl relative overflow-hidden">
                      <div className="flex items-center justify-between gap-3 border-b border-white/20 pb-4 mb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 flex items-center justify-center shrink-0">
                            <img
                              src={selectedMember.organisasi === 'IPPNU' ? LOGO_IPPNU : LOGO_IPNU}
                              alt={`Logo ${selectedMember.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU'}`}
                              className="w-full h-full object-contain drop-shadow-md"
                              referrerPolicy="no-referrer"
                            />
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">KARTU TANDA ANGGOTA DIGITAL</h4>
                            <h2 className="text-base font-black tracking-tight truncate">
                              {selectedMember.organisasi === 'IPPNU' ? 'PC IPPNU KAB. CIREBON' : 'PC IPNU KAB. CIREBON'}
                            </h2>
                          </div>
                        </div>
                        <div className="w-10 h-10 flex items-center justify-center shrink-0">
                          <img
                            src="/assets/caruban-logo-mark-dark.png"
                            alt="Caruban Core Logo"
                            className="w-full h-full object-contain drop-shadow-sm"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                      </div>

                      <div className="flex gap-4 items-center">
                        <div className="w-20 h-24 rounded-2xl bg-white/10 border border-white/20 overflow-hidden shrink-0 flex items-center justify-center">
                          {selectedMember.foto ? (
                            <img src={selectedMember.foto} alt={selectedMember.namaLengkap} className="w-full h-full object-cover" />
                          ) : (
                            <Users size={32} className="text-white/40" />
                          )}
                        </div>

                        <div className="space-y-1 text-xs">
                          <h3 className="font-black text-sm text-white">{selectedMember.namaLengkap}</h3>
                          {(() => {
                            const { niaCabang: cabangVal, niaPusat: pusatVal, primaryNia } = resolveMemberDualNia(selectedMember);
                            if (cabangVal && pusatVal && cabangVal !== pusatVal) {
                              return (
                                <div className="space-y-0.5">
                                  <p className="font-mono text-emerald-300 font-bold text-[11px]">NIA Kab. Cirebon (Caruban Core): {cabangVal}</p>
                                  <p className="font-mono text-sky-300 font-bold text-[11px]">NIA Pusat (PP): {pusatVal}</p>
                                </div>
                              );
                            }
                            return (
                              <p className="font-mono text-emerald-300 font-bold text-[11px]">
                                {pusatVal && !cabangVal
                                  ? `NIA Pusat (PP): ${pusatVal}`
                                  : `NIA Kab. Cirebon: ${cabangVal || primaryNia}`}
                              </p>
                            );
                          })()}
                          <p className="text-white/80 text-[11px]">{selectedMember.namaSekolah}</p>
                          <div className="flex flex-wrap gap-1 mt-1">
                            <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[9px] font-bold uppercase">
                              {selectedMember.organisasi || 'IPNU'} • {selectedMember.statusPimpinan}
                            </span>
                            {selectedMember.riwayatKaderisasi && Object.values(selectedMember.riwayatKaderisasi).some((v: any) => v?.diikuti) ? (
                              Object.entries(selectedMember.riwayatKaderisasi)
                                .filter(([_, v]: any) => v?.diikuti)
                                .map(([k, v]: any) => (
                                  <span key={k} className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase" title={`${v.waktu || ''} ${v.tempat || ''}`}>
                                    {k.toUpperCase()}
                                  </span>
                                ))
                            ) : selectedMember.jenjangKaderisasi && selectedMember.jenjangKaderisasi !== 'Belum Kaderisasi' ? (
                              <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                                {selectedMember.jenjangKaderisasi}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="mt-6 pt-4 border-t border-white/20 flex items-center justify-between">
                        <div className="text-[9px] text-white/60">
                          <p>Berlaku Selama Menjadi Pelajar</p>
                          <p>Sistem Digital Caruban Core</p>
                        </div>
                        <div 
                          onClick={() => setIsQRModalOpen(true)}
                          className="bg-white p-1.5 rounded-xl cursor-pointer hover:scale-105 transition-transform shadow-md group relative"
                          title="Klik untuk memperbesar QR Code & simpan foto"
                        >
                          <QRCode value={`${selectedMember.organisasi || 'IPNU'}:${selectedMember.nomorIndukAnggota}:${selectedMember.namaLengkap}`} size={48} />
                          <div className="absolute inset-0 bg-black/40 rounded-xl opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-[8px] font-bold">
                            Perbesar
                          </div>
                        </div>
                      </div>
                    </div>

                    {selectedMember.riwayatKaderisasi &&
                      Object.entries(selectedMember.riwayatKaderisasi).some(
                        ([_, v]: any) => v?.sertifikatUrl
                      ) && (
                        <div className="px-3.5 py-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 space-y-1.5">
                          <p className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                            Bukti Sertifikat Pengkaderan
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {Object.entries(selectedMember.riwayatKaderisasi)
                              .filter(([_, v]: any) => Boolean(v?.sertifikatUrl))
                              .map(([key, v]: any) => (
                                <button
                                  key={key}
                                  type="button"
                                  onClick={() =>
                                    setPreviewCert({
                                      url: v.sertifikatUrl,
                                      name: v.sertifikatName || `Sertifikat_${key.toUpperCase()}`,
                                      type: v.sertifikatType,
                                      title: `Sertifikat ${key.toUpperCase()} — ${selectedMember.namaLengkap}`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-[10px] font-bold text-amber-300"
                                >
                                  <Eye size={11} />
                                  <span>Sertifikat {key.toUpperCase()}</span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}

                    <div className={cn(
                      "px-3.5 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2",
                      selectedMember.userId
                        ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-300"
                        : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)]"
                    )}>
                      <div className="flex items-center gap-2 min-w-0">
                        <Link2 size={14} className={selectedMember.userId ? "text-emerald-400 shrink-0" : "text-zinc-500 shrink-0"} />
                        <span className="truncate font-semibold">
                          {selectedMember.userId
                            ? `Terintegrasi Profil Pengguna (${selectedMember.linkedEmailMasked || 'Akun aktif'})`
                            : 'Belum terhubung ke akun pengguna'}
                        </span>
                      </div>
                      {selectedMember.userId && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-[9px] font-black uppercase shrink-0">
                          Sinkron
                        </span>
                      )}
                    </div>

                    {Array.isArray(selectedMember.riwayatJabatan) &&
                      selectedMember.riwayatJabatan.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setActiveDetailTab('aktivitas')}
                          className="w-full text-left px-3.5 py-2.5 rounded-xl border border-teal-500/30 bg-teal-500/10 hover:bg-teal-500/15 transition-colors flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-wider text-teal-400">
                              Jejak Jabatan Lintas Periode ({selectedMember.riwayatJabatan.length})
                            </p>
                            <p className="text-xs font-bold text-[var(--text-main)] truncate mt-0.5">
                              {selectedMember.riwayatJabatan[0].tingkatan} ·{' '}
                              {selectedMember.riwayatJabatan[0].jabatan} —{' '}
                              {selectedMember.riwayatJabatan[0].namaLembaga}
                            </p>
                          </div>
                          <span className="text-[10px] font-bold text-teal-400 shrink-0">
                            Lihat Riwayat →
                          </span>
                        </button>
                      )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        onClick={() => setIsQRModalOpen(true)}
                        className="py-2.5 rounded-2xl bg-zinc-800 hover:bg-zinc-700 text-emerald-400 font-bold text-xs border border-zinc-700 flex items-center justify-center gap-1.5 transition-all active:scale-95 shadow-sm"
                      >
                        <QrCode size={14} /> Perbesar QR
                      </button>
                      <button
                        onClick={() => window.print()}
                        className="py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow-md transition-all active:scale-95"
                      >
                        Cetak KTA
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="bg-[var(--bg-app)] p-4 rounded-2xl border border-[var(--border-main)]">
                      <h4 className="text-[10px] font-black text-emerald-400 uppercase tracking-widest mb-4">Statistik Kehadiran Bulanan</h4>
                      <div className="h-40 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={activityData}>
                            <defs>
                              <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                                <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                              </linearGradient>
                            </defs>
                            <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
                            <XAxis dataKey="name" stroke="#52525b" fontSize={10} tickLine={false} axisLine={false} />
                            <Tooltip 
                              contentStyle={{ backgroundColor: '#18181b', border: '1px solid #27272a', borderRadius: '12px', fontSize: '10px' }}
                            />
                            <Area type="monotone" dataKey="count" stroke="#10b981" strokeWidth={2} fillOpacity={1} fill="url(#colorCount)" />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h4 className="text-[10px] font-black text-zinc-500 uppercase tracking-widest ml-1">Riwayat Aktivitas Terakhir</h4>
                      <div className="space-y-2 max-h-40 overflow-y-auto pr-2 custom-scrollbar">
                        {isActivityLoading ? (
                          <div className="flex items-center justify-center py-8">
                            <Loader2 className="animate-spin text-emerald-500" size={20} />
                          </div>
                        ) : activityData.some(d => d.count > 0) ? (
                          <div className="space-y-2">
                             <p className="text-[10px] text-zinc-400 text-center py-4 bg-zinc-900/50 rounded-xl border border-zinc-800 italic">
                               Anggota ini aktif dalam beberapa kegiatan terbaru.
                             </p>
                          </div>
                        ) : (
                          <div className="text-center py-8 bg-zinc-900/30 rounded-2xl border border-zinc-800/50">
                            <Activity size={24} className="mx-auto text-zinc-700 mb-2 opacity-20" />
                            <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Belum ada riwayat tercatat</p>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Jejak Histori Kader Lintas Periode (PK -> PAC -> PC) */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-[10px] font-black text-teal-400 uppercase tracking-widest ml-1">
                          Jejak Jabatan Lintas Periode (PK → PAC → PC)
                        </h4>
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          {(selectedMember.riwayatJabatan || []).length} Catatan
                        </span>
                      </div>
                      {(selectedMember.riwayatJabatan || []).length === 0 ? (
                        <div className="text-center py-6 bg-zinc-900/30 rounded-2xl border border-zinc-800/50 px-4">
                          <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest">
                            Belum ada riwayat jabatan struktural dari SK/Master PK
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                          {(selectedMember.riwayatJabatan || []).map((hist, idx) => (
                            <div
                              key={hist.id || idx}
                              className="p-3 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={cn(
                                      'px-2 py-0.5 rounded text-[9px] font-black uppercase border',
                                      hist.tingkatan === 'PC'
                                        ? 'bg-rose-500/10 text-rose-400 border-rose-500/25'
                                        : hist.tingkatan === 'PAC'
                                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/25'
                                          : 'bg-teal-500/10 text-teal-400 border-teal-500/25'
                                    )}
                                  >
                                    {hist.tingkatan} · {hist.organisasi}
                                  </span>
                                  {hist.kelengkapanArsip && (
                                    <span className="text-[9px] font-bold text-[var(--text-muted)]">
                                      ({hist.kelengkapanArsip})
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] font-mono font-bold text-teal-400">
                                  {hist.masaKhidmat || '-'}
                                </span>
                              </div>
                              <p className="text-xs font-black text-[var(--text-main)]">
                                {hist.jabatan}
                                {hist.bidang ? ` — ${hist.bidang}` : ''}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {hist.namaLembaga}
                                {hist.nomorSp && hist.nomorSp !== '-' ? ` · SP: ${hist.nomorSp}` : ''}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* CSV Import Modal */}
      <CSVImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImport={handleBatchImport}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteConfirmId}
        title="Hapus Data Anggota"
        message="Apakah Anda yakin ingin menghapus data anggota ini secara permanen?"
        onConfirm={handleDeleteMember}
        onCancel={() => setDeleteConfirmId(null)}
      />

      {/* High-Resolution Member QR Code Modal */}
      <MemberQRModal
        isOpen={isQRModalOpen}
        onClose={() => setIsQRModalOpen(false)}
        member={selectedMember}
      />

      <FilePreviewModal
        isOpen={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        fileUrl={previewCert?.url || ''}
        fileName={previewCert?.name}
        fileType={previewCert?.type}
        title={previewCert?.title || 'Pratinjau Sertifikat Pengkaderan'}
      />
    </div>
  );
};

export default DataAnggota;
