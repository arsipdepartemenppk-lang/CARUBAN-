import React, { useEffect, useMemo, useState } from 'react';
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
  Lock,
  Plus,
  Users,
  Wallet,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useWorkspace } from './WorkspaceProvider';
import { isAdminOrDeveloper } from '../../utils/rbac';
import { decryptMemberRecord } from '../../utils/memberUserSync';
import { getWorkspaceRoleLabel } from '../../services/workspaceService';
import { getPedomanBanomProfile } from '../../utils/pedomanIpnuIppnu';
import type { LookupMemberCandidate } from '../../utils/skParser';
import { WorkspaceProfileLegality } from './WorkspaceProfileLegality';
import { WorkspaceStructureReshuffle } from './WorkspaceStructureReshuffle';
import { WorkspacePolicyLog } from './WorkspacePolicyLog';
import { WorkspaceProgramKerja } from './WorkspaceProgramKerja';
import { WorkspaceCoreCockpit } from './WorkspaceCoreCockpit';
import { WorkspaceSecretariat } from './WorkspaceSecretariat';
import {
  WorkspaceFinance,
  type WorkspaceKasTransaction,
} from './WorkspaceFinance';
import { WorkspaceLpjCompiler } from './WorkspaceLpjCompiler';
import { SkPublisherPanel } from './SkPublisherPanel';
import type {
  WorkspaceMember,
  WorkspaceMenuKey,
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
    description: 'Identitas lembaga, pedoman PP, QR & masa berlaku SK',
    icon: Building2,
  },
  {
    key: 'struktur',
    label: 'Struktur & Reshuffle',
    description: 'Susunan pengurus baku, tupoksi & riwayat SK',
    icon: Users,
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
    label: 'Kokpit CORE & Wilayah',
    description: 'Rapor 5 pilar, radar zona koorzon & visitasi',
    icon: Compass,
  },
  {
    key: 'kesekretariatan',
    label: 'Kesekretariatan (Sekretaris)',
    description: 'Persuratan terkunci, agenda & arsip resmi',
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

  const [activeTab, setActiveTab] = useState<WorkspaceMenuKey>('profil');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [wsMembers, setWsMembers] = useState<WorkspaceMember[]>([]);
  const [policies, setPolicies] = useState<WorkspacePolicy[]>([]);
  const [programs, setPrograms] = useState<WorkspaceProgram[]>([]);
  const [agendas, setAgendas] = useState<any[]>([]);
  const [lettersOut, setLettersOut] = useState<any[]>([]);
  const [lettersInCount, setLettersInCount] = useState(0);
  const [attendances, setAttendances] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<WorkspaceKasTransaction[]>([]);
  const [decryptedMembers, setDecryptedMembers] = useState<LookupMemberCandidate[]>([]);

  // Exclusive SK Publisher Modal (only Admin, Developer, Sekjen / Sekretaris PC)
  const [isPublishSkOpen, setIsPublishSkOpen] = useState(false);

  const isGlobalAdmin = isAdminOrDeveloper(role);
  const isDeveloper = role === 'developer';

  // Subscribe to decrypted members once for AI-free NIA auto-lookup
  useEffect(() => {
    if (!user?.uid) return;
    const unsub = onSnapshot(collection(db, 'members'), (snap) => {
      const list = snap.docs
        .map((d) => decryptMemberRecord(d.data(), d.id))
        .filter(Boolean)
        .map((m: any) => ({
          id: m.id,
          namaLengkap: m.namaLengkap,
          nomorIndukAnggota: m.nomorIndukAnggota,
          email: m.email,
          userId: m.userId,
          organisasi: m.organisasi,
        }));
      setDecryptedMembers(list);
    });
    return () => unsub();
  }, [user?.uid]);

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
      return;
    }

    const wsId = activeWorkspace.id;

    const unsubMembers = onSnapshot(
      query(collection(db, 'workspace_members'), where('workspace_id', '==', wsId)),
      (snap) => {
        setWsMembers(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceMember)));
      }
    );

    const unsubPolicies = onSnapshot(
      query(collection(db, 'workspace_policies'), where('workspace_id', '==', wsId)),
      (snap) => {
        setPolicies(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspacePolicy)));
      }
    );

    const unsubPrograms = onSnapshot(
      query(collection(db, 'workspace_programs'), where('workspace_id', '==', wsId)),
      (snap) => {
        setPrograms(snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceProgram)));
      }
    );

    const unsubAgendas = onSnapshot(
      query(collection(db, 'agendas'), where('workspace_id', '==', wsId)),
      (snap) => {
        setAgendas(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }
    );

    const unsubLettersOut = onSnapshot(
      query(collection(db, 'suratKeluar'), where('workspace_id', '==', wsId)),
      (snap) => {
        setLettersOut(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      }
    );

    const unsubLettersIn = onSnapshot(
      query(collection(db, 'suratMasuk'), where('workspace_id', '==', wsId)),
      (snap) => {
        setLettersInCount(snap.size);
      }
    );

    const unsubKas = onSnapshot(
      query(collection(db, 'kas_transaksi'), where('workspace_id', '==', wsId)),
      (snap) => {
        setTransactions(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as WorkspaceKasTransaction))
        );
      }
    );

    const unsubAtt = onSnapshot(collection(db, 'attendances'), (snap) => {
      setAttendances(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubMembers();
      unsubPolicies();
      unsubPrograms();
      unsubAgendas();
      unsubLettersOut();
      unsubLettersIn();
      unsubKas();
      unsubAtt();
    };
  }, [activeWorkspace?.id]);

  const activeMemberCount = useMemo(
    () => wsMembers.filter((m) => m.is_active !== false).length,
    [wsMembers]
  );

  const pedoman = useMemo(
    () =>
      activeWorkspace
        ? getPedomanBanomProfile(activeWorkspace.banom, activeWorkspace.tingkatan)
        : null,
    [activeWorkspace]
  );

  const tabCounts = useMemo<Partial<Record<WorkspaceMenuKey, string>>>(
    () => ({
      struktur: `${activeMemberCount}`,
      kebijakan: `${policies.length}`,
      program: `${programs.length}`,
      kesekretariatan: `${lettersOut.length + lettersInCount}`,
      keuangan: `${transactions.length}`,
    }),
    [activeMemberCount, policies.length, programs.length, lettersOut.length, lettersInCount, transactions.length]
  );

  const activeTabIndex = WORKSPACE_TABS.findIndex((t) => t.key === activeTab);
  const currentTabMeta = WORKSPACE_TABS[activeTabIndex >= 0 ? activeTabIndex : 0];
  const CurrentTabIcon = currentTabMeta.icon;

  const handleSelectTab = (key: WorkspaceMenuKey) => {
    setActiveTab(key);
    setIsMobileMenuOpen(false);
  };

  if (!isGlobalAdmin && !canPublishSk && availableWorkspaces.length === 0) {
    return (
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-8 text-center space-y-3 text-[var(--text-main)]">
        <div className="w-11 h-11 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-main)] flex items-center justify-center mx-auto text-[var(--text-muted)]">
          <Lock size={20} />
        </div>
        <h2 className="text-base font-black">Ruang Kerja Kepengurusan Belum Tersedia</h2>
        <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto">
          Akun Anda belum tercantum dalam SK kepengurusan aktif. Menu Ruang Kerja Kepengurusan akan otomatis aktif pada akun Anda setelah Sekretaris PC / Admin Utama menerbitkan dan mengesahkan SK kepengurusan.
        </p>
      </div>
    );
  }

  const contextMetadataItems = activeWorkspace
    ? [
        `${activeWorkspace.banom} · ${activeWorkspace.tingkatan}`,
        pedoman ? `Kode ${pedoman.kodeOrganisasi}` : null,
        capability.isDeveloperFullControl
          ? 'Developer · Kendali Penuh'
          : activeMembership
            ? `${activeMembership.jabatan} · ${getWorkspaceRoleLabel(activeMembership.role_workspace, activeMembership.is_koorzon)}`
            : null,
        capability.isWakilAdmin && !capability.isDeveloperFullControl
          ? capability.isWakilAdminInWindow
            ? 'Jendela Wakil Admin Aktif'
            : 'Di luar jendela waktu Wakil Admin'
          : null,
        `SK s.d. ${toReadableDateString(activeWorkspace.tgl_berakhir_sk)}`,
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
                ? 'Pilih ruang kerja kepengurusan aktif atau terbitkan SK kepengurusan baru untuk mengaktifkan akses pengurus secara otomatis.'
                : 'Pilih ruang kerja kepengurusan aktif yang tertaut dengan SK Anda tanpa akun email atau kata sandi terpisah.'}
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
              onClick={() => setIsPublishSkOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              <Plus size={15} />
              <span>Terbitkan &amp; Unggah SK Kepengurusan</span>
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
                    ? 'Klik tombol "Terbitkan & Unggah SK Kepengurusan" untuk mengesahkan SK PC/PAC/PK/PR/PAR dan mengaktifkan ruang kerja pengurus secara otomatis.'
                    : 'Ruang kerja akan otomatis muncul setelah SK kepengurusan Anda diterbitkan oleh Sekretaris PC atau Admin Utama.'}
                </p>
                {canPublishSk && (
                  <button
                    type="button"
                    onClick={() => setIsPublishSkOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Terbitkan &amp; Unggah SK Kepengurusan</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {availableWorkspaces.map(({ workspace, membership }) => (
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
                          s.d. {toReadableDateString(workspace.tgl_berakhir_sk)}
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
                          : `${membership.jabatan} · ${getWorkspaceRoleLabel(membership.role_workspace, membership.is_koorzon)}`}
                      </span>
                      <ArrowRight
                        size={15}
                        className="shrink-0 text-[var(--text-muted)] group-hover:text-emerald-500 group-hover:translate-x-0.5 transition-all"
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {pendingWorkspaces.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 space-y-3">
              <p className="text-xs font-black text-amber-500 uppercase tracking-wider">
                Pengajuan SK Menunggu Moderasi Admin Utama ({pendingWorkspaces.length})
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
                        SK: {pw.nomor_sk} · Diajukan {toReadableDateString(pw.created_at)}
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
                    Menu Ruang Kerja · {activeTabIndex + 1} dari {WORKSPACE_TABS.length}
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
                {WORKSPACE_TABS.map((tab, idx) => {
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
              {WORKSPACE_TABS.map((tab, idx) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.key;
                const count = tabCounts[tab.key];
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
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
                    if (activeTabIndex > 0) setActiveTab(WORKSPACE_TABS[activeTabIndex - 1].key);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                  title="Menu Sebelumnya"
                >
                  <ChevronLeft size={14} />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  disabled={activeTabIndex >= WORKSPACE_TABS.length - 1}
                  onClick={() => {
                    if (activeTabIndex < WORKSPACE_TABS.length - 1) {
                      setActiveTab(WORKSPACE_TABS[activeTabIndex + 1].key);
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
            {activeTab === 'core' && (
              <WorkspaceCoreCockpit workspace={activeWorkspace} capability={capability} />
            )}
            {activeTab === 'kesekretariatan' && (
              <WorkspaceSecretariat
                workspace={activeWorkspace}
                capability={capability}
                lettersOut={lettersOut}
                lettersInCount={lettersInCount}
                agendas={agendas}
                policies={policies}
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
              onPublished={(wsId) => {
                setIsPublishSkOpen(false);
                if (isGlobalAdmin) {
                  setTimeout(() => switchWorkspace(wsId), 350);
                }
              }}
              onCancel={() => setIsPublishSkOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default WorkspaceShell;
