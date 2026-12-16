import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpenText,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  Edit2,
  ExternalLink,
  Eye,
  FileText,
  Layers,
  Loader2,
  MessageSquareText,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { useFirebase } from '../components/FirebaseProvider';
import { useToast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { cn } from '../lib/utils';
import { logActivity } from '../utils/activityLogger';
import {
  isAdminOrDeveloper,
  isPCOrAbove,
  isPcSekretarisJabatan,
  isPKOrAbove,
  isPROrAbove,
} from '../utils/rbac';
import { MasterPK } from '../services/pkService';
import { Visitasi } from './DataVisitasi';
import { sendCoreNotification } from '../utils/adminNotificationService';
import { useWorkspace } from '../components/workspace/WorkspaceProvider';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import {
  Workspace,
  WorkspaceNotulensi,
  WorkspaceProgram,
} from '../types/workspace';
import {
  computePkAppTelemetry,
  PkAppTelemetry,
} from '../utils/coreTelemetry';
import {
  calculateCoreScoreAndGrade,
  CoreEvaluationRecord,
  CoreScores,
  createEmptyCoreScores,
  isVerifiedCoreStatus,
  normalizeCoreScores,
  normalizeEvaluationStatus,
  PK_CORE_PILLARS,
  PK_JENJANG_OPTIONS,
  PK_KENDALA_OPTIONS,
  PKCoachingStage,
  PKJenjangType,
  PKSkStatus,
  RATING_DESCRIPTIONS,
} from '../constants/coreRules';

interface CoreFormState {
  id?: string;
  pkDocId: string;
  pkId: string;
  entityType: PKJenjangType;
  entityName: string;
  organisasi: 'IPNU' | 'IPPNU' | 'BERSAMA';
  zona: string;
  koorzon: string;
  kecamatan: string;
  period: string;
  statusSK: PKSkStatus;
  masaKhidmat: string;
  tahapPembinaan: PKCoachingStage;
  status: CoreEvaluationRecord['status'];
  scores: CoreScores;
  kendalaChecklist: string[];
  kendalaUtama: string;
  catatanBimbingan: string;
  rencanaTindakLanjut: string;
  tenggatTindakLanjut: string;
  pembimbingName: string;
  buktiDokumenUrl: string;
}

function inferJenjangFromName(name?: string): PKJenjangType {
  const upper = (name || '').toUpperCase();
  if (upper.includes('MTS')) return 'MTs';
  if (upper.includes('SMP')) return 'SMP';
  if (upper.includes('SMK')) return 'SMK';
  if (upper.includes('SMA')) return 'SMA';
  if (upper.includes('PONPES') || upper.includes('PESANTREN') || upper.includes('PP ')) {
    return 'Pondok Pesantren';
  }
  return 'MA';
}

function normalizeNameKey(value?: string): string {
  return (value || '').toLowerCase().replace(/^pk\s+/i, '').replace(/[^a-z0-9]/g, '');
}

const DEFAULT_PERIOD = `Periode ${new Date().getFullYear()}`;

const CoreModule: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const { activeWorkspace, capability, recordWorkspaceAudit } = useWorkspace();

  const isAdmin = isAdminOrDeveloper(role);
  const canCoachAndVerify =
    isPCOrAbove(role) ||
    (capability.isWorkspaceMode &&
      (capability.isKoorzon || capability.isWakilAdmin || capability.isKetuaValidator));
  const canSubmitSelfReport =
    canCoachAndVerify ||
    role === 'PK' ||
    (capability.isWorkspaceMode && activeWorkspace?.tingkatan === 'PK');
  const isPacReadOnly = role === 'PAC' && !canCoachAndVerify;

  const [evaluations, setEvaluations] = useState<CoreEvaluationRecord[]>([]);
  const [pks, setPks] = useState<MasterPK[]>([]);
  const [visitasis, setVisitasis] = useState<Visitasi[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [suratKeluar, setSuratKeluar] = useState<any[]>([]);
  const [suratMasuk, setSuratMasuk] = useState<any[]>([]);
  const [agendas, setAgendas] = useState<any[]>([]);
  const [attendances, setAttendances] = useState<any[]>([]);
  const [programs, setPrograms] = useState<WorkspaceProgram[]>([]);
  const [notulensi, setNotulensi] = useState<WorkspaceNotulensi[]>([]);
  const [kasTransaksi, setKasTransaksi] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'ekosistem' | 'evaluasi' | 'bimbingan'>('ekosistem');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterZona, setFilterZona] = useState<string>('Semua');
  const [filterJenjang, setFilterJenjang] = useState<string>('Semua');
  const [filterStage, setFilterStage] = useState<string>('Semua');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isManualPkEntry, setIsManualPkEntry] = useState(false);
  const [detailPkKey, setDetailPkKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ isOpen: boolean; id: string | null }>({
    isOpen: false,
    id: null,
  });
  const [pendingWaCore, setPendingWaCore] = useState<{
    entityName: string;
    waUrl: string;
  } | null>(null);

  const buildInitialForm = (): CoreFormState => ({
    pkDocId: '',
    pkId: '',
    entityType: 'MA',
    entityName: userData?.tingkatanPimpinan === 'PK' ? userData?.asalPimpinan || '' : '',
    organisasi: userData?.banom === 'IPPNU' ? 'IPPNU' : 'IPNU',
    zona: 'Zona 1',
    koorzon: 'Koorzon 1',
    kecamatan: '',
    period: DEFAULT_PERIOD,
    statusSK: 'SK Aktif',
    masaKhidmat: computeDefaultMasaKhidmatPeriod('PK'),
    tahapPembinaan: 'Berkembang',
    status: 'Draft',
    scores: createEmptyCoreScores(),
    kendalaChecklist: [],
    kendalaUtama: '',
    catatanBimbingan: '',
    rencanaTindakLanjut: '',
    tenggatTindakLanjut: '',
    pembimbingName: '',
    buktiDokumenUrl: '',
  });

  const [formData, setFormData] = useState<CoreFormState>(buildInitialForm);

  useEffect(() => {
    if (capability.isWorkspaceMode && capability.isKoorzon && capability.assignedZona && !isAdmin) {
      setFilterZona(capability.assignedZona);
    }
  }, [capability.isWorkspaceMode, capability.isKoorzon, capability.assignedZona, isAdmin]);

  useEffect(() => {
    if (!user) return;
    let loadedCount = 0;
    const markDone = () => {
      loadedCount += 1;
      if (loadedCount >= 2) setLoading(false);
    };

    const useWorkspaceScopedQuery =
      !isPKOrAbove(role) && capability.isWorkspaceMode && Boolean(activeWorkspace?.id);

    const qEval = useWorkspaceScopedQuery && activeWorkspace
      ? query(collection(db, 'core_evaluations'), where('workspace_id', '==', activeWorkspace.id), limit(500))
      : query(collection(db, 'core_evaluations'), orderBy('createdAt', 'desc'), limit(500));
    const unsubEval = onSnapshot(
      qEval,
      (snapshot) => {
        const rows = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as CoreEvaluationRecord));
        rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        setEvaluations(rows);
        markDone();
      },
      (error) => {
        console.warn('Core evaluations sync notice:', error);
        markDone();
      }
    );

    const unsubPks = onSnapshot(
      query(collection(db, 'pks'), orderBy('namaPK', 'asc'), limit(500)),
      (snapshot) => {
        setPks(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as MasterPK)));
        markDone();
      },
      (error) => {
        console.warn('Master PK sync notice:', error);
        markDone();
      }
    );

    const qVisitasi = useWorkspaceScopedQuery && activeWorkspace
      ? query(collection(db, 'visitasis'), where('workspace_id', '==', activeWorkspace.id), limit(500))
      : query(collection(db, 'visitasis'), orderBy('tanggalVisitasi', 'desc'), limit(500));
    const unsubVisitasi = onSnapshot(
      qVisitasi,
      (snapshot) => {
        const rows = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Visitasi));
        rows.sort((a, b) => String(b.tanggalVisitasi || '').localeCompare(String(a.tanggalVisitasi || '')));
        setVisitasis(rows);
      },
      (error) => console.warn('Visitasi sync notice:', error)
    );

    const qMembers = isPKOrAbove(role)
      ? query(collection(db, 'members'), limit(500))
      : query(collection(db, 'members'), where('userId', '==', user.uid), limit(5));
    const unsubMembers = onSnapshot(
      qMembers,
      (snapshot) => {
        setMembers(snapshot.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (error) => console.warn('Members sync notice:', error)
    );

    const isSekretarisPcUser =
      isAdmin ||
      (role === 'PC' &&
        (userData?.isPcSekretaris === true || isPcSekretarisJabatan(userData?.jabatan)));
    const qWorkspaces = isSekretarisPcUser
      ? query(collection(db, 'workspaces'), limit(500))
      : query(collection(db, 'workspaces'), where('status_sk', '==', 'active'), limit(500));
    const unsubWorkspaces = onSnapshot(
      qWorkspaces,
      (snapshot) => {
        setWorkspaces(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as Workspace)));
      },
      (error) => console.warn('Workspaces sync notice:', error)
    );

    const canReadLettersBroad = isPROrAbove(role);
    let unsubSuratKeluar = () => {};
    let unsubSuratMasuk = () => {};
    if (canReadLettersBroad) {
      unsubSuratKeluar = onSnapshot(
        query(collection(db, 'suratKeluar'), limit(500)),
        (snapshot) => setSuratKeluar(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Surat keluar sync notice:', error)
      );
      unsubSuratMasuk = onSnapshot(
        query(collection(db, 'suratMasuk'), limit(500)),
        (snapshot) => setSuratMasuk(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Surat masuk sync notice:', error)
      );
    } else if (capability.isWorkspaceMode && activeWorkspace?.id) {
      unsubSuratKeluar = onSnapshot(
        query(collection(db, 'suratKeluar'), where('workspace_id', '==', activeWorkspace.id), limit(500)),
        (snapshot) => setSuratKeluar(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Surat keluar sync notice:', error)
      );
      unsubSuratMasuk = onSnapshot(
        query(collection(db, 'suratMasuk'), where('workspace_id', '==', activeWorkspace.id), limit(500)),
        (snapshot) => setSuratMasuk(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Surat masuk sync notice:', error)
      );
    } else {
      setSuratKeluar([]);
      setSuratMasuk([]);
    }

    const unsubAgendas = onSnapshot(
      query(collection(db, 'agendas'), limit(500)),
      (snapshot) => setAgendas(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.warn('Agendas sync notice:', error)
    );

    const qAttendances = isPROrAbove(role)
      ? query(collection(db, 'attendances'), limit(500))
      : query(collection(db, 'attendances'), where('scannedBy', '==', user.uid), limit(50));
    const unsubAttendances = onSnapshot(
      qAttendances,
      (snapshot) => setAttendances(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (error) => console.warn('Attendances sync notice:', error)
    );

    let unsubPrograms = () => {};
    let unsubNotulensi = () => {};
    if (isAdmin) {
      unsubPrograms = onSnapshot(
        query(collection(db, 'workspace_programs'), limit(500)),
        (snapshot) => setPrograms(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceProgram))),
        (error) => console.warn('Workspace programs sync notice:', error)
      );
      unsubNotulensi = onSnapshot(
        query(collection(db, 'workspace_notulensi'), limit(500)),
        (snapshot) => setNotulensi(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceNotulensi))),
        (error) => console.warn('Workspace notulensi sync notice:', error)
      );
    } else if (capability.isWorkspaceMode && activeWorkspace?.id) {
      unsubPrograms = onSnapshot(
        query(collection(db, 'workspace_programs'), where('workspace_id', '==', activeWorkspace.id), limit(500)),
        (snapshot) => setPrograms(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceProgram))),
        (error) => console.warn('Workspace programs sync notice:', error)
      );
      unsubNotulensi = onSnapshot(
        query(collection(db, 'workspace_notulensi'), where('workspace_id', '==', activeWorkspace.id), limit(500)),
        (snapshot) => setNotulensi(snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceNotulensi))),
        (error) => console.warn('Workspace notulensi sync notice:', error)
      );
    } else {
      setPrograms([]);
      setNotulensi([]);
    }

    let unsubKas = () => {};
    if (isPCOrAbove(role)) {
      unsubKas = onSnapshot(
        query(collection(db, 'kas_transaksi'), limit(500)),
        (snapshot) => setKasTransaksi(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Kas sync notice:', error)
      );
    } else if (capability.isWorkspaceMode && activeWorkspace?.id) {
      unsubKas = onSnapshot(
        query(collection(db, 'kas_transaksi'), where('workspace_id', '==', activeWorkspace.id), limit(500)),
        (snapshot) => setKasTransaksi(snapshot.docs.map((d) => ({ id: d.id, ...d.data() }))),
        (error) => console.warn('Kas sync notice:', error)
      );
    } else {
      setKasTransaksi([]);
    }

    return () => {
      unsubEval();
      unsubPks();
      unsubVisitasi();
      unsubMembers();
      unsubWorkspaces();
      unsubSuratKeluar();
      unsubSuratMasuk();
      unsubAgendas();
      unsubAttendances();
      unsubPrograms();
      unsubNotulensi();
      unsubKas();
    };
  }, [
    user,
    role,
    isAdmin,
    userData?.isPcSekretaris,
    userData?.jabatan,
    capability.isWorkspaceMode,
    activeWorkspace?.id,
  ]);

  const pkEvaluationsOnly = useMemo(() => {
    return evaluations.filter(
      (ev) => !['PR', 'PAC', 'PC'].includes((ev.entityType || '').toUpperCase())
    );
  }, [evaluations]);

  const ecosystemRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        pk?: MasterPK;
        namaPK: string;
        jenjang: PKJenjangType;
        organisasi: string;
        zona: string;
        koorzon: string;
        kecamatan: string;
        memberCount: number;
        visitCount: number;
        lastVisit?: Visitasi;
        latestEval?: CoreEvaluationRecord;
        verifiedEval?: CoreEvaluationRecord;
        tahapPembinaan: PKCoachingStage;
        telemetry: PkAppTelemetry;
      }
    >();

    pks.forEach((pk) => {
      const key = pk.id;
      const pkNorm = normalizeNameKey(pk.namaPK);
      const matchedVisits = visitasis.filter((v) => {
        const vNorm = normalizeNameKey(v.targetLembaga);
        return vNorm && pkNorm && (vNorm.includes(pkNorm) || pkNorm.includes(vNorm));
      });
      const matchedEvals = pkEvaluationsOnly.filter(
        (ev) =>
          ev.pkDocId === pk.id ||
          (normalizeNameKey(ev.entityName) &&
            pkNorm &&
            normalizeNameKey(ev.entityName) === pkNorm)
      );

      const latestEval = matchedEvals[0];
      const verifiedEval = matchedEvals.find((ev) => isVerifiedCoreStatus(ev.status));
      const activeEval = verifiedEval || latestEval;

      const telemetry = computePkAppTelemetry({
        pk,
        namaPK: pk.namaPK,
        organisasi: pk.organisasi || 'IPNU',
        members,
        visitasis,
        workspaces,
        suratKeluar,
        suratMasuk,
        agendas,
        attendances,
        programs,
        notulensi,
        kasTransaksi,
      });

      const stage: PKCoachingStage =
        activeEval?.tahapPembinaan ||
        (pk.status === 'Vakum' || pk.status === 'Non Aktif'
          ? 'Perintis / Vakum'
          : activeEval
          ? calculateCoreScoreAndGrade(activeEval.scores).recommendedStage
          : 'Perlu Pendampingan');

      map.set(key, {
        key,
        pk,
        namaPK: pk.namaPK,
        jenjang: inferJenjangFromName(pk.namaPK),
        organisasi: pk.organisasi || 'IPNU',
        zona: pk.zona || 'Tanpa Zona',
        koorzon: pk.koorzon || '-',
        kecamatan: pk.kecamatan || '-',
        memberCount: telemetry.memberCount,
        visitCount: telemetry.visitCount,
        lastVisit: matchedVisits[0],
        latestEval,
        verifiedEval,
        tahapPembinaan: stage,
        telemetry,
      });
    });

    // Include evaluations for PKs not yet registered in Master PK
    pkEvaluationsOnly.forEach((ev) => {
      const evNorm = normalizeNameKey(ev.entityName);
      const alreadyLinked = Array.from(map.values()).some(
        (r) =>
          (ev.pkDocId && r.pk?.id === ev.pkDocId) ||
          (evNorm && normalizeNameKey(r.namaPK) === evNorm)
      );
      if (alreadyLinked) return;

      const key = `eval_${ev.id}`;
      const matchedVisits = visitasis.filter((v) => {
        const vNorm = normalizeNameKey(v.targetLembaga);
        return vNorm && evNorm && (vNorm.includes(evNorm) || evNorm.includes(vNorm));
      });

      const telemetry = computePkAppTelemetry({
        namaPK: ev.entityName,
        organisasi: ev.organisasi || 'IPNU',
        members,
        visitasis,
        workspaces,
        suratKeluar,
        suratMasuk,
        agendas,
        attendances,
        programs,
        notulensi,
        kasTransaksi,
      });

      map.set(key, {
        key,
        namaPK: ev.entityName,
        jenjang: (PK_JENJANG_OPTIONS.includes(ev.entityType as PKJenjangType)
          ? ev.entityType
          : inferJenjangFromName(ev.entityName)) as PKJenjangType,
        organisasi: ev.organisasi || 'IPNU',
        zona: ev.zona || 'Tanpa Zona',
        koorzon: ev.koorzon || '-',
        kecamatan: ev.kecamatan || '-',
        memberCount: telemetry.memberCount,
        visitCount: telemetry.visitCount,
        lastVisit: matchedVisits[0],
        latestEval: ev,
        verifiedEval: isVerifiedCoreStatus(ev.status) ? ev : undefined,
        tahapPembinaan:
          ev.tahapPembinaan || calculateCoreScoreAndGrade(ev.scores).recommendedStage,
        telemetry,
      });
    });

    return Array.from(map.values());
  }, [
    pks,
    members,
    visitasis,
    pkEvaluationsOnly,
    workspaces,
    suratKeluar,
    suratMasuk,
    agendas,
    attendances,
    programs,
    notulensi,
    kasTransaksi,
  ]);

  const uniqueZonas = useMemo(() => {
    const zSet = new Set<string>();
    ecosystemRows.forEach((r) => {
      if (r.zona) zSet.add(r.zona);
    });
    return ['Semua', ...Array.from(zSet).sort()];
  }, [ecosystemRows]);

  const filteredEcosystem = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ecosystemRows.filter((r) => {
      const matchesSearch =
        !q ||
        r.namaPK.toLowerCase().includes(q) ||
        r.kecamatan.toLowerCase().includes(q) ||
        r.zona.toLowerCase().includes(q);
      const matchesZona = filterZona === 'Semua' || r.zona === filterZona;
      const matchesJenjang = filterJenjang === 'Semua' || r.jenjang === filterJenjang;
      const matchesStage = filterStage === 'Semua' || r.tahapPembinaan === filterStage;
      return matchesSearch && matchesZona && matchesJenjang && matchesStage;
    });
  }, [ecosystemRows, searchQuery, filterZona, filterJenjang, filterStage]);

  const filteredEvaluations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pkEvaluationsOnly.filter((ev) => {
      const matchesSearch =
        !q ||
        (ev.entityName || '').toLowerCase().includes(q) ||
        (ev.period || '').toLowerCase().includes(q) ||
        (ev.zona || '').toLowerCase().includes(q);
      const matchesZona = filterZona === 'Semua' || ev.zona === filterZona;
      const matchesJenjang = filterJenjang === 'Semua' || ev.entityType === filterJenjang;
      return matchesSearch && matchesZona && matchesJenjang;
    });
  }, [pkEvaluationsOnly, searchQuery, filterZona, filterJenjang]);

  const coachingItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pkEvaluationsOnly.filter((ev) => {
      const statusNorm = normalizeEvaluationStatus(ev.status);
      const needsFollowUp =
        statusNorm === 'Diajukan' ||
        statusNorm === 'Dalam Bimbingan' ||
        Boolean(ev.kendalaUtama) ||
        Boolean(ev.catatanBimbingan) ||
        Boolean(ev.rencanaTindakLanjut) ||
        (ev.kendalaChecklist && ev.kendalaChecklist.length > 0);
      if (!needsFollowUp) return false;
      const matchesSearch =
        !q ||
        (ev.entityName || '').toLowerCase().includes(q) ||
        (ev.kendalaUtama || '').toLowerCase().includes(q) ||
        (ev.catatanBimbingan || '').toLowerCase().includes(q);
      const matchesZona = filterZona === 'Semua' || ev.zona === filterZona;
      return matchesSearch && matchesZona;
    });
  }, [pkEvaluationsOnly, searchQuery, filterZona]);

  // Aggregate Ecosystem KPIs
  const totalPKCount = ecosystemRows.length;
  const verifiedEvals = pkEvaluationsOnly.filter((e) => isVerifiedCoreStatus(e.status));
  const avgScore =
    pkEvaluationsOnly.length > 0
      ? (
          pkEvaluationsOnly.reduce((acc, curr) => acc + (curr.finalScore || 0), 0) /
          pkEvaluationsOnly.length
        ).toFixed(1)
      : '0.0';
  const connectedAppsCount = ecosystemRows.filter(
    (r) => r.telemetry.hasActiveSkWorkspace || r.telemetry.connectedPillarsCount >= 2
  ).length;
  const connectedAppsPct =
    totalPKCount > 0 ? Math.round((connectedAppsCount / totalPKCount) * 100) : 0;
  const needCoachingCount = ecosystemRows.filter(
    (r) => r.tahapPembinaan === 'Perlu Pendampingan' || r.tahapPembinaan === 'Perintis / Vakum'
  ).length;

  const detailRow = useMemo(
    () => ecosystemRows.find((r) => r.key === detailPkKey) || null,
    [ecosystemRows, detailPkKey]
  );

  const selectedPkTelemetry = useMemo(() => {
    if (!isModalOpen) return null;
    const matchedPk = formData.pkDocId
      ? pks.find((p) => p.id === formData.pkDocId)
      : pks.find(
          (p) =>
            normalizeNameKey(p.namaPK) &&
            normalizeNameKey(p.namaPK) === normalizeNameKey(formData.entityName)
        );
    if (!formData.entityName.trim() && !matchedPk) return null;
    return computePkAppTelemetry({
      pk: matchedPk,
      namaPK: matchedPk?.namaPK || formData.entityName,
      organisasi: formData.organisasi,
      members,
      visitasis,
      workspaces,
      suratKeluar,
      suratMasuk,
      agendas,
      attendances,
      programs,
      notulensi,
      kasTransaksi,
    });
  }, [
    isModalOpen,
    formData.pkDocId,
    formData.entityName,
    formData.organisasi,
    pks,
    members,
    visitasis,
    workspaces,
    suratKeluar,
    suratMasuk,
    agendas,
    attendances,
    programs,
    notulensi,
    kasTransaksi,
  ]);

  const handleSelectMasterPK = (pkIdDoc: string) => {
    if (pkIdDoc === '__manual__') {
      setIsManualPkEntry(true);
      setFormData((prev) => ({ ...prev, pkDocId: '', pkId: '' }));
      return;
    }
    setIsManualPkEntry(false);
    const chosen = pks.find((p) => p.id === pkIdDoc);
    if (!chosen) return;
    setFormData((prev) => ({
      ...prev,
      pkDocId: chosen.id,
      pkId: chosen.pkId || '',
      entityName: chosen.namaPK,
      entityType: inferJenjangFromName(chosen.namaPK),
      organisasi: chosen.organisasi || 'IPNU',
      zona: chosen.zona || 'Zona 1',
      koorzon: chosen.koorzon || 'Koorzon 1',
      kecamatan: chosen.kecamatan || '',
      tahapPembinaan:
        chosen.status === 'Vakum' || chosen.status === 'Non Aktif'
          ? 'Perintis / Vakum'
          : prev.tahapPembinaan,
    }));
  };

  const openNewEvaluationModal = (prefillPk?: MasterPK, prefillName?: string) => {
    const base = buildInitialForm();
    if (prefillPk) {
      setIsManualPkEntry(false);
      base.pkDocId = prefillPk.id;
      base.pkId = prefillPk.pkId || '';
      base.entityName = prefillPk.namaPK;
      base.entityType = inferJenjangFromName(prefillPk.namaPK);
      base.organisasi = prefillPk.organisasi || 'IPNU';
      base.zona = prefillPk.zona || 'Zona 1';
      base.koorzon = prefillPk.koorzon || 'Koorzon 1';
      base.kecamatan = prefillPk.kecamatan || '';
    } else if (prefillName) {
      setIsManualPkEntry(true);
      base.entityName = prefillName;
      base.entityType = inferJenjangFromName(prefillName);
    } else {
      setIsManualPkEntry(pks.length === 0);
    }
    setFormData(base);
    setIsModalOpen(true);
  };

  const openEditModal = (ev: CoreEvaluationRecord) => {
    const matchedPk = ev.pkDocId ? pks.find((p) => p.id === ev.pkDocId) : undefined;
    setIsManualPkEntry(!matchedPk);
    setFormData({
      id: ev.id,
      pkDocId: ev.pkDocId || '',
      pkId: ev.pkId || '',
      entityType: (PK_JENJANG_OPTIONS.includes(ev.entityType as PKJenjangType)
        ? ev.entityType
        : inferJenjangFromName(ev.entityName)) as PKJenjangType,
      entityName: ev.entityName || '',
      organisasi: ev.organisasi || 'IPNU',
      zona: ev.zona || 'Zona 1',
      koorzon: ev.koorzon || 'Koorzon 1',
      kecamatan: ev.kecamatan || '',
      period: ev.period || DEFAULT_PERIOD,
      statusSK: ev.statusSK || 'SK Aktif',
      masaKhidmat: ev.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
      tahapPembinaan: ev.tahapPembinaan || 'Berkembang',
      status: normalizeEvaluationStatus(ev.status),
      scores: normalizeCoreScores(ev.scores),
      kendalaChecklist: ev.kendalaChecklist || [],
      kendalaUtama: ev.kendalaUtama || '',
      catatanBimbingan: ev.catatanBimbingan || '',
      rencanaTindakLanjut: ev.rencanaTindakLanjut || '',
      tenggatTindakLanjut: ev.tenggatTindakLanjut || '',
      pembimbingName: ev.pembimbingName || '',
      buktiDokumenUrl: ev.buktiDokumenUrl || '',
    });
    setIsModalOpen(true);
  };

  const handleScoreChange = (category: keyof CoreScores, index: number, value: number) => {
    setFormData((prev) => {
      const updated = [...prev.scores[category]];
      updated[index] = value;
      return {
        ...prev,
        scores: {
          ...prev.scores,
          [category]: updated,
        },
      };
    });
  };

  const toggleKendalaItem = (item: string) => {
    setFormData((prev) => {
      const exists = prev.kendalaChecklist.includes(item);
      return {
        ...prev,
        kendalaChecklist: exists
          ? prev.kendalaChecklist.filter((k) => k !== item)
          : [...prev.kendalaChecklist, item],
      };
    });
  };

  const handleApplySuggestedScores = () => {
    if (!selectedPkTelemetry) return;
    const computedSuggested = calculateCoreScoreAndGrade(selectedPkTelemetry.suggestedScores);
    setFormData((prev) => ({
      ...prev,
      statusSK: selectedPkTelemetry.skStatusLabel,
      scores: selectedPkTelemetry.suggestedScores,
      tahapPembinaan: prev.id ? prev.tahapPembinaan : computedSuggested.recommendedStage,
    }));
    showToast(
      `Skor 5 pilar & status SK diselaraskan dari data aplikasi (${computedSuggested.finalScore}% · Grade ${computedSuggested.grade}).`,
      'success'
    );
  };

  const saveEvaluationWithStatus = async (targetStatus: CoreEvaluationRecord['status']) => {
    if (!canSubmitSelfReport) {
      showToast('Anda hanya memiliki akses pantau untuk modul CORE PK.', 'error');
      return;
    }
    if (!formData.entityName.trim() || !formData.period.trim()) {
      showToast('Nama Pimpinan Komisariat (PK) dan Periode wajib diisi.', 'error');
      return;
    }

    const { finalScore, grade, recommendedStage } = calculateCoreScoreAndGrade(formData.scores);
    const effectiveStatus: CoreEvaluationRecord['status'] = canCoachAndVerify
      ? targetStatus
      : targetStatus === 'Draft'
      ? 'Draft'
      : 'Diajukan';

    const nowIso = new Date().toISOString();
    setSaving(true);
    try {
      const payload: Record<string, any> = {
        pkDocId: formData.pkDocId || '',
        pkId: formData.pkId || '',
        entityType: formData.entityType,
        entityName: formData.entityName.trim(),
        organisasi: formData.organisasi,
        zona: formData.zona || 'Zona 1',
        koorzon: formData.koorzon || 'Koorzon 1',
        kecamatan: formData.kecamatan.trim(),
        period: formData.period.trim(),
        status: effectiveStatus,
        statusSK: formData.statusSK,
        masaKhidmat: formData.masaKhidmat.trim(),
        tahapPembinaan: formData.tahapPembinaan || recommendedStage,
        scores: formData.scores,
        finalScore,
        grade,
        kendalaChecklist: formData.kendalaChecklist,
        kendalaUtama: formData.kendalaUtama.trim(),
        catatanBimbingan: formData.catatanBimbingan.trim(),
        rencanaTindakLanjut: formData.rencanaTindakLanjut.trim(),
        tenggatTindakLanjut: formData.tenggatTindakLanjut,
        pembimbingName: formData.pembimbingName.trim(),
        buktiDokumenUrl: formData.buktiDokumenUrl.trim(),
        ...(capability.isWorkspaceMode && activeWorkspace ? { workspace_id: activeWorkspace.id } : {}),
        updatedAt: nowIso,
      };

      if (effectiveStatus === 'Terverifikasi' || effectiveStatus === 'Verified') {
        payload.verifiedBy = user?.uid || '';
        payload.verifiedByName = userData?.displayName || user?.email || 'Tim PC';
      }

      if (formData.id) {
        await updateDoc(doc(db, 'core_evaluations', formData.id), payload);
        logActivity(user?.uid, user?.email, 'UPDATE', 'CoreEvaluationPK', formData.id, {
          entityName: payload.entityName,
          status: effectiveStatus,
          finalScore,
        });
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'UPDATE_CORE_EVALUATION',
            `Memperbarui evaluasi & catatan pembimbingan CORE "${payload.entityName}" (${effectiveStatus}, Skor ${finalScore} / Grade ${grade})`,
            'core_evaluations',
            formData.id
          );
        }
        showToast('Evaluasi & pembimbingan PK berhasil diperbarui.', 'success');
      } else {
        payload.createdBy = user?.uid || '';
        payload.createdByName = userData?.displayName || user?.email || 'Pengurus';
        payload.createdAt = nowIso;
        const docRef = await addDoc(collection(db, 'core_evaluations'), payload);
        logActivity(user?.uid, user?.email, 'CREATE', 'CoreEvaluationPK', docRef.id, {
          entityName: payload.entityName,
          status: effectiveStatus,
          finalScore,
        });
        if (capability.isWorkspaceMode && activeWorkspace) {
          await recordWorkspaceAudit(
            'CREATE_CORE_EVALUATION',
            `Menambahkan evaluasi CORE "${payload.entityName}" (${effectiveStatus}, Skor ${finalScore} / Grade ${grade})`,
            'core_evaluations',
            docRef.id
          );
        }
        showToast(
          effectiveStatus === 'Diajukan'
            ? 'Laporan mandiri PK berhasil diajukan ke PC/Koorzon.'
            : 'Data evaluasi PK berhasil disimpan.',
          'success'
        );
      }

      // Sync verified CORE rating back to Master PK when Admin/Dev updates a linked PK
      if (isAdmin && formData.pkDocId && isVerifiedCoreStatus(effectiveStatus)) {
        const ratingOutOfFive = Math.round((finalScore / 20) * 10) / 10;
        await updateDoc(doc(db, 'pks', formData.pkDocId), {
          excellentRating: ratingOutOfFive,
          coreScore: finalScore,
          coreGrade: grade,
          updatedAt: nowIso,
          updatedBy: user?.uid || '',
        }).catch((syncErr) => console.warn('Sync CORE score to pks skipped:', syncErr));
      }

      if (
        effectiveStatus === 'Diajukan' ||
        effectiveStatus === 'Dalam Bimbingan' ||
        effectiveStatus === 'Terverifikasi' ||
        effectiveStatus === 'Verified'
      ) {
        const matchedPk = pks.find(
          (p) =>
            (formData.pkDocId && p.id === formData.pkDocId) ||
            (normalizeNameKey(p.namaPK) &&
              normalizeNameKey(p.namaPK) === normalizeNameKey(formData.entityName))
        );
        const existingEval = formData.id
          ? evaluations.find((ev) => ev.id === formData.id)
          : undefined;

        const coreWaRes = await sendCoreNotification({
          entityName: payload.entityName,
          period: payload.period,
          status: effectiveStatus,
          finalScore,
          grade,
          organisasi: payload.organisasi,
          catatanBimbingan: payload.catatanBimbingan,
          targetUserId: existingEval?.createdBy || undefined,
          contactPhone: matchedPk?.noHp || undefined,
          createdBy: user?.uid || 'system',
          senderName: userData?.displayName || user?.email || 'Tim Pembinaan CORE',
          senderRole: role || 'PC',
        });
        if (!coreWaRes.whatsappSent && coreWaRes.waUrl) {
          setPendingWaCore({ entityName: payload.entityName, waUrl: coreWaRes.waUrl });
        }
      }

      setIsModalOpen(false);
    } catch (error) {
      handleFirestoreError(
        error,
        formData.id ? OperationType.UPDATE : OperationType.CREATE,
        'core_evaluations',
        auth
      );
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyQuick = async (ev: CoreEvaluationRecord) => {
    if (!canCoachAndVerify) {
      showToast('Hanya PC, Admin, atau Developer yang dapat memverifikasi evaluasi PK.', 'error');
      return;
    }
    try {
      const nowIso = new Date().toISOString();
      await updateDoc(doc(db, 'core_evaluations', ev.id), {
        status: 'Terverifikasi',
        verifiedBy: user?.uid || '',
        verifiedByName: userData?.displayName || user?.email || 'Tim PC',
        ...(capability.isWorkspaceMode && activeWorkspace
          ? { workspace_id: (ev as any).workspace_id || activeWorkspace.id }
          : {}),
        updatedAt: nowIso,
      });
      if (isAdmin && ev.pkDocId) {
        const ratingOutOfFive = Math.round(((ev.finalScore || 0) / 20) * 10) / 10;
        await updateDoc(doc(db, 'pks', ev.pkDocId), {
          excellentRating: ratingOutOfFive,
          coreScore: ev.finalScore,
          coreGrade: ev.grade,
          updatedAt: nowIso,
        }).catch(() => {});
      }
      logActivity(user?.uid, user?.email, 'VERIFY', 'CoreEvaluationPK', ev.id, {
        entityName: ev.entityName,
      });
      if (capability.isWorkspaceMode && activeWorkspace) {
        await recordWorkspaceAudit(
          'VERIFY_CORE_EVALUATION',
          `Memverifikasi evaluasi CORE "${ev.entityName}" (Grade ${ev.grade})`,
          'core_evaluations',
          ev.id
        );
      }
      const matchedPk = pks.find(
        (p) =>
          (ev.pkDocId && p.id === ev.pkDocId) ||
          (normalizeNameKey(p.namaPK) &&
            normalizeNameKey(p.namaPK) === normalizeNameKey(ev.entityName))
      );
      const coreWaRes = await sendCoreNotification({
        entityName: ev.entityName,
        period: ev.period,
        status: 'Terverifikasi',
        finalScore: ev.finalScore,
        grade: ev.grade,
        organisasi: ev.organisasi,
        catatanBimbingan: ev.catatanBimbingan,
        targetUserId: ev.createdBy || undefined,
        contactPhone: matchedPk?.noHp || undefined,
        createdBy: user?.uid || 'system',
        senderName: userData?.displayName || user?.email || 'Tim PC',
        senderRole: role || 'PC',
      });
      if (!coreWaRes.whatsappSent && coreWaRes.waUrl) {
        setPendingWaCore({ entityName: ev.entityName, waUrl: coreWaRes.waUrl });
      }
      showToast(`Evaluasi ${ev.entityName} resmi terverifikasi.`, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'core_evaluations', auth);
    }
  };

  const handleDelete = async () => {
    if (!isAdmin || !deleteConfirm.id) {
      showToast('Hanya Admin atau Developer yang dapat menghapus evaluasi CORE.', 'error');
      setDeleteConfirm({ isOpen: false, id: null });
      return;
    }
    try {
      await deleteDoc(doc(db, 'core_evaluations', deleteConfirm.id));
      logActivity(user?.uid, user?.email, 'DELETE', 'CoreEvaluationPK', deleteConfirm.id, {});
      showToast('Evaluasi PK berhasil dihapus.', 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'core_evaluations', auth);
    } finally {
      setDeleteConfirm({ isOpen: false, id: null });
    }
  };

  const canEditExistingEval = (ev: CoreEvaluationRecord) => {
    if (canCoachAndVerify) return true;
    const statusNorm = normalizeEvaluationStatus(ev.status);
    return (
      (role === 'PK' || (capability.isWorkspaceMode && activeWorkspace?.tingkatan === 'PK')) &&
      ev.createdBy === user?.uid &&
      (statusNorm === 'Draft' || statusNorm === 'Diajukan')
    );
  };

  const formComputed = useMemo(() => calculateCoreScoreAndGrade(formData.scores), [formData.scores]);

  return (
    <div className="text-[var(--text-main)] space-y-5">
      {/* Header & Primary Action */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-4">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tracking-wide">
            Departemen Pengembangan & Pembinaan Komisariat (PPK)
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text-main)]">
            Ekosistem CORE Pimpinan Komisariat (PK)
          </h1>
          <p className="text-sm text-[var(--text-muted)] leading-relaxed">
            Pusat tata kelola PK secara menyeluruh: pemetaan legalitas SK, kesekretariatan, kaderisasi, monitoring visitasi, pembimbingan PC/Koorzon, hingga akreditasi Grade A–D.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            to="/core-rules"
            className="px-3.5 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <BookOpenText size={15} className="text-sky-600 dark:text-sky-400" />
            <span>Tata Aturan</span>
          </Link>
          <Link
            to="/leaderboard"
            className="px-3.5 py-2 rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Trophy size={15} className="text-amber-600 dark:text-amber-400" />
            <span>Leaderboard PK</span>
          </Link>
          {canSubmitSelfReport && (
            <button
              type="button"
              onClick={() => openNewEvaluationModal()}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus size={15} />
              <span>{canCoachAndVerify ? 'Input Evaluasi & Bimbingan' : 'Ajukan Laporan PK'}</span>
            </button>
          )}
        </div>
      </div>

      {isPacReadOnly && (
        <ReadOnlyBanner role={role} moduleName="Ekosistem CORE Khusus PK (Pantau Wilayah)" />
      )}

      {pendingWaCore && (
        <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
            Hasil pembimbingan/verifikasi CORE <strong>{pendingWaCore.entityName}</strong> siap dikirim ke ketua PK via WhatsApp.
          </p>
          <div className="flex items-center gap-2">
            <a
              href={pendingWaCore.waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Kirim via WhatsApp
            </a>
            <button
              type="button"
              onClick={() => setPendingWaCore(null)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-main)]"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-[var(--text-muted)]">Total PK Terpetakan</p>
          <p className="text-2xl font-bold tabular-nums text-[var(--text-main)]">{totalPKCount}</p>
          <p className="text-xs text-[var(--text-muted)]">SLTP · SLTA · Ponpes</p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-[var(--text-muted)]">Rata-Rata Skor CORE</p>
          <p className="text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {avgScore}%
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            {pkEvaluationsOnly.length} laporan · {verifiedEvals.length} terverifikasi
          </p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-[var(--text-muted)]">PK Terhubung Modul Aplikasi</p>
          <p className="text-2xl font-bold tabular-nums text-[var(--text-main)]">
            {connectedAppsCount}
          </p>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            {connectedAppsPct}% aktif Ruang Kerja SK · Surat · Kader
          </p>
        </div>
        <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 space-y-1">
          <p className="text-xs font-medium text-[var(--text-muted)]">Prioritas Pendampingan</p>
          <p className="text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {needCoachingCount}
          </p>
          <p className="text-xs text-[var(--text-muted)]">Perlu bimbingan atau visitasi</p>
        </div>
      </div>

      {/* Segmented Workspace Tabs & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-main)] w-fit max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('ekosistem')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTab === 'ekosistem'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Kondisi & Ekosistem PK
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('evaluasi')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTab === 'evaluasi'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Evaluasi & Akreditasi ({pkEvaluationsOnly.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bimbingan')}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer',
              activeTab === 'bimbingan'
                ? 'bg-emerald-600 text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            )}
          >
            Catatan Bimbingan & RTL ({coachingItems.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[210px] flex-1 sm:flex-initial">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama PK, kecamatan, kendala..."
              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg py-2 pl-9 pr-3 text-xs outline-none focus:border-emerald-600 text-[var(--text-main)]"
            />
          </div>

          <select
            value={filterZona}
            onChange={(e) => setFilterZona(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-main)] outline-none focus:border-emerald-600"
          >
            {uniqueZonas.map((z) => (
              <option key={z} value={z}>
                {z === 'Semua' ? 'Semua Zona' : z}
              </option>
            ))}
          </select>

          <select
            value={filterJenjang}
            onChange={(e) => setFilterJenjang(e.target.value)}
            className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-main)] outline-none focus:border-emerald-600"
          >
            <option value="Semua">Semua Jenjang</option>
            {PK_JENJANG_OPTIONS.map((j) => (
              <option key={j} value={j}>
                {j}
              </option>
            ))}
          </select>

          {activeTab === 'ekosistem' && (
            <select
              value={filterStage}
              onChange={(e) => setFilterStage(e.target.value)}
              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs font-medium text-[var(--text-main)] outline-none focus:border-emerald-600"
            >
              <option value="Semua">Semua Tahap Pembinaan</option>
              <option value="Mandiri & Unggul">Mandiri & Unggul</option>
              <option value="Berkembang">Berkembang</option>
              <option value="Perlu Pendampingan">Perlu Pendampingan</option>
              <option value="Perintis / Vakum">Perintis / Vakum</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Content */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl">
          <Loader2 className="animate-spin text-emerald-600" size={28} />
          <p className="text-xs text-[var(--text-muted)]">Menyelaraskan data Master PK, Visitasi & Evaluasi CORE...</p>
        </div>
      ) : (
        <>
          {/* TAB 1: Ekosistem & Matriks Kesehatan PK */}
          {activeTab === 'ekosistem' && (
            <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-main)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[var(--text-main)]">
                    Matriks Ekosistem & Telemetri Modul PK
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Terintegrasi langsung dengan Master PK, Ruang Kerja SK, Persuratan, Data Anggota & NIA, Proker/TOR/RAB, dan Visitasi.
                  </p>
                </div>
                <span className="text-xs font-medium tabular-nums text-[var(--text-muted)]">
                  Menampilkan {filteredEcosystem.length} komisariat
                </span>
              </div>

              {filteredEcosystem.length === 0 ? (
                <div className="p-12 text-center space-y-3">
                  <Building2 className="mx-auto text-[var(--text-muted)]" size={32} />
                  <p className="text-sm font-semibold text-[var(--text-main)]">
                    Belum ada data PK yang sesuai filter
                  </p>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
                    Tambahkan data sekolah di Master PK atau buat laporan evaluasi PK baru untuk memulai pemetaan ekosistem.
                  </p>
                  {canSubmitSelfReport && (
                    <button
                      type="button"
                      onClick={() => openNewEvaluationModal()}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      Buat Evaluasi PK Pertama
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] bg-[var(--bg-app)]/60">
                        <th className="py-3 px-4">Komisariat & Wilayah</th>
                        <th className="py-3 px-4">Legalitas SK & Kader</th>
                        <th className="py-3 px-4">Aktivitas Ekosistem Aplikasi</th>
                        <th className="py-3 px-4 text-right">Skor CORE</th>
                        <th className="py-3 px-4">Tahap Pembinaan</th>
                        <th className="py-3 px-4 text-right">Tindakan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)] text-sm">
                      {filteredEcosystem.map((row) => {
                        const evalToShow = row.verifiedEval || row.latestEval;
                        const statusNorm = evalToShow ? normalizeEvaluationStatus(evalToShow.status) : null;
                        const tel = row.telemetry;
                        const suratTotal = tel.suratKeluarCount + tel.suratMasukCount;
                        return (
                          <tr key={row.key} className="hover:bg-[var(--bg-app)]/50 transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="font-semibold text-[var(--text-main)]">{row.namaPK}</div>
                              <div className="text-xs text-[var(--text-muted)] mt-0.5">
                                {row.organisasi} · {row.jenjang} · {row.zona} · Kec. {row.kecamatan}
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs font-semibold text-[var(--text-main)]">
                                {tel.hasActiveSkWorkspace ? 'Ruang Kerja SK Aktif' : tel.skStatusLabel}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
                                {row.memberCount} kader · {tel.niaCount} NIA
                              </div>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="text-xs text-[var(--text-main)] tabular-nums">
                                {suratTotal} Surat · {tel.agendaCount} Agenda · {tel.programCount} Proker
                                {tel.torCount > 0 ? ` (${tel.torCount} TOR)` : ''} · {row.visitCount}x Visitasi
                              </div>
                              <div className="flex items-center gap-2 mt-1">
                                <div className="w-20 h-1.5 rounded-full bg-[var(--bg-app)] overflow-hidden">
                                  <div
                                    className="h-full bg-emerald-600 rounded-full"
                                    style={{ width: `${tel.digitalReadinessPercent}%` }}
                                  />
                                </div>
                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                  {tel.digitalReadinessPercent}% siap digital ({tel.connectedPillarsCount}/5 pilar)
                                </span>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              {evalToShow ? (
                                <div>
                                  <span
                                    className={cn(
                                      'font-bold tabular-nums',
                                      evalToShow.grade === 'A'
                                        ? 'text-emerald-600 dark:text-emerald-400'
                                        : evalToShow.grade === 'B'
                                        ? 'text-sky-600 dark:text-sky-400'
                                        : evalToShow.grade === 'C'
                                        ? 'text-amber-600 dark:text-amber-400'
                                        : 'text-rose-600 dark:text-rose-400'
                                    )}
                                  >
                                    {evalToShow.finalScore}% ({evalToShow.grade})
                                  </span>
                                  <div className="text-[11px] text-[var(--text-muted)]">{statusNorm}</div>
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">Belum dinilai</span>
                              )}
                            </td>
                            <td className="py-3.5 px-4">
                              <div
                                className={cn(
                                  'text-xs font-semibold',
                                  row.tahapPembinaan === 'Mandiri & Unggul'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : row.tahapPembinaan === 'Berkembang'
                                    ? 'text-sky-600 dark:text-sky-400'
                                    : row.tahapPembinaan === 'Perlu Pendampingan'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-rose-600 dark:text-rose-400'
                                )}
                              >
                                {row.tahapPembinaan}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {evalToShow?.statusSK || tel.skStatusLabel}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDetailPkKey(row.key)}
                                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] text-xs font-medium text-[var(--text-main)] hover:bg-[var(--bg-app)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                >
                                  <Eye size={13} />
                                  <span>Detail</span>
                                </button>
                                {canSubmitSelfReport && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      evalToShow && canEditExistingEval(evalToShow)
                                        ? openEditModal(evalToShow)
                                        : openNewEvaluationModal(row.pk, row.namaPK)
                                    }
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                                  >
                                    {evalToShow && canEditExistingEval(evalToShow) ? 'Bimbing / Nilai' : 'Evaluasi'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Evaluasi & Akreditasi 5 Pilar */}
          {activeTab === 'evaluasi' && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredEvaluations.length === 0 ? (
                <div className="md:col-span-2 xl:col-span-3 bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-12 text-center space-y-3">
                  <ClipboardCheck className="mx-auto text-[var(--text-muted)]" size={32} />
                  <p className="text-sm font-semibold">Belum ada data evaluasi PK</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Klik tombol {canCoachAndVerify ? '"Input Evaluasi & Bimbingan"' : '"Ajukan Laporan PK"'} untuk menilai 5 pilar PK.
                  </p>
                </div>
              ) : (
                filteredEvaluations.map((ev) => {
                  const statusNorm = normalizeEvaluationStatus(ev.status);
                  const computed = calculateCoreScoreAndGrade(ev.scores);
                  return (
                    <div
                      key={ev.id}
                      className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-[var(--text-muted)]">
                              {ev.organisasi || 'IPNU'} · {ev.entityType} · {ev.zona || 'Zona -'}
                            </p>
                            <h3 className="text-base font-bold text-[var(--text-main)] truncate mt-0.5">
                              {ev.entityName}
                            </h3>
                            <p className="text-xs text-[var(--text-muted)]">
                              {ev.period} · {ev.statusSK || 'SK Terdata'}
                            </p>
                          </div>
                          <div
                            className={cn(
                              'w-11 h-11 rounded-xl border flex items-center justify-center text-lg font-bold shrink-0 tabular-nums',
                              ev.grade === 'A'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : ev.grade === 'B'
                                ? 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400'
                                : ev.grade === 'C'
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            )}
                          >
                            {ev.grade}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-muted)]">Capaian 5 Pilar</span>
                            <span className="font-bold tabular-nums text-[var(--text-main)]">
                              {ev.finalScore} / 100
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-[var(--bg-app)] overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                ev.grade === 'A'
                                  ? 'bg-emerald-600'
                                  : ev.grade === 'B'
                                  ? 'bg-sky-600'
                                  : ev.grade === 'C'
                                  ? 'bg-amber-500'
                                  : 'bg-rose-600'
                              )}
                              style={{ width: `${Math.min(100, Math.max(0, ev.finalScore))}%` }}
                            />
                          </div>
                        </div>

                        <div className="text-xs text-[var(--text-muted)] space-y-1 pt-1 border-t border-[var(--border-main)]">
                          <p>
                            Fokus bimbingan:{' '}
                            <span className="font-semibold text-[var(--text-main)]">
                              {computed.weakestPillar.shortLabel} ({computed.pillarAverages[computed.weakestPillar.key]}%)
                            </span>
                          </p>
                          {ev.catatanBimbingan && (
                            <p className="line-clamp-2">Arahan PC: {ev.catatanBimbingan}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-[var(--border-main)] text-xs">
                        <span
                          className={cn(
                            'font-semibold',
                            statusNorm === 'Terverifikasi'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : statusNorm === 'Dalam Bimbingan'
                              ? 'text-amber-600 dark:text-amber-400'
                              : statusNorm === 'Diajukan'
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-[var(--text-muted)]'
                          )}
                        >
                          {statusNorm}
                        </span>

                        <div className="flex items-center gap-2">
                          {canCoachAndVerify && statusNorm !== 'Terverifikasi' && (
                            <button
                              type="button"
                              onClick={() => handleVerifyQuick(ev)}
                              className="text-emerald-600 dark:text-emerald-400 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 size={13} />
                              <span>Verifikasi</span>
                            </button>
                          )}
                          {canEditExistingEval(ev) && (
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              className="text-sky-600 dark:text-sky-400 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit2 size={13} />
                              <span>Ubah</span>
                            </button>
                          )}
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => setDeleteConfirm({ isOpen: true, id: ev.id })}
                              className="text-rose-600 dark:text-rose-400 font-semibold hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: Catatan Bimbingan & Rencana Tindak Lanjut (RTL) */}
          {activeTab === 'bimbingan' && (
            <div className="space-y-4">
              {coachingItems.length === 0 ? (
                <div className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-12 text-center space-y-2">
                  <MessageSquareText className="mx-auto text-[var(--text-muted)]" size={32} />
                  <p className="text-sm font-semibold">Belum ada antrean kendala atau catatan bimbingan aktif</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Catatan kendala dari PK dan arahan tindak lanjut dari PC/Koorzon akan tampil berurutan di sini.
                  </p>
                </div>
              ) : (
                coachingItems.map((ev) => {
                  const statusNorm = normalizeEvaluationStatus(ev.status);
                  const computed = calculateCoreScoreAndGrade(ev.scores);
                  return (
                    <div
                      key={ev.id}
                      className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-5 space-y-4"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-main)] pb-3">
                        <div>
                          <h3 className="text-base font-bold text-[var(--text-main)]">{ev.entityName}</h3>
                          <p className="text-xs text-[var(--text-muted)]">
                            {ev.organisasi || 'IPNU'} · {ev.entityType} · {ev.zona || '-'} · Status: {statusNorm} · Skor {ev.finalScore}% ({ev.grade})
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {ev.buktiDokumenUrl && (
                            <a
                              href={ev.buktiDokumenUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 rounded-lg border border-[var(--border-main)] text-xs font-medium text-[var(--text-main)] hover:bg-[var(--bg-app)] inline-flex items-center gap-1"
                            >
                              <ExternalLink size={13} />
                              <span>Bukti Arsip</span>
                            </a>
                          )}
                          {canEditExistingEval(ev) && (
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              {canCoachAndVerify ? 'Tulis Bimbingan / Verifikasi' : 'Perbarui Progres'}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
                        <div className="space-y-1.5">
                          <p className="font-semibold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                            <AlertCircle size={14} />
                            <span>Kendala Dilaporkan PK</span>
                          </p>
                          {ev.kendalaChecklist && ev.kendalaChecklist.length > 0 && (
                            <ul className="list-disc pl-4 space-y-0.5 text-[var(--text-muted)]">
                              {ev.kendalaChecklist.map((k) => (
                                <li key={k}>{k}</li>
                              ))}
                            </ul>
                          )}
                          <p className="text-[var(--text-main)] leading-relaxed">
                            {ev.kendalaUtama || 'Tidak ada catatan kendala tambahan.'}
                          </p>
                        </div>

                        <div className="space-y-1.5">
                          <p className="font-semibold text-sky-600 dark:text-sky-400 flex items-center gap-1.5">
                            <Compass size={14} />
                            <span>Arahan Pembimbingan PC / Koorzon</span>
                          </p>
                          <p className="text-[var(--text-main)] leading-relaxed">
                            {ev.catatanBimbingan || computed.weakestPillar.coachingAction}
                          </p>
                          {ev.pembimbingName && (
                            <p className="text-[var(--text-muted)]">Pembimbing: {ev.pembimbingName}</p>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <p className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                            <ShieldCheck size={14} />
                            <span>Target Rencana Tindak Lanjut (RTL)</span>
                          </p>
                          <p className="text-[var(--text-main)] leading-relaxed">
                            {ev.rencanaTindakLanjut || 'Menunggu penetapan target tindak lanjut bersama Koorzon.'}
                          </p>
                          {ev.tenggatTindakLanjut && (
                            <p className="text-[var(--text-muted)] tabular-nums">
                              Tenggat: {ev.tenggatTindakLanjut}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </>
      )}

      {/* PK Holistic Detail Modal */}
      <AnimatePresence>
        {detailRow && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDetailPkKey(null)}
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="relative w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 space-y-3.5 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-3">
                <div>
                  <p className="text-[11px] font-medium text-[var(--text-muted)]">
                    {detailRow.organisasi} · {detailRow.jenjang} · {detailRow.zona} ({detailRow.koorzon})
                  </p>
                  <h2 className="text-lg font-bold text-[var(--text-main)] mt-0.5">
                    {detailRow.namaPK}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Kec. {detailRow.kecamatan} · Ketua: {detailRow.pk?.namaKetua || 'Belum terdata'} · {detailRow.memberCount} kader terdaftar
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailPkKey(null)}
                  className="p-1.5 rounded-lg border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {detailRow.latestEval ? (
                <>
                  {(() => {
                    const activeEv = detailRow.verifiedEval || detailRow.latestEval!;
                    const breakdown = calculateCoreScoreAndGrade(activeEv.scores);
                    return (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3">
                          <div>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Evaluasi {activeEv.period} · {normalizeEvaluationStatus(activeEv.status)} · {activeEv.statusSK || 'SK Terdata'}
                            </p>
                            <p className="text-base font-bold tabular-nums text-[var(--text-main)] mt-0.5">
                              Skor Ekosistem: {activeEv.finalScore}% (Grade {activeEv.grade})
                            </p>
                          </div>
                          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                            {detailRow.tahapPembinaan}
                          </p>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                          {PK_CORE_PILLARS.map((pillar) => {
                            const val = breakdown.pillarAverages[pillar.key];
                            return (
                              <div
                                key={pillar.key}
                                className="border border-[var(--border-main)] rounded-xl p-2.5 space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                  <span className="font-semibold text-[var(--text-main)] truncate" title={pillar.label}>{pillar.label}</span>
                                  <span className="font-bold tabular-nums shrink-0">{val}%</span>
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-[var(--bg-app)] overflow-hidden">
                                  <div
                                    className="h-full bg-emerald-600 rounded-full"
                                    style={{ width: `${Math.min(100, val)}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="border border-[var(--border-main)] rounded-xl p-3 space-y-1.5 text-xs">
                          <p className="font-semibold text-[var(--text-main)]">
                            Rekomendasi Prioritas ({breakdown.weakestPillar.label}):
                          </p>
                          <p className="text-[var(--text-muted)] leading-relaxed">
                            {activeEv.catatanBimbingan || breakdown.weakestPillar.coachingAction}
                          </p>
                          {activeEv.rencanaTindakLanjut && (
                            <p className="text-[var(--text-main)] pt-1 border-t border-[var(--border-main)]">
                              Target RTL: {activeEv.rencanaTindakLanjut}
                              {activeEv.tenggatTindakLanjut ? ` (Tenggat: ${activeEv.tenggatTindakLanjut})` : ''}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <div className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-4 text-xs text-[var(--text-muted)]">
                  Komisariat ini belum memiliki catatan evaluasi CORE pada periode berjalan.
                </div>
              )}

              <div className="border border-[var(--border-main)] rounded-xl p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                    <Layers size={14} className="text-emerald-600 dark:text-emerald-400" />
                    <span>Jejak Integrasi Modul Caruban Core (5 Pilar)</span>
                  </p>
                  <span className="text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {detailRow.telemetry.connectedPillarsCount}/5 pilar terhubung ·{' '}
                    {detailRow.telemetry.digitalReadinessPercent}% kesiapan digital
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {PK_CORE_PILLARS.map((pillar) => {
                    const ev = detailRow.telemetry.pillarEvidence[pillar.key];
                    return (
                      <div
                        key={pillar.key}
                        className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-lg p-2.5 flex flex-col justify-between gap-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-[var(--text-main)]">
                            {pillar.shortLabel}
                          </span>
                          <span
                            className={cn(
                              'text-[11px] font-medium shrink-0',
                              ev.hasEvidence
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-[var(--text-muted)]'
                            )}
                          >
                            {ev.hasEvidence ? 'Tercatat' : 'Belum ada data'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                          {ev.summary}
                        </p>
                        <Link
                          to={ev.appRoute}
                          onClick={() => setDetailPkKey(null)}
                          className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline inline-flex items-center gap-1 w-fit"
                        >
                          <span>Buka {ev.appMenuLabel}</span>
                          <ArrowUpRight size={12} />
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="border border-[var(--border-main)] rounded-xl p-3 space-y-1 text-xs">
                <p className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                  <Compass size={14} className="text-sky-600" />
                  <span>Riwayat Visitasi Lapangan ({detailRow.visitCount}x)</span>
                </p>
                {detailRow.lastVisit ? (
                  <p className="text-[var(--text-muted)] leading-relaxed">
                    Kunjungan terakhir: {detailRow.lastVisit.tanggalVisitasi} ({detailRow.lastVisit.status}) —{' '}
                    {detailRow.lastVisit.rekomendasi ||
                      detailRow.lastVisit.catatanKaderisasi ||
                      detailRow.lastVisit.catatanAdministrasi ||
                      'Dokumentasi visitasi tersimpan di menu Visitasi.'}
                  </p>
                ) : (
                  <p className="text-[var(--text-muted)]">Belum ada jadwal/riwayat visitasi tercatat.</p>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
                <Link
                  to="/visitasi"
                  className="px-3.5 py-2 rounded-lg border border-[var(--border-main)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-app)]"
                >
                  Buka Menu Visitasi
                </Link>
                {canSubmitSelfReport && (
                  <button
                    type="button"
                    onClick={() => {
                      const row = detailRow;
                      setDetailPkKey(null);
                      if (row.latestEval && canEditExistingEval(row.latestEval)) {
                        openEditModal(row.latestEval);
                      } else {
                        openNewEvaluationModal(row.pk, row.namaPK);
                      }
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    {detailRow.latestEval && canEditExistingEval(detailRow.latestEval)
                      ? 'Perbarui Evaluasi & Bimbingan'
                      : 'Buat Evaluasi PK Ini'}
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Evaluation & Coaching Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !saving && setIsModalOpen(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="relative w-full max-w-5xl max-h-[92dvh] overflow-y-auto bg-[var(--bg-card)] border border-[var(--border-main)] rounded-2xl p-4 sm:p-5 shadow-2xl space-y-3.5"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[var(--border-main)] pb-2.5">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[var(--text-main)]">
                    {formData.id ? 'Perbarui Evaluasi & Pembimbingan PK' : 'Form Evaluasi Ekosistem PK'}
                  </h2>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Khusus Pimpinan Komisariat (SLTP, SLTA, dan Pondok Pesantren). Skor akhir: {formComputed.finalScore}% (Grade {formComputed.grade}).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => !saving && setIsModalOpen(false)}
                  className="p-1.5 rounded-lg border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3.5">
                {/* Identity & Legalitas Block */}
                <div className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3.5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    1. Identitas & Legalitas Pimpinan Komisariat (PK)
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Pilih dari Master PK
                      </label>
                      <select
                        value={isManualPkEntry ? '__manual__' : formData.pkDocId}
                        onChange={(e) => handleSelectMasterPK(e.target.value)}
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      >
                        <option value="">-- Pilih PK Terdaftar --</option>
                        {pks.map((pk) => (
                          <option key={pk.id} value={pk.id}>
                            {pk.namaPK} ({pk.organisasi} · {pk.zona})
                          </option>
                        ))}
                        <option value="__manual__">+ Ketik PK Baru / Belum di Master PK</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Nama Resmi PK (Sekolah / Pondok)
                      </label>
                      <input
                        type="text"
                        value={formData.entityName}
                        onChange={(e) => setFormData({ ...formData, entityName: e.target.value })}
                        placeholder="Contoh: PK MA Babakan Ciwaringin"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Jenjang PK</label>
                      <select
                        value={formData.entityType}
                        onChange={(e) =>
                          setFormData({ ...formData, entityType: e.target.value as PKJenjangType })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      >
                        {PK_JENJANG_OPTIONS.map((j) => (
                          <option key={j} value={j}>
                            {j}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Banom</label>
                      <select
                        value={formData.organisasi}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            organisasi: e.target.value as 'IPNU' | 'IPPNU' | 'BERSAMA',
                          })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      >
                        <option value="IPNU">IPNU</option>
                        <option value="IPPNU">IPPNU</option>
                        <option value="BERSAMA">IPNU & IPPNU</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Status SK / SP</label>
                      <select
                        value={formData.statusSK}
                        onChange={(e) =>
                          setFormData({ ...formData, statusSK: e.target.value as PKSkStatus })
                        }
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      >
                        <option value="SK Aktif">SK Aktif</option>
                        <option value="Masa Perpanjangan">Masa Perpanjangan</option>
                        <option value="Belum Ber-SK">Belum Ber-SK</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Periode Evaluasi</label>
                      <input
                        type="text"
                        value={formData.period}
                        onChange={(e) => setFormData({ ...formData, period: e.target.value })}
                        placeholder="Semester 1 - 2026"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Zona / Koorzon</label>
                      <input
                        type="text"
                        value={formData.zona}
                        onChange={(e) => setFormData({ ...formData, zona: e.target.value })}
                        placeholder="Zona 1"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">Kecamatan</label>
                      <input
                        type="text"
                        value={formData.kecamatan}
                        onChange={(e) => setFormData({ ...formData, kecamatan: e.target.value })}
                        placeholder="Nama Kecamatan"
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[var(--text-muted)]">
                        Tautan Bukti Arsip / LPJ (Opsional)
                      </label>
                      <input
                        type="url"
                        value={formData.buktiDokumenUrl}
                        onChange={(e) =>
                          setFormData({ ...formData, buktiDokumenUrl: e.target.value })
                        }
                        placeholder="https://drive.google.com/..."
                        className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                      />
                    </div>
                  </div>
                </div>

                {/* 5 Pillars Rubric */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      2. Penilaian 5 Pilar Ekosistem PK (Skor 1–5)
                    </h3>
                    <span className="text-xs font-bold tabular-nums text-[var(--text-main)]">
                      Skor Sementara: {formComputed.finalScore}% · Grade {formComputed.grade}
                    </span>
                  </div>

                  {selectedPkTelemetry && (
                    <div className="bg-emerald-500/5 border border-emerald-500/25 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                          <Sparkles size={14} />
                          <span>Asisten Penilaian Berbasis Data Aplikasi ({selectedPkTelemetry.connectedPillarsCount}/5 pilar aktif)</span>
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                          {selectedPkTelemetry.skStatusLabel} ·{' '}
                          {selectedPkTelemetry.suratKeluarCount + selectedPkTelemetry.suratMasukCount} Surat ·{' '}
                          {selectedPkTelemetry.memberCount} Kader ({selectedPkTelemetry.niaCount} NIA) ·{' '}
                          {selectedPkTelemetry.programCount} Proker ({selectedPkTelemetry.torCount} TOR) ·{' '}
                          {selectedPkTelemetry.visitCount}x Visitasi
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplySuggestedScores}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Isi Skor Otomatis dari Data Aplikasi
                      </button>
                    </div>
                  )}

                  {PK_CORE_PILLARS.map((pillar, pIdx) => {
                    const pillarEv = selectedPkTelemetry?.pillarEvidence[pillar.key];
                    return (
                    <div
                      key={pillar.key}
                      className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <div>
                          <h4 className="text-xs sm:text-sm font-bold text-[var(--text-main)]">
                            0{pIdx + 1}. {pillar.label}
                          </h4>
                          <p className="text-[11px] text-[var(--text-muted)]">{pillar.description}</p>
                          {pillarEv && (
                            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5 font-medium">
                              Data Aplikasi ({pillarEv.appMenuLabel}): {pillarEv.summary}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                          {formComputed.pillarAverages[pillar.key]}%
                        </span>
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                        {pillar.questions.map((question, qIdx) => {
                          const currentScore = formData.scores[pillar.key][qIdx] || 0;
                          return (
                            <div
                              key={qIdx}
                              className="bg-[var(--bg-card)] border border-[var(--border-main)] rounded-xl p-3 space-y-2 flex flex-col justify-between"
                            >
                              <p className="text-xs font-medium text-[var(--text-main)]">{question}</p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {[1, 2, 3, 4, 5].map((scoreVal) => (
                                  <button
                                    key={scoreVal}
                                    type="button"
                                    onClick={() => handleScoreChange(pillar.key, qIdx, scoreVal)}
                                    className={cn(
                                      'w-8 h-8 rounded-lg text-xs font-bold transition-colors cursor-pointer tabular-nums',
                                      currentScore === scoreVal
                                        ? 'bg-emerald-600 text-white'
                                        : 'bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                                    )}
                                  >
                                    {scoreVal}
                                  </button>
                                ))}
                                <span className="text-[11px] text-[var(--text-muted)] ml-1">
                                  {currentScore ? RATING_DESCRIPTIONS[currentScore] : 'Pilih skor 1–5'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Kendala & Coaching Notes */}
                <div className="bg-[var(--bg-app)] border border-[var(--border-main)] rounded-xl p-5 space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    3. Pemetaan Kendala, Pembimbingan & Rencana Tindak Lanjut
                  </h3>

                  <div className="space-y-2">
                    <label className="text-xs font-medium text-[var(--text-muted)]">
                      Kendala yang Dihadapi PK (Pilih yang sesuai)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {PK_KENDALA_OPTIONS.map((opt) => {
                        const checked = formData.kendalaChecklist.includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleKendalaItem(opt)}
                            className={cn(
                              'text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer',
                              checked
                                ? 'bg-rose-500/10 border-rose-500/40 text-rose-700 dark:text-rose-300 font-semibold'
                                : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                            )}
                          >
                            {checked ? '✓ ' : ''}
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[var(--text-muted)]">
                      Catatan Kendala / Situasi Spesifik di Sekolah atau Pesantren
                    </label>
                    <textarea
                      rows={2}
                      value={formData.kendalaUtama}
                      onChange={(e) => setFormData({ ...formData, kendalaUtama: e.target.value })}
                      placeholder="Tuliskan kondisi lapangan, dukungan kepala sekolah/pengasuh, atau kebutuhan pendampingan..."
                      className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg p-3 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                    />
                  </div>

                  {canCoachAndVerify && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-main)]">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[var(--text-muted)]">
                          Arahan & Catatan Pembimbingan PC / Koorzon
                        </label>
                        <textarea
                          rows={3}
                          value={formData.catatanBimbingan}
                          onChange={(e) =>
                            setFormData({ ...formData, catatanBimbingan: e.target.value })
                          }
                          placeholder={`Rekomendasi otomatis: ${formComputed.weakestPillar.coachingAction}`}
                          className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg p-3 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                        />
                      </div>

                      <div className="space-y-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-[var(--text-muted)]">
                            Target Rencana Tindak Lanjut (RTL)
                          </label>
                          <input
                            type="text"
                            value={formData.rencanaTindakLanjut}
                            onChange={(e) =>
                              setFormData({ ...formData, rencanaTindakLanjut: e.target.value })
                            }
                            placeholder="Contoh: Pengajuan SK baru & Makesta Zona 2"
                            className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-3 py-2 text-xs text-[var(--text-main)] outline-none focus:border-emerald-600"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[var(--text-muted)]">
                              Tahap Pembinaan
                            </label>
                            <select
                              value={formData.tahapPembinaan}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  tahapPembinaan: e.target.value as PKCoachingStage,
                                })
                              }
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none"
                            >
                              <option value="Mandiri & Unggul">Mandiri & Unggul</option>
                              <option value="Berkembang">Berkembang</option>
                              <option value="Perlu Pendampingan">Perlu Pendampingan</option>
                              <option value="Perintis / Vakum">Perintis / Vakum</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-[var(--text-muted)]">
                              Tenggat RTL
                            </label>
                            <input
                              type="date"
                              value={formData.tenggatTindakLanjut}
                              onChange={(e) =>
                                setFormData({ ...formData, tenggatTindakLanjut: e.target.value })
                              }
                              className="w-full bg-[var(--bg-card)] border border-[var(--border-main)] rounded-lg px-2.5 py-2 text-xs text-[var(--text-main)] outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Sticky Footer Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-[var(--border-main)]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2.5 rounded-lg border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => saveEvaluationWithStatus('Draft')}
                  className="px-4 py-2.5 rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-semibold text-[var(--text-main)] hover:opacity-85 cursor-pointer"
                >
                  Simpan Draft
                </button>
                {canCoachAndVerify ? (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveEvaluationWithStatus('Dalam Bimbingan')}
                      className="px-4 py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Tandai Dalam Bimbingan
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => saveEvaluationWithStatus('Terverifikasi')}
                      className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      {saving && <Loader2 size={14} className="animate-spin" />}
                      <span>Simpan & Verifikasi</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => saveEvaluationWithStatus('Diajukan')}
                    className="px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {saving && <Loader2 size={14} className="animate-spin" />}
                    <span>Ajukan ke PC / Koorzon</span>
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        isOpen={deleteConfirm.isOpen}
        title="Hapus Evaluasi PK"
        message="Apakah Anda yakin ingin menghapus data evaluasi CORE PK ini? Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus"
        isDestructive={true}
        onConfirm={handleDelete}
        onCancel={() => setDeleteConfirm({ isOpen: false, id: null })}
      />
    </div>
  );
};

export default CoreModule;
