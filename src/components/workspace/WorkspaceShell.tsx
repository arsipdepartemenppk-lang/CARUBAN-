import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Building2,
  ClipboardList,
  Clock,
  Compass,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { useWorkspace } from './WorkspaceProvider';
import { isAdminOrDeveloper } from '../../utils/rbac';
import { decryptMemberRecord } from '../../utils/memberUserSync';
import {
  createWorkspaceWithMembers,
  getWorkspaceRoleLabel,
} from '../../services/workspaceService';
import {
  extractPdfText,
  parseSkText,
  type LookupMemberCandidate,
  type ParsedSkEntry,
} from '../../utils/skParser';
import { IPNU_ZONES, IPPNU_ZONES, SHARED_PC_COORDS } from '../../constants/zones';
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
import type {
  WorkspaceBanom,
  WorkspaceMember,
  WorkspaceMenuKey,
  WorkspacePolicy,
  WorkspaceProgram,
  WorkspaceRole,
  WorkspaceTingkatan,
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
  const { showToast } = useToast();
  const {
    availableWorkspaces,
    pendingWorkspaces,
    activeWorkspace,
    activeMembership,
    capability,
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

  // New Workspace Creation Modal (with AI-free SK Parser)
  const [isNewWsOpen, setIsNewWsOpen] = useState(false);
  const [wsForm, setWsForm] = useState({
    banom: ((userData?.banom as WorkspaceBanom) || 'IPNU') as WorkspaceBanom,
    tingkatan: ((userData?.tingkatanPimpinan as WorkspaceTingkatan) || 'PAC') as WorkspaceTingkatan,
    nama_lembaga: userData?.asalPimpinan || '',
    zona_koorzon: 'Zona 1',
    nomor_sk: '',
    tgl_mulai_sk: new Date().toISOString().slice(0, 10),
    tgl_berakhir_sk: new Date(Date.now() + 730 * 86400000).toISOString().slice(0, 10),
    alamat: '',
    lat: String(SHARED_PC_COORDS.lat),
    lng: String(SHARED_PC_COORDS.lng),
    autoActivate: isAdminOrDeveloper(role),
  });
  const [rawSkText, setRawSkText] = useState('');
  const [parsingPdf, setParsingPdf] = useState(false);
  const [parsedEntries, setParsedEntries] = useState<ParsedSkEntry[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [submittingNewWs, setSubmittingNewWs] = useState(false);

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

  const handleNewSkPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsingPdf(true);
    try {
      const text = await extractPdfText(file);
      setRawSkText(text);
      const parsed = parseSkText(text, {
        banomHint: wsForm.banom,
        decryptedMembers,
      });
      setParsedEntries(parsed.entries);
      setParseWarnings(parsed.warnings);
      setWsForm((prev) => ({
        ...prev,
        banom: parsed.metadata.banom || prev.banom,
        tingkatan: parsed.metadata.tingkatan || prev.tingkatan,
        nama_lembaga: parsed.metadata.nama_lembaga || prev.nama_lembaga,
        nomor_sk: parsed.metadata.nomor_sk || prev.nomor_sk,
        tgl_mulai_sk: parsed.metadata.tgl_mulai_sk || prev.tgl_mulai_sk,
        tgl_berakhir_sk: parsed.metadata.tgl_berakhir_sk || prev.tgl_berakhir_sk,
      }));
      showToast(`Terekstrak ${parsed.entries.length} pengurus dari PDF SK tanpa AI.`, 'success');
    } catch (err: any) {
      showToast('Gagal membaca file PDF SK: ' + (err?.message || 'error'), 'error');
    } finally {
      setParsingPdf(false);
    }
  };

  const handleParseNewSkText = () => {
    if (!rawSkText.trim()) {
      showToast('Tempel isi teks lampiran SK terlebih dahulu.', 'error');
      return;
    }
    const parsed = parseSkText(rawSkText, {
      banomHint: wsForm.banom,
      decryptedMembers,
    });
    setParsedEntries(parsed.entries);
    setParseWarnings(parsed.warnings);
    setWsForm((prev) => ({
      ...prev,
      banom: parsed.metadata.banom || prev.banom,
      tingkatan: parsed.metadata.tingkatan || prev.tingkatan,
      nama_lembaga: parsed.metadata.nama_lembaga || prev.nama_lembaga,
      nomor_sk: parsed.metadata.nomor_sk || prev.nomor_sk,
      tgl_mulai_sk: parsed.metadata.tgl_mulai_sk || prev.tgl_mulai_sk,
      tgl_berakhir_sk: parsed.metadata.tgl_berakhir_sk || prev.tgl_berakhir_sk,
    }));
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!wsForm.nama_lembaga.trim() || !wsForm.nomor_sk.trim()) {
      showToast('Nama lembaga dan Nomor SK wajib diisi.', 'error');
      return;
    }

    const zones = wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
    const matchedZone = zones.find((z) => z.zona === wsForm.zona_koorzon);

    const membersPayload =
      parsedEntries.length > 0
        ? parsedEntries.map((entry) => ({
            member_id: entry.member_id,
            uid: entry.uid,
            nia: entry.nia,
            nama: entry.nama.trim(),
            email: entry.email,
            unit_bidang: entry.unit_bidang || 'Pengurus Harian',
            jabatan: entry.jabatan.trim(),
            role_workspace: entry.role_workspace,
            tupoksi: entry.tupoksi,
            is_koorzon: entry.is_koorzon,
            assigned_zona: entry.assigned_zona,
            covered_kecamatan: entry.covered_kecamatan,
          }))
        : [
            {
              member_id: userData?.memberId || '',
              uid: user.uid,
              nia: userData?.nomorIndukAnggota || '',
              nama: userData?.displayName || user.displayName || user.email || 'Pengaju SK',
              email: user.email || '',
              unit_bidang: 'Pengurus Harian',
              jabatan: 'Sekretaris',
              role_workspace: 'WAKIL_ADMIN' as WorkspaceRole,
              tupoksi:
                'Penanggung jawab administrasi & kesekretariatan induk serta pengajuan pembaruan data melalui moderasi.',
              is_koorzon: false,
              assigned_zona: '',
              covered_kecamatan: [],
            },
          ];

    setSubmittingNewWs(true);
    try {
      const wsId = await createWorkspaceWithMembers({
        banom: wsForm.banom,
        tingkatan: wsForm.tingkatan,
        nama_lembaga: wsForm.nama_lembaga.trim(),
        zona_koorzon: wsForm.zona_koorzon,
        covered_kecamatan: matchedZone ? matchedZone.kecamatan : [],
        nomor_sk: wsForm.nomor_sk.trim(),
        tgl_mulai_sk: wsForm.tgl_mulai_sk,
        tgl_berakhir_sk: wsForm.tgl_berakhir_sk,
        koordinat_gps: {
          lat: Number(wsForm.lat) || SHARED_PC_COORDS.lat,
          lng: Number(wsForm.lng) || SHARED_PC_COORDS.lng,
          alamat: wsForm.alamat.trim(),
        },
        autoActivate: isGlobalAdmin && wsForm.autoActivate,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengguna',
          actorEmail: user.email,
        },
        members: membersPayload,
      });

      setIsNewWsOpen(false);
      if (isGlobalAdmin && wsForm.autoActivate) {
        showToast('Ruang Kerja Pimpinan baru dibuat & langsung diaktifkan.', 'success');
        setTimeout(() => switchWorkspace(wsId), 400);
      } else {
        showToast(
          'Pengajuan SK Ruang Kerja Pimpinan berhasil dikirim dan menunggu persetujuan Admin Utama.',
          'success'
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengajukan Ruang Kerja Pimpinan.', 'error');
    } finally {
      setSubmittingNewWs(false);
    }
  };

  return (
    <div className="space-y-5 text-[var(--text-main)]">
      {/* Workspace Header Card */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-wider">
              <FolderKanban size={12} />
              {activeWorkspace ? 'Ruang Kerja Pimpinan Aktif' : 'Mode Akun Personal'}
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
              : 'Ruang Kerja Pimpinan (Switch Workspace)'}
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            {activeWorkspace && (activeMembership || capability.isDeveloperFullControl)
              ? `Anda masuk menggunakan akun personal (${userData?.displayName || user?.email}) sebagai ${capability.isDeveloperFullControl ? 'Developer (Kendali Penuh)' : `${activeMembership?.jabatan} (${activeMembership?.unit_bidang})`}. Setiap aksi tercatat di audit log.`
              : 'Pilih Ruang Kerja Pimpinan aktif Anda atau ajukan aktivasi SK baru tanpa membuat akun email/password terpisah.'}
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
          <button
            type="button"
            onClick={() => setIsNewWsOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            <Plus size={14} />
            <span>Ajukan SK Ruang Kerja Baru</span>
          </button>
        </div>
      </div>

      {/* When in Personal Mode: Workspace Selector + Pending SKs */}
      {!activeWorkspace || !capability.isWorkspaceMode ? (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4">
            <h2 className="text-sm font-black">
              {isDeveloper
                ? `Semua Ruang Kerja Pimpinan (${availableWorkspaces.length})`
                : `Daftar Ruang Kerja Pimpinan Tersedia (${availableWorkspaces.length})`}
            </h2>
            {availableWorkspaces.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-main)] p-6 text-center space-y-2">
                <p className="text-sm font-bold">Belum Ada Ruang Kerja Pimpinan Aktif</p>
                <p className="text-xs text-[var(--text-muted)] max-w-lg mx-auto">
                  Klik tombol &quot;Ajukan SK Ruang Kerja Baru&quot; untuk mengunggah PDF lampiran SK Anda. Setelah disetujui Admin Utama, ruang kerja akan muncul di dropdown Beralih Ruang Kerja.
                </p>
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

      {/* Modal: Register New Workspace + AI-Free SK Parser */}
      {isNewWsOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <form
            onSubmit={handleCreateWorkspace}
            className="w-full max-w-4xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[92dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)]">
                  Pengajuan Ruang Kerja Pimpinan &amp; Parser SK Otomatis (Tanpa AI)
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Unggah file PDF SK atau tempel teks lampiran SK format &quot;Jabatan : Nama&quot;.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewWsOpen(false)}
                className="p-1 text-[var(--text-muted)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Banom
                </label>
                <select
                  value={wsForm.banom}
                  onChange={(e) =>
                    setWsForm((p) => ({ ...p, banom: e.target.value as WorkspaceBanom }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="IPNU">IPNU</option>
                  <option value="IPPNU">IPPNU</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tingkatan
                </label>
                <select
                  value={wsForm.tingkatan}
                  onChange={(e) =>
                    setWsForm((p) => ({
                      ...p,
                      tingkatan: e.target.value as WorkspaceTingkatan,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="PC">PC (Pimpinan Cabang)</option>
                  <option value="PAC">PAC (Pimpinan Anak Cabang)</option>
                  <option value="PK">PK (Pimpinan Komisariat)</option>
                  <option value="PR">PR (Pimpinan Ranting)</option>
                  <option value="PAR">PAR (Pimpinan Anak Ranting)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Zona Koorzon / Wilayah
                </label>
                <select
                  value={wsForm.zona_koorzon}
                  onChange={(e) => setWsForm((p) => ({ ...p, zona_koorzon: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  {(wsForm.banom === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES).map((z) => (
                    <option key={z.zona} value={z.zona}>
                      {z.zona} ({z.wilayah})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Nama Lembaga Pimpinan *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: PAC IPNU Kecamatan Weru"
                  value={wsForm.nama_lembaga}
                  onChange={(e) => setWsForm((p) => ({ ...p, nama_lembaga: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Nomor SK Pengesahan *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Misal: 018/PC/SK/7354/XX/2025"
                  value={wsForm.nomor_sk}
                  onChange={(e) => setWsForm((p) => ({ ...p, nomor_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tgl Mulai SK
                </label>
                <input
                  type="date"
                  value={wsForm.tgl_mulai_sk}
                  onChange={(e) => setWsForm((p) => ({ ...p, tgl_mulai_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tgl Berakhir SK
                </label>
                <input
                  type="date"
                  value={wsForm.tgl_berakhir_sk}
                  onChange={(e) => setWsForm((p) => ({ ...p, tgl_berakhir_sk: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Latitude GPS
                </label>
                <input
                  type="text"
                  value={wsForm.lat}
                  onChange={(e) => setWsForm((p) => ({ ...p, lat: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Longitude GPS
                </label>
                <input
                  type="text"
                  value={wsForm.lng}
                  onChange={(e) => setWsForm((p) => ({ ...p, lng: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                Alamat Sekretariat
              </label>
              <input
                type="text"
                placeholder="Jl. ... Desa ... Kec. ..."
                value={wsForm.alamat}
                onChange={(e) => setWsForm((p) => ({ ...p, alamat: e.target.value }))}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
              />
            </div>

            {/* AI-Free PDF & Text SK Parser */}
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">
                  <Upload size={13} />
                  <span>{parsingPdf ? 'Mengekstrak PDF...' : 'Unggah PDF Lampiran SK'}</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={handleNewSkPdfUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleParseNewSkText}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold cursor-pointer"
                >
                  <Sparkles size={13} />
                  <span>Parse Teks SK (Regex Tanpa AI)</span>
                </button>
              </div>

              <textarea
                rows={4}
                value={rawSkText}
                onChange={(e) => setRawSkText(e.target.value)}
                placeholder={`Tempel teks susunan pengurus SK di sini (format Jabatan : Nama)...`}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-2.5 text-xs font-mono"
              />

              {parseWarnings.length > 0 && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-2 text-[11px] text-amber-500">
                  {parseWarnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              )}

              {parsedEntries.length > 0 && (
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)]">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="p-2">Bidang</th>
                        <th className="p-2">Jabatan</th>
                        <th className="p-2">Nama</th>
                        <th className="p-2">NIA</th>
                        <th className="p-2">Role</th>
                        <th className="p-2"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-main)]">
                      {parsedEntries.map((entry, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">{entry.unit_bidang}</td>
                          <td className="p-1.5">{entry.jabatan}</td>
                          <td className="p-1.5 font-semibold">{entry.nama}</td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={entry.nia}
                              onChange={(e) => {
                                const val = e.target.value;
                                setParsedEntries((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, nia: val } : it))
                                );
                              }}
                              placeholder="NIA"
                              className="w-24 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-1.5 py-0.5 font-mono"
                            />
                          </td>
                          <td className="p-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500 font-bold">
                              {entry.role_workspace}
                            </span>
                          </td>
                          <td className="p-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setParsedEntries((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-rose-500"
                            >
                              <Trash2 size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {isGlobalAdmin && (
              <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={wsForm.autoActivate}
                  onChange={(e) => setWsForm((p) => ({ ...p, autoActivate: e.target.checked }))}
                />
                <span>Langsung aktifkan Ruang Kerja SK ini (Admin Utama)</span>
              </label>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsNewWsOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submittingNewWs}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <ShieldCheck size={14} />
                <span>{submittingNewWs ? 'Menyimpan...' : 'Ajukan Ruang Kerja SK'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default WorkspaceShell;
