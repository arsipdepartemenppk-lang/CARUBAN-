import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  FileText,
  History,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { doc, collection, limit, onSnapshot, query, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useWorkspace } from './WorkspaceProvider';
import { useToast } from '../Toast';
import {
  extractPdfText,
  getDefaultTupoksiForRole,
  inferSectionTypeFromUnit,
  isValidSkStructureEntry,
  parseSkText,
  type LookupMemberCandidate,
  type ParsedSkEntry,
} from '../../utils/skParser';
import { isAdminOrDeveloper } from '../../utils/rbac';
import {
  deleteWorkspaceMemberDirect,
  getWorkspaceRoleLabel,
  logWorkspaceAudit,
  reshuffleWorkspaceMembers,
  resolveSkEntriesToAccounts,
  saveWorkspaceMemberDirect,
  syncWorkspaceMembersDefaultTupoksi,
  type UserAccountCandidate,
} from '../../services/workspaceService';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import { toISODateString } from '../../utils/dateUtils';
import {
  computeDefaultSkEndDate,
  getMasaKhidmatYearsByTingkatan,
  resolveEffectiveWorkspaceSkDates,
} from '../../utils/pedomanIpnuIppnu';
import { uploadDocumentFile } from '../../utils/uploadUtils';
import { validateSkKepengurusanFile } from '../../utils/documentValidation';
import { isNonCadrePatronPosition } from '../../utils/workspaceRosterUtils';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceRole,
} from '../../types/workspace';

interface WorkspaceStructureReshuffleProps {
  workspace: Workspace;
  members: WorkspaceMember[];
  decryptedMembers: LookupMemberCandidate[];
  capability: WorkspaceCapability;
}

export const WorkspaceStructureReshuffle: React.FC<WorkspaceStructureReshuffleProps> = ({
  workspace,
  members,
  decryptedMembers,
  capability,
}) => {
  const { user, userData, role } = useFirebase();
  const { canPublishSk } = useWorkspace();
  const { showToast } = useToast();
  const canAdminEditMembers = isAdminOrDeveloper(role) || capability.isDeveloperFullControl;

  const [knownUsers, setKnownUsers] = useState<UserAccountCandidate[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'active' | 'history'>('active');
  const [structureFilter, setStructureFilter] = useState<'ALL' | 'PH' | 'DEPT' | 'BADAN' | 'LEMBAGA' | 'PELINDUNG'>('ALL');
  const [editingTupoksiId, setEditingTupoksiId] = useState<string | null>(null);
  const [editingTupoksiText, setEditingTupoksiText] = useState('');
  const [isConfirmSyncTupoksiOpen, setIsConfirmSyncTupoksiOpen] = useState(false);
  const [syncingTupoksiBatch, setSyncingTupoksiBatch] = useState(false);

  // Reshuffle / PAW Parser modal state
  const [isReshuffleOpen, setIsReshuffleOpen] = useState(false);
  const [rawSkText, setRawSkText] = useState('');
  const [selectedReshufflePdf, setSelectedReshufflePdf] = useState<File | null>(null);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [parsedEntries, setParsedEntries] = useState<ParsedSkEntry[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [nomorSkBaru, setNomorSkBaru] = useState('');
  const [tglMulaiBaru, setTglMulaiBaru] = useState(workspace.tgl_mulai_sk || '');
  const [tglBerakhirBaru, setTglBerakhirBaru] = useState(workspace.tgl_berakhir_sk || '');
  const [isReshuffleEndManual, setIsReshuffleEndManual] = useState(false);
  const [catatanReshuffle, setCatatanReshuffle] = useState('');
  const [savingReshuffle, setSavingReshuffle] = useState(false);

  // Admin & Developer direct member CRUD state
  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [savingMember, setSavingMember] = useState(false);
  const [confirmDeleteMember, setConfirmDeleteMember] = useState<WorkspaceMember | null>(null);
  const [deletingMember, setDeletingMember] = useState(false);
  const [memberForm, setMemberForm] = useState({
    nama: '',
    nia: '',
    nia_cabang: '',
    nia_pusat: '',
    email: '',
    uid: '',
    member_id: '',
    unit_bidang: 'Pengurus Harian',
    jabatan: 'Anggota',
    role_workspace: 'BPH_BIDANG' as WorkspaceRole,
    tupoksi: '',
    is_koorzon: false,
    assigned_zona: '',
    covered_kecamatan_text: '',
    access_valid_from: workspace.tgl_mulai_sk || '',
    access_valid_until: workspace.tgl_berakhir_sk || '',
  });

  React.useEffect(() => {
    if ((!canPublishSk && !canAdminEditMembers) || !user?.uid) {
      setKnownUsers([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'users'), limit(500)),
      (snap) => {
        setKnownUsers(
          snap.docs.map((d) => {
            const data = d.data() || {};
            return {
              id: d.id,
              uid: data.uid || d.id,
              email: data.email || '',
              displayName: data.displayName || data.nama || '',
              nama: data.nama || '',
              nomorIndukAnggota: data.nomorIndukAnggota || '',
              memberId: data.memberId || '',
              role: data.role || '',
            };
          })
        );
      },
      () => {}
    );
    return () => unsub();
  }, [canPublishSk, canAdminEditMembers, user?.uid]);

  const activeMembers = useMemo(
    () =>
      members.filter(
        (m) => m.is_active !== false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
      ),
    [members]
  );
  const archivedMembers = useMemo(
    () =>
      members.filter(
        (m) => m.is_active === false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
      ),
    [members]
  );

  const matchesStructureGroup = (m: WorkspaceMember, group: typeof structureFilter): boolean => {
    if (group === 'ALL') return true;
    const isPatron = isNonCadrePatronPosition(m.jabatan, m.unit_bidang);
    if (group === 'PELINDUNG') return isPatron;
    if (isPatron) return false;
    const unit = (m.unit_bidang || '').toLowerCase();
    if (group === 'DEPT') return unit.includes('departemen');
    if (group === 'BADAN') return /\b(badan|cbp|kpp|dkc|dkp|scc)\b/.test(unit);
    if (group === 'LEMBAGA') return unit.includes('lembaga');
    return !unit.includes('departemen') && !/\b(badan|cbp|kpp|dkc|dkp|scc)\b/.test(unit) && !unit.includes('lembaga');
  };

  const availableStructureGroups = useMemo(() => {
    const modeMembers = viewMode === 'active' ? activeMembers : archivedMembers;
    const allOptions = [
      { key: 'ALL', label: 'Semua Unsur' },
      { key: 'PH', label: 'Pengurus Harian' },
      { key: 'DEPT', label: 'Departemen' },
      { key: 'BADAN', label: workspace.banom === 'IPPNU' ? 'Badan / KPP' : 'Badan / CBP' },
      { key: 'LEMBAGA', label: 'Lembaga' },
      { key: 'PELINDUNG', label: 'Pelindung / Pembina' },
    ] as const;
    return allOptions.filter(
      (grp) => grp.key === 'ALL' || modeMembers.some((m) => matchesStructureGroup(m, grp.key))
    );
  }, [activeMembers, archivedMembers, viewMode, workspace.banom]);

  const effectiveStructureFilter = availableStructureGroups.some(
    (grp) => grp.key === structureFilter
  )
    ? structureFilter
    : 'ALL';

  const filteredList = useMemo(() => {
    const source = (viewMode === 'active' ? activeMembers : archivedMembers).filter((m) =>
      matchesStructureGroup(m, effectiveStructureFilter)
    );
    const q = searchTerm.trim().toLowerCase();
    if (!q) return source;
    return source.filter(
      (m) =>
        m.nama.toLowerCase().includes(q) ||
        m.jabatan.toLowerCase().includes(q) ||
        m.unit_bidang.toLowerCase().includes(q) ||
        (m.nia || '').toLowerCase().includes(q) ||
        (m.nia_cabang || '').toLowerCase().includes(q) ||
        (m.nia_pusat || '').toLowerCase().includes(q)
    );
  }, [activeMembers, archivedMembers, searchTerm, viewMode, effectiveStructureFilter]);

  const handleSaveTupoksi = async (member: WorkspaceMember) => {
    if (!user?.uid) return;
    try {
      await updateDoc(doc(db, 'workspace_members', member.id), {
        tupoksi: editingTupoksiText.trim(),
        updated_at: new Date().toISOString(),
      });
      await logWorkspaceAudit({
        workspaceId: workspace.id,
        workspaceName: workspace.nama_lembaga,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
        action: 'TUPOKSI_UPDATED',
        targetCollection: 'workspace_members',
        targetId: member.id,
        summary: `Memperbarui uraian Tupoksi untuk ${member.nama} (${member.jabatan}).`,
      });
      setEditingTupoksiId(null);
      showToast('Uraian Tupoksi diperbarui', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan Tupoksi', 'error');
    }
  };

  const openCreateMemberModal = () => {
    setEditingMemberId(null);
    setMemberForm({
      nama: '',
      nia: '',
      nia_cabang: '',
      nia_pusat: '',
      email: '',
      uid: '',
      member_id: '',
      unit_bidang: 'Pengurus Harian',
      jabatan: '',
      role_workspace: 'BPH_BIDANG',
      tupoksi: '',
      is_koorzon: false,
      assigned_zona: '',
      covered_kecamatan_text: '',
      access_valid_from: workspace.tgl_mulai_sk || new Date().toISOString().slice(0, 10),
      access_valid_until: workspace.tgl_berakhir_sk || new Date().toISOString().slice(0, 10),
    });
    setIsMemberModalOpen(true);
  };

  const openEditMemberModal = (m: WorkspaceMember) => {
    setEditingMemberId(m.id);
    setMemberForm({
      nama: m.nama || '',
      nia: m.nia || '',
      nia_cabang: m.nia_cabang || m.nia || '',
      nia_pusat: m.nia_pusat || '',
      email: m.email || '',
      uid: m.uid || '',
      member_id: m.member_id || '',
      unit_bidang: m.unit_bidang || 'Pengurus Harian',
      jabatan: m.jabatan || '',
      role_workspace: m.role_workspace || 'BPH_BIDANG',
      tupoksi: m.tupoksi || '',
      is_koorzon: Boolean(m.is_koorzon),
      assigned_zona: m.assigned_zona || '',
      covered_kecamatan_text: Array.isArray(m.covered_kecamatan) ? m.covered_kecamatan.join(', ') : '',
      access_valid_from: m.access_valid_from || workspace.tgl_mulai_sk || '',
      access_valid_until: m.access_valid_until || workspace.tgl_berakhir_sk || '',
    });
    setIsMemberModalOpen(true);
  };

  const handleSaveMemberDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid) return;
    if (!memberForm.nama.trim() || !memberForm.jabatan.trim()) {
      showToast('Nama dan jabatan pengurus wajib diisi.', 'error');
      return;
    }
    setSavingMember(true);
    try {
      const actorRoleWs =
        role === 'developer'
          ? 'DEVELOPER'
          : role === 'admin'
            ? 'ADMIN'
            : capability.roleWorkspace || 'WAKIL_ADMIN';
      await saveWorkspaceMemberDirect({
        workspace,
        memberId: editingMemberId || undefined,
        roleWorkspace: actorRoleWs,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
        data: {
          nama: memberForm.nama.trim(),
          nia: (memberForm.nia_cabang || memberForm.nia || memberForm.nia_pusat).trim(),
          nia_cabang: memberForm.nia_cabang.trim(),
          nia_pusat: memberForm.nia_pusat.trim(),
          email: memberForm.email.trim(),
          uid: memberForm.uid.trim(),
          member_id: memberForm.member_id.trim(),
          unit_bidang: memberForm.unit_bidang.trim() || 'Pengurus Harian',
          jabatan: memberForm.jabatan.trim(),
          role_workspace: memberForm.role_workspace,
          tupoksi: memberForm.tupoksi.trim(),
          is_koorzon: workspace.tingkatan === 'PC' ? memberForm.is_koorzon : false,
          assigned_zona: workspace.tingkatan === 'PC' && memberForm.is_koorzon ? memberForm.assigned_zona.trim() : '',
          covered_kecamatan: workspace.tingkatan === 'PC' && memberForm.is_koorzon
            ? memberForm.covered_kecamatan_text
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
          access_valid_from: memberForm.access_valid_from,
          access_valid_until: memberForm.access_valid_until,
        },
      });
      showToast(
        editingMemberId ? 'Data pengurus ruang kerja diperbarui.' : 'Pengurus baru ditambahkan ke ruang kerja.',
        'success'
      );
      setIsMemberModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan pengurus ruang kerja.', 'error');
    } finally {
      setSavingMember(false);
    }
  };

  const handleBatchAlignTupoksi = async () => {
    if (!user?.uid) return;
    setSyncingTupoksiBatch(true);
    try {
      const updatedCount = await syncWorkspaceMembersDefaultTupoksi({
        workspace,
        members,
        roleWorkspace: role === 'developer' ? 'DEVELOPER' : role === 'admin' ? 'ADMIN' : (capability.roleWorkspace || 'WAKIL_ADMIN'),
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
      });
      setIsConfirmSyncTupoksiOpen(false);
      showToast(
        updatedCount > 0
          ? `Tupoksi ${updatedCount} pengurus berhasil diselaraskan dengan standar jabatan.`
          : 'Seluruh uraian Tupoksi pengurus sudah sesuai standar.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyelaraskan Tupoksi pengurus.', 'error');
    } finally {
      setSyncingTupoksiBatch(false);
    }
  };

  const handleDeleteMemberDirect = async () => {
    if (!user?.uid || !confirmDeleteMember) return;
    setDeletingMember(true);
    try {
      await deleteWorkspaceMemberDirect({
        workspace,
        member: confirmDeleteMember,
        roleWorkspace: role === 'developer' ? 'DEVELOPER' : role === 'admin' ? 'ADMIN' : (capability.roleWorkspace || 'WAKIL_ADMIN'),
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
      });
      showToast('Pengurus dihapus dari struktur ruang kerja.', 'success');
      setConfirmDeleteMember(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus pengurus.', 'error');
    } finally {
      setDeletingMember(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingPdf(true);
    try {
      const check = await validateSkKepengurusanFile(file);
      if (!check.valid) {
        setSelectedReshufflePdf(null);
        showToast(check.error || 'File ditolak: bukan file PDF SK Kepengurusan yang sah.', 'error');
        return;
      }
      setSelectedReshufflePdf(file);
      const text = check.extractedText ?? (await extractPdfText(file));
      setRawSkText(text);
      const result = parseSkText(text, {
        banomHint: workspace.banom,
        decryptedMembers,
      });
      const resolved = resolveSkEntriesToAccounts(
        result.entries,
        knownUsers,
        decryptedMembers
      );
      setParsedEntries(resolved.entries);
      setParseWarnings(result.warnings);
      if (result.metadata.nomor_sk) setNomorSkBaru(result.metadata.nomor_sk);
      if (result.metadata.tgl_mulai_sk) {
        setTglMulaiBaru(result.metadata.tgl_mulai_sk);
      }
      if (result.metadata.tgl_berakhir_sk) {
        setTglBerakhirBaru(result.metadata.tgl_berakhir_sk);
        setIsReshuffleEndManual(true);
      } else if (result.metadata.tgl_mulai_sk) {
        setTglBerakhirBaru(
          computeDefaultSkEndDate(result.metadata.tgl_mulai_sk, workspace.tingkatan)
        );
        setIsReshuffleEndManual(false);
      }
      showToast(
        `Berhasil membaca ${resolved.entries.length} baris pengurus (${resolved.matchedUsersCount} akun tertaut).`,
        'success'
      );
    } catch (err: any) {
      showToast('Gagal mengekstrak teks PDF SK: ' + (err?.message || 'error'), 'error');
    } finally {
      setParsingPdf(false);
    }
  };

  const handleParseTextarea = () => {
    if (!rawSkText.trim()) {
      showToast('Tempel teks lampiran SK terlebih dahulu.', 'error');
      return;
    }
    const result = parseSkText(rawSkText, {
      banomHint: workspace.banom,
      decryptedMembers,
    });
    const resolved = resolveSkEntriesToAccounts(
      result.entries,
      knownUsers,
      decryptedMembers
    );
    setParsedEntries(resolved.entries);
    setParseWarnings(result.warnings);
    if (result.metadata.nomor_sk && !nomorSkBaru) setNomorSkBaru(result.metadata.nomor_sk);
    if (result.metadata.tgl_mulai_sk) {
      setTglMulaiBaru(result.metadata.tgl_mulai_sk);
    }
    if (result.metadata.tgl_berakhir_sk) {
      setTglBerakhirBaru(result.metadata.tgl_berakhir_sk);
      setIsReshuffleEndManual(true);
    } else if (result.metadata.tgl_mulai_sk && !isReshuffleEndManual) {
      setTglBerakhirBaru(
        computeDefaultSkEndDate(result.metadata.tgl_mulai_sk, workspace.tingkatan)
      );
    }
  };

  const handleAddEmptyRow = () => {
    setParsedEntries((prev) => [
      ...prev,
      {
        nama: '',
        jabatan: 'Anggota Departemen',
        unit_bidang: 'Departemen Organisasi',
        section_type: 'DEPARTEMEN',
        role_workspace: 'BPH_BIDANG',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        nia: '',
        member_id: '',
        match_confidence: 'unmatched',
      },
    ]);
  };

  const handleCommitReshuffle = async () => {
    if (!user?.uid) return;
    if (!nomorSkBaru.trim()) {
      showToast('Nomor SK Perubahan / Reshuffle wajib diisi.', 'error');
      return;
    }
    const validEntries = parsedEntries.filter(
      (e) => isValidSkStructureEntry(e.jabatan, e.nama, e.unit_bidang)
    );
    if (validEntries.length === 0) {
      showToast('Minimal harus ada 1 pengurus dalam daftar Reshuffle/SK Perubahan.', 'error');
      return;
    }

    setSavingReshuffle(true);
    try {
      let skFileUrl: string | undefined;
      let skFileName: string | undefined;
      if (selectedReshufflePdf) {
        try {
          const uploaded = await uploadDocumentFile(selectedReshufflePdf, 'sk-kepengurusan', user.uid);
          skFileUrl = uploaded.url;
          skFileName = uploaded.fileName;
        } catch (uploadErr) {
          console.warn('Reshuffle SK PDF upload skipped (non-fatal):', uploadErr);
        }
      }

      await reshuffleWorkspaceMembers({
        workspace,
        existingMembers: members,
        nextMembers: validEntries.map((e) => ({
          member_id: e.member_id,
          uid: e.uid,
          nia: e.nia,
          nia_pusat: e.nia_pusat,
          nia_cabang: e.nia_cabang,
          nama: e.nama.trim(),
          email: e.email,
          unit_bidang: e.unit_bidang.trim() || 'Pengurus Harian',
          jabatan: e.jabatan.trim(),
          role_workspace: e.role_workspace,
          tupoksi: e.tupoksi,
          is_koorzon: workspace.tingkatan === 'PC' ? e.is_koorzon : false,
          assigned_zona: workspace.tingkatan === 'PC' ? e.assigned_zona : '',
          covered_kecamatan: workspace.tingkatan === 'PC' ? e.covered_kecamatan : [],
        })),
        nomor_sk_baru: nomorSkBaru.trim(),
        tgl_mulai_baru: tglMulaiBaru || workspace.tgl_mulai_sk,
        tgl_berakhir_baru: tglBerakhirBaru || workspace.tgl_berakhir_sk,
        catatan_reshuffle: catatanReshuffle.trim() || 'Reshuffle / PAW Kepengurusan',
        sk_file_url: skFileUrl,
        sk_file_name: skFileName,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Pengurus',
          actorEmail: user.email,
        },
        roleWorkspace: capability.roleWorkspace || 'WAKIL_ADMIN',
      });
      showToast(
        'SK Perubahan / Reshuffle berhasil disimpan. Jejak kinerja pengurus lama tetap terarsip.',
        'success'
      );
      setSelectedReshufflePdf(null);
      setIsReshuffleOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan Reshuffle SK.', 'error');
    } finally {
      setSavingReshuffle(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('active')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
              viewMode === 'active'
                ? 'bg-emerald-600 text-white'
                : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]'
            )}
          >
            <Users size={14} />
            <span>Pengurus Aktif ({activeMembers.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={cn(
              'px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer',
              viewMode === 'history'
                ? 'bg-slate-700 text-white'
                : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)]'
            )}
          >
            <History size={14} />
            <span>Riwayat Reshuffle / PAW ({archivedMembers.length})</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {availableStructureGroups.map((grp) => (
            <button
              key={grp.key}
              type="button"
              onClick={() => setStructureFilter(grp.key)}
              className={cn(
                'px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer',
                effectiveStructureFilter === grp.key
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/40'
                  : 'bg-[var(--bg-app)] text-[var(--text-muted)] border border-[var(--border-main)] hover:text-[var(--text-main)]'
              )}
            >
              {grp.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama, jabatan, bidang, NIA..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)]"
            />
          </div>

          {canAdminEditMembers && (
            <>
              <button
                type="button"
                onClick={openCreateMemberModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
              >
                <Plus size={14} />
                <span>Tambah Pengurus</span>
              </button>
              {viewMode === 'active' && activeMembers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsConfirmSyncTupoksiOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold cursor-pointer"
                  title="Selaraskan uraian Tupoksi seluruh pengurus aktif sesuai jabatan standar IPNU/IPPNU"
                >
                  <Sparkles size={13} />
                  <span>Selaraskan Tupoksi</span>
                </button>
              )}
            </>
          )}

          {canPublishSk && (
            <button
              type="button"
              onClick={() => {
                setParsedEntries(
                  activeMembers.map((m) => ({
                    nama: m.nama,
                    jabatan: m.jabatan,
                    unit_bidang: m.unit_bidang,
                    section_type:
                      isNonCadrePatronPosition(m.jabatan, m.unit_bidang)
                        ? 'PELINDUNG_PEMBINA'
                        : m.unit_bidang.toLowerCase().includes('departemen')
                          ? 'DEPARTEMEN'
                          : m.unit_bidang.toLowerCase().includes('badan')
                            ? 'BADAN'
                            : m.unit_bidang.toLowerCase().includes('lembaga')
                              ? 'LEMBAGA'
                              : 'PENGURUS_HARIAN',
                    role_workspace: m.role_workspace,
                    tupoksi: m.tupoksi,
                    is_koorzon: m.is_koorzon,
                    assigned_zona: m.assigned_zona,
                    covered_kecamatan: m.covered_kecamatan || [],
                    nia: m.nia,
                    nia_pusat: m.nia_pusat,
                    nia_cabang: m.nia_cabang,
                    is_non_cadre_patron: isNonCadrePatronPosition(m.jabatan, m.unit_bidang),
                    member_id: m.member_id || '',
                    uid: m.uid,
                    email: m.email,
                    match_confidence: m.nia ? 'exact' : 'unmatched',
                  }))
                );
                setNomorSkBaru('');
                setCatatanReshuffle('');
                const todayIso = toISODateString(new Date());
                const resolvedDates = resolveEffectiveWorkspaceSkDates({
                  tglMulaiSk: workspace.tgl_mulai_sk,
                  tglBerakhirSk: workspace.tgl_berakhir_sk,
                  tingkatan: workspace.tingkatan,
                });
                const startBase = resolvedDates.tglMulaiSk || todayIso;
                setTglMulaiBaru(startBase);
                setTglBerakhirBaru(
                  resolvedDates.effectiveEndDate ||
                    computeDefaultSkEndDate(startBase, workspace.tingkatan)
                );
                setIsReshuffleEndManual(false);
                setParseWarnings([]);
                setIsReshuffleOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              <RefreshCw size={14} />
              <span>Reshuffle / Unggah SK Perubahan</span>
            </button>
          )}
        </div>
      </div>

      {/* Board Table */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border-main)] bg-[var(--bg-app)]/70 text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <th className="py-3 px-4">Unit / Bidang</th>
                <th className="py-3 px-4">Jabatan & Otorisasi</th>
                <th className="py-3 px-4">Nama & NIA</th>
                <th className="py-3 px-4 min-w-[260px]">Tupoksi Baku</th>
                {canAdminEditMembers && (
                  <th className="py-3 px-4 text-right">Aksi Admin</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-main)]">
              {filteredList.length === 0 ? (
                <tr>
                  <td
                    colSpan={canAdminEditMembers ? 5 : 4}
                    className="py-10 text-center text-[var(--text-muted)]"
                  >
                    {viewMode === 'active'
                      ? 'Belum ada data pengurus pada struktur aktif.'
                      : 'Belum ada riwayat Reshuffle / PAW kepengurusan.'}
                  </td>
                </tr>
              ) : (
                filteredList.map((m) => (
                  <tr key={m.id} className="hover:bg-[var(--bg-app)]/40 align-top">
                    <td className="py-3 px-4 font-semibold text-[var(--text-main)]">
                      <div>{safeRenderText(m.unit_bidang)}</div>
                      {m.sk_version && (
                        <span className="text-[10px] font-mono text-[var(--text-muted)]">
                          SK v{m.sk_version}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 space-y-1">
                      <p className="font-bold text-[var(--text-main)]">{safeRenderText(m.jabatan)}</p>
                      <div className="flex flex-wrap gap-1">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                          {getWorkspaceRoleLabel(m.role_workspace, false)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-[var(--text-main)]">{safeRenderText(m.nama)}</p>
                      {isNonCadrePatronPosition(m.jabatan, m.unit_bidang) ? (
                        <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          Unsur Eksternal (Non-NIA IPNU/IPPNU)
                        </p>
                      ) : m.nia_cabang && m.nia_pusat && m.nia_cabang !== m.nia_pusat ? (
                        <p className="text-[11px] font-mono text-[var(--text-muted)]">
                          Cabang: {m.nia_cabang} · Pusat: {m.nia_pusat}
                        </p>
                      ) : (m.nia_cabang || m.nia_pusat || m.nia || '').trim() ? (
                        <p className="text-[11px] font-mono text-[var(--text-muted)]">
                          NIA: {(m.nia_cabang || m.nia_pusat || m.nia || '').trim()}
                        </p>
                      ) : null}
                      {m.is_active === false && m.reshuffle_note && (
                        <p className="text-[10px] text-amber-500 mt-1">
                          Arsip PAW ({toReadableDateString(m.ended_at)}): {safeRenderText(m.reshuffle_note)}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[var(--text-muted)] leading-relaxed">
                      {editingTupoksiId === m.id ? (
                        <div className="space-y-2">
                          <textarea
                            rows={3}
                            value={editingTupoksiText}
                            onChange={(e) => setEditingTupoksiText(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-app)] p-2 text-xs text-[var(--text-main)]"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveTupoksi(m)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingTupoksiText(
                                  getDefaultTupoksiForRole(
                                    m.jabatan,
                                    m.unit_bidang,
                                    inferSectionTypeFromUnit(m.jabatan, m.unit_bidang),
                                    Boolean(m.is_koorzon)
                                  )
                                )
                              }
                              className="px-2.5 py-1 rounded-lg border border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold cursor-pointer"
                            >
                              Sesuaikan Otomatis
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTupoksiId(null)}
                              className="px-2.5 py-1 rounded-lg border border-[var(--border-main)] text-[11px] cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <span>{m.tupoksi?.trim() ? safeRenderText(m.tupoksi, '') : ''}</span>
                          {viewMode === 'active' && (canAdminEditMembers || capability.canManageStructure) && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTupoksiId(m.id);
                                setEditingTupoksiText(m.tupoksi || '');
                              }}
                              className="text-[10px] font-bold text-emerald-500 hover:underline shrink-0 cursor-pointer"
                            >
                              Ubah
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    {canAdminEditMembers && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditMemberModal(m)}
                            title="Edit pengurus langsung"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--border-main)] text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
                          >
                            <Edit3 size={11} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMember(m)}
                            title="Hapus pengurus"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-500/30 bg-rose-500/10 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/20 cursor-pointer"
                          >
                            <Trash2 size={11} />
                            <span>Hapus</span>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reshuffle / PAW Parser Modal (AI-Free) */}
      {isReshuffleOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="w-full max-w-5xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[92dvh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <div>
                <h3 className="text-base font-black text-[var(--text-main)]">
                  Reshuffle / PAW & Parser Lampiran SK Otomatis (Tanpa AI)
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Unggah PDF SK atau tempel teks format &quot;Jabatan : Nama&quot;. Rekam jejak pengurus lama otomatis diarsipkan untuk LPJ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReshuffleOpen(false)}
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X size={18} />
              </button>
            </div>

            {/* SK Metadata Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Nomor SK Perubahan *
                </label>
                <input
                  type="text"
                  value={nomorSkBaru}
                  onChange={(e) => setNomorSkBaru(e.target.value)}
                  placeholder="012/PC/SK-PAW/..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Tgl Mulai SK
                </label>
                <input
                  type="date"
                  value={tglMulaiBaru}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setTglMulaiBaru(nextStart);
                    if (!isReshuffleEndManual && nextStart) {
                      setTglBerakhirBaru(computeDefaultSkEndDate(nextStart, workspace.tingkatan));
                    }
                  }}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <div className="flex items-center justify-between gap-1 mb-1">
                  <label className="text-[11px] font-semibold text-[var(--text-muted)]">
                    Tgl Berakhir SK
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsReshuffleEndManual(false);
                      setTglBerakhirBaru(
                        computeDefaultSkEndDate(
                          tglMulaiBaru || workspace.tgl_mulai_sk || new Date().toISOString().slice(0, 10),
                          workspace.tingkatan
                        )
                      );
                    }}
                    className="text-[10px] font-bold text-emerald-500 hover:underline cursor-pointer"
                  >
                    Hitung {getMasaKhidmatYearsByTingkatan(workspace.tingkatan)} Thn ({workspace.tingkatan})
                  </button>
                </div>
                <input
                  type="date"
                  value={tglBerakhirBaru}
                  onChange={(e) => {
                    setIsReshuffleEndManual(true);
                    setTglBerakhirBaru(e.target.value);
                  }}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Catatan Reshuffle / PAW
                </label>
                <input
                  type="text"
                  value={catatanReshuffle}
                  onChange={(e) => setCatatanReshuffle(e.target.value)}
                  placeholder="Pergantian Antar Waktu..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* PDF + Textarea Parser Box */}
            <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer">
                  <Upload size={14} />
                  <span>{parsingPdf ? 'Membaca PDF SK...' : 'Unggah PDF SK (pdf.js Browser)'}</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={handlePdfUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleParseTextarea}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold cursor-pointer"
                >
                  <Sparkles size={14} />
                  <span>Ekstrak Teks SK (Regex Otomatis)</span>
                </button>
              </div>

              <textarea
                rows={5}
                value={rawSkText}
                onChange={(e) => setRawSkText(e.target.value)}
                placeholder={`Contoh format tempel SK:\nPENGURUS HARIAN\nKetua : Rekan Ahmad Fauzi\nSekretaris : Rekan Budi Santoso\nBendahara : Rekanita Siti Aminah\n\nDEPARTEMEN ORGANISASI\nKoordinator : Rekan Dede Pratama\nSekretaris : Rekanita Nurul Huda`}
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] p-3 text-xs font-mono text-[var(--text-main)]"
              />

              {parseWarnings.length > 0 && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2.5 text-[11px] text-amber-500 space-y-0.5">
                  {parseWarnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}
            </div>

            {/* Editable Parsed Table */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Pratinjau Daftar Pengurus ({parsedEntries.length} Orang)
                </h4>
                <button
                  type="button"
                  onClick={handleAddEmptyRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-main)] text-xs font-semibold hover:bg-[var(--bg-app)]"
                >
                  <Plus size={13} /> Tambah Baris
                </button>
              </div>

              <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--border-main)]">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[var(--bg-app)] text-[10px] uppercase text-[var(--text-muted)] sticky top-0">
                    <tr>
                      <th className="p-2">Bidang</th>
                      <th className="p-2">Jabatan</th>
                      <th className="p-2">Nama Pengurus</th>
                      <th className="p-2">NIA</th>
                      <th className="p-2">Role Workspace</th>
                      <th className="p-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)]">
                    {parsedEntries.map((entry, idx) => (
                      <tr key={idx}>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={entry.unit_bidang}
                            onChange={(e) => {
                              const val = e.target.value;
                              setParsedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, unit_bidang: val } : it))
                              );
                            }}
                            className="w-full rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={entry.jabatan}
                            onChange={(e) => {
                              const val = e.target.value;
                              setParsedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, jabatan: val } : it))
                              );
                            }}
                            className="w-full rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={entry.nama}
                            onChange={(e) => {
                              const val = e.target.value;
                              setParsedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, nama: val } : it))
                              );
                            }}
                            className="w-full rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                          />
                        </td>
                        <td className="p-1.5">
                          <input
                            type="text"
                            value={entry.nia}
                            placeholder="NIA"
                            onChange={(e) => {
                              const val = e.target.value;
                              setParsedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, nia: val } : it))
                              );
                            }}
                            className="w-28 rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px] font-mono"
                          />
                        </td>
                        <td className="p-1.5">
                          <select
                            value={entry.role_workspace}
                            onChange={(e) => {
                              const val = e.target.value as WorkspaceRole;
                              setParsedEntries((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, role_workspace: val } : it))
                              );
                            }}
                            className="rounded border border-[var(--border-main)] bg-[var(--bg-app)] px-2 py-1 text-[11px]"
                          >
                            <option value="VALIDATOR_KETUA">VALIDATOR_KETUA</option>
                            <option value="WAKIL_ADMIN">WAKIL_ADMIN</option>
                            <option value="BENDAHARA">BENDAHARA</option>
                            <option value="BPH_BIDANG">BPH_BIDANG</option>
                          </select>
                        </td>
                        <td className="p-1.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setParsedEntries((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1 text-rose-500 hover:bg-rose-500/10 rounded"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsReshuffleOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingReshuffle}
                onClick={handleCommitReshuffle}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                <span>{savingReshuffle ? 'Menyimpan...' : 'Simpan SK Perubahan & Arsipkan SK Lama'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin & Developer Add/Edit Member Modal */}
      {isMemberModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMemberDirect}
            className="w-full max-w-2xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">
                {editingMemberId ? 'Edit Pengurus Ruang Kerja (Admin & Developer)' : 'Tambah Pengurus Ruang Kerja (Admin & Developer)'}
              </h3>
              <button
                type="button"
                onClick={() => setIsMemberModalOpen(false)}
                className="p-1 text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Nama Lengkap *
                </label>
                <input
                  type="text"
                  required
                  list="ws-decrypted-members"
                  value={memberForm.nama}
                  onChange={(e) => {
                    const val = e.target.value;
                    const matched = decryptedMembers.find(
                      (dm) => (dm.namaLengkap || '').toLowerCase() === val.trim().toLowerCase()
                    );
                    setMemberForm((p) => ({
                      ...p,
                      nama: val,
                      nia: matched?.nomorIndukAnggota || p.nia,
                      nia_cabang: matched?.niaCabang || matched?.nomorIndukAnggota || p.nia_cabang,
                      nia_pusat: matched?.niaPusat || p.nia_pusat,
                      email: matched?.email || p.email,
                      uid: matched?.userId || p.uid,
                      member_id: matched?.id || p.member_id,
                    }));
                  }}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
                <datalist id="ws-decrypted-members">
                  {decryptedMembers.slice(0, 100).map((dm) => (
                    <option key={dm.id} value={dm.namaLengkap || ''} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  NIA Cabang (Caruban Core)
                </label>
                <input
                  type="text"
                  value={memberForm.nia_cabang}
                  onChange={(e) =>
                    setMemberForm((p) => ({
                      ...p,
                      nia_cabang: e.target.value,
                      nia: e.target.value || p.nia_pusat || p.nia,
                    }))
                  }
                  placeholder="Contoh: 10.20.03.26.0001"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  NIA Pusat (PP)
                </label>
                <input
                  type="text"
                  value={memberForm.nia_pusat}
                  onChange={(e) => setMemberForm((p) => ({ ...p, nia_pusat: e.target.value }))}
                  placeholder="Opsional"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Unit / Bidang *
                </label>
                <input
                  type="text"
                  required
                  value={memberForm.unit_bidang}
                  onChange={(e) => setMemberForm((p) => ({ ...p, unit_bidang: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Jabatan *
                </label>
                <input
                  type="text"
                  required
                  value={memberForm.jabatan}
                  onChange={(e) => setMemberForm((p) => ({ ...p, jabatan: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Otorisasi Ruang Kerja
                </label>
                <select
                  value={memberForm.role_workspace}
                  onChange={(e) =>
                    setMemberForm((p) => ({ ...p, role_workspace: e.target.value as WorkspaceRole }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <option value="VALIDATOR_KETUA">VALIDATOR_KETUA (Ketua)</option>
                  <option value="WAKIL_ADMIN">WAKIL_ADMIN (Sekretaris Induk)</option>
                  <option value="BENDAHARA">BENDAHARA (Bendahara)</option>
                  <option value="BPH_BIDANG">BPH_BIDANG (Waka/Departemen/Badan/Lembaga)</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Email Akun Personal (Opsional)
                </label>
                <input
                  type="email"
                  value={memberForm.email}
                  onChange={(e) => setMemberForm((p) => ({ ...p, email: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  UID Firebase (Opsional)
                </label>
                <input
                  type="text"
                  value={memberForm.uid}
                  onChange={(e) => setMemberForm((p) => ({ ...p, uid: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                    Akses Dari
                  </label>
                  <input
                    type="date"
                    value={memberForm.access_valid_from}
                    onChange={(e) => setMemberForm((p) => ({ ...p, access_valid_from: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                    Akses Sampai
                  </label>
                  <input
                    type="date"
                    value={memberForm.access_valid_until}
                    onChange={(e) => setMemberForm((p) => ({ ...p, access_valid_until: e.target.value }))}
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            {workspace.tingkatan === 'PC' && (
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-main)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={memberForm.is_koorzon}
                    onChange={(e) => setMemberForm((p) => ({ ...p, is_koorzon: e.target.checked }))}
                    className="rounded border-[var(--border-main)]"
                  />
                  <span>Tandai sebagai Koordinator Zona (Koorzon)</span>
                </label>
                {memberForm.is_koorzon && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Zona Binaan
                      </label>
                      <input
                        type="text"
                        value={memberForm.assigned_zona}
                        onChange={(e) => setMemberForm((p) => ({ ...p, assigned_zona: e.target.value }))}
                        placeholder="Contoh: Zona 1"
                        className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Kecamatan Binaan (pisahkan koma)
                      </label>
                      <input
                        type="text"
                        value={memberForm.covered_kecamatan_text}
                        onChange={(e) =>
                          setMemberForm((p) => ({ ...p, covered_kecamatan_text: e.target.value }))
                        }
                        placeholder="Weru, Sumber, Plered"
                        className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Uraian Tupoksi
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const suggested = getDefaultTupoksiForRole(
                      memberForm.jabatan || 'Anggota',
                      memberForm.unit_bidang || 'Pengurus Harian',
                      inferSectionTypeFromUnit(memberForm.jabatan, memberForm.unit_bidang),
                      memberForm.is_koorzon
                    );
                    setMemberForm((p) => ({ ...p, tupoksi: suggested }));
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <Sparkles size={12} />
                  <span>Sesuaikan Tupoksi Otomatis</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={memberForm.tupoksi}
                onChange={(e) => setMemberForm((p) => ({ ...p, tupoksi: e.target.value }))}
                placeholder="Kosongkan untuk otomatis diisi sesuai jabatan & bidang, atau tulis uraian khusus..."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsMemberModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingMember}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {savingMember ? 'Menyimpan...' : 'Simpan Pengurus'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Batch Align Tupoksi Confirmation Modal */}
      {isConfirmSyncTupoksiOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-[var(--text-main)]">Selaraskan Tupoksi Pengurus Aktif?</h3>
              <button
                type="button"
                onClick={() => setIsConfirmSyncTupoksiOpen(false)}
                className="p-1 text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Uraian Tupoksi seluruh <span className="font-bold">{activeMembers.length} pengurus aktif</span> akan diperbarui mengikuti standar terbaru berdasarkan jabatan dan unit bidang masing-masing.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsConfirmSyncTupoksiOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={syncingTupoksiBatch}
                onClick={handleBatchAlignTupoksi}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {syncingTupoksiBatch ? 'Menyelaraskan...' : 'Ya, Selaraskan Semua'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin & Developer Delete Member Confirmation Modal */}
      {confirmDeleteMember && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-rose-500">Hapus Pengurus Ruang Kerja?</h3>
              <button
                type="button"
                onClick={() => setConfirmDeleteMember(null)}
                className="p-1 text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Kursi pengurus <span className="font-bold">{safeRenderText(confirmDeleteMember.nama)}</span> ({safeRenderText(confirmDeleteMember.jabatan)}) akan dihapus permanen dari ruang kerja ini.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteMember(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingMember}
                onClick={handleDeleteMemberDirect}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {deletingMember ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
