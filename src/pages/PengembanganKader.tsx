import React, { useState, useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  TrendingUp,
  Calendar,
  Award,
  Compass,
  Plus,
  Search,
  Printer,
  CheckCircle2,
  X,
  Users,
  BookOpen,
  QrCode,
  MapPin,
  Clock,
  UserCheck,
  Trash2,
  Edit2,
  GraduationCap,
  FileDown,
  Link2,
  ExternalLink,
  Share2,
  Copy,
} from 'lucide-react';
import { KaderisasiLinktreeTab } from '../components/kaderisasi/KaderisasiLinktreeTab';
import {
  PageHeaderToolbar,
  HeaderIconLink,
  HeaderIconButton,
} from '../components/PageHeaderActions';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  setDoc,
  limit,
} from 'firebase/firestore';
import { db, auth } from '../firebase';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import { safeLocalStorage } from '../utils/safeStorage';
import {
  DEFAULT_LINKTREE_CONFIG,
  KaderisasiLinktreeConfig,
  LINKTREE_CATEGORIES,
  LINKTREE_DOC_ID,
  LINKTREE_DOC_PATH,
  LINKTREE_STORAGE_KEY,
  LinktreeCategory,
  buildFirestoreLinktreePayload,
  buildKaderisasiWhatsappShareText,
  buildLinktreeItemFromDiklat,
  getLinksForDiklat,
  getLinksForJenjang,
  isSafeExternalUrl,
  normalizeLinktreeConfig,
  normalizeUrlInput,
  upsertLinkInConfig,
} from '../utils/kaderisasiLinktreeCollab';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { isAdminOrDeveloper, isPKOrAbove, isPROrAbove } from '../utils/rbac';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { cn } from '../lib/utils';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import {
  FormalJenjang,
  JENJANG_DETAILS,
  SyahadahPayload,
  generateSyahadahNumber,
  generateSyahadahPDF,
  generateBatchSyahadahPDF,
} from '../utils/syahadahPdf';

type SubMenuTab = 'statistik' | 'diklat' | 'syahadah' | 'penugasan' | 'linktree';
type StatusDiklat = 'Akan Datang' | 'Berlangsung' | 'Selesai';
type StatusKelulusan = 'Lulus' | 'Belum Lulus' | 'Mengulang';
type StatusPenugasan = 'Belum Ditugaskan' | 'Dalam Pendampingan' | 'Aktif Ditugaskan';

interface MemberRecord {
  id: string;
  namaLengkap: string;
  nomorIndukAnggota: string;
  organisasi: 'IPNU' | 'IPPNU';
  statusPimpinan: string;
  namaSekolah?: string;
  jenjangKaderisasi: FormalJenjang | 'Belum Kaderisasi';
  statusKelulusan?: string;
  waktuKaderisasi?: string;
  tempatKaderisasi?: string;
  isEncrypted?: boolean;
}

interface DiklatEvent {
  id: string;
  type: 'diklat';
  namaDiklat: string;
  jenjang: FormalJenjang;
  penyelenggara: string;
  tanggal: string;
  waktu?: string;
  lokasi: string;
  instruktur: string;
  kuota?: number;
  status: StatusDiklat;
  linkedAgendaId?: string;
  catatan?: string;
  createdAt?: string;
}

interface DiklatPeserta {
  id: string;
  type: 'peserta';
  diklatId: string;
  diklatNama: string;
  jenjang: FormalJenjang;
  memberId?: string;
  namaPeserta: string;
  nia?: string;
  organisasi: 'IPNU' | 'IPPNU';
  asalPimpinan: string;
  hadir: boolean;
  statusKelulusan: StatusKelulusan;
  predikat?: string;
  nomorSyahadah?: string;
  tanggalSyahadah?: string;
  statusPenugasan: StatusPenugasan;
  unitPenugasan?: string;
  jabatanPenugasan?: string;
  catatanTindakLanjut?: string;
  createdAt?: string;
}

interface PenugasanManual {
  id: string;
  type: 'penugasan';
  memberId: string;
  jenjang: FormalJenjang;
  statusPenugasan: StatusPenugasan;
  unitPenugasan: string;
  jabatanPenugasan: string;
  catatanTindakLanjut?: string;
  updatedAt?: string;
}

const JENJANG_SEQUENCE: FormalJenjang[] = ['MAKESTA', 'LAKMUD', 'LAKUT', 'LAKNAS'];

const JENJANG_CHART_COLORS: Record<FormalJenjang | 'Belum Kaderisasi', string> = {
  MAKESTA: '#10b981',
  LAKMUD: '#0ea5e9',
  LAKUT: '#f59e0b',
  LAKNAS: '#6366f1',
  'Belum Kaderisasi': '#64748b',
};

const normalizeMemberJenjang = (raw: any): FormalJenjang | 'Belum Kaderisasi' => {
  const val = String(raw?.jenjangKaderisasi || '').toUpperCase().trim();
  if (val === 'LAKNAS' || val === 'LATIN') return 'LAKNAS';
  if (val === 'LAKUT') return 'LAKUT';
  if (val === 'LAKMUD') return 'LAKMUD';
  if (val === 'MAKESTA') return 'MAKESTA';

  const riwayat = raw?.riwayatKaderisasi;
  if (riwayat) {
    if (riwayat.laknas?.diikuti || riwayat.latin?.diikuti) return 'LAKNAS';
    if (riwayat.lakut?.diikuti) return 'LAKUT';
    if (riwayat.lakmud?.diikuti) return 'LAKMUD';
    if (riwayat.makesta?.diikuti) return 'MAKESTA';
  }
  return 'Belum Kaderisasi';
};

const decryptMemberRecord = (id: string, raw: any): MemberRecord => {
  const copy = { ...raw };
  if (raw._isEncrypted) {
    ['namaLengkap', 'tempatKaderisasi'].forEach((field) => {
      if (raw[field]) {
        try {
          copy[field] = decryptData(raw[field]);
        } catch {
          // keep fallback value
        }
      }
    });
  }
  return {
    id,
    namaLengkap: copy.namaLengkap || 'Tanpa Nama',
    nomorIndukAnggota: copy.nomorIndukAnggota || '-',
    organisasi: copy.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
    statusPimpinan: copy.statusPimpinan || 'Anggota',
    namaSekolah: copy.namaSekolah || '',
    jenjangKaderisasi: normalizeMemberJenjang(copy),
    statusKelulusan: copy.statusKelulusan || '',
    waktuKaderisasi: copy.waktuKaderisasi || '',
    tempatKaderisasi: copy.tempatKaderisasi || '',
    isEncrypted: Boolean(raw._isEncrypted),
  };
};

const PengembanganKader: React.FC = () => {
  const { user, role } = useFirebase();
  const { showToast } = useToast();
  const canEditDatabase = isAdminOrDeveloper(role);
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<SubMenuTab>(() => {
    const t = searchParams.get('tab');
    if (t === 'diklat' || t === 'syahadah' || t === 'penugasan' || t === 'linktree') {
      return t;
    }
    return 'statistik';
  });
  const [loading, setLoading] = useState(true);

  const handleChangeTab = (tab: SubMenuTab) => {
    setActiveTab(tab);
    const nextParams = new URLSearchParams(searchParams);
    if (tab === 'statistik') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', tab);
    }
    setSearchParams(nextParams, { replace: true });
  };

  // Core Data States (connected cleanly to existing Caruban CORE collections)
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [diklatList, setDiklatList] = useState<DiklatEvent[]>([]);
  const [pesertaList, setPesertaList] = useState<DiklatPeserta[]>([]);
  const [manualPenugasan, setManualPenugasan] = useState<PenugasanManual[]>([]);
  const [kaderisasiAgendas, setKaderisasiAgendas] = useState<any[]>([]);
  const [attendances, setAttendances] = useState<any[]>([]);
  const [linktreeConfig, setLinktreeConfig] = useState<KaderisasiLinktreeConfig>(() => {
    try {
      const cached = safeLocalStorage.getItem(LINKTREE_STORAGE_KEY);
      if (cached) return normalizeLinktreeConfig(JSON.parse(cached));
    } catch {
      // ignore invalid cache
    }
    return DEFAULT_LINKTREE_CONFIG;
  });
  const [loadingLinktree, setLoadingLinktree] = useState(true);

  // Filters
  const [statFilterJenjang, setStatFilterJenjang] = useState<'Semua' | FormalJenjang | 'Belum Kaderisasi'>('Semua');
  const [statSearch, setStatSearch] = useState('');
  const [selectedDiklatId, setSelectedDiklatId] = useState<string>('');
  const [syahadahFilterDiklat, setSyahadahFilterDiklat] = useState<string>('Semua');
  const [syahadahFilterStatus, setSyahadahFilterStatus] = useState<'Semua' | StatusKelulusan>('Semua');
  const [penugasanFilterJenjang, setPenugasanFilterJenjang] = useState<'Semua' | FormalJenjang>('Semua');
  const [penugasanFilterStatus, setPenugasanFilterStatus] = useState<'Semua' | StatusPenugasan>('Semua');

  // Modals
  const [isDiklatModalOpen, setIsDiklatModalOpen] = useState(false);
  const [editingDiklatId, setEditingDiklatId] = useState<string | null>(null);
  const [diklatForm, setDiklatForm] = useState({
    namaDiklat: '',
    jenjang: 'MAKESTA' as FormalJenjang,
    penyelenggara: 'PC IPNU-IPPNU Kabupaten Cirebon',
    tanggal: new Date().toISOString().slice(0, 10),
    waktu: '08:00 WIB',
    lokasi: '',
    instruktur: '',
    kuota: 60,
    status: 'Akan Datang' as StatusDiklat,
    linkedAgendaId: '',
    catatan: '',
  });

  const [isPesertaModalOpen, setIsPesertaModalOpen] = useState(false);
  const [pesertaForm, setPesertaForm] = useState({
    memberId: '',
    namaPeserta: '',
    nia: '',
    organisasi: 'IPNU' as 'IPNU' | 'IPPNU',
    asalPimpinan: '',
  });

  const [editingKelulusan, setEditingKelulusan] = useState<DiklatPeserta | null>(null);
  const [kelulusanForm, setKelulusanForm] = useState({
    statusKelulusan: 'Lulus' as StatusKelulusan,
    predikat: 'Sangat Baik',
    nomorSyahadah: '',
  });

  const [editingFollowUp, setEditingFollowUp] = useState<{
    pesertaDocId?: string;
    manualDocId?: string;
    memberId?: string;
    nama: string;
    jenjang: FormalJenjang;
    statusPenugasan: StatusPenugasan;
    unitPenugasan: string;
    jabatanPenugasan: string;
    catatanTindakLanjut: string;
  } | null>(null);

  const [isSaving, setIsSaving] = useState(false);
  const [isExportingBatch, setIsExportingBatch] = useState(false);
  const [publishModalDiklat, setPublishModalDiklat] = useState<DiklatEvent | null>(null);
  const [publishForm, setPublishForm] = useState<{
    label: string;
    url: string;
    description: string;
    category: LinktreeCategory;
  }>({
    label: '',
    url: '',
    description: '',
    category: 'Pendaftaran',
  });
  const [isPublishingLinktree, setIsPublishingLinktree] = useState(false);

  // Subscriptions & reference loads
  useEffect(() => {
    if (!user) return;
    let cancelled = false;

    const qMembers = isPKOrAbove(role)
      ? query(collection(db, 'members'), limit(350))
      : query(collection(db, 'members'), where('userId', '==', user.uid), limit(5));
    getDocs(qMembers)
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs
          .map((d) => decryptMemberRecord(d.id, d.data()))
          .sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap));
        setMembers(list);
        setLoading(false);
      })
      .catch((err) => {
        console.warn('Members load notice:', err);
        if (!cancelled) setLoading(false);
      });

    const qKaderisasi = isPKOrAbove(role)
      ? query(collection(db, 'kaderisasi'), limit(500))
      : query(collection(db, 'kaderisasi'), where('userId', '==', user.uid), limit(50));
    const unsubKaderisasi = onSnapshot(
      qKaderisasi,
      (snap) => {
        const diklats: DiklatEvent[] = [];
        const pesertas: DiklatPeserta[] = [];
        const penugasans: PenugasanManual[] = [];

        snap.docs.forEach((d) => {
          const data = d.data() as any;
          if (data.type === 'diklat') {
            diklats.push({ id: d.id, ...data } as DiklatEvent);
          } else if (data.type === 'penugasan') {
            penugasans.push({ id: d.id, ...data } as PenugasanManual);
          } else if (data.type === 'peserta' || data.statusKelulusan || data.namaPeserta) {
            const normalizedJenjang = normalizeMemberJenjang({ jenjangKaderisasi: data.jenjang });
            pesertas.push({
              id: d.id,
              type: 'peserta',
              diklatId: data.diklatId || '',
              diklatNama: data.diklatNama || data.namaDiklat || 'Diklat Kaderisasi',
              jenjang: normalizedJenjang === 'Belum Kaderisasi' ? 'MAKESTA' : normalizedJenjang,
              memberId: data.memberId || '',
              namaPeserta: data.namaPeserta || data.namaLengkap || data.nama || 'Tanpa Nama',
              nia: data.nia || data.nomorIndukAnggota || '-',
              organisasi: data.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
              asalPimpinan: data.asalPimpinan || data.pimpinan || 'Utusan Pimpinan',
              hadir: data.hadir ?? true,
              statusKelulusan:
                data.statusKelulusan === 'Lulus' || data.statusKelulusan === 'Mengulang'
                  ? data.statusKelulusan
                  : 'Belum Lulus',
              predikat: data.predikat || 'Baik',
              nomorSyahadah: data.nomorSyahadah || '',
              tanggalSyahadah: data.tanggalSyahadah || '',
              statusPenugasan: data.statusPenugasan || 'Belum Ditugaskan',
              unitPenugasan: data.unitPenugasan || '',
              jabatanPenugasan: data.jabatanPenugasan || '',
              catatanTindakLanjut: data.catatanTindakLanjut || '',
              createdAt: data.createdAt || '',
            });
          }
        });

        diklats.sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || ''));
        pesertas.sort((a, b) => (a.namaPeserta || '').localeCompare(b.namaPeserta || ''));

        setDiklatList(diklats);
        setPesertaList(pesertas);
        setManualPenugasan(penugasans);

        setSelectedDiklatId((prev) => {
          if (prev && diklats.some((dk) => dk.id === prev)) return prev;
          return diklats[0]?.id || '';
        });
      },
      (err) => {
        console.warn('Kaderisasi sync notice:', err);
      }
    );

    getDocs(
      query(
        collection(db, 'agendas'),
        where('category', '==', 'Kaderisasi'),
        orderBy('date', 'asc'),
        limit(100)
      )
    )
      .then((snap) => {
        if (cancelled) return;
        setKaderisasiAgendas(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
      .catch((err) => console.warn('Agendas load notice:', err));

    const qAttendances = isPROrAbove(role)
      ? query(collection(db, 'attendances'), orderBy('scannedAt', 'desc'), limit(250))
      : query(collection(db, 'attendances'), where('userId', '==', user.uid), limit(50));
    getDocs(qAttendances)
      .then((snap) => {
        if (!cancelled) setAttendances(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      })
      .catch((err) => console.warn('Attendances load notice:', err));

    const unsubLinktree = onSnapshot(
      doc(db, LINKTREE_DOC_PATH, LINKTREE_DOC_ID),
      (snap) => {
        if (snap.exists()) {
          const normalized = normalizeLinktreeConfig(snap.data());
          setLinktreeConfig(normalized);
          safeLocalStorage.setItem(LINKTREE_STORAGE_KEY, JSON.stringify(normalized));
        }
        setLoadingLinktree(false);
      },
      (err) => {
        console.warn('Linktree config sync notice:', err);
        setLoadingLinktree(false);
      }
    );

    return () => {
      cancelled = true;
      unsubKaderisasi();
      unsubLinktree();
    };
  }, [user, role]);

  // 1. Statistik per Jenjang (Otomatis dari Menu Anggota)
  const jenjangStats = useMemo(() => {
    const counts: Record<FormalJenjang | 'Belum Kaderisasi', number> = {
      MAKESTA: 0,
      LAKMUD: 0,
      LAKUT: 0,
      LAKNAS: 0,
      'Belum Kaderisasi': 0,
    };

    members.forEach((m) => {
      counts[m.jenjangKaderisasi] += 1;
    });

    const total = members.length;
    const totalTerkader =
      counts.MAKESTA + counts.LAKMUD + counts.LAKUT + counts.LAKNAS;

    return {
      counts,
      total,
      totalTerkader,
      chartData: [
        { jenjang: 'MAKESTA', jumlah: counts.MAKESTA, label: 'Level Dasar' },
        { jenjang: 'LAKMUD', jumlah: counts.LAKMUD, label: 'Level Menengah' },
        { jenjang: 'LAKUT', jumlah: counts.LAKUT, label: 'Level Wilayah/Cabang' },
        { jenjang: 'LAKNAS', jumlah: counts.LAKNAS, label: 'Level Pucuk Pimpinan' },
        { jenjang: 'Belum Kaderisasi', jumlah: counts['Belum Kaderisasi'], label: 'Calon Makesta' },
      ],
    };
  }, [members]);

  const filteredStatMembers = useMemo(() => {
    const q = statSearch.trim().toLowerCase();
    return members.filter((m) => {
      const matchJenjang =
        statFilterJenjang === 'Semua' || m.jenjangKaderisasi === statFilterJenjang;
      const matchSearch =
        !q ||
        m.namaLengkap.toLowerCase().includes(q) ||
        m.nomorIndukAnggota.toLowerCase().includes(q) ||
        m.statusPimpinan.toLowerCase().includes(q) ||
        (m.namaSekolah || '').toLowerCase().includes(q);
      return matchJenjang && matchSearch;
    });
  }, [members, statFilterJenjang, statSearch]);

  // Selected Diklat & its participants + attendance from Menu Presensi QR
  const activeDiklat = useMemo(
    () => diklatList.find((d) => d.id === selectedDiklatId) || null,
    [diklatList, selectedDiklatId]
  );

  const activeDiklatPeserta = useMemo(
    () => pesertaList.filter((p) => p.diklatId === selectedDiklatId),
    [pesertaList, selectedDiklatId]
  );

  const syncedAgendaAttendances = useMemo(() => {
    if (!activeDiklat) return [];
    return attendances.filter((att) => {
      if (activeDiklat.linkedAgendaId && att.meetingId === activeDiklat.linkedAgendaId) {
        return true;
      }
      const titleA = (att.meetingTitle || '').toLowerCase();
      const titleB = (activeDiklat.namaDiklat || '').toLowerCase();
      return titleA && titleB && (titleA.includes(titleB) || titleB.includes(titleA));
    });
  }, [activeDiklat, attendances]);

  // Collaboration Linktree Derived Lists
  const activeLinktreeCount = useMemo(
    () =>
      linktreeConfig.links.filter((l) => l.enabled && isSafeExternalUrl(l.url)).length,
    [linktreeConfig.links]
  );

  const statLinktreeLinks = useMemo(
    () => getLinksForJenjang(linktreeConfig.links, statFilterJenjang),
    [linktreeConfig.links, statFilterJenjang]
  );

  const activeDiklatLinktreeLinks = useMemo(
    () =>
      activeDiklat ? getLinksForDiklat(linktreeConfig.links, activeDiklat) : [],
    [linktreeConfig.links, activeDiklat]
  );

  const syahadahAndRtlLinktreeLinks = useMemo(
    () =>
      linktreeConfig.links.filter(
        (l) =>
          l.enabled &&
          isSafeExternalUrl(l.url) &&
          (l.category === 'Dokumen & Modul' ||
            l.category === 'Jadwal & Info' ||
            l.category === 'Kontak')
      ),
    [linktreeConfig.links]
  );

  // 3. Kelulusan & Syahadah (gabungan peserta diklat + anggota berstatus 'Lulus' di Firestore)
  const syahadahCandidates = useMemo(() => {
    const coveredMembers = new Set(
      pesertaList.map((p) => p.memberId).filter(Boolean) as string[]
    );
    const memberLulusRows: DiklatPeserta[] = members
      .filter((m) => m.statusKelulusan === 'Lulus' && !coveredMembers.has(m.id))
      .map((m) => ({
        id: `member-${m.id}`,
        type: 'peserta',
        diklatId: '',
        diklatNama: m.tempatKaderisasi || 'Diklat Kaderisasi Resmi',
        jenjang:
          m.jenjangKaderisasi === 'Belum Kaderisasi' ? 'MAKESTA' : m.jenjangKaderisasi,
        memberId: m.id,
        namaPeserta: m.namaLengkap,
        nia: m.nomorIndukAnggota,
        organisasi: m.organisasi,
        asalPimpinan: m.namaSekolah || m.statusPimpinan,
        hadir: true,
        statusKelulusan: 'Lulus',
        predikat: 'Baik',
        nomorSyahadah: '',
        tanggalSyahadah: m.waktuKaderisasi || '',
        statusPenugasan: 'Belum Ditugaskan',
      }));

    return [...pesertaList, ...memberLulusRows];
  }, [pesertaList, members]);

  const filteredSyahadahPeserta = useMemo(() => {
    return syahadahCandidates.filter((p) => {
      const matchDiklat =
        syahadahFilterDiklat === 'Semua' || p.diklatId === syahadahFilterDiklat;
      const matchStatus =
        syahadahFilterStatus === 'Semua' || p.statusKelulusan === syahadahFilterStatus;
      return matchDiklat && matchStatus;
    });
  }, [syahadahCandidates, syahadahFilterDiklat, syahadahFilterStatus]);

  const graduatedVisibleCount = useMemo(
    () => filteredSyahadahPeserta.filter((p) => p.statusKelulusan === 'Lulus').length,
    [filteredSyahadahPeserta]
  );

  // 4. Penugasan & Follow-Up Kader (Lulusan Diklat + Kader Terkader dari Menu Anggota)
  const followUpRows = useMemo(() => {
    const rows: {
      key: string;
      pesertaDocId?: string;
      manualDocId?: string;
      memberId?: string;
      nama: string;
      nia: string;
      organisasi: 'IPNU' | 'IPPNU';
      jenjang: FormalJenjang;
      asalPimpinan: string;
      diklatAsal: string;
      rekomendasi: string;
      statusPenugasan: StatusPenugasan;
      unitPenugasan: string;
      jabatanPenugasan: string;
      catatanTindakLanjut: string;
    }[] = [];

    const coveredMemberIds = new Set<string>();

    // First: Graduates recorded via Diklat Pesertas
    pesertaList
      .filter((p) => p.statusKelulusan === 'Lulus')
      .forEach((p) => {
        if (p.memberId) coveredMemberIds.add(p.memberId);
        const detail = JENJANG_DETAILS[p.jenjang];
        rows.push({
          key: `peserta-${p.id}`,
          pesertaDocId: p.id,
          memberId: p.memberId,
          nama: p.namaPeserta,
          nia: p.nia || '-',
          organisasi: p.organisasi,
          jenjang: p.jenjang,
          asalPimpinan: p.asalPimpinan,
          diklatAsal: p.diklatNama,
          rekomendasi: detail.followUpRoles[0],
          statusPenugasan: p.statusPenugasan || 'Belum Ditugaskan',
          unitPenugasan: p.unitPenugasan || detail.targetUnit,
          jabatanPenugasan: p.jabatanPenugasan || '-',
          catatanTindakLanjut: p.catatanTindakLanjut || '',
        });
      });

    // Second: Graduated members from Menu Anggota not yet in a Diklat record
    members
      .filter((m) => m.jenjangKaderisasi !== 'Belum Kaderisasi' && !coveredMemberIds.has(m.id))
      .forEach((m) => {
        const jenjang = m.jenjangKaderisasi as FormalJenjang;
        const detail = JENJANG_DETAILS[jenjang];
        const manual = manualPenugasan.find((pm) => pm.memberId === m.id);
        rows.push({
          key: `member-${m.id}`,
          manualDocId: manual?.id,
          memberId: m.id,
          nama: m.namaLengkap,
          nia: m.nomorIndukAnggota,
          organisasi: m.organisasi,
          jenjang,
          asalPimpinan: m.namaSekolah || m.statusPimpinan,
          diklatAsal: m.tempatKaderisasi || 'Data Profil Anggota',
          rekomendasi: detail.followUpRoles[0],
          statusPenugasan: manual?.statusPenugasan || 'Belum Ditugaskan',
          unitPenugasan: manual?.unitPenugasan || detail.targetUnit,
          jabatanPenugasan: manual?.jabatanPenugasan || '-',
          catatanTindakLanjut: manual?.catatanTindakLanjut || '',
        });
      });

    return rows.filter((r) => {
      const matchJenjang =
        penugasanFilterJenjang === 'Semua' || r.jenjang === penugasanFilterJenjang;
      const matchStatus =
        penugasanFilterStatus === 'Semua' || r.statusPenugasan === penugasanFilterStatus;
      return matchJenjang && matchStatus;
    });
  }, [pesertaList, members, manualPenugasan, penugasanFilterJenjang, penugasanFilterStatus]);

  // Handlers
  const openCreateDiklat = () => {
    setEditingDiklatId(null);
    setDiklatForm({
      namaDiklat: '',
      jenjang: 'MAKESTA',
      penyelenggara: 'PC IPNU-IPPNU Kabupaten Cirebon',
      tanggal: new Date().toISOString().slice(0, 10),
      waktu: '08:00 WIB',
      lokasi: '',
      instruktur: '',
      kuota: 60,
      status: 'Akan Datang',
      linkedAgendaId: '',
      catatan: '',
    });
    setIsDiklatModalOpen(true);
  };

  const openEditDiklat = (d: DiklatEvent) => {
    setEditingDiklatId(d.id);
    setDiklatForm({
      namaDiklat: d.namaDiklat,
      jenjang: d.jenjang,
      penyelenggara: d.penyelenggara,
      tanggal: d.tanggal,
      waktu: d.waktu || '08:00 WIB',
      lokasi: d.lokasi,
      instruktur: d.instruktur,
      kuota: d.kuota || 60,
      status: d.status,
      linkedAgendaId: d.linkedAgendaId || '',
      catatan: d.catatan || '',
    });
    setIsDiklatModalOpen(true);
  };

  const handleSaveDiklat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Perubahan data diklat hanya diizinkan untuk Admin/Developer.', 'error');
      return;
    }
    if (!diklatForm.namaDiklat.trim() || !diklatForm.lokasi.trim()) {
      showToast('Nama diklat dan lokasi wajib diisi.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      if (editingDiklatId) {
        await updateDoc(doc(db, 'kaderisasi', editingDiklatId), {
          ...diklatForm,
          updatedAt: new Date().toISOString(),
        });
        showToast('Data diklat berhasil diperbarui.', 'success');
      } else {
        const ref = await addDoc(collection(db, 'kaderisasi'), {
          type: 'diklat',
          ...diklatForm,
          createdAt: new Date().toISOString(),
          createdBy: user?.uid || null,
        });
        setSelectedDiklatId(ref.id);
        showToast('Kegiatan diklat berhasil disimpan.', 'success');
      }
      setIsDiklatModalOpen(false);
    } catch (error: any) {
      console.error(error);
      showToast('Gagal menyimpan data diklat: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteDiklat = async (id: string) => {
    if (!canEditDatabase) return;
    try {
      await deleteDoc(doc(db, 'kaderisasi', id));
      showToast('Kegiatan diklat dihapus.', 'success');
    } catch (error: any) {
      showToast('Gagal menghapus diklat: ' + error.message, 'error');
    }
  };

  const handleSelectMemberForPeserta = (memberId: string) => {
    const found = members.find((m) => m.id === memberId);
    if (found) {
      setPesertaForm({
        memberId: found.id,
        namaPeserta: found.namaLengkap,
        nia: found.nomorIndukAnggota,
        organisasi: found.organisasi,
        asalPimpinan: found.namaSekolah || found.statusPimpinan,
      });
    } else {
      setPesertaForm((prev) => ({ ...prev, memberId: '' }));
    }
  };

  const handleAddPeserta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase) {
      showToast('Pendaftaran peserta oleh sistem hanya untuk Admin/Developer.', 'error');
      return;
    }
    if (!activeDiklat) {
      showToast('Pilih kegiatan diklat terlebih dahulu.', 'error');
      return;
    }
    if (!pesertaForm.namaPeserta.trim()) {
      showToast('Nama peserta wajib diisi.', 'error');
      return;
    }

    const alreadyRegistered = activeDiklatPeserta.some(
      (p) =>
        (pesertaForm.memberId && p.memberId === pesertaForm.memberId) ||
        p.namaPeserta.toLowerCase() === pesertaForm.namaPeserta.trim().toLowerCase()
    );
    if (alreadyRegistered) {
      showToast('Peserta ini sudah terdaftar pada diklat yang dipilih.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      await addDoc(collection(db, 'kaderisasi'), {
        type: 'peserta',
        diklatId: activeDiklat.id,
        diklatNama: activeDiklat.namaDiklat,
        jenjang: activeDiklat.jenjang,
        memberId: pesertaForm.memberId || '',
        namaPeserta: pesertaForm.namaPeserta.trim(),
        nia: pesertaForm.nia.trim() || '-',
        organisasi: pesertaForm.organisasi,
        asalPimpinan: pesertaForm.asalPimpinan.trim() || 'Utusan Pimpinan',
        hadir: true,
        statusKelulusan: 'Belum Lulus',
        predikat: 'Baik',
        nomorSyahadah: '',
        statusPenugasan: 'Belum Ditugaskan',
        createdAt: new Date().toISOString(),
      });
      setIsPesertaModalOpen(false);
      setPesertaForm({
        memberId: '',
        namaPeserta: '',
        nia: '',
        organisasi: 'IPNU',
        asalPimpinan: '',
      });
      showToast('Peserta diklat berhasil didaftarkan.', 'success');
    } catch (error: any) {
      showToast('Gagal mendaftarkan peserta: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleHadir = async (peserta: DiklatPeserta) => {
    if (!canEditDatabase) return;
    try {
      await updateDoc(doc(db, 'kaderisasi', peserta.id), {
        hadir: !peserta.hadir,
      });
    } catch (error: any) {
      showToast('Gagal memperbarui kehadiran: ' + error.message, 'error');
    }
  };

  const openKelulusanModal = (peserta: DiklatPeserta) => {
    const existingGradCount = pesertaList.filter(
      (p) => p.jenjang === peserta.jenjang && p.nomorSyahadah
    ).length;
    const diklat = diklatList.find((d) => d.id === peserta.diklatId);
    const autoNo =
      peserta.nomorSyahadah ||
      generateSyahadahNumber(peserta.jenjang, existingGradCount + 1, diklat?.tanggal);

    setEditingKelulusan(peserta);
    setKelulusanForm({
      statusKelulusan: peserta.statusKelulusan === 'Belum Lulus' ? 'Lulus' : peserta.statusKelulusan,
      predikat: peserta.predikat || 'Sangat Baik',
      nomorSyahadah: autoNo,
    });
  };

  const handleSaveKelulusan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase || !editingKelulusan) return;
    if (editingKelulusan.id.startsWith('member-')) {
      showToast('Data anggota ini belum terdaftar sebagai peserta diklat. Tambahkan melalui tab Manajemen Diklat terlebih dahulu.', 'info');
      setEditingKelulusan(null);
      return;
    }
    setIsSaving(true);
    try {
      const issuedDate = new Date().toISOString().slice(0, 10);
      const finalNomor =
        kelulusanForm.statusKelulusan === 'Lulus'
          ? kelulusanForm.nomorSyahadah.trim() ||
            generateSyahadahNumber(editingKelulusan.jenjang, pesertaList.length + 1)
          : '';

      await updateDoc(doc(db, 'kaderisasi', editingKelulusan.id), {
        statusKelulusan: kelulusanForm.statusKelulusan,
        predikat: kelulusanForm.predikat,
        nomorSyahadah: finalNomor,
        tanggalSyahadah: kelulusanForm.statusKelulusan === 'Lulus' ? issuedDate : '',
      });

      // Automatically sync graduated level back to Member profile in Menu Anggota
      if (kelulusanForm.statusKelulusan === 'Lulus' && editingKelulusan.memberId) {
        const diklat = diklatList.find((d) => d.id === editingKelulusan.diklatId);
        const keyLower = editingKelulusan.jenjang.toLowerCase();
        const placeText = diklat
          ? `${diklat.namaDiklat} (${diklat.lokasi})`
          : editingKelulusan.diklatNama;
        const targetMember = members.find((m) => m.id === editingKelulusan.memberId);
        const placeValue = targetMember?.isEncrypted
          ? encryptData(placeText).encrypted
          : placeText;

        await updateDoc(doc(db, 'members', editingKelulusan.memberId), {
          jenjangKaderisasi: editingKelulusan.jenjang,
          waktuKaderisasi: diklat?.tanggal || issuedDate,
          tempatKaderisasi: placeValue,
          [`riwayatKaderisasi.${keyLower}`]: {
            diikuti: true,
            waktu: diklat?.tanggal || issuedDate,
            tempat: placeText,
          },
          updatedAt: new Date().toISOString(),
        });
      }

      setEditingKelulusan(null);
      showToast(
        kelulusanForm.statusKelulusan === 'Lulus'
          ? 'Kelulusan & Nomor Syahadah berhasil diterbitkan.'
          : 'Status kelulusan peserta diperbarui.',
        'success'
      );
    } catch (error: any) {
      showToast('Gagal menyimpan kelulusan: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const buildSyahadahPayload = (
    peserta: DiklatPeserta,
    allGraduates: DiklatPeserta[],
    allDiklats: DiklatEvent[]
  ): SyahadahPayload => {
    const diklat = allDiklats.find((d) => d.id === peserta.diklatId);
    const sameJenjangGraduates = allGraduates.filter((p) => p.jenjang === peserta.jenjang);
    const seqIdx = sameJenjangGraduates.findIndex((p) => p.id === peserta.id);
    const fallbackSeq = seqIdx >= 0 ? seqIdx + 1 : sameJenjangGraduates.length + 1;

    return {
      nomorSyahadah:
        peserta.nomorSyahadah ||
        generateSyahadahNumber(peserta.jenjang, Math.max(1, fallbackSeq), diklat?.tanggal),
      namaPeserta: peserta.namaPeserta,
      nia: peserta.nia,
      organisasi: peserta.organisasi,
      asalPimpinan: peserta.asalPimpinan,
      jenjang: peserta.jenjang,
      namaDiklat: diklat?.namaDiklat || peserta.diklatNama || `Diklat ${peserta.jenjang}`,
      penyelenggara: diklat?.penyelenggara || 'PC IPNU-IPPNU Kabupaten Cirebon',
      tanggalDiklat:
        diklat?.tanggal ||
        peserta.tanggalSyahadah ||
        new Date().toISOString().slice(0, 10),
      lokasiDiklat: diklat?.lokasi || 'Kabupaten Cirebon',
      predikat: peserta.predikat || 'Baik',
      instruktur: diklat?.instruktur || 'Tim Instruktur PC IPNU-IPPNU',
      tanggalTerbit: (() => {
        if (!peserta.tanggalSyahadah) return undefined;
        const parsed = new Date(peserta.tanggalSyahadah);
        if (Number.isNaN(parsed.getTime())) return undefined;
        return parsed.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
      })(),
    };
  };

  const handlePrintSyahadah = (peserta: DiklatPeserta) => {
    const allGraduates = syahadahCandidates.filter((p) => p.statusKelulusan === 'Lulus');
    const payload = buildSyahadahPayload(peserta, allGraduates, diklatList);
    generateSyahadahPDF(payload);
    showToast(`Syahadah PDF untuk ${peserta.namaPeserta} berhasil diekspor.`, 'success');
  };

  const handleExportAllGraduatedSyahadah = async () => {
    setIsExportingBatch(true);
    try {
      let combinedGraduates: DiklatPeserta[] = [];

      if (isPKOrAbove(role)) {
        const kaderisasiSnap = await getDocs(
          query(collection(db, 'kaderisasi'), where('statusKelulusan', '==', 'Lulus'), limit(500))
        );

        const graduatesFromKaderisasi: DiklatPeserta[] = kaderisasiSnap.docs.map((d) => {
          const data = d.data() as any;
          const normJenjang = normalizeMemberJenjang({ jenjangKaderisasi: data.jenjang });
          return {
            id: d.id,
            type: 'peserta',
            diklatId: data.diklatId || '',
            diklatNama: data.diklatNama || data.namaDiklat || 'Diklat Kaderisasi',
            jenjang: normJenjang === 'Belum Kaderisasi' ? 'MAKESTA' : normJenjang,
            memberId: data.memberId || '',
            namaPeserta: data.namaPeserta || data.namaLengkap || data.nama || 'Tanpa Nama',
            nia: data.nia || data.nomorIndukAnggota || '-',
            organisasi: data.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
            asalPimpinan: data.asalPimpinan || data.pimpinan || 'Utusan Pimpinan',
            hadir: data.hadir ?? true,
            statusKelulusan: 'Lulus',
            predikat: data.predikat || 'Baik',
            nomorSyahadah: data.nomorSyahadah || '',
            tanggalSyahadah: data.tanggalSyahadah || '',
            statusPenugasan: data.statusPenugasan || 'Belum Ditugaskan',
          };
        });

        const coveredMemberIds = new Set(
          graduatesFromKaderisasi.map((p) => p.memberId).filter(Boolean) as string[]
        );

        const membersSnap = await getDocs(
          query(collection(db, 'members'), where('statusKelulusan', '==', 'Lulus'), limit(500))
        );

        const graduatesFromMembers: DiklatPeserta[] = membersSnap.docs
          .filter((d) => !coveredMemberIds.has(d.id))
          .map((d) => {
            const m = decryptMemberRecord(d.id, d.data());
            return {
              id: `member-${m.id}`,
              type: 'peserta',
              diklatId: '',
              diklatNama: m.tempatKaderisasi || 'Diklat Kaderisasi Resmi',
              jenjang:
                m.jenjangKaderisasi === 'Belum Kaderisasi' ? 'MAKESTA' : m.jenjangKaderisasi,
              memberId: m.id,
              namaPeserta: m.namaLengkap,
              nia: m.nomorIndukAnggota,
              organisasi: m.organisasi,
              asalPimpinan: m.namaSekolah || m.statusPimpinan,
              hadir: true,
              statusKelulusan: 'Lulus',
              predikat: 'Baik',
              nomorSyahadah: '',
              tanggalSyahadah: m.waktuKaderisasi || '',
              statusPenugasan: 'Belum Ditugaskan',
            };
          });

        combinedGraduates = [...graduatesFromKaderisasi, ...graduatesFromMembers];
      } else {
        // Non-PK roles only export their own authorized graduate records already loaded in memory
        combinedGraduates = syahadahCandidates.filter((p) => p.statusKelulusan === 'Lulus');
      }

      combinedGraduates = combinedGraduates
        .filter(
          (p) => syahadahFilterDiklat === 'Semua' || p.diklatId === syahadahFilterDiklat
        )
        .sort((a, b) => a.namaPeserta.localeCompare(b.namaPeserta));

      if (combinedGraduates.length === 0) {
        showToast(
          'Belum ada kader dengan status kelulusan "Lulus" di Firestore untuk filter ini.',
          'info'
        );
        return;
      }

      const payloads = combinedGraduates.map((p) =>
        buildSyahadahPayload(p, combinedGraduates, diklatList)
      );

      const selectedDiklat = diklatList.find((d) => d.id === syahadahFilterDiklat);
      const customFileName = selectedDiklat
        ? `Syahadah_${selectedDiklat.jenjang}_${selectedDiklat.namaDiklat
            .replace(/[^a-zA-Z0-9]+/g, '_')
            .replace(/^_|_$/g, '')}.pdf`
        : undefined;

      const exportedCount = generateBatchSyahadahPDF(payloads, customFileName);
      showToast(
        `${exportedCount} sertifikat Syahadah kader berstatus Lulus berhasil diekspor ke PDF.`,
        'success'
      );
    } catch (error: any) {
      try {
        handleFirestoreError(error, OperationType.GET, 'kaderisasi', auth);
      } catch (formatted: any) {
        let msg = 'Gagal mengekspor Syahadah dari Firestore.';
        try {
          const parsed = JSON.parse(formatted.message);
          if (parsed.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // keep fallback message
        }
        showToast(msg, 'error');
      }
    } finally {
      setIsExportingBatch(false);
    }
  };

  const handleSaveFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDatabase || !editingFollowUp) return;
    setIsSaving(true);
    try {
      if (editingFollowUp.pesertaDocId) {
        await updateDoc(doc(db, 'kaderisasi', editingFollowUp.pesertaDocId), {
          statusPenugasan: editingFollowUp.statusPenugasan,
          unitPenugasan: editingFollowUp.unitPenugasan,
          jabatanPenugasan: editingFollowUp.jabatanPenugasan,
          catatanTindakLanjut: editingFollowUp.catatanTindakLanjut,
        });
      } else if (editingFollowUp.manualDocId) {
        await updateDoc(doc(db, 'kaderisasi', editingFollowUp.manualDocId), {
          statusPenugasan: editingFollowUp.statusPenugasan,
          unitPenugasan: editingFollowUp.unitPenugasan,
          jabatanPenugasan: editingFollowUp.jabatanPenugasan,
          catatanTindakLanjut: editingFollowUp.catatanTindakLanjut,
          updatedAt: new Date().toISOString(),
        });
      } else if (editingFollowUp.memberId) {
        await addDoc(collection(db, 'kaderisasi'), {
          type: 'penugasan',
          memberId: editingFollowUp.memberId,
          jenjang: editingFollowUp.jenjang,
          statusPenugasan: editingFollowUp.statusPenugasan,
          unitPenugasan: editingFollowUp.unitPenugasan,
          jabatanPenugasan: editingFollowUp.jabatanPenugasan,
          catatanTindakLanjut: editingFollowUp.catatanTindakLanjut,
          updatedAt: new Date().toISOString(),
        });
      }
      setEditingFollowUp(null);
      showToast('Penugasan & tindak lanjut kader berhasil disimpan.', 'success');
    } catch (error: any) {
      showToast('Gagal menyimpan tindak lanjut: ' + error.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const saveLinktreeConfigToFirestore = async (
    nextConfig: KaderisasiLinktreeConfig
  ): Promise<boolean> => {
    if (!canEditDatabase || !user?.uid) {
      showToast('Hanya Admin/Developer yang dapat memperbarui Hub Linktree resmi.', 'error');
      return false;
    }
    try {
      const payload = buildFirestoreLinktreePayload(nextConfig, user.uid);
      await setDoc(doc(db, LINKTREE_DOC_PATH, LINKTREE_DOC_ID), payload);
      const savedConfig = normalizeLinktreeConfig(payload);
      setLinktreeConfig(savedConfig);
      safeLocalStorage.setItem(LINKTREE_STORAGE_KEY, JSON.stringify(savedConfig));
      return true;
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          OperationType.WRITE,
          `${LINKTREE_DOC_PATH}/${LINKTREE_DOC_ID}`,
          auth
        );
      } catch (formatted: any) {
        let msg = 'Gagal menyimpan pembaruan ke Linktree Kaderisasi.';
        try {
          const parsed = JSON.parse(formatted.message);
          if (parsed.userFriendlyMessage) msg = parsed.userFriendlyMessage;
        } catch {
          // keep fallback
        }
        showToast(msg, 'error');
      }
      return false;
    }
  };

  const openPublishDiklatToLinktree = (diklat: DiklatEvent) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://caruban.app';
    const existingDirect = linktreeConfig.links.find(
      (l) => l.linkedDiklatId === diklat.id
    );
    const defaultUrl =
      existingDirect?.url ||
      (diklat.linkedAgendaId
        ? `${origin}/presensi/public/${diklat.linkedAgendaId}`
        : '');
    setPublishForm({
      label: existingDirect?.label || `[${diklat.jenjang}] Daftar: ${diklat.namaDiklat}`,
      url: defaultUrl,
      description:
        existingDirect?.description ||
        [diklat.tanggal, diklat.lokasi, diklat.penyelenggara]
          .filter(Boolean)
          .join(' · '),
      category: existingDirect?.category || 'Pendaftaran',
    });
    setPublishModalDiklat(diklat);
  };

  const handleConfirmPublishToLinktree = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publishModalDiklat) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://caruban.app';
    const normalizedUrl = normalizeUrlInput(publishForm.url, origin);
    if (!isSafeExternalUrl(normalizedUrl)) {
      showToast('Masukkan URL tautan yang valid (contoh: https://forms.gle/...).', 'error');
      return;
    }
    setIsPublishingLinktree(true);
    try {
      const item = buildLinktreeItemFromDiklat({
        diklat: publishModalDiklat,
        url: normalizedUrl,
        label: publishForm.label,
        description: publishForm.description,
        category: publishForm.category,
      });
      const { nextConfig, mode } = upsertLinkInConfig(linktreeConfig, item);
      const ok = await saveLinktreeConfigToFirestore(nextConfig);
      if (ok) {
        showToast(
          mode === 'updated'
            ? 'Tautan Diklat di Hub Linktree berhasil diperbarui.'
            : 'Diklat berhasil diterbitkan ke Hub Linktree Kaderisasi.',
          'success'
        );
        setPublishModalDiklat(null);
      }
    } finally {
      setIsPublishingLinktree(false);
    }
  };

  const handleCopyLinkUrl = async (url: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast(
        label ? `Tautan "${label}" berhasil disalin.` : 'Tautan berhasil disalin.',
        'success'
      );
    } catch {
      showToast('Gagal menyalin tautan.', 'error');
    }
  };

  const handleCopyWhatsappBroadcast = async (
    diklat?: DiklatEvent,
    sectionLabel?: string
  ) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://caruban.app';
    const text = buildKaderisasiWhatsappShareText({
      config: linktreeConfig,
      hubUrl: `${origin}/kaderisasi?tab=linktree`,
      diklat,
      sectionLabel,
    });
    try {
      await navigator.clipboard.writeText(text);
      showToast('Info & tautan Linktree siap dibagikan ke WhatsApp!', 'success');
    } catch {
      showToast('Gagal menyalin pesan WhatsApp.', 'error');
    }
  };

  const subMenus: { id: SubMenuTab; label: string; shortLabel: string; icon: any }[] = [
    { id: 'statistik', label: 'Statistik & Jenjang Kader', shortLabel: 'Statistik & Jenjang', icon: TrendingUp },
    { id: 'diklat', label: 'Manajemen Diklat & Pelatihan', shortLabel: 'Manajemen Diklat', icon: Calendar },
    { id: 'syahadah', label: 'Kelulusan & Syahadah', shortLabel: 'Syahadah', icon: Award },
    { id: 'penugasan', label: 'Penugasan & Follow-Up Kader', shortLabel: 'Follow-Up Kader', icon: Compass },
    { id: 'linktree', label: 'Linktree Kaderisasi', shortLabel: 'Linktree', icon: Link2 },
  ];

  return (
    <div className="text-[var(--text-main)] font-sans">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header */}
        <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-semibold text-emerald-500">
              Jalur Kader Formal IPNU–IPPNU
            </p>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight leading-tight text-balance">
              Kaderisasi Berjenjang
            </h1>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Pemantauan jenjang formal MAKESTA → LAKMUD → LAKUT → LAKNAS, pengelolaan diklat, penerbitan syahadah, dan tindak lanjut penugasan kader.
            </p>
          </div>

          {/* Connected Cross-Menu Shortcuts (Anti-Duplication Links) */}
          <PageHeaderToolbar label="Pintasan Menu Kaderisasi">
            <HeaderIconLink
              to="/anggota"
              icon={<Users size={17} />}
              label="Biodata Anggota & Kader"
              tone="emerald"
            />
            <HeaderIconLink
              to="/perpustakaan"
              icon={<BookOpen size={17} />}
              label="Modul Materi Perpustakaan"
              tone="emerald"
            />
            <HeaderIconLink
              to="/presensi"
              icon={<QrCode size={17} />}
              label="Presensi QR Pertemuan"
              tone="emerald"
            />
            <HeaderIconButton
              icon={<Link2 size={17} />}
              label="Hub Linktree Kaderisasi"
              tone={activeTab === 'linktree' ? 'primary-emerald' : 'emerald'}
              badge={activeLinktreeCount}
              active={activeTab === 'linktree'}
              onClick={() => handleChangeTab('linktree')}
            />
          </PageHeaderToolbar>
        </header>

        {!canEditDatabase && (
          <ReadOnlyBanner role={role} moduleName="Jalur Kader Formal" />
        )}

        {/* 5 Focused Sub-Menu Navigation */}
        <nav
          aria-label="Sub-menu Kaderisasi Formal"
          className="flex items-center gap-6 border-b border-[var(--border-main)] overflow-x-auto no-scrollbar"
        >
          {subMenus.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleChangeTab(tab.id)}
                className={cn(
                  'pb-2.5 text-xs font-bold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 -mb-[1px] cursor-pointer shrink-0',
                  isActive
                    ? 'border-emerald-500 text-[var(--text-main)]'
                    : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                )}
              >
                <Icon size={14} className="shrink-0" />
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* SUB-MENU 1: STATISTIK & JENJANG KADER */}
        {activeTab === 'statistik' && (
          <div className="space-y-6">
            {/* 4 Formal Progression Cards + Total */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {JENJANG_SEQUENCE.map((code, idx) => {
                const detail = JENJANG_DETAILS[code];
                const count = jenjangStats.counts[code];
                const pct =
                  jenjangStats.total > 0
                    ? Math.round((count / jenjangStats.total) * 100)
                    : 0;

                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() =>
                      setStatFilterJenjang(statFilterJenjang === code ? 'Semua' : code)
                    }
                    className={cn(
                      'text-left p-5 rounded-2xl bg-[var(--bg-card)] border transition-all',
                      statFilterJenjang === code
                        ? 'border-emerald-500 ring-1 ring-emerald-500/40'
                        : 'border-[var(--border-main)] hover:border-emerald-500/40'
                    )}
                  >
                    <div className="flex items-center justify-between text-xs text-[var(--text-muted)] mb-2">
                      <span>
                        0{idx + 1}. {detail.levelLabel}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        {pct}%
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <h2 className="text-xl font-black tracking-tight text-[var(--text-main)]">
                        {detail.code}
                      </h2>
                      <span className="text-3xl font-black font-mono tabular-nums text-emerald-500">
                        {count}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[var(--text-main)] mt-1">
                      {detail.fullName}
                    </p>
                    <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">
                      {detail.tingkat}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Chart & Ringkasan Pipeline */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 p-5 sm:p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 className="text-base font-bold text-[var(--text-main)]">
                      Sebaran Kader Berdasarkan Jenjang Formal
                    </h3>
                    <p className="text-xs text-[var(--text-muted)]">
                      Tersinkronisasi langsung dengan data profil pada Menu Anggota ({jenjangStats.total} kader terdata)
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums font-semibold text-emerald-500">
                    {jenjangStats.totalTerkader} Terkader · {jenjangStats.counts['Belum Kaderisasi']} Belum Diklat
                  </span>
                </div>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={jenjangStats.chartData}
                      margin={{ top: 8, right: 16, left: -16, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                      <XAxis
                        dataKey="jenjang"
                        tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 600 }}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fill: '#94a3b8', fontSize: 11 }}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0f172a',
                          borderColor: '#334155',
                          borderRadius: '12px',
                          fontSize: '12px',
                          color: '#f8fafc',
                        }}
                      />
                      <Bar dataKey="jumlah" name="Jumlah Kader" radius={[8, 8, 0, 0]}>
                        {jenjangStats.chartData.map((entry) => (
                          <Cell
                            key={entry.jenjang}
                            fill={
                              JENJANG_CHART_COLORS[
                                entry.jenjang as FormalJenjang | 'Belum Kaderisasi'
                              ]
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Alur Penjenjangan Formal & Modul Resmi */}
              <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] flex flex-col justify-between space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[var(--text-main)] mb-3">
                    Alur Pengkaderan & Bahan Ajar
                  </h3>
                  <div className="space-y-3 text-xs">
                    {JENJANG_SEQUENCE.map((code) => {
                      const d = JENJANG_DETAILS[code];
                      return (
                        <div
                          key={code}
                          className="pb-2.5 border-b border-[var(--border-main)] last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between font-bold text-[var(--text-main)]">
                            <span>
                              {d.code} — {d.fullName}
                            </span>
                            <span className="font-mono tabular-nums text-emerald-500">
                              {jenjangStats.counts[code]}
                            </span>
                          </div>
                          <p className="text-[var(--text-muted)] mt-0.5 leading-relaxed">
                            {d.summary}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-[var(--border-main)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[var(--text-main)] flex items-center gap-1.5">
                      <Link2 size={13} className="text-emerald-500 shrink-0" />
                      <span>
                        Linktree Terkait ({statFilterJenjang === 'Semua' ? 'Semua Jenjang' : statFilterJenjang})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleChangeTab('linktree')}
                      className="text-[11px] font-semibold text-emerald-500 hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Kelola Linktree →
                    </button>
                  </div>

                  {statLinktreeLinks.length === 0 ? (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Belum ada tautan aktif di Linktree Kaderisasi untuk filter ini.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {statLinktreeLinks.slice(0, 3).map((linkItem) => (
                        <a
                          key={linkItem.id}
                          href={linkItem.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-xs transition-colors group"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-[var(--text-main)] truncate group-hover:text-emerald-500 transition-colors">
                              {linkItem.label}
                            </p>
                            <p className="text-[10px] text-[var(--text-muted)] truncate">
                              {linkItem.category}
                              {linkItem.jenjang && linkItem.jenjang !== 'Semua' ? ` · ${linkItem.jenjang}` : ''}
                            </p>
                          </div>
                          <ExternalLink size={13} className="text-[var(--text-muted)] group-hover:text-emerald-500 shrink-0" />
                        </a>
                      ))}
                    </div>
                  )}

                  <Link
                    to="/perpustakaan"
                    className="w-full py-2 px-3 rounded-xl bg-emerald-600/10 border border-emerald-500/30 text-emerald-500 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-600/20 transition-colors flex items-center justify-center gap-2"
                  >
                    <BookOpen size={14} />
                    Unduh Modul Aswaja & Ke-NU-an di Perpustakaan
                  </Link>
                </div>
              </div>
            </div>

            {/* Tabel Tracking Kader per Jenjang */}
            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-[var(--border-main)] flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['Semua', ...JENJANG_SEQUENCE, 'Belum Kaderisasi'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setStatFilterJenjang(lvl)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap',
                        statFilterJenjang === lvl
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--bg-app)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>

                <div className="relative w-full md:w-72">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <input
                    type="text"
                    value={statSearch}
                    onChange={(e) => setStatSearch(e.target.value)}
                    placeholder="Cari nama, NIA, atau pimpinan..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl py-2 pl-8 pr-3 text-xs text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-main)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-app)]/50">
                      <th className="py-3 px-4">Nama Kader</th>
                      <th className="py-3 px-4">NIA</th>
                      <th className="py-3 px-4">Org</th>
                      <th className="py-3 px-4">Asal Pimpinan / Sekolah</th>
                      <th className="py-3 px-4">Jenjang Terakhir</th>
                      <th className="py-3 px-4">Riwayat Pelaksanaan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)] text-xs">
                    {loading ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                          Memuat rekap jenjang kader dari Menu Anggota...
                        </td>
                      </tr>
                    ) : filteredStatMembers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                          Tidak ada kader ditemukan pada filter jenjang ini. Data kader dikelola melalui{' '}
                          <Link to="/anggota" className="text-emerald-400 underline">
                            Menu Anggota
                          </Link>
                          .
                        </td>
                      </tr>
                    ) : (
                      filteredStatMembers.slice(0, 50).map((m) => (
                        <tr
                          key={m.id}
                          className="hover:bg-[var(--bg-app)]/40 transition-colors"
                        >
                          <td className="py-3 px-4 font-bold text-[var(--text-main)]">
                            {m.namaLengkap}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[var(--text-muted)]">
                            {m.nomorIndukAnggota}
                          </td>
                          <td className="py-3 px-4 font-semibold">{m.organisasi}</td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">
                            {m.namaSekolah || m.statusPimpinan}
                          </td>
                          <td className="py-3 px-4 font-bold text-emerald-400">
                            {m.jenjangKaderisasi}
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">
                            {[m.tempatKaderisasi, m.waktuKaderisasi].filter(Boolean).join(' · ') || '-'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {filteredStatMembers.length > 50 && (
                <div className="px-4 py-3 border-t border-[var(--border-main)] text-xs text-[var(--text-muted)] flex items-center justify-between">
                  <span>Menampilkan 50 dari {filteredStatMembers.length} kader.</span>
                  <Link to="/anggota" className="text-emerald-400 font-semibold hover:underline">
                    Lihat Lengkap di Menu Anggota
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}

        {/* SUB-MENU 2: MANAJEMEN DIKLAT & PELATIHAN */}
        {activeTab === 'diklat' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  Daftar Kegiatan & Riwayat Diklat Kaderisasi
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Pusat pencatatan penyelenggaraan Makesta, Lakmud, Lakut, Laknas, pendaftaran peserta, dan daftar hadir.
                </p>
              </div>
              {canEditDatabase && (
                <button
                  type="button"
                  onClick={openCreateDiklat}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <Plus size={15} />
                  Catat Diklat Baru
                </button>
              )}
            </div>

            {diklatList.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] text-center space-y-3">
                <GraduationCap size={32} className="mx-auto text-emerald-500/70" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-[var(--text-main)]">
                    Belum ada kegiatan diklat kaderisasi tercatat
                  </p>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    Tambahkan jadwal atau arsip penyelenggaraan Makesta, Lakmud, Lakut, maupun Laknas untuk mulai mendaftarkan peserta dan menerbitkan syahadah.
                  </p>
                </div>
                {canEditDatabase && (
                  <button
                    type="button"
                    onClick={openCreateDiklat}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition-colors inline-flex items-center gap-1.5"
                  >
                    <Plus size={14} /> Buat Diklat Pertama
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Diklat List */}
                <div className="lg:col-span-5 space-y-3">
                  {diklatList.map((d) => {
                    const countPeserta = pesertaList.filter((p) => p.diklatId === d.id).length;
                    const isSelected = d.id === selectedDiklatId;
                    return (
                      <div
                        key={d.id}
                        onClick={() => setSelectedDiklatId(d.id)}
                        className={cn(
                          'p-4 rounded-2xl bg-[var(--bg-card)] border cursor-pointer transition-all space-y-2',
                          isSelected
                            ? 'border-emerald-500 ring-1 ring-emerald-500/40'
                            : 'border-[var(--border-main)] hover:border-emerald-500/40'
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-emerald-400">{d.jenjang}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{d.tanggal}</span>
                            <span aria-hidden="true">·</span>
                            <span>{d.status}</span>
                          </div>
                          {canEditDatabase && (
                            <div
                              className="flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => openEditDiklat(d)}
                                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-emerald-400 hover:bg-[var(--bg-app)]"
                                title="Edit Diklat"
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteDiklat(d.id)}
                                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-[var(--bg-app)]"
                                title="Hapus Diklat"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-[var(--text-main)] leading-snug">
                          {d.namaDiklat}
                        </h3>

                        <div className="text-xs text-[var(--text-muted)] space-y-1">
                          <p className="flex items-center gap-1.5">
                            <MapPin size={12} className="shrink-0" />
                            <span className="truncate">{d.lokasi}</span>
                          </p>
                          <p className="flex items-center justify-between gap-2">
                            <span className="truncate">Instruktur: {d.instruktur || '-'}</span>
                            <span className="font-mono tabular-nums font-semibold text-[var(--text-main)] shrink-0">
                              {countPeserta}/{d.kuota || 60} peserta
                            </span>
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Right Column: Selected Diklat Details, Registration & Attendance */}
                <div className="lg:col-span-7 space-y-4">
                  {activeDiklat && (
                    <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[var(--border-main)]">
                        <div>
                          <div className="text-xs text-emerald-400 font-semibold mb-1">
                            {activeDiklat.jenjang} · {activeDiklat.penyelenggara} · {activeDiklat.status}
                          </div>
                          <h3 className="text-xl font-black text-[var(--text-main)]">
                            {activeDiklat.namaDiklat}
                          </h3>
                          <p className="text-xs text-[var(--text-muted)] mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="inline-flex items-center gap-1">
                              <Clock size={12} /> {activeDiklat.tanggal} {activeDiklat.waktu || ''}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} /> {activeDiklat.lokasi}
                            </span>
                          </p>
                          {activeDiklat.instruktur && (
                            <p className="text-xs text-[var(--text-muted)] mt-1">
                              Instruktur / Fasilitator: <strong className="text-[var(--text-main)]">{activeDiklat.instruktur}</strong>
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {canEditDatabase && (
                            <button
                              type="button"
                              onClick={() => setIsPesertaModalOpen(true)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Plus size={14} /> Daftarkan Peserta
                            </button>
                          )}
                          {canEditDatabase && (
                            <button
                              type="button"
                              onClick={() => openPublishDiklatToLinktree(activeDiklat)}
                              className="px-3.5 py-2 rounded-xl bg-emerald-500/12 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <Link2 size={14} /> Terbitkan ke Linktree
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyWhatsappBroadcast(
                                activeDiklat,
                                'Undangan & Tautan Resmi Diklat Kaderisasi'
                              )
                            }
                            className="px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] hover:border-emerald-500/40 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <Share2 size={14} className="text-emerald-500" />
                            Info WA
                          </button>
                          <Link
                            to="/presensi"
                            className="px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] hover:border-emerald-500/40 flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <QrCode size={14} className="text-emerald-500" />
                            Presensi QR
                          </Link>
                        </div>
                      </div>

                      {/* Kolaborasi Linktree Khusus Diklat Ini */}
                      <div className="p-3.5 rounded-xl bg-[var(--bg-app)]/70 border border-[var(--border-main)] space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-main)]">
                            <Link2 size={14} className="text-emerald-500 shrink-0" />
                            <span>
                              Tautan Linktree Terkait ({activeDiklat.jenjang})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleChangeTab('linktree')}
                            className="text-[11px] font-semibold text-emerald-500 hover:underline cursor-pointer whitespace-nowrap"
                          >
                            Buka Hub Linktree →
                          </button>
                        </div>

                        {activeDiklatLinktreeLinks.length === 0 ? (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                            <span>
                              Belum ada tombol pendaftaran atau modul Linktree yang terhubung ke {activeDiklat.namaDiklat}.
                            </span>
                            {canEditDatabase && (
                              <button
                                type="button"
                                onClick={() => openPublishDiklatToLinktree(activeDiklat)}
                                className="font-bold text-emerald-500 hover:underline text-left sm:text-right whitespace-nowrap cursor-pointer"
                              >
                                + Publikasikan ke Linktree
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {activeDiklatLinktreeLinks.slice(0, 4).map((lt) => (
                              <div
                                key={lt.id}
                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--bg-card)] border border-[var(--border-main)] text-xs"
                              >
                                <a
                                  href={lt.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="min-w-0 flex-1 group"
                                >
                                  <p className="font-semibold text-[var(--text-main)] truncate group-hover:text-emerald-500 transition-colors">
                                    {lt.label}
                                  </p>
                                  <p className="text-[10px] text-[var(--text-muted)] truncate">
                                    {lt.category}
                                    {lt.linkedDiklatId === activeDiklat.id ? ' · Terhubung Langsung' : ''}
                                  </p>
                                </a>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyLinkUrl(lt.url, lt.label)}
                                    title="Salin Tautan"
                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-emerald-500 hover:bg-[var(--bg-app)] cursor-pointer"
                                  >
                                    <Copy size={12} />
                                  </button>
                                  <a
                                    href={lt.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="Buka Tautan"
                                    className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-emerald-500 hover:bg-[var(--bg-app)]"
                                  >
                                    <ExternalLink size={12} />
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Daftar Hadir Khusus Peserta Diklat */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="text-sm font-bold text-[var(--text-main)] flex items-center gap-2">
                            <UserCheck size={15} className="text-emerald-500" />
                            Daftar Peserta & Kehadiran Diklat
                          </h4>
                          <span className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
                            Hadir: {activeDiklatPeserta.filter((p) => p.hadir).length}/{activeDiklatPeserta.length}
                          </span>
                        </div>

                        {activeDiklatPeserta.length === 0 ? (
                          <div className="py-8 text-center text-xs text-[var(--text-muted)] border border-dashed border-[var(--border-main)] rounded-xl">
                            Belum ada peserta terdaftar pada diklat ini.
                          </div>
                        ) : (
                          <div className="overflow-x-auto border border-[var(--border-main)] rounded-xl">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-[var(--border-main)] text-[11px] font-bold uppercase text-[var(--text-muted)] bg-[var(--bg-app)]/60">
                                  <th className="py-2.5 px-3">Peserta</th>
                                  <th className="py-2.5 px-3">Asal Pimpinan</th>
                                  <th className="py-2.5 px-3">Kehadiran</th>
                                  <th className="py-2.5 px-3 text-right">Aksi</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--border-main)]">
                                {activeDiklatPeserta.map((p) => (
                                  <tr key={p.id}>
                                    <td className="py-2.5 px-3">
                                      <p className="font-bold text-[var(--text-main)]">{p.namaPeserta}</p>
                                      <p className="text-[11px] text-[var(--text-muted)]">
                                        {p.organisasi} · NIA {p.nia || '-'}
                                      </p>
                                    </td>
                                    <td className="py-2.5 px-3 text-[var(--text-muted)]">
                                      {p.asalPimpinan}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      {canEditDatabase ? (
                                        <button
                                          type="button"
                                          onClick={() => handleToggleHadir(p)}
                                          className={cn(
                                            'px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors',
                                            p.hadir
                                              ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                                              : 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                                          )}
                                        >
                                          {p.hadir ? 'Hadir' : 'Belum Hadir'}
                                        </button>
                                      ) : (
                                        <span className={p.hadir ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                                          {p.hadir ? 'Hadir' : 'Belum Hadir'}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-right">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleChangeTab('syahadah');
                                          setSyahadahFilterDiklat(activeDiklat.id);
                                        }}
                                        className="text-xs font-semibold text-emerald-400 hover:underline"
                                      >
                                        Kelulusan
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}

                        {/* Synced Check-Ins from Menu Presensi QR */}
                        {syncedAgendaAttendances.length > 0 && (
                          <div className="pt-3 border-t border-[var(--border-main)] space-y-2">
                            <p className="text-xs font-bold text-[var(--text-main)]">
                              Presensi QR Tersinkron ({syncedAgendaAttendances.length} check-in dari Menu Presensi)
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {syncedAgendaAttendances.slice(0, 6).map((att) => (
                                <div
                                  key={att.id}
                                  className="px-3 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] text-xs flex items-center justify-between"
                                >
                                  <span className="font-semibold truncate">{att.memberName}</span>
                                  <span className="text-emerald-400 font-bold shrink-0">{att.status}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-MENU 3: KELULUSAN & PENERBITAN SYAHADAH */}
        {activeTab === 'syahadah' && (
          <div className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[var(--text-main)]">
                  Penilaian Kelulusan & Penerbitan Syahadah
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Tetapkan status kelulusan peserta diklat, terbitkan nomor syahadah otomatis, dan ekspor sertifikat PDF resmi ({graduatedVisibleCount} kader Lulus siap ekspor).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportAllGraduatedSyahadah}
                  disabled={isExportingBatch || graduatedVisibleCount === 0}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <FileDown size={14} />
                  {isExportingBatch
                    ? 'Mengekspor PDF...'
                    : `Ekspor Semua Lulus (${graduatedVisibleCount}) ke PDF`}
                </button>

                <select
                  value={syahadahFilterDiklat}
                  onChange={(e) => setSyahadahFilterDiklat(e.target.value)}
                  className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl py-2 px-3 text-xs font-semibold text-[var(--text-main)] focus:outline-none focus:border-emerald-500"
                >
                  <option value="Semua">Semua Diklat</option>
                  {diklatList.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.jenjang} — {d.namaDiklat}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-1 p-1 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl">
                  {(['Semua', 'Lulus', 'Belum Lulus', 'Mengulang'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setSyahadahFilterStatus(st)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap',
                        syahadahFilterStatus === st
                          ? 'bg-emerald-600 text-white'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      )}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-main)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-app)]/50">
                      <th className="py-3 px-4">Nama Peserta</th>
                      <th className="py-3 px-4">Diklat & Jenjang</th>
                      <th className="py-3 px-4">Asal Pimpinan</th>
                      <th className="py-3 px-4">Status Kelulusan</th>
                      <th className="py-3 px-4">Nomor Syahadah</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {filteredSyahadahPeserta.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                          Belum ada data peserta diklat. Daftarkan peserta terlebih dahulu pada sub-menu{' '}
                          <button
                            type="button"
                            onClick={() => handleChangeTab('diklat')}
                            className="text-emerald-400 underline font-semibold"
                          >
                            Manajemen Diklat
                          </button>
                          .
                        </td>
                      </tr>
                    ) : (
                      filteredSyahadahPeserta.map((p) => (
                        <tr key={p.id} className="hover:bg-[var(--bg-app)]/40 transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-bold text-[var(--text-main)]">{p.namaPeserta}</p>
                            <p className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums">
                              {p.organisasi} · {p.nia || '-'}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-emerald-400">{p.jenjang}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">{p.diklatNama}</p>
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)]">{p.asalPimpinan}</td>
                          <td className="py-3 px-4">
                            <span
                              className={cn(
                                'font-bold',
                                p.statusKelulusan === 'Lulus'
                                  ? 'text-emerald-400'
                                  : p.statusKelulusan === 'Mengulang'
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                              )}
                            >
                              {p.statusKelulusan}
                            </span>
                            {p.statusKelulusan === 'Lulus' && p.predikat && (
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Predikat: {p.predikat}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[var(--text-main)]">
                            {p.nomorSyahadah || '-'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-2">
                              {canEditDatabase && !p.id.startsWith('member-') && (
                                <button
                                  type="button"
                                  onClick={() => openKelulusanModal(p)}
                                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] whitespace-nowrap"
                                >
                                  {p.statusKelulusan === 'Lulus' ? 'Ubah Status' : 'Tetapkan Lulus'}
                                </button>
                              )}
                              {p.statusKelulusan === 'Lulus' && (
                                <button
                                  type="button"
                                  onClick={() => handlePrintSyahadah(p)}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                                >
                                  <Printer size={13} />
                                  Ekspor Syahadah PDF
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Saluran Info Syahadah & Panduan di Linktree */}
            {syahadahAndRtlLinktreeLinks.length > 0 && (
              <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    <Link2 size={14} className="text-emerald-500 shrink-0" />
                    <span>Saluran Informasi Syahadah, Dokumen &amp; Kontak Resmi (Linktree)</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {syahadahAndRtlLinktreeLinks.slice(0, 4).map((lt) => (
                      <a
                        key={lt.id}
                        href={lt.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span className="truncate max-w-[200px]">{lt.label}</span>
                        <ExternalLink size={11} className="text-emerald-500 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyWhatsappBroadcast(
                        undefined,
                        'Informasi Kelulusan, Syahadah & Panduan Kader (Linktree Resmi)'
                      )
                    }
                    className="h-8 px-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 hover:border-emerald-500/40 whitespace-nowrap cursor-pointer"
                  >
                    <Share2 size={12} className="text-emerald-500" />
                    <span>Salin Info WA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeTab('linktree')}
                    className="h-8 px-3 rounded-lg bg-emerald-600/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold hover:bg-emerald-600/20 whitespace-nowrap cursor-pointer"
                  >
                    Hub Linktree →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-MENU 4: PENUGASAN & FOLLOW-UP KADER */}
        {activeTab === 'penugasan' && (
          <div className="space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[var(--text-main)]">
                Rekomendasi Penugasan & Tindak Lanjut Pasca-Diklat
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Memastikan kader yang telah lulus MAKESTA hingga LAKNAS langsung diproyeksikan ke peran kepengurusan organisasi.
              </p>
            </div>

            {/* Matrix Panduan Proyeksi per Jenjang */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {JENJANG_SEQUENCE.map((code) => {
                const detail = JENJANG_DETAILS[code];
                return (
                  <div
                    key={code}
                    className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-black text-emerald-400">Lulusan {detail.code}</span>
                      <span className="text-[var(--text-muted)] font-semibold">{detail.targetUnit}</span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-[var(--text-muted)]">
                      {detail.followUpRoles.map((roleName, idx) => (
                        <li key={idx} className="leading-snug">
                          • {roleName}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['Semua', ...JENJANG_SEQUENCE] as const).map((j) => (
                  <button
                    key={j}
                    type="button"
                    onClick={() => setPenugasanFilterJenjang(j)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                      penugasanFilterJenjang === j
                        ? 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    {j}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['Semua', 'Belum Ditugaskan', 'Dalam Pendampingan', 'Aktif Ditugaskan'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setPenugasanFilterStatus(st)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors',
                      penugasanFilterStatus === st
                        ? 'bg-[var(--text-main)] text-[var(--bg-app)]'
                        : 'bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    )}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {/* Follow-Up Table */}
            <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-main)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] bg-[var(--bg-app)]/50">
                      <th className="py-3 px-4">Kader</th>
                      <th className="py-3 px-4">Jenjang Lulus</th>
                      <th className="py-3 px-4">Rekomendasi Penempatan</th>
                      <th className="py-3 px-4">Penugasan Aktual</th>
                      <th className="py-3 px-4">Status Tindak Lanjut</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {followUpRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-[var(--text-muted)]">
                          Belum ada kader lulus diklat pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      followUpRows.map((row) => {
                        const matchedPeserta = row.pesertaDocId
                          ? syahadahCandidates.find((p) => p.id === row.pesertaDocId)
                          : row.memberId
                            ? syahadahCandidates.find((p) => p.id === `member-${row.memberId}`)
                            : undefined;
                        return (
                        <tr key={row.key} className="hover:bg-[var(--bg-app)]/40 transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-bold text-[var(--text-main)]">{row.nama}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {row.organisasi} · {row.asalPimpinan}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-bold text-emerald-400">{row.jenjang}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">{row.diklatAsal}</p>
                          </td>
                          <td className="py-3 px-4 text-[var(--text-muted)] max-w-xs">
                            {row.rekomendasi}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[var(--text-main)]">
                              {row.jabatanPenugasan !== '-' ? row.jabatanPenugasan : 'Belum ditetapkan'}
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Unit: {row.unitPenugasan}
                            </p>
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={cn(
                                'font-bold',
                                row.statusPenugasan === 'Aktif Ditugaskan'
                                  ? 'text-emerald-400'
                                  : row.statusPenugasan === 'Dalam Pendampingan'
                                    ? 'text-sky-400'
                                    : 'text-amber-400'
                              )}
                            >
                              {row.statusPenugasan}
                            </span>
                            {row.catatanTindakLanjut && (
                              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                                {row.catatanTindakLanjut}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {matchedPeserta && (
                                <button
                                  type="button"
                                  onClick={() => handlePrintSyahadah(matchedPeserta)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600/15 border border-emerald-500/30 hover:bg-emerald-600 hover:text-white text-xs font-semibold text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                                  title="Ekspor Syahadah PDF"
                                >
                                  <Printer size={12} />
                                  Syahadah
                                </button>
                              )}
                              {canEditDatabase && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingFollowUp({
                                      pesertaDocId: row.pesertaDocId,
                                      manualDocId: row.manualDocId,
                                      memberId: row.memberId,
                                      nama: row.nama,
                                      jenjang: row.jenjang,
                                      statusPenugasan: row.statusPenugasan,
                                      unitPenugasan: row.unitPenugasan,
                                      jabatanPenugasan:
                                        row.jabatanPenugasan === '-' ? '' : row.jabatanPenugasan,
                                      catatanTindakLanjut: row.catatanTindakLanjut,
                                    })
                                  }
                                  className="px-3 py-1.5 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/50 text-xs font-semibold text-[var(--text-main)] whitespace-nowrap"
                                >
                                  Atur Penugasan
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Kolaborasi Saluran RTL & Koordinasi Alumni via Linktree */}
            {syahadahAndRtlLinktreeLinks.length > 0 && (
              <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-main)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
                    <Link2 size={14} className="text-emerald-500 shrink-0" />
                    <span>Akses Cepat Linktree untuk Koordinasi RTL, Grup Alumni &amp; Formulir Lanjut</span>
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {syahadahAndRtlLinktreeLinks.slice(0, 4).map((lt) => (
                      <a
                        key={lt.id}
                        href={lt.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-app)] border border-[var(--border-main)] hover:border-emerald-500/40 text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span className="truncate max-w-[200px]">{lt.label}</span>
                        <ExternalLink size={11} className="text-emerald-500 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyWhatsappBroadcast(
                        undefined,
                        'Tindak Lanjut (RTL) & Penugasan Alumni Kaderisasi'
                      )
                    }
                    className="h-8 px-3 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-[11px] font-semibold text-[var(--text-main)] inline-flex items-center gap-1.5 hover:border-emerald-500/40 whitespace-nowrap cursor-pointer"
                  >
                    <Share2 size={12} className="text-emerald-500" />
                    <span>Salin Info WA</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChangeTab('linktree')}
                    className="h-8 px-3 rounded-lg bg-emerald-600/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold hover:bg-emerald-600/20 whitespace-nowrap cursor-pointer"
                  >
                    Hub Linktree →
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SUB-MENU 5: LINKTREE KADERISASI */}
        {activeTab === 'linktree' && (
          <KaderisasiLinktreeTab
            canEdit={canEditDatabase}
            userUid={user?.uid}
            sharedConfig={linktreeConfig}
            loadingShared={loadingLinktree}
            onSaveConfig={saveLinktreeConfigToFirestore}
            diklatList={diklatList}
            kaderisasiAgendas={kaderisasiAgendas}
            onSelectDiklat={(diklatId) => {
              setSelectedDiklatId(diklatId);
              handleChangeTab('diklat');
            }}
          />
        )}
      </div>

      {/* Modal: Tambah / Edit Diklat */}
      {isDiklatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-main)]">
              <h3 className="text-base font-black text-[var(--text-main)]">
                {editingDiklatId ? 'Edit Kegiatan Diklat' : 'Catat Kegiatan Diklat Formal'}
              </h3>
              <button
                type="button"
                onClick={() => setIsDiklatModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveDiklat} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Jenjang Kaderisasi
                  </label>
                  <select
                    value={diklatForm.jenjang}
                    onChange={(e) =>
                      setDiklatForm({ ...diklatForm, jenjang: e.target.value as FormalJenjang })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                  >
                    {JENJANG_SEQUENCE.map((j) => (
                      <option key={j} value={j}>
                        {j} — {JENJANG_DETAILS[j].fullName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Status Penyelenggaraan
                  </label>
                  <select
                    value={diklatForm.status}
                    onChange={(e) =>
                      setDiklatForm({ ...diklatForm, status: e.target.value as StatusDiklat })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                  >
                    <option value="Akan Datang">Akan Datang</option>
                    <option value="Berlangsung">Berlangsung</option>
                    <option value="Selesai">Selesai</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Nama Kegiatan Diklat
                  </label>
                  <input
                    type="text"
                    required
                    value={diklatForm.namaDiklat}
                    onChange={(e) => setDiklatForm({ ...diklatForm, namaDiklat: e.target.value })}
                    placeholder="Contoh: Makesta PAC Palimanan Angkatan IV"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Lokasi Penyelenggaraan
                  </label>
                  <input
                    type="text"
                    required
                    value={diklatForm.lokasi}
                    onChange={(e) => setDiklatForm({ ...diklatForm, lokasi: e.target.value })}
                    placeholder="Contoh: Ponpes / Gedung MWC NU..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Penyelenggara
                  </label>
                  <input
                    type="text"
                    required
                    value={diklatForm.penyelenggara}
                    onChange={(e) =>
                      setDiklatForm({ ...diklatForm, penyelenggara: e.target.value })
                    }
                    placeholder="PC / PAC / PK..."
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Instruktur / Fasilitator
                  </label>
                  <input
                    type="text"
                    value={diklatForm.instruktur}
                    onChange={(e) => setDiklatForm({ ...diklatForm, instruktur: e.target.value })}
                    placeholder="Nama Koordinator Instruktur"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Tanggal Pelaksanaan
                  </label>
                  <input
                    type="date"
                    required
                    value={diklatForm.tanggal}
                    onChange={(e) => setDiklatForm({ ...diklatForm, tanggal: e.target.value })}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Waktu Mulai
                  </label>
                  <input
                    type="text"
                    value={diklatForm.waktu}
                    onChange={(e) => setDiklatForm({ ...diklatForm, waktu: e.target.value })}
                    placeholder="08:00 WIB"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Kuota Peserta
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={diklatForm.kuota}
                    onChange={(e) =>
                      setDiklatForm({ ...diklatForm, kuota: Number(e.target.value) || 60 })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              {kaderisasiAgendas.length > 0 && (
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Tautkan ke Agenda & Presensi QR (Opsional)
                  </label>
                  <select
                    value={diklatForm.linkedAgendaId}
                    onChange={(e) =>
                      setDiklatForm({ ...diklatForm, linkedAgendaId: e.target.value })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  >
                    <option value="">-- Tidak ditautkan --</option>
                    {kaderisasiAgendas.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.title} ({ag.date})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setIsDiklatModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Diklat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Daftarkan Peserta Diklat */}
      {isPesertaModalOpen && activeDiklat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-main)]">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)]">
                  Pendaftaran Peserta Diklat
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {activeDiklat.jenjang} — {activeDiklat.namaDiklat}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPesertaModalOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddPeserta} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Ambil dari Database Menu Anggota
                  </label>
                  <select
                    value={pesertaForm.memberId}
                    onChange={(e) => handleSelectMemberForPeserta(e.target.value)}
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  >
                    <option value="">-- Input Manual atau Pilih Kader --</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.namaLengkap} ({m.organisasi} · {m.jenjangKaderisasi})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Nama Lengkap Peserta
                  </label>
                  <input
                    type="text"
                    required
                    value={pesertaForm.namaPeserta}
                    onChange={(e) =>
                      setPesertaForm({ ...pesertaForm, namaPeserta: e.target.value })
                    }
                    placeholder="Nama lengkap sesuai identitas"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Organisasi
                  </label>
                  <select
                    value={pesertaForm.organisasi}
                    onChange={(e) =>
                      setPesertaForm({
                        ...pesertaForm,
                        organisasi: e.target.value as 'IPNU' | 'IPPNU',
                      })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  >
                    <option value="IPNU">IPNU</option>
                    <option value="IPPNU">IPPNU</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    NIA (Jika Ada)
                  </label>
                  <input
                    type="text"
                    value={pesertaForm.nia}
                    onChange={(e) => setPesertaForm({ ...pesertaForm, nia: e.target.value })}
                    placeholder="Nomor Induk Anggota"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Utusan / Asal Pimpinan
                  </label>
                  <input
                    type="text"
                    required
                    value={pesertaForm.asalPimpinan}
                    onChange={(e) =>
                      setPesertaForm({ ...pesertaForm, asalPimpinan: e.target.value })
                    }
                    placeholder="PK MA / PAC / PR"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-2.5 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setIsPesertaModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving ? 'Mendaftarkan...' : 'Simpan Peserta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Tetapkan Kelulusan & Nomor Syahadah */}
      {editingKelulusan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-main)]">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)]">
                  Penetapan Kelulusan & Syahadah
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {editingKelulusan.namaPeserta} · {editingKelulusan.jenjang}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingKelulusan(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveKelulusan} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Status Kelulusan Ujian Diklat
                </label>
                <select
                  value={kelulusanForm.statusKelulusan}
                  onChange={(e) =>
                    setKelulusanForm({
                      ...kelulusanForm,
                      statusKelulusan: e.target.value as StatusKelulusan,
                    })
                  }
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                >
                  <option value="Lulus">Lulus</option>
                  <option value="Belum Lulus">Belum Lulus</option>
                  <option value="Mengulang">Mengulang</option>
                </select>
              </div>

              {kelulusanForm.statusKelulusan === 'Lulus' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="font-bold text-[var(--text-muted)] block mb-1">
                        Predikat Kelulusan
                      </label>
                      <select
                        value={kelulusanForm.predikat}
                        onChange={(e) =>
                          setKelulusanForm({ ...kelulusanForm, predikat: e.target.value })
                        }
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                      >
                        <option value="Mumtaz / Sangat Baik">Mumtaz / Sangat Baik</option>
                        <option value="Sangat Baik">Sangat Baik</option>
                        <option value="Baik">Baik</option>
                        <option value="Cukup">Cukup</option>
                      </select>
                    </div>

                    <div>
                      <label className="font-bold text-[var(--text-muted)] block mb-1">
                        Nomor Syahadah
                      </label>
                      <input
                        type="text"
                        required
                        value={kelulusanForm.nomorSyahadah}
                        onChange={(e) =>
                          setKelulusanForm({
                            ...kelulusanForm,
                            nomorSyahadah: e.target.value,
                          })
                        }
                        className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-mono"
                      />
                    </div>
                  </div>

                  {editingKelulusan.memberId && (
                    <p className="text-[11px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
                      <CheckCircle2 size={13} className="inline mr-1" />
                      Status jenjang kaderisasi pada profil anggota di Menu Anggota akan otomatis diperbarui ke{' '}
                      <strong>{editingKelulusan.jenjang}</strong>.
                    </p>
                  )}
                </>
              )}

              <div className="flex justify-end gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setEditingKelulusan(null)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Kelulusan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Atur Penugasan & Follow-Up Kader */}
      {editingFollowUp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-xl bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-main)]">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)]">
                  Penugasan & Follow-Up Kader
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {editingFollowUp.nama} · Lulusan {editingFollowUp.jenjang}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingFollowUp(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveFollowUp} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Status Tindak Lanjut
                  </label>
                  <select
                    value={editingFollowUp.statusPenugasan}
                    onChange={(e) =>
                      setEditingFollowUp({
                        ...editingFollowUp,
                        statusPenugasan: e.target.value as StatusPenugasan,
                      })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                  >
                    <option value="Belum Ditugaskan">Belum Ditugaskan</option>
                    <option value="Dalam Pendampingan">Dalam Pendampingan (RTL)</option>
                    <option value="Aktif Ditugaskan">Aktif Ditugaskan</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Unit Penempatan Kepengurusan
                  </label>
                  <input
                    type="text"
                    required
                    value={editingFollowUp.unitPenugasan}
                    onChange={(e) =>
                      setEditingFollowUp({
                        ...editingFollowUp,
                        unitPenugasan: e.target.value,
                      })
                    }
                    placeholder="PAC Sumber / PR Tegalgubug"
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Jabatan / Proyeksi Amanah
                </label>
                <input
                  type="text"
                  value={editingFollowUp.jabatanPenugasan}
                  onChange={(e) =>
                    setEditingFollowUp({
                      ...editingFollowUp,
                      jabatanPenugasan: e.target.value,
                    })
                  }
                  placeholder="Contoh: Wakil Ketua Bidang Kaderisasi / Ketua PK"
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Catatan Tindak Lanjut (RTL)
                </label>
                <textarea
                  rows={2}
                  value={editingFollowUp.catatanTindakLanjut}
                  onChange={(e) =>
                    setEditingFollowUp({
                      ...editingFollowUp,
                      catatanTindakLanjut: e.target.value,
                    })
                  }
                  placeholder="Catatan penugasan atau pendampingan pasca-diklat..."
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setEditingFollowUp(null)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan Penugasan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Terbitkan Diklat ke Hub Linktree Kaderisasi */}
      {publishModalDiklat && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border-main)]">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)] flex items-center gap-2">
                  <Link2 size={16} className="text-emerald-500" />
                  <span>Terbitkan ke Linktree Kaderisasi</span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {publishModalDiklat.jenjang} · {publishModalDiklat.namaDiklat}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPublishModalDiklat(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmPublishToLinktree} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Label Tombol di Linktree
                </label>
                <input
                  type="text"
                  required
                  value={publishForm.label}
                  onChange={(e) => setPublishForm({ ...publishForm, label: e.target.value })}
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="font-bold text-[var(--text-muted)] block mb-1">
                    Kategori Linktree
                  </label>
                  <select
                    value={publishForm.category}
                    onChange={(e) =>
                      setPublishForm({
                        ...publishForm,
                        category: e.target.value as LinktreeCategory,
                      })
                    }
                    className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-semibold"
                  >
                    {LINKTREE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  {publishModalDiklat.linkedAgendaId && (
                    <button
                      type="button"
                      onClick={() => {
                        const origin =
                          typeof window !== 'undefined' ? window.location.origin : 'https://caruban.app';
                        setPublishForm((prev) => ({
                          ...prev,
                          url: `${origin}/presensi/public/${publishModalDiklat.linkedAgendaId}`,
                        }));
                      }}
                      className="h-9 px-3 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 font-bold text-[11px] hover:bg-emerald-500/20 cursor-pointer whitespace-nowrap"
                    >
                      Gunakan Link Presensi QR Agenda
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  URL Tujuan (Google Form / Link Pendaftaran / Presensi)
                </label>
                <input
                  type="url"
                  required
                  value={publishForm.url}
                  onChange={(e) => setPublishForm({ ...publishForm, url: e.target.value })}
                  placeholder="https://forms.gle/... atau https://linktr.ee/..."
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-main)] font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-[var(--text-muted)] block mb-1">
                  Keterangan Tambahan
                </label>
                <input
                  type="text"
                  value={publishForm.description}
                  onChange={(e) => setPublishForm({ ...publishForm, description: e.target.value })}
                  placeholder="Tanggal · Lokasi · Penyelenggara"
                  className="w-full bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl px-3 py-2 text-[var(--text-muted)]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2.5 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  onClick={() => setPublishModalDiklat(null)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] font-semibold text-[var(--text-muted)] whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isPublishingLinktree}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isPublishingLinktree ? 'Menerbitkan...' : 'Terbitkan ke Linktree'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PengembanganKader;
