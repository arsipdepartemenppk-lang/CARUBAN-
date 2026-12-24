import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Compass,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  IdCard,
  Lock,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useWorkspace } from './WorkspaceProvider';
import { isAdminOrDeveloper, isPKOrAbove } from '../../utils/rbac';
import { decryptMemberRecord } from '../../utils/memberUserSync';
import { getWorkspaceRoleLabel } from '../../services/workspaceService';
import {
  getPedomanBanomProfile,
  resolveEffectiveWorkspaceSkDates,
} from '../../utils/pedomanIpnuIppnu';
import {
  isValidSkStructureEntry,
  type LookupMemberCandidate,
} from '../../utils/skParser';
import {
  doesMemberMatchWorkspaceScope,
  matchWorkspaceMemberIdentity,
} from '../../utils/workspaceRosterUtils';
import type { Member } from '../../pages/DataAnggota';
import { WorkspaceProfileLegality } from './WorkspaceProfileLegality';
import { WorkspaceStructureReshuffle } from './WorkspaceStructureReshuffle';
import { WorkspaceRosterAndMembers } from './WorkspaceRosterAndMembers';
import { WorkspacePolicyLog } from './WorkspacePolicyLog';
import { WorkspaceProgramKerja } from './WorkspaceProgramKerja';
import { WorkspaceCoreCockpit } from './WorkspaceCoreCockpit';
import { WorkspaceSecretariat } from './WorkspaceSecretariat';
import {
  WorkspaceFinance,
  type WorkspaceKasTransaction,
} from './WorkspaceFinance';
import { WorkspaceLpjCompiler } from './WorkspaceLpjCompiler';
import { SkPublisherPanel, type SkPublisherPreset } from './SkPublisherPanel';
import type {
  WorkspaceMember,
  WorkspaceMenuKey,
  WorkspaceNotulensi,
  WorkspacePolicy,
  WorkspaceProgram,
} from '../../types/workspace';
import { toReadableDateString } from '../../utils/timestampUtils';

interface WorkspaceNavItem {
  key: WorkspaceMenuKey;
  label: string;
  description: string;
  icon: React.ElementType;
}

const WORKSPACE_TABS: WorkspaceNavItem[] = [
  {
    key: 'profil',
    label: 'Profil & Legalitas',
    description: 'Identitas lembaga, pedoman PP, QR & masa berlaku SP',
    icon: Building2,
  },
  {
    key: 'struktur',
    label: 'Struktur & Reshuffle',
    description: 'Susunan pengurus baku, tupoksi & riwayat SP',
    icon: Users,
  },
  {
    key: 'kepengurusan_anggota',
    label: 'Data Kepengurusan & Anggota',
    description: 'Data pengurus SP, anggota & kartu identitas lengkap',
    icon: IdCard,
  },
  {
    key: 'kebijakan',
    label: 'Log Kebijakan Pimpinan',
    description: 'Ketetapan forum rapat resmi & keputusan organisasi',
    icon: FileText,
  },
  {
    key: 'program',
    label: 'Program Kerja',
    description: 'Rencana kerja per bidang, realisasi & dokumentasi',
    icon: ClipboardList,
  },
  {
    key: 'core',
    label: 'Kokpit Koorzon & Wilayah',
    description: 'Khusus Koorzon, Admin & Developer — radar zona & visitasi',
    icon: Compass,
  },
  {
    key: 'kesekretariatan',
    label: 'Kesekretariatan (Sekretaris)',
    description: 'Persuratan terkunci, agenda, notulensi rapat & arsip resmi',
    icon: BookOpen,
  },
  {
    key: 'keuangan',
    label: 'Kebendaharaan & Kas (Bendahara)',
    description: 'Buku kas umum, donasi & realisasi anggaran',
    icon: Wallet,
  },
  {
    key: 'lpj',
    label: 'Kompilasi LPJ Otomatis',
    description: 'Rekapitulasi pertanggungjawaban akhir masa khidmat',
    icon: FileSpreadsheet,
  },
];

export const WorkspaceShell: React.FC = () => {
  const { user, userData, role } = useFirebase();
  const {
    availableWorkspaces,
    pendingWorkspaces,
    activeWorkspace,
    activeMembership,
    capability,
    canPublishSk,
    switchWorkspace,
  } = useWorkspace();

  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') as WorkspaceMenuKey | null;
  const requestedSubTab =
    searchParams.get('subtab') === 'notulensi' ? 'notulensi' : undefined;
  const requestedAgendaId = searchParams.get('agendaId') || undefined;
  const initialTab: WorkspaceMenuKey = WORKSPACE_TABS.some((t) => t.key === requestedTab)
    ? (requestedTab as WorkspaceMenuKey)
    : 'profil';

  const [activeTab, setActiveTab] = useState<WorkspaceMenuKey>(initialTab);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [wsMembers, setWsMembers] = useState<WorkspaceMember[]>([]);
  const [policies, setPolicies] = useState<WorkspacePolicy[]>([]);
  const [programs, setPrograms] = useState<WorkspaceProgram[]>([]);
  const [agendas, setAgendas] = useState<any[]>([]);
  const [lettersOut, setLettersOut] = useState<any[]>([]);
  const [lettersInCount, setLettersInCount] = useState(0);
  const [attendances, setAttendances] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<WorkspaceKasTransaction[]>([]);
  const [notulensiList, setNotulensiList] = useState<WorkspaceNotulensi[]>([]);
  const [fullMembers, setFullMembers] = useState<Member[]>([]);

  // Exclusive SK Publisher Modal (only Admin, Developer, Sekjen / Sekretaris PC)
  const [isPublishSkOpen, setIsPublishSkOpen] = useState(false);
  const [skPreset, setSkPreset] = useState<SkPublisherPreset | null>(null);

  const isGlobalAdmin = isAdminOrDeveloper(role);
  const isDeveloper = role === 'developer';
  const canViewKoorzonCockpit =
    isGlobalAdmin || capability.canAccessKoorzonCockpit || capability.isKoorzon;

  const visibleTabs = useMemo(
    () => WORKSPACE_TABS.filter((t) => t.key !== 'core' || canViewKoorzonCockpit),
    [canViewKoorzonCockpit]
  );

  useEffect(() => {
    if (requestedTab && visibleTabs.some((t) => t.key === requestedTab)) {
      setActiveTab(requestedTab);
    } else if (activeTab === 'core' && !canViewKoorzonCockpit) {
      setActiveTab('profil');
      if (requestedTab === 'core') {
        setSearchParams({ tab: 'profil' }, { replace: true });
      }
    }
  }, [requestedTab, visibleTabs, activeTab, canViewKoorzonCockpit, setSearchParams]);

  // Deep link support from Master PK: ?workspaceId=... or ?createPkId=...
  const requestedWorkspaceId = searchParams.get('workspaceId');
  const requestedCreatePkId = searchParams.get('createPkId');

  useEffect(() => {
    if (!requestedWorkspaceId) return;
    const existsInAvailable = availableWorkspaces.some(
      (opt) => opt.workspace.id === requestedWorkspaceId
    );
    if (!existsInAvailable) return;

    if (activeWorkspace?.id !== requestedWorkspaceId) {
      void switchWorkspace(requestedWorkspaceId);
    }
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('workspaceId');
    setSearchParams(nextParams, { replace: true });
  }, [
    requestedWorkspaceId,
    availableWorkspaces,
    activeWorkspace?.id,
    switchWorkspace,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    if (!requestedCreatePkId || !canPublishSk || !user?.uid) return;
    let cancelled = false;
    getDoc(doc(db, 'master_pk', requestedCreatePkId))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const pkData = snap.data() as any;
        setSkPreset({
          master_pk_id: snap.id,
          banom: pkData.organisasi === 'IPPNU' ? 'IPPNU' : 'IPNU',
          tingkatan: 'PK',
          nama_lembaga: pkData.namaPk || pkData.namaPK || '',
          zona_koorzon: pkData.zona || 'Zona 1',
          alamat: pkData.alamat || '',
          lat: typeof pkData.lat === 'number' ? pkData.lat : undefined,
          lng: typeof pkData.lng === 'number' ? pkData.lng : undefined,
        });
        setIsPublishSkOpen(true);
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('createPkId');
        setSearchParams(nextParams, { replace: true });
      })
      .catch((err) => {
        console.warn('Prefill Master PK notice:', err?.message || err);
      });

    return () => {
      cancelled = true;
    };
  }, [requestedCreatePkId, canPublishSk, user?.uid, searchParams, setSearchParams]);

  // Load decrypted members once (PK+ officers only; regular users read their own doc) for NIA lookup
  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    const qMembers = isPKOrAbove(role)
      ? query(collection(db, 'members'), limit(350))
      : query(collection(db, 'members'), where('userId', '==', user.uid), limit(5));
    getDocs(qMembers)
      .then((snap) => {
        if (cancelled) return;
        const list = snap.docs
          .map((d) => decryptMemberRecord(d.data(), d.id) as Member | null)
          .filter((m): m is Member => Boolean(m))
          .sort((a, b) => (a.namaLengkap || '').localeCompare(b.namaLengkap || ''));
        setFullMembers(list);
      })
      .catch((err) => {
        console.warn('WorkspaceShell members load notice:', err?.message || err);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.uid, role]);

  const decryptedMembers = useMemo<LookupMemberCandidate[]>(
    () =>
      fullMembers.map((m) => ({
        id: m.id,
        namaLengkap: m.namaLengkap,
        nomorIndukAnggota: m.nomorIndukAnggota,
        niaPusat: m.niaPusat,
        niaCabang: m.niaCabang,
        email: m.email,
        userId: m.userId,
        organisasi: m.organisasi,
      })),
    [fullMembers]
  );

  // Subscribe to workspace-scoped operational collections
  useEffect(() => {
    if (!activeWorkspace?.id) {
      setWsMembers([]);
      setPolicies([]);
      setPrograms([]);
      setAgendas([]);
      setLettersOut([]);
      setLettersInCount(0);
      setTransactions([]);
      setNotulensiList([]);
      return;
    }

    const wsId = activeWorkspace.id;

    const unsubMembers = onSnapshot(
      query(collection(db, 'workspace_members'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setWsMembers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceMember)));
      },
      (err) => {
        console.warn('WorkspaceShell members list notice:', err?.message || err);
      }
    );

    const unsubPolicies = onSnapshot(
      query(collection(db, 'workspace_policies'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setPolicies(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspacePolicy)));
      },
      (err) => {
        console.warn('WorkspaceShell policies notice:', err?.message || err);
      }
    );

    const unsubPrograms = onSnapshot(
      query(collection(db, 'workspace_programs'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setPrograms(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceProgram)));
      },
      (err) => {
        console.warn('WorkspaceShell programs notice:', err?.message || err);
      }
    );

    const unsubAgendas = onSnapshot(
      query(collection(db, 'agendas'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setAgendas(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('WorkspaceShell agendas notice:', err?.message || err);
      }
    );

    const unsubLettersOut = onSnapshot(
      query(collection(db, 'suratKeluar'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setLettersOut(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      },
      (err) => {
        console.warn('WorkspaceShell suratKeluar notice:', err?.message || err);
      }
    );

    const unsubLettersIn = onSnapshot(
      query(collection(db, 'suratMasuk'), where('workspace_id', '==', wsId), limit(300)),
      (snap) => {
        setLettersInCount(snap.size);
      },
      (err) => {
        console.warn('WorkspaceShell suratMasuk notice:', err?.message || err);
      }
    );

    const unsubKas = onSnapshot(
      query(collection(db, 'kas_transaksi'), where('workspace_id', '==', wsId), limit(500)),
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceKasTransaction))
        );
      },
      (err) => {
        console.warn('WorkspaceShell kas notice:', err?.message || err);
      }
    );

    const unsubNotulensi = onSnapshot(
      query(collection(db, 'workspace_notulensi'), where('workspace_id', '==', wsId), limit(200)),
      (snap) => {
        setNotulensiList(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceNotulensi))
        );
      },
      (err) => {
        console.warn('WorkspaceShell notulensi notice:', err?.message || err);
      }
    );

    return () => {
      unsubMembers();
      unsubPolicies();
      unsubPrograms();
      unsubAgendas();
      unsubLettersOut();
      unsubLettersIn();
      unsubKas();
      unsubNotulensi();
    };
  }, [activeWorkspace?.id]);

  // Scope attendance lookups strictly to the active workspace's agenda IDs
  useEffect(() => {
    if (!activeWorkspace?.id || agendas.length === 0) {
      setAttendances([]);
      return;
    }
    let cancelled = false;
    const agendaIds = agendas.map((a) => a.id).filter(Boolean).slice(0, 30);
    const chunks: string[][] = [];
    for (let i = 0; i < agendaIds.length; i += 10) {
      chunks.push(agendaIds.slice(i, i + 10));
    }

    Promise.all(
      chunks.map((chunk) =>
        getDocs(query(collection(db, 'attendances'), where('meetingId', 'in', chunk), limit(250)))
      )
    )
      .then((snaps) => {
        if (cancelled) return;
        const rows = snaps.flatMap((s) => s.docs.map((d) => ({ id: d.id, ...d.data() })));
        setAttendances(rows);
      })
      .catch((err) => {
        console.warn('WorkspaceShell attendances load notice:', err?.message || err);
      });

    return () => {
      cancelled = true;
    };
  }, [activeWorkspace?.id, agendas]);

  const activeMemberCount = useMemo(
    () =>
      wsMembers.filter(
        (m) => m.is_active !== false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
      ).length,
    [wsMembers]
  );

  const pedoman = useMemo(
    () =>
      activeWorkspace
        ? getPedomanBanomProfile(activeWorkspace.banom, activeWorkspace.tingkatan)
        : null,
    [activeWorkspace]
  );

  const scopedAnggotaCount = useMemo(() => {
    if (!activeWorkspace) return 0;
    const linkedIds = new Set<string>();
    wsMembers.forEach((wsm) => {
      if (wsm.is_active === false) return;
      const matched = matchWorkspaceMemberIdentity(wsm, fullMembers);
      if (matched) linkedIds.add(matched.id);
    });
    return fullMembers.filter((m) =>
      doesMemberMatchWorkspaceScope(m, activeWorkspace, linkedIds)
    ).length;
  }, [activeWorkspace, wsMembers, fullMembers]);

  const tabCounts = useMemo<Partial<Record<WorkspaceMenuKey, string>>>(
    () => ({
      struktur: `${activeMemberCount}`,
      kepengurusan_anggota: `${activeMemberCount}/${scopedAnggotaCount}`,
      kebijakan: `${policies.length}`,
      program: `${programs.length}`,
      kesekretariatan: `${lettersOut.length + lettersInCount + notulensiList.length}`,
      keuangan: `${transactions.length}`,
    }),
    [
      activeMemberCount,
      scopedAnggotaCount,
      policies.length,
      programs.length,
      lettersOut.length,
      lettersInCount,
      notulensiList.length,
      transactions.length,
    ]
  );

  const activeTabIndex = visibleTabs.findIndex((t) => t.key === activeTab);
  const currentTabMeta = visibleTabs[activeTabIndex >= 0 ? activeTabIndex : 0];
  const CurrentTabIcon = currentTabMeta.icon;

  const handleSelectTab = (key: WorkspaceMenuKey) => {
    if (key === 'core' && !canViewKoorzonCockpit) {
      setActiveTab('profil');
      setIsMobileMenuOpen(false);
      setSearchParams({ tab: 'profil' }, { replace: true });
      return;
    }
    setActiveTab(key);
    setIsMobileMenuOpen(false);
    if (searchParams.get('tab') !== key) {
      setSearchParams({ tab: key }, { replace: true });
    }
  };

  if (!isGlobalAdmin && !canPublishSk && availableWorkspaces.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-8 text-center space-y-3 text-[var(--text-main)]">
        <div className="w-11 h-11 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-center mx-auto text-[var(--text-muted)]">
          <Lock size={20} />
        </div>
        <h2 className="text-base font-black">Ruang Kerja Kepengurusan Belum Tersedia</h2>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
          Akun Anda belum tercantum dalam SP kepengurusan aktif. Menu Ruang Kerja Kepengurusan akan otomatis aktif pada akun Anda setelah Sekretaris PC / Admin Utama menerbitkan dan mengesahkan SP kepengurusan.
        </p>
      </div>
    );
  }

  const activeEffectiveEndDate = activeWorkspace
    ? resolveEffectiveWorkspaceSkDates({
        tglMulaiSk: activeWorkspace.tgl_mulai_sk,
        tglBerakhirSk: activeWorkspace.tgl_berakhir_sk,
        tingkatan: activeWorkspace.tingkatan,
      }).effectiveEndDate
    : '';

  const contextMetadataItems = activeWorkspace
    ? [
        `${activeWorkspace.banom} · ${activeWorkspace.tingkatan}`,
        pedoman ? `Kode ${pedoman.kodeOrganisasi}` : null,
        capability.isDeveloperFullControl
          ? 'Developer · Kendali Penuh'
          : activeMembership
            ? `${activeMembership.jabatan} · ${getWorkspaceRoleLabel(activeMembership.role_workspace, false)}`
            : null,
        capability.isWakilAdmin && !capability.isDeveloperFullControl
          ? capability.isWakilAdminInWindow
            ? 'Jendela Wakil Admin Aktif'
            : 'Di luar jendela waktu Wakil Admin'
          : null,
        `SP s.d. ${toReadableDateString(activeEffectiveEndDate)}`,
      ].filter(Boolean)
    : [
        'Mode Akun Personal',
        capability.isDeveloperFullControl ? 'Developer · Kendali Penuh' : null,
      ].filter(Boolean);

  return (
    <div className="space-y-6 text-[var(--text-main)]">
      {/* Spacious Page Header (mirrors Manajemen Hak Akses Admin) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[var(--border-main)] pb-5">
        <div className="space-y-1.5 min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            {contextMetadataItems.join('  ·  ')}
          </p>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-[var(--text-main)] flex items-center gap-3">
            <FolderKanban className="text-emerald-500 shrink-0" size={26} />
            <span className="truncate">
              {activeWorkspace ? activeWorkspace.nama_lembaga : 'Ruang Kerja Kepengurusan'}
            </span>
          </h1>
          <p className="text-sm text-[var(--text-muted)] max-w-3xl">
            {activeWorkspace && (activeMembership || capability.isDeveloperFullControl)
              ? `Masuk sebagai ${userData?.displayName || user?.email} (${capability.isDeveloperFullControl ? 'Developer · Kendali Penuh' : `${activeMembership?.jabatan} — ${activeMembership?.unit_bidang}`}). Setiap aktivitas tercatat otomatis pada audit log.`
              : canPublishSk
                ? 'Pilih ruang kerja kepengurusan aktif atau terbitkan SP kepengurusan baru untuk mengaktifkan akses pengurus secara otomatis.'
                : 'Pilih ruang kerja kepengurusan aktif yang tertaut dengan SP Anda tanpa akun email atau kata sandi terpisah.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {activeWorkspace && (
            <button
              type="button"
              onClick={() => switchWorkspace('personal')}
              className="px-4 py-2.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-[var(--bg-app)] text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              Kembali ke Akun Personal
            </button>
          )}
          {canPublishSk && (
            <button
              type="button"
              onClick={() => {
                setSkPreset(null);
                setIsPublishSkOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus size={15} />
              <span>Terbitkan &amp; Unggah SP Kepengurusan</span>
            </button>
          )}
        </div>
      </div>

      {/* When in Personal Mode: Workspace Selector + Pending SKs */}
      {!activeWorkspace || !capability.isWorkspaceMode ? (
        <div className="space-y-6">
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-main)] pb-3.5">
              <div>
                <h2 className="text-base font-black">
                  {isDeveloper
                    ? `Semua Ruang Kerja Pimpinan (${availableWorkspaces.length})`
                    : `Ruang Kerja Kepengurusan Tersedia (${availableWorkspaces.length})`}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Klik salah satu pimpinan di bawah untuk masuk ke panel pengelolaan kepengurusan.
                </p>
              </div>
            </div>

            {availableWorkspaces.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-main)] p-8 text-center space-y-3">
                <p className="text-sm font-bold">Belum Ada Ruang Kerja Kepengurusan Aktif</p>
                <p className="text-xs text-[var(--text-muted)] max-w-lg mx-auto">
                  {canPublishSk
                    ? 'Klik tombol "Terbitkan & Unggah SP Kepengurusan" untuk mengesahkan SP PC/PAC/PK/PR/PAR dan mengaktifkan ruang kerja pengurus secara otomatis.'
                    : 'Ruang kerja akan otomatis muncul setelah SP kepengurusan Anda diterbitkan oleh Sekretaris PC atau Admin Utama.'}
                </p>
                {canPublishSk && (
                  <button
                    type="button"
                    onClick={() => setIsPublishSkOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Terbitkan &amp; Unggah SP Kepengurusan</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {availableWorkspaces.map(({ workspace, membership }) => {
                  const cardEffectiveEnd = resolveEffectiveWorkspaceSkDates({
                    tglMulaiSk: workspace.tgl_mulai_sk,
                    tglBerakhirSk: workspace.tgl_berakhir_sk,
                    tingkatan: workspace.tingkatan,
                  }).effectiveEndDate;
                  return (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => switchWorkspace(workspace.id)}
                    className="group text-left rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/70 p-5 space-y-3 transition-all cursor-pointer flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                        <span className="text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                          {workspace.banom} · {workspace.tingkatan}
                          {workspace.status_sk !== 'active' ? ` · ${workspace.status_sk}` : ''}
                        </span>
                        <span className="text-[var(--text-muted)] font-medium tabular-nums">
                          s.d. {toReadableDateString(cardEffectiveEnd)}
                        </span>
                      </div>
                      <p className="text-base font-black leading-snug group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors">
                        {workspace.nama_lembaga}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-[var(--border-main)] flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span className="truncate">
                        {isDeveloper
                          ? 'Developer · Kendali Penuh'
                          : `${membership.jabatan} · ${getWorkspaceRoleLabel(membership.role_workspace, false)}`}
                      </span>
                      <ArrowRight
                        size={15}
                        className="shrink-0 text-[var(--text-muted)] group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all"
                      />
                    </div>
                  </button>
                  );
                })}
              </div>
            )}
          </div>

          {pendingWorkspaces.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 space-y-3">
              <p className="text-xs font-black text-amber-500 uppercase tracking-wider">
                Pengajuan SP Menunggu Moderasi Admin Utama ({pendingWorkspaces.length})
              </p>
              <div className="space-y-2">
                {pendingWorkspaces.map((pw) => (
                  <div
                    key={pw.id}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-sm">{pw.nama_lembaga}</p>
                      <p className="text-xs text-[var(--text-muted)]">
                        SP: {pw.nomor_sk} · Diajukan {toReadableDateString(pw.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {isDeveloper && (
                        <button
                          type="button"
                          onClick={() => switchWorkspace(pw.id)}
                          className="px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Masuk &amp; Kelola (Developer)
                        </button>
                      )}
                      <span className="text-xs font-bold text-amber-500">
                        Menunggu Persetujuan
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Active Workspace Mode: Spacious Vertical Menu Rail (Desktop) + Clean Collapsible Grid (Mobile/Tablet) */
        <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 items-start">
          {/* Mobile / Tablet Navigation Selector (replaces cramped horizontal overflow tabs) */}
          <div className="lg:hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[var(--bg-app)] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <CurrentTabIcon size={18} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Menu Ruang Kerja · {activeTabIndex + 1} dari {visibleTabs.length}
                  </p>
                  <p className="text-sm font-black truncate">{currentTabMeta.label}</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs font-bold whitespace-nowrap shrink-0">
                <span>{isMobileMenuOpen ? 'Tutup' : 'Pilih Menu'}</span>
                <ChevronDown
                  size={14}
                  className={cn('transition-transform', isMobileMenuOpen && 'rotate-180')}
                />
              </span>
            </button>

            {isMobileMenuOpen && (
              <div className="border-t border-[var(--border-main)] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-[var(--bg-app)]/60">
                {visibleTabs.map((tab, idx) => {
                  const Icon = tab.icon;
                  const isSelected = activeTab === tab.key;
                  const count = tabCounts[tab.key];
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => handleSelectTab(tab.key)}
                      className={cn(
                        'w-full text-left px-3.5 py-3 rounded-xl border transition-all flex items-start gap-3 cursor-pointer',
                        isSelected
                          ? 'bg-emerald-600 border-emerald-600 text-white shadow-md shadow-emerald-600/20'
                          : 'bg-[var(--bg-card)] border-[var(--border-main)] text-[var(--text-main)] hover:border-emerald-500/50'
                      )}
                    >
                      <div
                        className={cn(
                          'w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5',
                          isSelected
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--bg-app)] text-[var(--text-muted)]'
                        )}
                      >
                        <Icon size={16} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-black leading-snug">
                            {idx + 1}. {tab.label}
                          </span>
                          {count !== undefined && (
                            <span
                              className={cn(
                                'text-[11px] font-bold tabular-nums shrink-0',
                                isSelected ? 'text-white/90' : 'text-[var(--text-muted)]'
                              )}
                            >
                              {count}
                            </span>
                          )}
                        </div>
                        <p
                          className={cn(
                            'text-[11px] leading-snug mt-0.5',
                            isSelected ? 'text-emerald-50' : 'text-[var(--text-muted)]'
                          )}
                        >
                          {tab.description}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop Left Navigation Rail (spacious vertical cards, never squeezed horizontally) */}
          <aside className="hidden lg:block rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 space-y-2 sticky top-4">
            <div className="px-2.5 pt-1 pb-2 border-b border-[var(--border-main)]">
              <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                Navigasi Ruang Kerja
              </p>
            </div>
            <nav className="space-y-1.5" aria-label="Menu Ruang Kerja Kepengurusan">
              {visibleTabs.map((tab, idx) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.key;
                const count = tabCounts[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => handleSelectTab(tab.key)}
                    className={cn(
                      'w-full text-left px-3.5 py-3 rounded-xl transition-all flex items-start gap-3 cursor-pointer',
                      isSelected
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/20'
                        : 'text-[var(--text-main)] hover:bg-[var(--bg-app)]'
                    )}
                  >
                    <div
                      className={cn(
                        'w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                        isSelected
                          ? 'bg-white/20 text-white'
                          : 'bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)]'
                      )}
                    >
                      <Icon size={17} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold leading-snug">
                          {idx + 1}. {tab.label}
                        </span>
                        {count !== undefined && (
                          <span
                            className={cn(
                              'text-xs font-bold tabular-nums shrink-0',
                              isSelected ? 'text-white/90' : 'text-[var(--text-muted)]'
                            )}
                          >
                            {count}
                          </span>
                        )}
                      </div>
                      <p
                        className={cn(
                          'text-[11px] leading-snug mt-0.5 line-clamp-2',
                          isSelected ? 'text-emerald-50/90' : 'text-[var(--text-muted)]'
                        )}
                      >
                        {tab.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Active Module Viewport */}
          <section className="min-w-0 space-y-5">
            {/* Clean Active Section Title Bar with Quick Prev/Next */}
            <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center shrink-0">
                  <CurrentTabIcon size={20} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base sm:text-lg font-black tracking-tight truncate">
                    {activeTabIndex + 1}. {currentTabMeta.label}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">{currentTabMeta.description}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                <button
                  type="button"
                  disabled={activeTabIndex <= 0}
                  onClick={() => {
                    if (activeTabIndex > 0) handleSelectTab(visibleTabs[activeTabIndex - 1].key);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  title="Menu Sebelumnya"
                >
                  <ChevronLeft size={14} />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  disabled={activeTabIndex >= visibleTabs.length - 1}
                  onClick={() => {
                    if (activeTabIndex < visibleTabs.length - 1) {
                      handleSelectTab(visibleTabs[activeTabIndex + 1].key);
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  title="Menu Berikutnya"
                >
                  <span>Berikutnya</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>

            {activeTab === 'profil' && (
              <WorkspaceProfileLegality
                workspace={activeWorkspace}
                capability={capability}
                activeMemberCount={activeMemberCount}
              />
            )}
            {activeTab === 'struktur' && (
              <WorkspaceStructureReshuffle
                workspace={activeWorkspace}
                members={wsMembers}
                decryptedMembers={decryptedMembers}
                capability={capability}
              />
            )}
            {activeTab === 'kepengurusan_anggota' && (
              <WorkspaceRosterAndMembers
                workspace={activeWorkspace}
                wsMembers={wsMembers}
                allMembers={fullMembers}
                capability={capability}
              />
            )}
            {activeTab === 'kebijakan' && (
              <WorkspacePolicyLog
                workspace={activeWorkspace}
                policies={policies}
                capability={capability}
              />
            )}
            {activeTab === 'program' && (
              <WorkspaceProgramKerja
                workspace={activeWorkspace}
                members={wsMembers}
                programs={programs}
                agendas={agendas}
                letters={lettersOut}
                attendances={attendances}
                capability={capability}
              />
            )}
            {activeTab === 'core' && canViewKoorzonCockpit && (
              <WorkspaceCoreCockpit workspace={activeWorkspace} capability={capability} />
            )}
            {activeTab === 'kesekretariatan' && (
              <WorkspaceSecretariat
                workspace={activeWorkspace}
                capability={capability}
                lettersOut={lettersOut}
                lettersInCount={lettersInCount}
                agendas={agendas}
                attendances={attendances}
                policies={policies}
                notulensiList={notulensiList}
                wsMembers={wsMembers}
                initialSubTab={requestedSubTab}
                initialAgendaId={requestedAgendaId}
                onConsumeAgendaDeepLink={() => {
                  const nextParams = new URLSearchParams(searchParams);
                  nextParams.delete('subtab');
                  nextParams.delete('agendaId');
                  setSearchParams(nextParams, { replace: true });
                }}
              />
            )}
            {activeTab === 'keuangan' && (
              <WorkspaceFinance
                workspace={activeWorkspace}
                capability={capability}
                transactions={transactions}
                programs={programs}
              />
            )}
            {activeTab === 'lpj' && (
              <WorkspaceLpjCompiler
                workspace={activeWorkspace}
                members={wsMembers}
                policies={policies}
                programs={programs}
                agendas={agendas}
                lettersOut={lettersOut}
                attendances={attendances}
                transactions={transactions}
                capability={capability}
                onNavigateTab={setActiveTab}
              />
            )}
          </section>
        </div>
      )}

      {/* Exclusive Modal: Centralized SK Publisher (Admin, Developer, Sekjen/Sekretaris PC) */}
      {canPublishSk && isPublishSkOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-5xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 max-h-[92dvh] overflow-y-auto shadow-2xl">
            <SkPublisherPanel
              decryptedMembers={decryptedMembers}
              initialPreset={skPreset}
              onPublished={(wsId) => {
                setIsPublishSkOpen(false);
                setSkPreset(null);
                if (isGlobalAdmin) {
                  setTimeout(() => switchWorkspace(wsId), 350);
                }
              }}
              onCancel={() => {
                setIsPublishSkOpen(false);
                setSkPreset(null);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkspaceShell;
