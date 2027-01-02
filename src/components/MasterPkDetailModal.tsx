import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Layers,
  Loader2,
  MapPin,
  Network,
  Printer,
  RefreshCw,
  Search,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { cn } from '../lib/utils';
import { authFetch } from '../utils/authFetch';
import {
  extractMediaIdFromUrl,
  resolveSpBlobFromBrowserCache,
} from '../utils/spClientCache';
import { useFirebase } from './FirebaseProvider';
import { useToast } from './Toast';
import { MasterPK, pkService } from '../services/pkService';
import {
  computeMasterPkStatusAktif,
  EMPTY_MASTER_PK_STRUKTUR,
  extractBphLeadersFromGrouped,
  filterValidPkStrukturItems,
  flatStrukturToGrouped,
  isKonsideranOrNoiseStrukturEntry,
  MasterPkPeriode,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  sanitizeGroupedStruktur,
} from '../utils/masterPkUtils';
import { FilePreviewModal } from './FilePreviewModal';

interface MasterPkDetailModalProps {
  pk: MasterPK | null;
  onClose: () => void;
  canEdit?: boolean;
  onEdit?: (pk: MasterPK) => void;
  onSynced?: (pkId: string) => void;
  isPreviewOnly?: boolean;
}

function getStatusBadgeMeta(status: MasterPkStatusAktif) {
  if (status === 'Aktif') {
    return {
      label: 'Aktif',
      classes: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25',
      dot: 'bg-emerald-500',
    };
  }
  if (status === 'Masa Tenggang') {
    return {
      label: 'Masa Tenggang',
      classes: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25',
      dot: 'bg-amber-500',
    };
  }
  return {
    label: 'Perlu Revitalisasi',
    classes: 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25',
    dot: 'bg-rose-500',
  };
}

function buildFallbackPeriode(pk: MasterPK): MasterPkPeriode {
  const struktur: MasterPkStrukturGrouped = pk.struktur
    ? sanitizeGroupedStruktur({
        pelindung: pk.struktur.pelindung || [],
        dewanPembina: pk.struktur.dewanPembina || [],
        bph: pk.struktur.bph || [],
        departemen: pk.struktur.departemen || [],
        lembaga: pk.struktur.lembaga || [],
      })
    : pk.strukturKepengurusan && pk.strukturKepengurusan.length > 0
      ? flatStrukturToGrouped(filterValidPkStrukturItems(pk.strukturKepengurusan))
      : { ...EMPTY_MASTER_PK_STRUKTUR };

  return {
    id: 'current',
    masaKhidmat: pk.periodeTerakhir || pk.masaKhidmat || 'Periode Terkini',
    nomorSp: pk.nomorSpTerakhir || pk.nomor_sk || '-',
    tanggalDitetapkan: pk.tanggalMulaiTerakhir || pk.tgl_mulai_sk || '',
    tanggalBerakhir: pk.tanggalBerakhirTerakhir || pk.tgl_berakhir_sk || '',
    isPeriodeTerbaru: true,
    kelengkapanArsip: pk.statusArsipTerakhir || 'Arsip Susunan Pengurus',
    fileSpUrl: pk.fileSpUrl || '',
    fileLampiranUrl: pk.fileLampiranUrl || pk.driveFileUrl || '',
    fileName: pk.driveFileName || '',
    driveFileId: pk.driveFileId || '',
    organisasi: pk.organisasi,
    namaKetua: !isKonsideranOrNoiseStrukturEntry('Ketua', pk.namaKetua) ? pk.namaKetua || '' : '',
    namaSekretaris: !isKonsideranOrNoiseStrukturEntry('Sekretaris', pk.namaSekretaris) ? pk.namaSekretaris || '' : '',
    namaPembina: !isKonsideranOrNoiseStrukturEntry('Dewan Pembina', pk.namaPembina) ? pk.namaPembina || '' : '',
    struktur,
  };
}

export const MasterPkDetailModal: React.FC<MasterPkDetailModalProps> = ({
  pk,
  onClose,
  canEdit = false,
  onEdit,
  onSynced,
  isPreviewOnly = false,
}) => {
  const { user } = useFirebase();
  const { showToast } = useToast();

  const [periodes, setPeriodes] = useState<MasterPkPeriode[]>([]);
  const [loadingPeriodes, setLoadingPeriodes] = useState(false);
  const [syncingSp, setSyncingSp] = useState(false);
  const [selectedPeriodeId, setSelectedPeriodeId] = useState<string>('');
  const [memberSearch, setMemberSearch] = useState('');

  // Accordion states: BPH expanded by default; Pelindung & Pembina collapsed by default
  const [openBph, setOpenBph] = useState(true);
  const [openPelindung, setOpenPelindung] = useState(false);
  const [openDepts, setOpenDepts] = useState<Record<string, boolean>>({});
  const [openLembagas, setOpenLembagas] = useState<Record<string, boolean>>({});

  // Printable Bagan Struktur modal & FilePreviewModal
  const [showBaganModal, setShowBaganModal] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{
    url: string;
    title: string;
    fileName?: string;
    fileType?: string;
  } | null>(null);

  useEffect(() => {
    if (!pk) return;
    setMemberSearch('');
    setOpenBph(true);
    setOpenPelindung(false);
    setOpenDepts({});
    setOpenLembagas({});
    setShowBaganModal(false);

    const fallback = buildFallbackPeriode(pk);

    if (isPreviewOnly || !pk.id || pk.id.startsWith('preview-')) {
      setPeriodes([fallback]);
      setSelectedPeriodeId(fallback.id);
      setLoadingPeriodes(false);
      return;
    }

    let cancelled = false;
    setLoadingPeriodes(true);
    setPeriodes([fallback]);
    setSelectedPeriodeId(fallback.id);

    pkService
      .listPeriodes(pk.id)
      .then((list) => {
        if (cancelled) return;
        const effectiveList = list.length > 0 ? list : [fallback];
        setPeriodes(effectiveList);
        const latest =
          effectiveList.find((p) => p.isPeriodeTerbaru) || effectiveList[0];
        setSelectedPeriodeId(latest.id);
      })
      .catch((err) => {
        console.warn('Error loading periodes for PK detail:', err);
        if (!cancelled) {
          setPeriodes([fallback]);
          setSelectedPeriodeId(fallback.id);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPeriodes(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pk?.id, isPreviewOnly]);

  const activePeriode = useMemo(() => {
    if (periodes.length === 0) return pk ? buildFallbackPeriode(pk) : null;
    return (
      periodes.find((p) => p.id === selectedPeriodeId) ||
      periodes.find((p) => p.isPeriodeTerbaru) ||
      periodes[0]
    );
  }, [periodes, selectedPeriodeId, pk]);

  const filteredSections = useMemo(() => {
    const rawStruktur = activePeriode?.struktur || EMPTY_MASTER_PK_STRUKTUR;
    const q = memberSearch.trim().toLowerCase();

    if (!q) {
      return {
        bph: rawStruktur.bph || [],
        pelindung: rawStruktur.pelindung || [],
        dewanPembina: rawStruktur.dewanPembina || [],
        departemen: rawStruktur.departemen || [],
        lembaga: rawStruktur.lembaga || [],
        isSearching: false,
      };
    }

    const bph = (rawStruktur.bph || []).filter(
      (b) =>
        b.nama.toLowerCase().includes(q) || b.jabatan.toLowerCase().includes(q)
    );
    const pelindung = (rawStruktur.pelindung || []).filter((n) =>
      n.toLowerCase().includes(q)
    );
    const dewanPembina = (rawStruktur.dewanPembina || []).filter((n) =>
      n.toLowerCase().includes(q)
    );
    const departemen = (rawStruktur.departemen || [])
      .map((d) => {
        const deptMatch = d.namaDepartemen.toLowerCase().includes(q);
        if (deptMatch) return d;
        const koordinator =
          d.koordinator && d.koordinator.toLowerCase().includes(q)
            ? d.koordinator
            : undefined;
        const anggota = (d.anggota || []).filter((a) =>
          a.toLowerCase().includes(q)
        );
        if (!koordinator && anggota.length === 0) return null;
        return { ...d, koordinator, anggota };
      })
      .filter(Boolean) as MasterPkStrukturGrouped['departemen'];

    const lembaga = (rawStruktur.lembaga || [])
      .map((l) => {
        const lembMatch = l.namaLembaga.toLowerCase().includes(q);
        if (lembMatch) return l;
        const anggota = (l.anggota || []).filter(
          (a) =>
            a.nama.toLowerCase().includes(q) ||
            a.jabatan.toLowerCase().includes(q)
        );
        if (anggota.length === 0) return null;
        return { ...l, anggota };
      })
      .filter(Boolean) as MasterPkStrukturGrouped['lembaga'];

    return {
      bph,
      pelindung,
      dewanPembina,
      departemen,
      lembaga,
      isSearching: true,
    };
  }, [activePeriode, memberSearch]);

  if (!pk || !activePeriode) return null;

  const statusAktif: MasterPkStatusAktif =
    pk.statusAktif ||
    computeMasterPkStatusAktif(
      pk.tanggalBerakhirTerakhir || pk.tgl_berakhir_sk,
      pk.periodeTerakhir || pk.masaKhidmat
    );
  const statusMeta = getStatusBadgeMeta(statusAktif);

  const pelindungPembinaCount =
    filteredSections.pelindung.length + filteredSections.dewanPembina.length;
  const hasAnyLembaga = (activePeriode.struktur.lembaga || []).length > 0;
  const isBphExpanded = filteredSections.isSearching ? filteredSections.bph.length > 0 : openBph;
  const isPelindungExpanded = filteredSections.isSearching
    ? pelindungPembinaCount > 0
    : openPelindung;

  const spFileUrl = (
    activePeriode.fileSpUrl ||
    pk.fileSpUrl ||
    activePeriode.fileLampiranUrl ||
    pk.driveFileUrl ||
    ''
  ).trim();
  const lampiranFileUrl = (activePeriode.fileLampiranUrl || pk.driveFileUrl || '').trim();
  const hasSpFile = Boolean(spFileUrl);
  const hasLampiranFile = Boolean(lampiranFileUrl);
  const isLampiranDistinct = hasLampiranFile && lampiranFileUrl !== spFileUrl;
  const isArsipTanpaSp =
    activePeriode.kelengkapanArsip === 'Arsip Susunan Pengurus' || !hasSpFile;
  const canSyncFromSource =
    canEdit &&
    !isPreviewOnly &&
    Boolean(hasSpFile || hasLampiranFile || activePeriode.driveFileId || pk.driveFileId || pk.workspace_id);
  const totalCurrentStrukturCount =
    (activePeriode.struktur.pelindung?.length || 0) +
    (activePeriode.struktur.dewanPembina?.length || 0) +
    (activePeriode.struktur.bph?.length || 0) +
    (activePeriode.struktur.departemen?.reduce(
      (acc, d) => acc + (d.koordinator ? 1 : 0) + (d.anggota?.length || 0),
      0
    ) || 0) +
    (activePeriode.struktur.lembaga?.reduce(
      (acc, l) => acc + (l.anggota?.length || 0),
      0
    ) || 0);

  const toggleDept = (key: string) => {
    setOpenDepts((prev) => ({ ...prev, [key]: !(prev[key] ?? false) }));
  };
  const toggleLembaga = (key: string) => {
    setOpenLembagas((prev) => ({ ...prev, [key]: !(prev[key] ?? false) }));
  };

  const countGrouped = (s: MasterPkStrukturGrouped) =>
    (s.pelindung?.length || 0) +
    (s.dewanPembina?.length || 0) +
    (s.bph?.length || 0) +
    (s.departemen?.reduce(
      (acc, d) => acc + (d.koordinator ? 1 : 0) + (d.anggota?.length || 0),
      0
    ) || 0) +
    (s.lembaga?.reduce((acc, l) => acc + (l.anggota?.length || 0), 0) || 0);

  const resolveMasaKhidmatClean = (
    preferred?: string,
    existing?: string,
    tglMulai?: string,
    tglBerakhir?: string
  ) => {
    const pickValid = (raw?: string) => {
      const m = String(raw || '').replace(/\s+/g, '').replace('–', '-').match(/^(\d{4})-(\d{4})$/);
      if (!m) return '';
      const a = Number(m[1]);
      const b = Number(m[2]);
      return a >= 1990 && a <= 2100 && b >= a && b - a <= 5 ? `${a}-${b}` : '';
    };
    const validPreferred = pickValid(preferred);
    if (validPreferred) return validPreferred;
    const validExisting = pickValid(existing);
    if (validExisting) return validExisting;
    const sYr = String(tglMulai || '').match(/^(\d{4})-/)?.[1];
    const eYr = String(tglBerakhir || '').match(/^(\d{4})-/)?.[1];
    if (sYr && eYr && Number(eYr) >= Number(sYr) && Number(eYr) - Number(sYr) <= 5) {
      return `${sYr}-${eYr}`;
    }
    return existing || preferred || 'Periode Terkini';
  };

  const handleSyncStrukturFromSp = async () => {
    if (!pk?.id || !user?.uid || syncingSp) return;
    setSyncingSp(true);
    try {
      let syncedStruktur: MasterPkStrukturGrouped | null = null;
      let syncMethod: 'deterministic' | 'ocr_ai' | 'workspace' | null = null;
      let syncedMeta: {
        namaKetua?: string;
        namaSekretaris?: string;
        namaPembina?: string;
        nomorSp?: string;
        tanggalDitetapkan?: string;
        tanggalBerakhir?: string;
        masaKhidmat?: string;
      } = {};
      let serverErrorMessage = '';

      // 1. Baca langsung dari berkas SP / Lampiran (PDF teks, DOCX, atau hasil scan PDF via OCR)
      if (hasSpFile || hasLampiranFile || activePeriode.driveFileId || pk.driveFileId) {
        try {
          const res = await authFetch('/api/drive-pk/sync-from-url', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileSpUrl: spFileUrl,
              fileLampiranUrl: lampiranFileUrl,
              driveFileId: activePeriode.driveFileId || pk.driveFileId || '',
              fileName: activePeriode.fileName || pk.driveFileName || '',
              organisasi: pk.organisasi,
              namaPk: pk.namaPk || pk.namaPK,
              masaKhidmat: activePeriode.masaKhidmat,
              nomorSp: activePeriode.nomorSp,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.ok && data?.struktur) {
            const cleaned = sanitizeGroupedStruktur(data.struktur);
            if (countGrouped(cleaned) > 0) {
              syncedStruktur = cleaned;
              syncMethod = data.method === 'ocr_ai' ? 'ocr_ai' : 'deterministic';
              syncedMeta = {
                namaKetua: data.namaKetua || '',
                namaSekretaris: data.namaSekretaris || '',
                namaPembina: data.namaPembina || '',
                nomorSp: data.nomorSp || '',
                tanggalDitetapkan: data.tanggalDitetapkan || '',
                tanggalBerakhir: data.tanggalBerakhir || '',
                masaKhidmat: data.masaKhidmat || '',
              };
            } else if (data.message) {
              serverErrorMessage = data.message;
            }
          } else if (data?.error) {
            serverErrorMessage = data.error;
          }
        } catch (err: any) {
          serverErrorMessage = err?.message || 'Gagal menghubungi server pembaca SP.';
        }
      }

      // 1b. Fallback browser: bila server gagal mengambil URL (mis. blob:, data:, atau /tmp server tereset tapi
      //     masih ada di cache Pratinjau SP / HTTP cache browser), ambil bytes dari browser lalu kirim via /api/drive-pk/sync-upload
      const browserFetchCandidates = [spFileUrl, lampiranFileUrl].filter(
        (u, idx, arr) =>
          Boolean(u) &&
          arr.indexOf(u) === idx &&
          !/drive\.google\.com|docs\.google\.com/i.test(u)
      );
      if (!syncedStruktur && browserFetchCandidates.length > 0) {
        for (const candidateUrl of browserFetchCandidates) {
          try {
            const fallbackName =
              (activePeriode.fileName || pk.driveFileName || 'surat_pengesahan.pdf').trim();
            const cached = await resolveSpBlobFromBrowserCache(candidateUrl, fallbackName);
            if (!cached) continue;
            const form = new FormData();
            form.append('file', cached.blob, cached.fileName);
            form.append('organisasi', pk.organisasi || '');
            form.append('namaPk', pk.namaPk || pk.namaPK || '');
            form.append('masaKhidmat', activePeriode.masaKhidmat || '');
            form.append('nomorSp', activePeriode.nomorSp || '');
            const mediaId = extractMediaIdFromUrl(candidateUrl);
            if (mediaId) {
              form.append('rehydrateMediaId', mediaId);
            }
            const upRes = await authFetch('/api/drive-pk/sync-upload', {
              method: 'POST',
              body: form,
            });
            const upData = await upRes.json().catch(() => ({}));
            if (upRes.ok && upData?.ok && upData?.struktur) {
              const cleaned = sanitizeGroupedStruktur(upData.struktur);
              if (countGrouped(cleaned) > 0) {
                syncedStruktur = cleaned;
                syncMethod = upData.method === 'ocr_ai' ? 'ocr_ai' : 'deterministic';
                syncedMeta = {
                  namaKetua: upData.namaKetua || '',
                  namaSekretaris: upData.namaSekretaris || '',
                  namaPembina: upData.namaPembina || '',
                  nomorSp: upData.nomorSp || '',
                  tanggalDitetapkan: upData.tanggalDitetapkan || '',
                  tanggalBerakhir: upData.tanggalBerakhir || '',
                  masaKhidmat: upData.masaKhidmat || '',
                };
                break;
              } else if (upData.message) {
                serverErrorMessage = upData.message;
              }
            } else if (upData?.error) {
              serverErrorMessage = upData.error;
            }
          } catch {
            // lanjut ke kandidat berikutnya / fallback workspace
          }
        }
      }

      // 2. Fallback: bila berkas SP kosong/gagal dibaca dan lembaga tertaut ke Ruang Kerja, ambil dari workspace_members
      if (!syncedStruktur && pk.workspace_id) {
        try {
          const memSnap = await getDocs(
            query(collection(db, 'workspace_members'), where('workspace_id', '==', pk.workspace_id))
          );
          const flatItems = memSnap.docs
            .map((d) => d.data() as any)
            .filter((m) => m && m.is_active !== false && m.nama && m.jabatan)
            .map((m) => ({
              bidang: String(m.unit_bidang || 'Badan Pengurus Harian').trim(),
              jabatan: String(m.jabatan || '').trim(),
              nama: String(m.nama || '').trim(),
            }));
          const validFlat = filterValidPkStrukturItems(flatItems);
          if (validFlat.length > 0) {
            const grouped = sanitizeGroupedStruktur(flatStrukturToGrouped(validFlat));
            if (countGrouped(grouped) > 0) {
              syncedStruktur = grouped;
              syncMethod = 'workspace';
            }
          }
        } catch {
          // ignore non-fatal fallback error
        }
      }

      if (!syncedStruktur) {
        const friendlyMsg = /File media lokal tidak ditemukan/i.test(serverErrorMessage)
          ? 'File SP sementara di server terhapus setelah server dimulai ulang. Silakan klik "Pratinjau SP" lalu coba "Sinkronkan dari SP" lagi (otomatis memulihkan dari cache browser), atau unggah ulang file SP di tombol Edit Lembaga.'
          : serverErrorMessage ||
            'Struktur kepengurusan belum berhasil dibaca dari SP. Silakan periksa file SP atau unggah ulang melalui Edit Lembaga.';
        showToast(friendlyMsg, 'error');
        return;
      }

      const leaders = extractBphLeadersFromGrouped(syncedStruktur);
      const isFromSpFile = syncMethod === 'deterministic' || syncMethod === 'ocr_ai';
      const nextTglMulai = isFromSpFile
        ? syncedMeta.tanggalDitetapkan || activePeriode.tanggalDitetapkan || ''
        : activePeriode.tanggalDitetapkan || syncedMeta.tanggalDitetapkan || '';
      const nextTglBerakhir = isFromSpFile
        ? syncedMeta.tanggalBerakhir || activePeriode.tanggalBerakhir || ''
        : activePeriode.tanggalBerakhir || syncedMeta.tanggalBerakhir || '';
      const nextMasa = resolveMasaKhidmatClean(
        syncedMeta.masaKhidmat,
        activePeriode.masaKhidmat,
        nextTglMulai,
        nextTglBerakhir
      );
      const targetPeriodeId =
        activePeriode.id && activePeriode.id !== 'current' ? activePeriode.id : null;

      const updatedPeriodes = await pkService.savePeriode(
        pk.id,
        targetPeriodeId,
        {
          masaKhidmat: nextMasa,
          nomorSp:
            activePeriode.nomorSp && activePeriode.nomorSp !== '-'
              ? activePeriode.nomorSp
              : syncedMeta.nomorSp || '-',
          tanggalDitetapkan: nextTglMulai,
          tanggalBerakhir: nextTglBerakhir,
          isPeriodeTerbaru: activePeriode.isPeriodeTerbaru,
          kelengkapanArsip: hasSpFile ? 'SK Lengkap' : activePeriode.kelengkapanArsip,
          fileSpUrl: spFileUrl,
          fileLampiranUrl: lampiranFileUrl,
          fileName: activePeriode.fileName || pk.driveFileName || '',
          driveFileId: activePeriode.driveFileId || pk.driveFileId || '',
          organisasi: activePeriode.organisasi || pk.organisasi,
          namaKetua: leaders.namaKetua || syncedMeta.namaKetua || activePeriode.namaKetua || pk.namaKetua || '',
          namaSekretaris:
            leaders.namaSekretaris ||
            syncedMeta.namaSekretaris ||
            activePeriode.namaSekretaris ||
            pk.namaSekretaris ||
            '',
          namaPembina:
            leaders.namaPembina || syncedMeta.namaPembina || activePeriode.namaPembina || pk.namaPembina || '',
          struktur: syncedStruktur,
        },
        user.uid
      );

      setPeriodes(updatedPeriodes);
      const nextSelected =
        updatedPeriodes.find((p) => p.id === activePeriode.id) ||
        updatedPeriodes.find((p) => p.isPeriodeTerbaru) ||
        updatedPeriodes[0];
      if (nextSelected) setSelectedPeriodeId(nextSelected.id);
      setOpenBph(true);
      onSynced?.(pk.id);

      const totalCount = countGrouped(syncedStruktur);
      const sourceLabel =
        syncMethod === 'ocr_ai'
          ? 'hasil scan PDF SP'
          : syncMethod === 'workspace'
            ? 'data Ruang Kerja tertaut'
            : 'dokumen SP';
      showToast(
        `Berhasil menyinkronkan ${totalCount} pengurus dari ${sourceLabel} ke bagan struktur.`,
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyinkronkan struktur kepengurusan.', 'error');
    } finally {
      setSyncingSp(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-2 sm:p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[94dvh]"
        >
          {/* Header Lembaga & Dokumen */}
          <div className="p-4 sm:p-5 border-b border-[var(--border-main)] space-y-3 shrink-0 bg-[var(--bg-app)]/40">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2 py-0.5 rounded-md bg-teal-500/10 text-teal-600 dark:text-teal-400 border border-teal-500/25 text-[10px] font-black uppercase">
                    {pk.organisasi}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-main)] text-[10px] font-bold">
                    {pk.jenisLembaga}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase border',
                      statusMeta.classes
                    )}
                  >
                    <span className={cn('w-1.5 h-1.5 rounded-full', statusMeta.dot)} />
                    {statusMeta.label}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-card)] text-[var(--text-main)] border border-[var(--border-main)] text-[10px] font-bold">
                    {pk.zona}
                  </span>
                </div>

                <h2 className="text-lg sm:text-xl font-black text-[var(--text-main)] leading-snug">
                  {pk.namaPk || pk.namaPK}
                </h2>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
                  {pk.kecamatan && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-teal-500 shrink-0" />
                      Kec. {pk.kecamatan}
                    </span>
                  )}
                  {pk.pacInduk && (
                    <span className="inline-flex items-center gap-1">
                      <Building2 size={12} className="text-teal-500 shrink-0" />
                      {pk.pacInduk}
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup detail komisariat"
                className="min-w-[44px] min-h-[44px] rounded-2xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)] border border-transparent hover:border-[var(--border-main)] transition-colors shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            {/* Active Period Metadata + Document Buttons + Lihat Bagan Struktur */}
            <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black border',
                      activePeriode.kelengkapanArsip === 'SK Lengkap'
                        ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                        : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/25'
                    )}
                  >
                    {activePeriode.kelengkapanArsip === 'SK Lengkap' ? (
                      <FileCheck2 size={12} />
                    ) : (
                      <FileText size={12} />
                    )}
                    {activePeriode.kelengkapanArsip === 'SK Lengkap'
                      ? 'SP Lengkap'
                      : activePeriode.kelengkapanArsip}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[var(--text-main)]">
                    No. SP: {activePeriode.nomorSp || '-'}
                  </span>
                </div>
                <span className="text-[11px] font-mono text-[var(--text-muted)] flex items-center gap-1">
                  <Calendar size={12} className="text-teal-500" />
                  {activePeriode.tanggalDitetapkan || '?'} s.d.{' '}
                  {activePeriode.tanggalBerakhir || '?'}
                </span>
              </div>

              {isArsipTanpaSp && (
                <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>
                    Berkas <strong>Surat Pengesahan (SP) fisik belum diunggah</strong> pada periode ini — data bersumber dari arsip Susunan Kepengurusan.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {hasSpFile && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDoc({
                          url: spFileUrl,
                          title: `Surat Pengesahan (SP) — ${pk.namaPk || pk.namaPK}`,
                          fileName:
                            activePeriode.fileName ||
                            `SP_${pk.namaPk || pk.namaPK}_${activePeriode.masaKhidmat}`,
                        })
                      }
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Eye size={14} />
                      <span>Pratinjau SP</span>
                    </button>
                    <a
                      href={spFileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:border-emerald-500/40 transition-colors"
                      title="Buka berkas SP di tab baru"
                    >
                      <ExternalLink size={13} />
                      <span className="hidden sm:inline">Buka SP</span>
                    </a>
                  </>
                )}

                {isLampiranDistinct && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewDoc({
                          url: lampiranFileUrl,
                          title: `Lampiran Susunan Pengurus — ${pk.namaPk || pk.namaPK}`,
                          fileName:
                            activePeriode.fileName ||
                            `Susunan_Pengurus_${pk.namaPk || pk.namaPK}_${activePeriode.masaKhidmat}`,
                        })
                      }
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600/15 hover:bg-teal-600/25 text-teal-600 dark:text-teal-400 border border-teal-500/30 text-xs font-bold transition-colors cursor-pointer"
                    >
                      <Eye size={14} />
                      <span>Lampiran Susunan Pengurus</span>
                    </button>
                    <a
                      href={lampiranFileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:border-teal-500/40 transition-colors"
                      title="Buka berkas lampiran di tab baru"
                    >
                      <ExternalLink size={13} />
                      <span>Drive</span>
                    </a>
                  </>
                )}

                {canSyncFromSource && (
                  <button
                    type="button"
                    disabled={syncingSp}
                    onClick={handleSyncStrukturFromSp}
                    className={cn(
                      'min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer disabled:opacity-60',
                      totalCurrentStrukturCount === 0
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-400'
                        : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border-sky-500/30'
                    )}
                    title="Baca ulang file SP / lampiran untuk mengisi otomatis bagan struktur kepengurusan"
                  >
                    {syncingSp ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    <span>{syncingSp ? 'Menyinkronkan...' : 'Sinkronkan dari SP'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowBaganModal(true)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[var(--bg-app)] hover:bg-teal-500/10 border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:text-teal-600 dark:hover:text-teal-400 transition-colors ml-auto"
                >
                  <Network size={14} className="text-teal-500" />
                  <span>Lihat Bagan Struktur</span>
                </button>
              </div>
            </div>
          </div>

          {/* Period Switcher + Quick Member Search */}
          <div className="px-4 sm:px-5 pt-3 pb-3 border-b border-[var(--border-main)] space-y-2.5 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                <Layers size={13} className="text-teal-500" />
                <span>Riwayat Periode Masa Khidmat ({periodes.length})</span>
                {loadingPeriodes && <Loader2 size={12} className="animate-spin text-teal-500" />}
              </div>

              {periodes.length > 3 && (
                <select
                  value={activePeriode.id}
                  onChange={(e) => setSelectedPeriodeId(e.target.value)}
                  className="min-h-[40px] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-1.5 text-xs font-bold text-[var(--text-main)]"
                >
                  {periodes.map((per) => (
                    <option key={per.id} value={per.id}>
                      {per.masaKhidmat}
                      {per.isPeriodeTerbaru ? ' (Terbaru)' : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Horizontal Period Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              {periodes.map((per) => {
                const isSelected = per.id === activePeriode.id;
                return (
                  <button
                    key={per.id}
                    type="button"
                    onClick={() => setSelectedPeriodeId(per.id)}
                    className={cn(
                      'min-h-[44px] px-3.5 py-2 rounded-2xl text-xs font-bold whitespace-nowrap border transition-all flex items-center gap-1.5 shrink-0',
                      isSelected
                        ? 'bg-teal-600 text-white border-teal-500 shadow-md shadow-teal-600/20'
                        : 'bg-[var(--bg-app)] text-[var(--text-muted)] border-[var(--border-main)] hover:text-[var(--text-main)] hover:border-teal-500/40'
                    )}
                  >
                    <span>{per.masaKhidmat || 'Periode'}</span>
                    {per.isPeriodeTerbaru && (
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded text-[9px] font-black uppercase',
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-teal-500/15 text-teal-600 dark:text-teal-400'
                        )}
                      >
                        Terbaru
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Member Search Bar inside Selected Period */}
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="text"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Cari nama kader atau jabatan pada periode ini..."
                className="w-full min-h-[44px] bg-[var(--bg-app)] border border-[var(--border-main)] rounded-2xl pl-10 pr-9 py-2 text-xs text-[var(--text-main)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-teal-500/40"
              />
              {memberSearch && (
                <button
                  type="button"
                  onClick={() => setMemberSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)]"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Mobile-First Collapsible Accordion Cards */}
          <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
            {/* 1. Badan Pengurus Harian (Expanded by default) */}
            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenBph((v) => !v)}
                className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-card)]/60 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <UserCheck size={16} className="text-teal-500 shrink-0" />
                  <span className="text-xs sm:text-sm font-black text-[var(--text-main)]">
                    Badan Pengurus Harian (BPH / KSB &amp; Wakil)
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-400 text-[10px] font-black">
                    {filteredSections.bph.length}
                  </span>
                  {isBphExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </button>

              {isBphExpanded && (
                <div className="px-4 pb-3.5 pt-1 border-t border-[var(--border-main)] divide-y divide-[var(--border-main)]">
                  {filteredSections.bph.length === 0 ? (
                    <div className="py-4 text-center space-y-2.5">
                      <p className="text-xs text-[var(--text-muted)]">
                        {memberSearch
                          ? 'Tidak ada pengurus BPH yang cocok.'
                          : 'Data BPH belum tercatat pada periode ini.'}
                      </p>
                      {!memberSearch && canSyncFromSource && (
                        <button
                          type="button"
                          disabled={syncingSp}
                          onClick={handleSyncStrukturFromSp}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                        >
                          {syncingSp ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                          <span>
                            {syncingSp
                              ? 'Membaca & menyinkronkan SP...'
                              : 'Sinkronkan Struktur dari SP Sekarang'}
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredSections.bph.map((item, idx) => (
                      <div
                        key={idx}
                        className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                      >
                        <span className="font-semibold text-[var(--text-muted)]">
                          {item.jabatan}
                        </span>
                        <span className="font-bold text-[var(--text-main)] sm:text-right">
                          {item.nama}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 2. Pelindung & Dewan Pembina (Collapsed by default) */}
            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden">
              <button
                type="button"
                onClick={() => setOpenPelindung((v) => !v)}
                className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-card)]/60 transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Shield size={16} className="text-emerald-500 shrink-0" />
                  <span className="text-xs sm:text-sm font-black text-[var(--text-main)]">
                    Pelindung &amp; Dewan Pembina
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-black">
                    {pelindungPembinaCount}
                  </span>
                  {isPelindungExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </button>

              {isPelindungExpanded && (
                <div className="px-4 pb-3.5 pt-2 border-t border-[var(--border-main)] space-y-2.5 text-xs">
                  {pelindungPembinaCount === 0 ? (
                    <p className="py-3 text-center text-[var(--text-muted)]">
                      {memberSearch
                        ? 'Tidak ada Pelindung/Pembina yang cocok.'
                        : 'Pelindung & Dewan Pembina belum tercatat.'}
                    </p>
                  ) : (
                    <>
                      {filteredSections.pelindung.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                            Pelindung
                          </p>
                          <ul className="space-y-1">
                            {filteredSections.pelindung.map((nama, idx) => (
                              <li
                                key={idx}
                                className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] font-bold text-[var(--text-main)]"
                              >
                                {nama}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {filteredSections.dewanPembina.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                            Dewan Pembina
                          </p>
                          <ul className="space-y-1">
                            {filteredSections.dewanPembina.map((nama, idx) => (
                              <li
                                key={idx}
                                className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] font-bold text-[var(--text-main)]"
                              >
                                {nama}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 3. Departemen-Departemen (Per-Department Accordion Cards) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <Users size={13} className="text-teal-500" />
                  <span>Departemen-Departemen ({filteredSections.departemen.length})</span>
                </p>
              </div>

              {filteredSections.departemen.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-main)] p-4 text-center text-xs text-[var(--text-muted)]">
                  {memberSearch
                    ? 'Tidak ada departemen/kader yang cocok.'
                    : 'Belum ada data departemen pada periode ini.'}
                </div>
              ) : (
                filteredSections.departemen.map((dept, idx) => {
                  const deptKey = `${dept.namaDepartemen}_${idx}`;
                  const deptCount =
                    (dept.koordinator ? 1 : 0) + (dept.anggota?.length || 0);
                  const isExpanded = filteredSections.isSearching
                    ? true
                    : Boolean(openDepts[deptKey]);

                  return (
                    <div
                      key={deptKey}
                      className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleDept(deptKey)}
                        className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-card)]/60 transition-colors"
                      >
                        <span className="text-xs sm:text-sm font-bold text-[var(--text-main)]">
                          {dept.namaDepartemen}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400 text-[10px] font-black">
                            {deptCount} orang
                          </span>
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-3.5 pt-2 border-t border-[var(--border-main)] space-y-1.5 text-xs">
                          {dept.koordinator && (
                            <div className="px-3 py-2 rounded-xl bg-teal-500/10 border border-teal-500/20 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-black uppercase text-teal-600 dark:text-teal-400">
                                Koordinator
                              </span>
                              <span className="font-bold text-[var(--text-main)] text-right">
                                {dept.koordinator}
                              </span>
                            </div>
                          )}
                          {(dept.anggota || []).map((ang, aIdx) => (
                            <div
                              key={aIdx}
                              className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] flex items-center justify-between gap-2"
                            >
                              <span className="text-[11px] text-[var(--text-muted)]">
                                Anggota
                              </span>
                              <span className="font-semibold text-[var(--text-main)] text-right">
                                {ang}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* 4. Lembaga-Lembaga (Dynamic — ONLY shown when the period has LPP, CBP/KPP, etc.) */}
            {hasAnyLembaga && filteredSections.lembaga.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between px-1">
                  <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                    <Building2 size={13} className="text-amber-500" />
                    <span>Lembaga-Lembaga ({filteredSections.lembaga.length})</span>
                  </p>
                </div>

                {filteredSections.lembaga.map((lemb, idx) => {
                  const lembKey = `${lemb.namaLembaga}_${idx}`;
                  const isExpanded = filteredSections.isSearching
                    ? true
                    : Boolean(openLembagas[lembKey]);
                  return (
                    <div
                      key={lembKey}
                      className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggleLembaga(lembKey)}
                        className="w-full min-h-[48px] px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-card)]/60 transition-colors"
                      >
                        <span className="text-xs sm:text-sm font-bold text-[var(--text-main)]">
                          {lemb.namaLembaga}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-black">
                            {(lemb.anggota || []).length} orang
                          </span>
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-3.5 pt-2 border-t border-[var(--border-main)] divide-y divide-[var(--border-main)] text-xs">
                          {(lemb.anggota || []).map((ang, aIdx) => (
                            <div
                              key={aIdx}
                              className="py-2 flex items-center justify-between gap-2"
                            >
                              <span className="font-semibold text-[var(--text-muted)]">
                                {ang.jabatan}
                              </span>
                              <span className="font-bold text-[var(--text-main)] text-right">
                                {ang.nama}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 sm:px-5 py-3 border-t border-[var(--border-main)] flex items-center justify-between gap-2 shrink-0 bg-[var(--bg-app)]/40">
            <span className="text-[11px] text-[var(--text-muted)]">
              Ketua Terpilih: <strong className="text-[var(--text-main)]">{activePeriode.namaKetua || pk.namaKetua || '-'}</strong>
            </span>
            <div className="flex items-center gap-2">
              {canEdit && onEdit && !isPreviewOnly && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(pk);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                >
                  Edit Lembaga
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)]"
              >
                Tutup
              </button>
            </div>
          </div>
        </motion.div>

        {/* Modal Bagan Struktur (Ringkas & Siap Cetak) */}
        {showBaganModal && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-sm flex items-center justify-center z-[60] p-3 sm:p-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-3xl w-full max-w-4xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
              <div className="px-5 py-3.5 border-b border-[var(--border-main)] flex items-center justify-between gap-2 print:hidden">
                <div>
                  <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                    <Network size={18} className="text-teal-500" />
                    Bagan Susunan Pengurus — {pk.namaPk}
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Masa Khidmat {activePeriode.masaKhidmat} · {activePeriode.kelengkapanArsip}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                  >
                    <Printer size={14} /> Cetak / Simpan PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowBaganModal(false)}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)]"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-5 text-xs">
                <div className="text-center border-b border-[var(--border-main)] pb-4 space-y-1">
                  <p className="text-[11px] font-black uppercase tracking-widest text-teal-600 dark:text-teal-400">
                    SUSUNAN PENGURUS {pk.organisasi}
                  </p>
                  <h4 className="text-lg font-black text-[var(--text-main)]">{pk.namaPk}</h4>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Masa Khidmat {activePeriode.masaKhidmat} · Nomor SP: {activePeriode.nomorSp || '-'} · {pk.zona} ({pk.kecamatan || 'Kab. Cirebon'})
                  </p>
                </div>

                {(activePeriode.struktur.pelindung.length > 0 ||
                  activePeriode.struktur.dewanPembina.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activePeriode.struktur.pelindung.length > 0 && (
                      <div className="p-3.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)]">
                        <p className="font-black uppercase text-[10px] text-emerald-500 mb-1.5">
                          Pelindung
                        </p>
                        <ul className="space-y-1">
                          {activePeriode.struktur.pelindung.map((n, i) => (
                            <li key={i} className="font-bold text-[var(--text-main)]">
                              • {n}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {activePeriode.struktur.dewanPembina.length > 0 && (
                      <div className="p-3.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)]">
                        <p className="font-black uppercase text-[10px] text-emerald-500 mb-1.5">
                          Dewan Pembina
                        </p>
                        <ul className="space-y-1">
                          {activePeriode.struktur.dewanPembina.map((n, i) => (
                            <li key={i} className="font-bold text-[var(--text-main)]">
                              • {n}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {activePeriode.struktur.bph.length > 0 && (
                  <div className="p-4 rounded-2xl border-2 border-teal-500/30 bg-teal-500/5 space-y-2">
                    <p className="font-black uppercase text-[10px] text-teal-600 dark:text-teal-400 text-center">
                      Badan Pengurus Harian (BPH)
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {activePeriode.struktur.bph.map((b, i) => (
                        <div
                          key={i}
                          className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] flex items-center justify-between gap-2"
                        >
                          <span className="text-[var(--text-muted)] font-semibold">{b.jabatan}</span>
                          <span className="font-black text-[var(--text-main)] text-right">{b.nama}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activePeriode.struktur.departemen.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activePeriode.struktur.departemen.map((d, i) => (
                      <div
                        key={i}
                        className="p-3.5 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] space-y-1.5"
                      >
                        <p className="font-black text-sky-600 dark:text-sky-400 text-[11px] uppercase">
                          {d.namaDepartemen}
                        </p>
                        {d.koordinator && (
                          <p className="font-bold text-[var(--text-main)]">
                            Koordinator: {d.koordinator}
                          </p>
                        )}
                        {d.anggota.length > 0 && (
                          <ul className="text-[11px] text-[var(--text-muted)] space-y-0.5 pl-2">
                            {d.anggota.map((a, aIdx) => (
                              <li key={aIdx}>- {a}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {activePeriode.struktur.lembaga.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activePeriode.struktur.lembaga.map((l, i) => (
                      <div
                        key={i}
                        className="p-3.5 rounded-2xl border border-amber-500/25 bg-amber-500/5 space-y-1.5"
                      >
                        <p className="font-black text-amber-600 dark:text-amber-400 text-[11px] uppercase">
                          {l.namaLembaga}
                        </p>
                        <div className="space-y-1">
                          {l.anggota.map((a, aIdx) => (
                            <p key={aIdx} className="text-[11px] text-[var(--text-main)]">
                              <span className="text-[var(--text-muted)]">{a.jabatan}:</span>{' '}
                              <strong>{a.nama}</strong>
                            </p>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <FilePreviewModal
          isOpen={Boolean(previewDoc)}
          onClose={() => setPreviewDoc(null)}
          fileUrl={previewDoc?.url || ''}
          fileName={previewDoc?.fileName}
          fileType={previewDoc?.fileType}
          title={previewDoc?.title || 'Pratinjau Dokumen SP'}
        />
      </div>
    </AnimatePresence>
  );
};
