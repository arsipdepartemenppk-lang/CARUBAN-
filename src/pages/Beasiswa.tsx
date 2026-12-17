import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  collection, onSnapshot, query, orderBy, addDoc, deleteDoc, doc, updateDoc, where, limit,
  QueryDocumentSnapshot, DocumentData
} from 'firebase/firestore';
import { db } from '../firebase';
import { fetchFirestorePage, safeGetCountFromServer, DEFAULT_PAGE_SIZE } from '../utils/firestorePagination';
import { PaginationFooter } from '../components/PaginationFooter';
import { useFirebase } from '../components/FirebaseProvider';
import { useTheme } from '../components/ThemeProvider';
import {
  GraduationCap, Search, ExternalLink, Plus, Trash2, X, Users,
  Building2, Copy, Check, Link2, Download, Layers, Table as TableIcon,
  UserPlus, Edit2, Award
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { cn } from '../lib/utils';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { isAdminOrDeveloper, isPCOrAbove } from '../utils/rbac';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { JENIS_BEASISWA_OPTIONS, KAMPUS_SUGGESTIONS } from '../utils/beasiswaConstants';
import { copyToClipboard } from '../utils/clipboardUtils';

export interface BeasiswaItem {
  id: string;
  judul: string;
  jenisBeasiswa?: string;
  deskripsi: string;
  link?: string;
  createdAt?: string;
  createdBy?: string;
}

export interface BeasiswaPendaftarItem {
  id: string;
  beasiswaId?: string;
  judulBeasiswa?: string;
  jenisBeasiswa: string;
  namaLengkap: string;
  kampus: string;
  fakultasProdi?: string;
  nimNia?: string;
  asalPimpinan?: string;
  noHp?: string;
  sumberLink?: string;
  status: 'Terdaftar' | 'Lolos Administrasi' | 'Diterima' | 'Cadangan';
  createdAt: string;
  createdBy?: string;
}

const Beasiswa: React.FC = () => {
  const { user, role } = useFirebase();
  const { showToast } = useToast();
  const canEditDatabase = isAdminOrDeveloper(role);
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const [activeTab, setActiveTab] = useState<'programs' | 'roster'>('programs');
  const [data, setData] = useState<BeasiswaItem[]>([]);
  const [pendaftar, setPendaftar] = useState<BeasiswaPendaftarItem[]>([]);
  const [lastPendaftarDoc, setLastPendaftarDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMorePendaftar, setHasMorePendaftar] = useState(false);
  const [loadingMorePendaftar, setLoadingMorePendaftar] = useState(false);
  const [totalPendaftarCount, setTotalPendaftarCount] = useState<number | null>(null);

  // Program add/edit modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProgramId, setEditingProgramId] = useState<string | null>(null);
  const [jenisOption, setJenisOption] = useState<string>('KIP-Kuliah');
  const [customJenis, setCustomJenis] = useState<string>('');
  const [formData, setFormData] = useState({
    judul: '',
    deskripsi: '',
    link: ''
  });

  // Registration modal state (in-app quick register / manual entry)
  const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
  const [selectedProgramForRegister, setSelectedProgramForRegister] = useState<BeasiswaItem | null>(null);
  const [regJenisOption, setRegJenisOption] = useState<string>('KIP-Kuliah');
  const [regCustomJenis, setRegCustomJenis] = useState<string>('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regForm, setRegForm] = useState({
    namaLengkap: '',
    kampus: '',
    fakultasProdi: '',
    nimNia: '',
    asalPimpinan: '',
    noHp: '',
  });

  // Delete confirm dialogs
  const [deleteProgramId, setDeleteProgramId] = useState<string | null>(null);
  const [deletePendaftarId, setDeletePendaftarId] = useState<string | null>(null);

  // Roster Filters & View Mode
  const [rosterSearch, setRosterSearch] = useState('');
  const [filterJenis, setFilterJenis] = useState<string>('ALL');
  const [filterKampus, setFilterKampus] = useState<string>('ALL');
  const [rosterView, setRosterView] = useState<'grouped' | 'table'>('grouped');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'beasiswa'), orderBy('createdAt', 'desc'), limit(50));
    const unsub = onSnapshot(q, (s) => {
      setData(s.docs.map(d => ({ id: d.id, ...d.data() } as BeasiswaItem)));
    }, (error) => {
      console.warn('Beasiswa snapshot sync notice:', error);
    });
    return () => unsub();
  }, []);

  const loadPendaftarPage = useCallback(async (reset = false) => {
    if (!user?.uid) {
      setPendaftar([]);
      return;
    }
    if (!reset && (!lastPendaftarDoc || loadingMorePendaftar)) return;
    if (!reset) setLoadingMorePendaftar(true);

    try {
      const canViewAllPendaftar = isPCOrAbove(role);
      const baseQuery = canViewAllPendaftar
        ? query(collection(db, 'beasiswa_pendaftar'), orderBy('createdAt', 'desc'))
        : query(collection(db, 'beasiswa_pendaftar'), where('createdBy', '==', user.uid), orderBy('createdAt', 'desc'));

      const [page, total] = await Promise.all([
        fetchFirestorePage<BeasiswaPendaftarItem>(
          baseQuery,
          (d) => ({ id: d.id, ...d.data() } as BeasiswaPendaftarItem),
          {
            pageSize: DEFAULT_PAGE_SIZE,
            cursor: reset ? null : lastPendaftarDoc,
          }
        ),
        reset ? safeGetCountFromServer(baseQuery) : Promise.resolve(null),
      ]);

      setPendaftar((prev) => {
        if (reset) return page.items;
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of page.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setLastPendaftarDoc(page.lastDoc);
      setHasMorePendaftar(page.hasMore);
      if (reset && total !== null) {
        setTotalPendaftarCount(total);
      }
    } catch (error) {
      console.warn('Beasiswa pendaftar fetch notice:', error);
    } finally {
      setLoadingMorePendaftar(false);
    }
  }, [user?.uid, role, lastPendaftarDoc, loadingMorePendaftar]);

  useEffect(() => {
    if (!user?.uid) {
      setPendaftar([]);
      return;
    }
    void loadPendaftarPage(true);
  }, [user?.uid, role]);

  const resolvedProgramJenis =
    jenisOption === 'Lainnya' ? (customJenis.trim() || 'Beasiswa Lainnya') : jenisOption;

  const openAddProgramModal = () => {
    setEditingProgramId(null);
    setJenisOption('KIP-Kuliah');
    setCustomJenis('');
    setFormData({ judul: '', deskripsi: '', link: '' });
    setIsModalOpen(true);
  };

  const openEditProgramModal = (item: BeasiswaItem) => {
    setEditingProgramId(item.id);
    const jenis = (item.jenisBeasiswa || '').trim();
    if (jenis && (JENIS_BEASISWA_OPTIONS as readonly string[]).includes(jenis)) {
      setJenisOption(jenis);
      setCustomJenis('');
    } else if (jenis) {
      setJenisOption('Lainnya');
      setCustomJenis(jenis);
    } else {
      setJenisOption('KIP-Kuliah');
      setCustomJenis('');
    }
    setFormData({
      judul: item.judul || '',
      deskripsi: item.deskripsi || '',
      link: item.link || ''
    });
    setIsModalOpen(true);
  };

  const handleSubmitProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat mengelola info beasiswa.', 'error');
      return;
    }
    try {
      if (editingProgramId) {
        await updateDoc(doc(db, 'beasiswa', editingProgramId), {
          judul: formData.judul.trim(),
          jenisBeasiswa: resolvedProgramJenis,
          deskripsi: formData.deskripsi.trim(),
          link: formData.link.trim(),
          updatedAt: new Date().toISOString(),
        });
        showToast('Info beasiswa berhasil diperbarui', 'success');
      } else {
        await addDoc(collection(db, 'beasiswa'), {
          judul: formData.judul.trim(),
          jenisBeasiswa: resolvedProgramJenis,
          deskripsi: formData.deskripsi.trim(),
          link: formData.link.trim(),
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || ''
        });
        showToast('Info beasiswa baru ditambahkan', 'success');
      }
      setIsModalOpen(false);
      setEditingProgramId(null);
      setFormData({ judul: '', deskripsi: '', link: '' });
    } catch (error: any) {
      console.error('Error saving scholarship:', error);
      showToast('Gagal menyimpan info beasiswa: ' + (error?.message || ''), 'error');
    }
  };

  const confirmDeleteProgram = async () => {
    if (!deleteProgramId) return;
    if (!canEditDatabase) {
      showToast('Akses ditolak: Hanya Admin dan Developer yang dapat menghapus info beasiswa.', 'error');
      setDeleteProgramId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'beasiswa', deleteProgramId));
      showToast('Program beasiswa dihapus', 'success');
    } catch (error: any) {
      showToast('Gagal menghapus program: ' + (error?.message || ''), 'error');
    } finally {
      setDeleteProgramId(null);
    }
  };

  const openRegisterModal = (program: BeasiswaItem | null) => {
    setSelectedProgramForRegister(program);
    const jenis = (program?.jenisBeasiswa || '').trim();
    if (jenis) {
      if ((JENIS_BEASISWA_OPTIONS as readonly string[]).includes(jenis)) {
        setRegJenisOption(jenis);
        setRegCustomJenis('');
      } else {
        setRegJenisOption('Lainnya');
        setRegCustomJenis(jenis);
      }
    } else {
      setRegJenisOption('KIP-Kuliah');
      setRegCustomJenis('');
    }
    setRegForm({
      namaLengkap: user?.displayName || '',
      kampus: '',
      fakultasProdi: '',
      nimNia: '',
      asalPimpinan: '',
      noHp: '',
    });
    setIsRegisterModalOpen(true);
  };

  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedJenis =
      selectedProgramForRegister?.jenisBeasiswa?.trim()
        ? selectedProgramForRegister.jenisBeasiswa.trim()
        : regJenisOption === 'Lainnya'
          ? (regCustomJenis.trim() || 'Beasiswa Lainnya')
          : regJenisOption;

    if (!regForm.namaLengkap.trim() || !regForm.kampus.trim() || !resolvedJenis) {
      showToast('Nama lengkap, jenis beasiswa, dan kampus wajib diisi.', 'error');
      return;
    }

    setRegSubmitting(true);
    try {
      const payload: Record<string, string> = {
        beasiswaId: selectedProgramForRegister?.id || '',
        judulBeasiswa: selectedProgramForRegister?.judul || resolvedJenis,
        jenisBeasiswa: resolvedJenis,
        namaLengkap: regForm.namaLengkap.trim(),
        kampus: regForm.kampus.trim(),
        fakultasProdi: regForm.fakultasProdi.trim(),
        nimNia: regForm.nimNia.trim(),
        asalPimpinan: regForm.asalPimpinan.trim(),
        noHp: regForm.noHp.trim(),
        sumberLink: selectedProgramForRegister
          ? `Link Kartu: ${selectedProgramForRegister.judul}`
          : 'Input Aplikasi',
        status: 'Terdaftar',
        createdAt: new Date().toISOString(),
      };
      if (user?.uid) payload.createdBy = user.uid;

      await addDoc(collection(db, 'beasiswa_pendaftar'), payload);
      await loadPendaftarPage(true);
      showToast(`${payload.namaLengkap} tercatat pada ${resolvedJenis} (${payload.kampus})`, 'success');
      setIsRegisterModalOpen(false);
      setFilterJenis(resolvedJenis);
      setFilterKampus('ALL');
      setActiveTab('roster');
    } catch (error: any) {
      showToast('Gagal menyimpan pendaftaran: ' + (error?.message || ''), 'error');
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleStatusChange = async (id: string, newStatus: BeasiswaPendaftarItem['status']) => {
    if (!canEditDatabase) {
      showToast('Hanya Admin dan Developer yang dapat mengubah status pendaftar.', 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'beasiswa_pendaftar', id), { status: newStatus });
      setPendaftar((prev) => prev.map((item) => (item.id === id ? { ...item, status: newStatus } : item)));
      showToast(`Status diperbarui menjadi ${newStatus}`, 'success');
    } catch (error: any) {
      showToast('Gagal memperbarui status: ' + (error?.message || ''), 'error');
    }
  };

  const confirmDeletePendaftar = async () => {
    if (!deletePendaftarId) return;
    if (!canEditDatabase) {
      showToast('Hanya Admin dan Developer yang dapat menghapus data pendaftar.', 'error');
      setDeletePendaftarId(null);
      return;
    }
    try {
      await deleteDoc(doc(db, 'beasiswa_pendaftar', deletePendaftarId));
      await loadPendaftarPage(true);
      showToast('Data pendaftar dihapus', 'success');
    } catch (error: any) {
      showToast('Gagal menghapus pendaftar: ' + (error?.message || ''), 'error');
    } finally {
      setDeletePendaftarId(null);
    }
  };

  const handleCopyRegistrationLink = async (programId?: string) => {
    const shareUrl = programId
      ? `${window.location.origin}/beasiswa/daftar/${programId}`
      : `${window.location.origin}/beasiswa/daftar`;
    const ok = await copyToClipboard(shareUrl);
    if (ok) {
      setCopiedId(programId || 'general');
      showToast('Link pendaftaran disalin! Pendaftar lewat link ini otomatis masuk ke daftar peserta.', 'success');
      setTimeout(() => setCopiedId(null), 2200);
    } else {
      showToast('Gagal menyalin link pendaftaran', 'error');
    }
  };

  // Aggregations for summary & dropdowns
  const jenisCounts = useMemo(() => {
    const map = new Map<string, number>();
    pendaftar.forEach((p) => {
      const key = (p.jenisBeasiswa || 'Lainnya').trim();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [pendaftar]);

  const kampusCounts = useMemo(() => {
    const map = new Map<string, number>();
    pendaftar.forEach((p) => {
      const key = (p.kampus || 'Belum Diisi').trim();
      map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [pendaftar]);

  const countByProgramId = useMemo(() => {
    const map = new Map<string, number>();
    pendaftar.forEach((p) => {
      if (p.beasiswaId) {
        map.set(p.beasiswaId, (map.get(p.beasiswaId) || 0) + 1);
      }
    });
    return map;
  }, [pendaftar]);

  const filteredPendaftar = useMemo(() => {
    const q = rosterSearch.toLowerCase().trim();
    return pendaftar.filter((p) => {
      if (filterJenis !== 'ALL' && (p.jenisBeasiswa || '').trim() !== filterJenis) return false;
      if (filterKampus !== 'ALL' && (p.kampus || '').trim() !== filterKampus) return false;
      if (!q) return true;
      return (
        p.namaLengkap.toLowerCase().includes(q) ||
        p.kampus.toLowerCase().includes(q) ||
        p.jenisBeasiswa.toLowerCase().includes(q) ||
        (p.fakultasProdi || '').toLowerCase().includes(q) ||
        (p.asalPimpinan || '').toLowerCase().includes(q)
      );
    });
  }, [pendaftar, rosterSearch, filterJenis, filterKampus]);

  // Nested grouping: Jenis Beasiswa -> Kampus -> Peserta[]
  const groupedData = useMemo(() => {
    const jenisMap = new Map<string, Map<string, BeasiswaPendaftarItem[]>>();
    filteredPendaftar.forEach((item) => {
      const jKey = (item.jenisBeasiswa || 'Lainnya').trim();
      const kKey = (item.kampus || 'Kampus Lainnya').trim();
      if (!jenisMap.has(jKey)) jenisMap.set(jKey, new Map());
      const kampusMap = jenisMap.get(jKey)!;
      if (!kampusMap.has(kKey)) kampusMap.set(kKey, []);
      kampusMap.get(kKey)!.push(item);
    });

    return Array.from(jenisMap.entries()).map(([jenis, kMap]) => {
      const campuses = Array.from(kMap.entries()).map(([kampus, members]) => ({
        kampus,
        members
      }));
      const totalInJenis = campuses.reduce((acc, c) => acc + c.members.length, 0);
      return { jenis, totalInJenis, campuses };
    });
  }, [filteredPendaftar]);

  const handleExportExcel = () => {
    const rows = filteredPendaftar.map((p, idx) => ({
      'No': idx + 1,
      'Nama Lengkap': p.namaLengkap,
      'Jenis Beasiswa': p.jenisBeasiswa,
      'Kampus': p.kampus,
      'Fakultas / Prodi': p.fakultasProdi || '-',
      'NIM / NIA': p.nimNia || '-',
      'Asal Pimpinan': p.asalPimpinan || '-',
      'No HP': p.noHp || '-',
      'Status': p.status,
      'Sumber Pendaftaran': p.sumberLink || '-',
      'Tanggal Daftar': p.createdAt ? new Date(p.createdAt).toLocaleDateString('id-ID') : '-'
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Peserta Beasiswa');
    XLSX.writeFile(wb, `Daftar_Peserta_Beasiswa_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Daftar peserta beasiswa berhasil diekspor ke Excel', 'success');
  };

  return (
    <div className="font-sans transition-colors duration-500 text-[var(--text-main)] space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tighter">INFO & DATA BEASISWA</h1>
          <p className="text-[var(--text-muted)] text-xs md:text-sm font-bold uppercase tracking-widest">
            Program beasiswa kader & rekap pendaftar per jenis & kampus
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => openRegisterModal(null)}
            className="flex items-center gap-2 px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs shadow-lg shadow-emerald-900/20 active:scale-95 transition-all"
          >
            <UserPlus size={16} />
            <span>Daftar Beasiswa</span>
          </button>

          {canEditDatabase && (
            <button
              type="button"
              onClick={openAddProgramModal}
              className="flex items-center gap-2 px-4 py-3 bg-blue-600 hover:bg-blue-500 rounded-2xl shadow-lg shadow-blue-900/20 active:scale-95 transition-all text-white font-black text-xs"
            >
              <Plus size={16} />
              <span>Tambah Program</span>
            </button>
          )}
        </div>
      </div>

      {!canEditDatabase && (
        <ReadOnlyBanner role={role} moduleName="Info Program Beasiswa (Anda tetap dapat mendaftar via link)" />
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setActiveTab('programs')}
          className={cn(
            "flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all",
            activeTab === 'programs'
              ? "bg-blue-600 text-white shadow-md"
              : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
          )}
        >
          <GraduationCap size={16} />
          <span>Program & Link Beasiswa</span>
          <span className={cn(
            "px-2 py-0.5 rounded-full text-[10px]",
            activeTab === 'programs' ? "bg-white/20 text-white" : "bg-[var(--bg-app)] text-[var(--text-muted)]"
          )}>
            {data.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('roster')}
          className={cn(
            "flex-1 sm:flex-initial flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black transition-all",
            activeTab === 'roster'
              ? "bg-blue-600 text-white shadow-md"
              : "text-[var(--text-muted)] hover:text-[var(--text-main)]"
          )}
        >
          <Users size={16} />
          <span>Daftar Peserta (Jenis & Kampus)</span>
          <span className={cn(
            "px-2 py-0.5 rounded-full text-[10px]",
            activeTab === 'roster' ? "bg-white/20 text-white" : "bg-[var(--bg-app)] text-[var(--text-muted)]"
          )}>
            {pendaftar.length}
          </span>
        </button>
      </div>

      {/* TAB 1: PROGRAMS & REGISTRATION LINKS */}
      {activeTab === 'programs' && (
        <div className="space-y-4">
          {/* General Shareable Registration Link Banner */}
          <div className="p-4 md:p-5 rounded-3xl bg-blue-500/10 border border-blue-500/25 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-blue-400 text-xs font-black uppercase tracking-wider">
                <Link2 size={15} /> Link Pendaftaran Beasiswa Terpadu
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Bagikan link di bawah atau link khusus di tiap kartu program. Setiap anak yang mengisi lewat link otomatis masuk ke tab{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('roster')}
                  className="text-blue-400 font-bold underline"
                >
                  Daftar Peserta
                </button>{' '}
                berdasarkan jenis beasiswa dan kampusnya.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopyRegistrationLink()}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black flex items-center gap-1.5 transition-all"
              >
                {copiedId === 'general' ? <Check size={14} /> : <Copy size={14} />}
                <span>{copiedId === 'general' ? 'Link Tersalin' : 'Salin Link Umum'}</span>
              </button>
              <Link
                to="/beasiswa/daftar"
                className="px-4 py-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] hover:border-blue-500/50 text-[var(--text-main)] text-xs font-bold flex items-center gap-1.5 transition-all"
              >
                <ExternalLink size={14} className="text-blue-400" />
                <span>Buka Form</span>
              </Link>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {data.map(item => {
              const registrantCount = countByProgramId.get(item.id) || 0;
              const jenisLabel = item.jenisBeasiswa || item.judul;
              const shareLink = `${window.location.origin}/beasiswa/daftar/${item.id}`;

              return (
                <motion.div
                  initial={{ opacity: 0, scale: 0.97 }}
                  animate={{ opacity: 1, scale: 1 }}
                  key={item.id}
                  className="p-6 rounded-[32px] border transition-all bg-[var(--bg-card)] border-[var(--border-main)] hover:border-blue-500/50 shadow-sm flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-12 h-12 bg-blue-500/10 rounded-2xl flex items-center justify-center text-blue-500 border border-blue-500/20 shrink-0">
                          <GraduationCap size={24} />
                        </div>
                        <div className="min-w-0">
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-500/15 text-blue-400 border border-blue-500/25 mb-1">
                            {jenisLabel}
                          </span>
                          <h3 className="font-black text-base md:text-lg leading-tight text-[var(--text-main)] break-words">
                            {item.judul}
                          </h3>
                        </div>
                      </div>

                      {canEditDatabase && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditProgramModal(item)}
                            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-blue-400 hover:bg-[var(--bg-app)] transition-colors"
                            title="Edit Program"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteProgramId(item.id)}
                            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-app)] transition-colors"
                            title="Hapus Program"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      )}
                    </div>

                    <p className={cn(
                      "text-xs md:text-sm leading-relaxed",
                      isDark ? "text-zinc-400" : "text-zinc-600"
                    )}>
                      {item.deskripsi}
                    </p>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-[var(--border-main)]">
                    {/* Shareable Link Box */}
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-[11px]">
                      <span className="truncate font-mono text-[var(--text-muted)]">{shareLink}</span>
                      <button
                        type="button"
                        onClick={() => handleCopyRegistrationLink(item.id)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600/15 hover:bg-blue-600/25 text-blue-400 font-bold flex items-center gap-1 shrink-0 transition-colors"
                      >
                        {copiedId === item.id ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                        <span>{copiedId === item.id ? 'Tersalin' : 'Salin Link'}</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openRegisterModal(item)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-black text-xs flex items-center justify-center gap-1.5 transition-all active:scale-95"
                      >
                        <UserPlus size={14} />
                        <span>Daftar Beasiswa Ini</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setFilterJenis(item.jenisBeasiswa || item.judul);
                          setFilterKampus('ALL');
                          setActiveTab('roster');
                        }}
                        className="py-2.5 px-3 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-400 font-bold text-xs flex items-center gap-1.5 transition-all"
                      >
                        <Users size={14} />
                        <span>{registrantCount} Pendaftar</span>
                      </button>

                      {item.link && (
                        <a
                          href={item.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="py-2.5 px-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-blue-500/40 text-[var(--text-main)] font-bold text-xs flex items-center gap-1.5 transition-all"
                          title="Buka Portal Eksternal Beasiswa"
                        >
                          <ExternalLink size={14} className="text-blue-400" />
                          <span>Portal</span>
                        </a>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>

          {data.length === 0 && (
            <div className="text-center py-16 bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)]">
              <div className={cn(
                "w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4",
                isDark ? "bg-zinc-900 text-zinc-700" : "bg-zinc-100 text-zinc-300"
              )}>
                <Search size={32} />
              </div>
              <p className="font-bold text-[var(--text-muted)]">Belum ada program beasiswa yang ditambahkan.</p>
              <p className="text-xs text-[var(--text-muted)] mt-1">
                Anda tetap dapat mencatat atau mendaftar melalui tombol <strong>Daftar Beasiswa</strong> di atas.
              </p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PARTICIPANT ROSTER BY SCHOLARSHIP TYPE & CAMPUS */}
      {activeTab === 'roster' && (
        <div className="space-y-5">
          {/* Quick Breakdown Cards: Jenis Beasiswa & Kampus */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Summary by Jenis Beasiswa */}
            <div className="p-4 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-blue-400 flex items-center gap-1.5">
                  <Award size={14} /> Berdasarkan Jenis Beasiswa
                </span>
                {filterJenis !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setFilterJenis('ALL')}
                    className="text-[10px] font-bold text-zinc-400 hover:text-white underline"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFilterJenis('ALL')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all",
                    filterJenis === 'ALL'
                      ? "bg-blue-600 text-white border-blue-500"
                      : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  )}
                >
                  Semua ({pendaftar.length})
                </button>
                {jenisCounts.map(([jenis, count]) => (
                  <button
                    key={jenis}
                    type="button"
                    onClick={() => setFilterJenis(filterJenis === jenis ? 'ALL' : jenis)}
                    className={cn(
                      "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all",
                      filterJenis === jenis
                        ? "bg-blue-600 text-white border-blue-500"
                        : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:border-blue-500/40 hover:text-[var(--text-main)]"
                    )}
                  >
                    {jenis} <span className="opacity-80">({count})</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Summary by Kampus */}
            <div className="p-4 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <Building2 size={14} /> Berdasarkan Asal Kampus
                </span>
                {filterKampus !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setFilterKampus('ALL')}
                    className="text-[10px] font-bold text-zinc-400 hover:text-white underline"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFilterKampus('ALL')}
                  className={cn(
                    "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all",
                    filterKampus === 'ALL'
                      ? "bg-emerald-600 text-white border-emerald-500"
                      : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  )}
                >
                  Semua Kampus ({kampusCounts.length})
                </button>
                {kampusCounts.map(([kampus, count]) => (
                  <button
                    key={kampus}
                    type="button"
                    onClick={() => setFilterKampus(filterKampus === kampus ? 'ALL' : kampus)}
                    className={cn(
                      "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all",
                      filterKampus === kampus
                        ? "bg-emerald-600 text-white border-emerald-500"
                        : "bg-[var(--bg-app)] border-[var(--border-main)] text-[var(--text-muted)] hover:border-emerald-500/40 hover:text-[var(--text-main)]"
                    )}
                  >
                    {kampus} <span className="opacity-80">({count})</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Search, Dropdown Filters & View Controls */}
          <div className="p-4 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row flex-1 gap-3">
              <div className="relative flex-1">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Cari nama peserta, kampus, prodi, atau jenis beasiswa..."
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-4 py-2.5 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <select
                value={filterJenis}
                onChange={(e) => setFilterJenis(e.target.value)}
                className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                <option value="ALL">Semua Jenis Beasiswa</option>
                {jenisCounts.map(([j]) => (
                  <option key={j} value={j}>{j}</option>
                ))}
              </select>

              <select
                value={filterKampus}
                onChange={(e) => setFilterKampus(e.target.value)}
                className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl px-3.5 py-2.5 text-xs font-bold text-[var(--text-main)] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                <option value="ALL">Semua Kampus</option>
                {kampusCounts.map(([k]) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setRosterView('grouped')}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all",
                    rosterView === 'grouped' ? "bg-blue-600 text-white" : "text-[var(--text-muted)]"
                  )}
                >
                  <Layers size={13} /> Pengelompokan
                </button>
                <button
                  type="button"
                  onClick={() => setRosterView('table')}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all",
                    rosterView === 'table' ? "bg-blue-600 text-white" : "text-[var(--text-muted)]"
                  )}
                >
                  <TableIcon size={13} /> Tabel
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportExcel}
                disabled={filteredPendaftar.length === 0}
                className="px-3.5 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 transition-all"
              >
                <Download size={14} className="text-emerald-400" />
                <span className="hidden sm:inline">Excel</span>
              </button>
            </div>
          </div>

          {/* Empty State */}
          {filteredPendaftar.length === 0 ? (
            <div className="text-center py-16 bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] space-y-3">
              <Users size={36} className="mx-auto text-[var(--text-muted)] opacity-50" />
              <p className="font-bold text-sm text-[var(--text-muted)]">
                Belum ada peserta beasiswa yang sesuai filter.
              </p>
              <button
                type="button"
                onClick={() => openRegisterModal(null)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-black inline-flex items-center gap-1.5"
              >
                <UserPlus size={14} /> Daftarkan Peserta Pertama
              </button>
            </div>
          ) : rosterView === 'grouped' ? (
            /* GROUPED VIEW: Jenis Beasiswa -> Kampus -> Daftar Nama Peserta */
            <div className="space-y-6">
              {groupedData.map((group) => (
                <div
                  key={group.jenis}
                  className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden shadow-sm"
                >
                  <div className="p-4 md:p-5 bg-blue-500/10 border-b border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-blue-600 text-white">
                        <GraduationCap size={18} />
                      </div>
                      <div>
                        <h3 className="font-black text-base text-[var(--text-main)]">{group.jenis}</h3>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {group.totalInJenis} peserta terdaftar di {group.campuses.length} kampus
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="p-4 md:p-5 space-y-4">
                    {group.campuses.map((c) => (
                      <div
                        key={c.kampus}
                        className="rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] overflow-hidden"
                      >
                        <div className="px-4 py-2.5 border-b border-[var(--border-main)] flex items-center justify-between gap-2 bg-emerald-500/5">
                          <div className="flex items-center gap-2 min-w-0">
                            <Building2 size={15} className="text-emerald-400 shrink-0" />
                            <span className="font-black text-xs md:text-sm text-[var(--text-main)] truncate">
                              {c.kampus}
                            </span>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 shrink-0">
                            {c.members.length} Anak
                          </span>
                        </div>

                        <div className="divide-y divide-[var(--border-main)]">
                          {c.members.map((m, idx) => (
                            <div
                              key={m.id}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[var(--bg-card)]/60 transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span className="w-6 h-6 rounded-lg bg-blue-500/15 text-blue-400 text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="font-bold text-xs md:text-sm text-[var(--text-main)]">
                                    {m.namaLengkap}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)] mt-0.5">
                                    {m.fakultasProdi && <span>Prodi: {m.fakultasProdi}</span>}
                                    {m.nimNia && <span className="font-mono">NIM/NIA: {m.nimNia}</span>}
                                    {m.asalPimpinan && <span>Pimpinan: {m.asalPimpinan}</span>}
                                    {m.noHp && canEditDatabase && <span>WA: {m.noHp}</span>}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                {canEditDatabase ? (
                                  <select
                                    value={m.status || 'Terdaftar'}
                                    onChange={(e) => handleStatusChange(m.id, e.target.value as any)}
                                    className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2 py-1 text-[10px] font-bold text-[var(--text-main)]"
                                  >
                                    <option value="Terdaftar">Terdaftar</option>
                                    <option value="Lolos Administrasi">Lolos Administrasi</option>
                                    <option value="Diterima">Diterima</option>
                                    <option value="Cadangan">Cadangan</option>
                                  </select>
                                ) : (
                                  <span className={cn(
                                    "px-2.5 py-0.5 rounded-full text-[10px] font-bold",
                                    m.status === 'Diterima'
                                      ? "bg-emerald-500/20 text-emerald-400"
                                      : m.status === 'Lolos Administrasi'
                                        ? "bg-blue-500/20 text-blue-400"
                                        : "bg-zinc-500/20 text-[var(--text-muted)]"
                                  )}>
                                    {m.status || 'Terdaftar'}
                                  </span>
                                )}

                                {canEditDatabase && (
                                  <button
                                    type="button"
                                    onClick={() => setDeletePendaftarId(m.id)}
                                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 transition-colors"
                                    title="Hapus Pendaftar"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* TABLE VIEW */
            <div className="bg-[var(--bg-card)] rounded-3xl border border-[var(--border-main)] shadow-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/50 text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-black">
                      <th className="py-4 px-5">No & Nama Peserta</th>
                      <th className="py-4 px-5">Jenis Beasiswa</th>
                      <th className="py-4 px-5">Asal Kampus & Prodi</th>
                      <th className="py-4 px-5">Asal Pimpinan</th>
                      <th className="py-4 px-5">Status</th>
                      {canEditDatabase && <th className="py-4 px-5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)] text-xs">
                    {filteredPendaftar.map((p, idx) => (
                      <tr key={p.id} className="hover:bg-[var(--bg-app)]/40 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">{idx + 1}.</span>
                            <div>
                              <p className="font-bold text-[var(--text-main)]">{p.namaLengkap}</p>
                              {p.nimNia && <p className="text-[10px] font-mono text-[var(--text-muted)]">{p.nimNia}</p>}
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-5">
                          <span className="px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 font-bold text-[11px]">
                            {p.jenisBeasiswa}
                          </span>
                        </td>
                        <td className="py-3.5 px-5">
                          <p className="font-bold text-[var(--text-main)]">{p.kampus}</p>
                          {p.fakultasProdi && <p className="text-[11px] text-[var(--text-muted)]">{p.fakultasProdi}</p>}
                        </td>
                        <td className="py-3.5 px-5 text-[var(--text-muted)]">
                          {p.asalPimpinan || '-'}
                        </td>
                        <td className="py-3.5 px-5">
                          {canEditDatabase ? (
                            <select
                              value={p.status || 'Terdaftar'}
                              onChange={(e) => handleStatusChange(p.id, e.target.value as any)}
                              className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-lg px-2 py-1 text-[10px] font-bold text-[var(--text-main)]"
                            >
                              <option value="Terdaftar">Terdaftar</option>
                              <option value="Lolos Administrasi">Lolos Administrasi</option>
                              <option value="Diterima">Diterima</option>
                              <option value="Cadangan">Cadangan</option>
                            </select>
                          ) : (
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400">
                              {p.status || 'Terdaftar'}
                            </span>
                          )}
                        </td>
                        {canEditDatabase && (
                          <td className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => setDeletePendaftarId(p.id)}
                              className="p-2 rounded-xl bg-[var(--bg-app)] hover:text-rose-500 text-[var(--text-muted)] transition-colors"
                              title="Hapus Pendaftar"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pendaftar.length > 0 && (
            <div className="rounded-3xl overflow-hidden border border-[var(--border-main)] bg-[var(--bg-card)] shadow-sm">
              <PaginationFooter
                loadedCount={pendaftar.length}
                totalCount={totalPendaftarCount}
                hasMore={hasMorePendaftar}
                loadingMore={loadingMorePendaftar}
                onLoadMore={() => void loadPendaftarPage(false)}
                entityLabel="pendaftar beasiswa"
              />
            </div>
          )}
        </div>
      )}

      {/* MODAL 1: ADD / EDIT SCHOLARSHIP PROGRAM (ADMIN ONLY) */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-3 sm:p-4">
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
              className="relative w-full max-w-2xl rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 max-h-[92dvh] overflow-y-auto no-scrollbar border shadow-2xl transition-colors bg-[var(--bg-card)] border-[var(--border-main)]"
            >
              <div className="flex justify-between items-center pb-2.5 mb-3 border-b border-[var(--border-main)]">
                <h2 className="text-base font-black text-[var(--text-main)]">
                  {editingProgramId ? 'Edit Program Beasiswa' : 'Tambah Program Beasiswa'}
                </h2>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSubmitProgram} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Jenis Beasiswa *
                    </label>
                    <select
                      value={jenisOption}
                      onChange={(e) => setJenisOption(e.target.value)}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    >
                      {JENIS_BEASISWA_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Judul Program Beasiswa *
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="Contoh: Beasiswa LPDP Tahap II Tahun 2026"
                      value={formData.judul}
                      onChange={(e) => setFormData({ ...formData, judul: e.target.value })}
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {jenisOption === 'Lainnya' && (
                  <input
                    required
                    type="text"
                    placeholder="Tuliskan jenis beasiswa..."
                    value={customJenis}
                    onChange={(e) => setCustomJenis(e.target.value)}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                  />
                )}

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                    Deskripsi & Persyaratan Singkat *
                  </label>
                  <textarea
                    required
                    placeholder="Detail syarat, benefit, dan jadwal..."
                    value={formData.deskripsi}
                    onChange={(e) => setFormData({ ...formData, deskripsi: e.target.value })}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500 min-h-[76px] resize-none"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                    Link Portal Eksternal (Opsional)
                  </label>
                  <input
                    type="url"
                    placeholder="https://portal-beasiswa..."
                    value={formData.link}
                    onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                  />
                  <p className="text-[10px] text-[var(--text-muted)] ml-1">
                    Sistem otomatis membuat link pendaftaran internal yang mencatat data peserta ke daftar aplikasi.
                  </p>
                </div>

                <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-black text-[var(--text-muted)] bg-[var(--bg-app)] whitespace-nowrap shrink-0"
                  >
                    BATAL
                  </button>
                  <button
                    type="submit"
                    className="px-5 bg-blue-600 hover:bg-blue-500 text-white font-black py-2 rounded-xl shadow-lg shadow-blue-900/20 active:scale-95 transition-all text-xs whitespace-nowrap shrink-0"
                  >
                    {editingProgramId ? 'SIMPAN PERUBAHAN' : 'SIMPAN PROGRAM'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* MODAL 2: QUICK REGISTER PARTICIPANT */}
      <AnimatePresence>
        {isRegisterModalOpen && (
          <div className="fixed inset-0 z-[105] flex items-end sm:items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsRegisterModalOpen(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className="relative w-full max-w-2xl rounded-t-2xl sm:rounded-2xl p-4 sm:p-5 max-h-[92dvh] overflow-y-auto no-scrollbar border shadow-2xl bg-[var(--bg-card)] border-[var(--border-main)]"
            >
              <div className="flex justify-between items-center pb-2.5 mb-3 border-b border-[var(--border-main)]">
                <div>
                  <h2 className="text-base font-black text-[var(--text-main)]">Pendaftaran Beasiswa</h2>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {selectedProgramForRegister
                      ? selectedProgramForRegister.judul
                      : 'Data masuk ke daftar peserta berdasarkan jenis & kampus'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRegisterModalOpen(false)}
                  className="p-1.5 rounded-lg bg-[var(--bg-app)] text-[var(--text-muted)]"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSubmitRegistration} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Nama Lengkap *
                    </label>
                    <input
                      required
                      type="text"
                      value={regForm.namaLengkap}
                      onChange={(e) => setRegForm({ ...regForm, namaLengkap: e.target.value })}
                      placeholder="Nama lengkap pendaftar"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>

                  {!selectedProgramForRegister?.jenisBeasiswa ? (
                    <div className="space-y-1">
                      <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                        Jenis Beasiswa *
                      </label>
                      <select
                        value={regJenisOption}
                        onChange={(e) => setRegJenisOption(e.target.value)}
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                      >
                        {JENIS_BEASISWA_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs flex flex-col justify-center">
                      <span className="text-[10px] uppercase font-black text-blue-400 block">Jenis Beasiswa:</span>
                      <span className="font-bold text-[var(--text-main)] truncate">{selectedProgramForRegister.jenisBeasiswa}</span>
                    </div>
                  )}
                </div>

                {!selectedProgramForRegister?.jenisBeasiswa && regJenisOption === 'Lainnya' && (
                  <input
                    required
                    type="text"
                    placeholder="Tuliskan jenis beasiswa..."
                    value={regCustomJenis}
                    onChange={(e) => setRegCustomJenis(e.target.value)}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Asal Kampus / Perguruan Tinggi *
                    </label>
                    <input
                      required
                      type="text"
                      list="inapp-kampus-suggestions"
                      value={regForm.kampus}
                      onChange={(e) => setRegForm({ ...regForm, kampus: e.target.value })}
                      placeholder="UIN Siber Syekh Nurjati / UGJ / UMC"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                    <datalist id="inapp-kampus-suggestions">
                      {KAMPUS_SUGGESTIONS.map((k) => (
                        <option key={k} value={k} />
                      ))}
                    </datalist>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Fakultas / Prodi
                    </label>
                    <input
                      type="text"
                      value={regForm.fakultasProdi}
                      onChange={(e) => setRegForm({ ...regForm, fakultasProdi: e.target.value })}
                      placeholder="Prodi / Jurusan"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      NIM / NIA
                    </label>
                    <input
                      type="text"
                      value={regForm.nimNia}
                      onChange={(e) => setRegForm({ ...regForm, nimNia: e.target.value })}
                      placeholder="Opsional"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      Asal Pimpinan (PK/PAC/PR)
                    </label>
                    <input
                      type="text"
                      value={regForm.asalPimpinan}
                      onChange={(e) => setRegForm({ ...regForm, asalPimpinan: e.target.value })}
                      placeholder="Contoh: PAC Sumber"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-[var(--text-muted)] uppercase tracking-widest ml-1">
                      No. WhatsApp
                    </label>
                    <input
                      type="text"
                      value={regForm.noHp}
                      onChange={(e) => setRegForm({ ...regForm, noHp: e.target.value })}
                      placeholder="08xxxxxxxxxx"
                      className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 pt-2.5 border-t border-[var(--border-main)]">
                  <button
                    type="button"
                    onClick={() => setIsRegisterModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-black text-[var(--text-muted)] bg-[var(--bg-app)] whitespace-nowrap shrink-0"
                  >
                    BATAL
                  </button>
                  <button
                    type="submit"
                    disabled={regSubmitting}
                    className="px-5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black py-2 rounded-xl shadow-lg shadow-emerald-900/20 active:scale-95 transition-all text-xs whitespace-nowrap shrink-0"
                  >
                    {regSubmitting ? 'MENYIMPAN...' : 'CATAT PENDAFTARAN'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={!!deleteProgramId}
        title="Hapus Info Beasiswa"
        message="Yakin ingin menghapus program beasiswa ini? Daftar peserta yang sudah masuk tetap aman tersimpan."
        onConfirm={confirmDeleteProgram}
        onCancel={() => setDeleteProgramId(null)}
      />

      <ConfirmDialog
        isOpen={!!deletePendaftarId}
        title="Hapus Data Pendaftar"
        message="Yakin ingin menghapus nama peserta ini dari daftar beasiswa?"
        onConfirm={confirmDeletePendaftar}
        onCancel={() => setDeletePendaftarId(null)}
      />
    </div>
  );
};

export default Beasiswa;
