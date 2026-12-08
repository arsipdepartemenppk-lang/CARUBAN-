import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  ClipboardList,
  Clock,
  Compass,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Lock,
  Plus,
  ShieldCheck,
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
import type { LookupMemberCandidate } from '../../utils/skParser';
import { WorkspaceProfileLegality } from './WorkspaceProfileLegality';
import { WorkspaceStructureReshuffle } from './WorkspaceStructureReshuffle';
import { WorkspacePolicyLog } from './WorkspacePolicyLog';
import { WorkspaceProgramKerja } from './WorkspaceProgramKerja';
import { WorkspaceCoreCockpit } from './WorkspaceCoreCockpit';
import {
  WorkspaceSecretariatFinance,
  type WorkspaceKasTransaction,
} from './WorkspaceSecretariatFinance';
import { WorkspaceLpjCompiler } from './WorkspaceLpjCompiler';
import { SkPublisherPanel } from './SkPublisherPanel';
import type {
  WorkspaceMember,
  WorkspaceMenuKey,
  WorkspacePolicy,
  WorkspaceProgram,
} from '../../types/workspace';
import { toReadableDateString } from '../../utils/timestampUtils';

const WORKSPACE_TABS: Array<{
  key: WorkspaceMenuKey;
  label: string;
  shortLabel: string;
  icon: React.ElementType;
}> = [
  { key: 'profil', label: 'Profil & Legalitas Pimpinan', shortLabel: 'Profil & SK', icon: Building2 },
  { key: 'struktur', label: 'Struktur, Tupoksi, & Reshuffle', shortLabel: 'Struktur & SK', icon: Users },
  { key: 'kebijakan', label: 'Log Kebijakan Pimpinan', shortLabel: 'Kebijakan', icon: FileText },
  { key: 'program', label: 'Program Kerja End-to-End', shortLabel: 'Program Kerja', icon: ClipboardList },
  { key: 'core', label: 'Kokpit CORE & Database Wilayah', shortLabel: 'Kokpit CORE', icon: Compass },
  { key: 'kesekretariatan', label: 'Kesekretariatan & Keuangan', shortLabel: 'Surat & Kas', icon: Wallet },
  { key: 'lpj', label: 'Kompilasi LPJ Otomatis', shortLabel: 'Kompilasi LPJ', icon: FileSpreadsheet },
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

  // If user is Koorzon on PC, surface Kokpit CORE option nicely
  useEffect(() => {
    if (capability.isKoorzon && activeTab === 'profil') {
      // keep default or allow user to navigate freely
    }
  }, [capability.isKoorzon]);

  const activeMemberCount = useMemo(
    () => wsMembers.filter((m) => m.is_active !== false).length,
    [wsMembers]
  );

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

  return (
    <div className="space-y-5 text-[var(--text-main)]">
      {/* Workspace Header Card */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider">
              <FolderKanban size={12} />
              {activeWorkspace ? 'Ruang Kerja Kepengurusan Aktif' : 'Mode Akun Personal'}
            </span>
            {capability.isDeveloperFullControl && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-[10px] font-bold uppercase tracking-wider">
                <ShieldCheck size={11} />
                Developer · Kendali Penuh
              </span>
            )}
            {activeWorkspace && activeMembership && !capability.isDeveloperFullControl && (
              <span className="px-2.5 py-0.5 rounded-md bg-[var(--bg-app)] border border-[var(--border-main)] text-[10px] font-bold">
                {getWorkspaceRoleLabel(activeMembership.role_workspace, activeMembership.is_koorzon)}
              </span>
            )}
            {capability.isWakilAdmin && !capability.isDeveloperFullControl && (
              <span
                className={cn(
                  'inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[10px] font-bold',
                  capability.isWakilAdminInWindow
                    ? 'bg-emerald-500/10 text-emerald-500'
                    : 'bg-amber-500/10 text-amber-500'
                )}
              >
                <Clock size={11} />
                {capability.isWakilAdminInWindow
                  ? 'Jendela Wakil Admin Aktif'
                  : 'Di luar jendela waktu Wakil Admin'}
              </span>
            )}
          </div>

          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            {activeWorkspace
              ? activeWorkspace.nama_lembaga
              : 'Ruang Kerja Kepengurusan'}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            {activeWorkspace && (activeMembership || capability.isDeveloperFullControl)
              ? `Anda masuk menggunakan akun personal (${userData?.displayName || user?.email}) sebagai ${capability.isDeveloperFullControl ? 'Developer (Kendali Penuh)' : `${activeMembership?.jabatan} (${activeMembership?.unit_bidang})`}. Setiap aksi tercatat di audit log.`
              : canPublishSk
                ? 'Pilih Ruang Kerja Kepengurusan atau terbitkan & unggah SK Kepengurusan baru untuk mengaktifkan ruang kerja pengurus secara otomatis.'
                : 'Pilih Ruang Kerja Kepengurusan aktif yang tertaut dengan SK Anda tanpa akun email/password terpisah.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeWorkspace && (
            <button
              type="button"
              onClick={() => switchWorkspace('personal')}
              className="px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold cursor-pointer"
            >
              Kembali ke Akun Personal
            </button>
          )}
          {canPublishSk && (
            <button
              type="button"
              onClick={() => setIsPublishSkOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <Plus size={14} />
              <span>Terbitkan &amp; Unggah SK Kepengurusan</span>
            </button>
          )}
        </div>
      </div>

      {/* When in Personal Mode: Workspace Selector + Pending SKs */}
      {!activeWorkspace || !capability.isWorkspaceMode ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4">
            <h2 className="text-sm font-black">
              {isDeveloper
                ? `Semua Ruang Kerja Pimpinan (${availableWorkspaces.length})`
                : `Ruang Kerja Kepengurusan Tersedia (${availableWorkspaces.length})`}
            </h2>
            {availableWorkspaces.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-main)] p-6 text-center space-y-3">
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus size={14} />
                    <span>Terbitkan &amp; Unggah SK Kepengurusan</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {availableWorkspaces.map(({ workspace, membership }) => (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => switchWorkspace(workspace.id)}
                    className="text-left rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:border-emerald-500/60 p-4 space-y-2 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold">
                          {workspace.banom} · {workspace.tingkatan}
                        </span>
                        {workspace.status_sk !== 'active' && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-bold uppercase">
                            {workspace.status_sk}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        SK s.d. {toReadableDateString(workspace.tgl_berakhir_sk)}
                      </span>
                    </div>
                    <p className="text-sm font-black truncate">{workspace.nama_lembaga}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {isDeveloper
                        ? 'Developer (Kendali Penuh)'
                        : `${membership.jabatan} · ${getWorkspaceRoleLabel(membership.role_workspace, membership.is_koorzon)}`}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {pendingWorkspaces.length > 0 && (
            <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-2">
              <p className="text-xs font-black text-amber-500 uppercase tracking-wider">
                Pengajuan SK Menunggu Moderasi Admin Utama ({pendingWorkspaces.length})
              </p>
              <div className="space-y-1.5">
                {pendingWorkspaces.map((pw) => (
                  <div
                    key={pw.id}
                    className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold">{pw.nama_lembaga}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        SK: {pw.nomor_sk} · Diajukan {toReadableDateString(pw.created_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {isDeveloper && (
                        <button
                          type="button"
                          onClick={() => switchWorkspace(pw.id)}
                          className="px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          Masuk &amp; Kelola (Developer)
                        </button>
                      )}
                      <span className="px-2.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-bold">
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
        /* Active Workspace Mode: 7 Navigation Menus */
        <div className="space-y-4">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar border-b border-[var(--border-main)]">
            {WORKSPACE_TABS.map((tab, idx) => {
              const Icon = tab.icon;
              const isSelected = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    'flex items-center gap-2 px-3.5 py-2.5 rounded-t-xl text-xs font-bold whitespace-nowrap transition-colors border-b-2 cursor-pointer',
                    isSelected
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)]'
                  )}
                >
                  <span className="text-[10px] opacity-70">{idx + 1}.</span>
                  <Icon size={14} />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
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
            <WorkspaceSecretariatFinance
              workspace={activeWorkspace}
              capability={capability}
              lettersOut={lettersOut}
              lettersInCount={lettersInCount}
              transactions={transactions}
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
