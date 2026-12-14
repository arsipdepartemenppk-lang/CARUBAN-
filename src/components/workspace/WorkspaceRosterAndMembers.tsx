import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import {
  Award,
  Calendar,
  Download,
  Edit3,
  ExternalLink,
  GraduationCap,
  IdCard,
  Link2,
  Mail,
  MapPin,
  Phone,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
  Eye,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { useFirebase } from '../FirebaseProvider';
import { useToast } from '../Toast';
import { FilePreviewModal } from '../FilePreviewModal';
import { isAdminOrDeveloper } from '../../utils/rbac';
import {
  deleteWorkspaceMemberDirect,
  getWorkspaceRoleLabel,
  saveWorkspaceMemberDirect,
  syncWorkspaceMembersDefaultTupoksi,
} from '../../services/workspaceService';
import { safeRenderText, toReadableDateString } from '../../utils/timestampUtils';
import {
  doesMemberMatchWorkspaceScope,
  extractKaderisasiBadges,
  getNonCadrePatronOriginLabel,
  isNonCadrePatronPosition,
  matchWorkspaceMemberIdentity,
  normalizeTextToken,
} from '../../utils/workspaceRosterUtils';
import { resolveMemberDualNia } from '../../utils/niaGenerator';
import {
  getDefaultTupoksiForRole,
  inferSectionTypeFromUnit,
  isValidSkStructureEntry,
} from '../../utils/skParser';
import type { Member } from '../../pages/DataAnggota';
import type {
  Workspace,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceRole,
} from '../../types/workspace';

interface WorkspaceRosterAndMembersProps {
  workspace: Workspace;
  wsMembers: WorkspaceMember[];
  allMembers: Member[];
  capability: WorkspaceCapability;
}

type RosterSubTab = 'pengurus' | 'anggota';
type PengurusUnsurFilter = 'ALL' | 'PH' | 'DEPT' | 'BADAN' | 'LEMBAGA' | 'PELINDUNG';

interface EnrichedPengurusRow {
  wsMember: WorkspaceMember;
  matchedMember: Member | null;
}

interface EnrichedAnggotaRow {
  member: Member;
  activePengurusPositions: WorkspaceMember[];
}

interface SelectedIdentityModalData {
  title: string;
  member: Member | null;
  wsMember: WorkspaceMember | null;
  allActivePositions: WorkspaceMember[];
}

export const WorkspaceRosterAndMembers: React.FC<WorkspaceRosterAndMembersProps> = ({
  workspace,
  wsMembers,
  allMembers,
  capability,
}) => {
  const { user, userData, role } = useFirebase();
  const { showToast } = useToast();
  const canEditPengurus = isAdminOrDeveloper(role) || capability.isDeveloperFullControl;

  const [subTab, setSubTab] = useState<RosterSubTab>('pengurus');
  const [searchTerm, setSearchTerm] = useState('');

  // Pengurus sub-tab state
  const [pengurusStatusMode, setPengurusStatusMode] = useState<'active' | 'history'>('active');
  const [unsurFilter, setUnsurFilter] = useState<PengurusUnsurFilter>('ALL');

  // Anggota sub-tab state
  const [memberScopeMode, setMemberScopeMode] = useState<'scoped' | 'all_banom'>('scoped');
  const [statusKeanggotaanFilter, setStatusKeanggotaanFilter] = useState<string>('Semua');
  const [kaderisasiFilter, setKaderisasiFilter] = useState<string>('Semua');

  // Identity detail modal
  const [selectedIdentity, setSelectedIdentity] = useState<SelectedIdentityModalData | null>(null);
  const [previewCert, setPreviewCert] = useState<{
    url: string;
    name?: string;
    type?: string;
    title: string;
  } | null>(null);

  // Admin & Developer Pengurus CRUD state
  const [isPengurusModalOpen, setIsPengurusModalOpen] = useState(false);
  const [editingPengurusId, setEditingPengurusId] = useState<string | null>(null);
  const [savingPengurus, setSavingPengurus] = useState(false);
  const [confirmDeletePengurus, setConfirmDeletePengurus] = useState<WorkspaceMember | null>(null);
  const [deletingPengurus, setDeletingPengurus] = useState(false);
  const [isConfirmSyncTupoksiOpen, setIsConfirmSyncTupoksiOpen] = useState(false);
  const [syncingTupoksiBatch, setSyncingTupoksiBatch] = useState(false);
  const [pengurusForm, setPengurusForm] = useState({
    nama: '',
    nia: '',
    nia_cabang: '',
    nia_pusat: '',
    email: '',
    uid: '',
    member_id: '',
    unit_bidang: 'Pengurus Harian',
    jabatan: '',
    role_workspace: 'BPH_BIDANG' as WorkspaceRole,
    tupoksi: '',
    is_koorzon: false,
    assigned_zona: '',
    covered_kecamatan_text: '',
    access_valid_from: workspace.tgl_mulai_sk || '',
    access_valid_until: workspace.tgl_berakhir_sk || '',
  });

  const validWsMembers = useMemo(
    () => wsMembers.filter((m) => isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)),
    [wsMembers]
  );

  const activeWsMembers = useMemo(
    () => validWsMembers.filter((m) => m.is_active !== false),
    [validWsMembers]
  );
  const archivedWsMembers = useMemo(
    () => validWsMembers.filter((m) => m.is_active === false),
    [validWsMembers]
  );

  // Match each WorkspaceMember with its full decrypted Member identity
  const enrichedPengurusAll = useMemo<EnrichedPengurusRow[]>(() => {
    return validWsMembers.map((wsMember) => ({
      wsMember,
      matchedMember: matchWorkspaceMemberIdentity(wsMember, allMembers),
    }));
  }, [validWsMembers, allMembers]);

  // Reverse index: member.id -> active WorkspaceMember roles in this workspace
  const positionsByMemberId = useMemo(() => {
    const map = new Map<string, WorkspaceMember[]>();
    enrichedPengurusAll.forEach(({ wsMember, matchedMember }) => {
      if (wsMember.is_active === false || !matchedMember) return;
      const existing = map.get(matchedMember.id) || [];
      existing.push(wsMember);
      map.set(matchedMember.id, existing);
    });
    return map;
  }, [enrichedPengurusAll]);

  const linkedActiveMemberIds = useMemo(() => {
    const set = new Set<string>();
    positionsByMemberId.forEach((_, memberId) => set.add(memberId));
    return set;
  }, [positionsByMemberId]);

  const linkedIdentityCount = useMemo(
    () =>
      enrichedPengurusAll.filter(
        (item) =>
          item.wsMember.is_active !== false &&
          !isNonCadrePatronPosition(item.wsMember.jabatan, item.wsMember.unit_bidang) &&
          item.matchedMember !== null
      ).length,
    [enrichedPengurusAll]
  );

  const activeCadreCount = useMemo(
    () =>
      activeWsMembers.filter(
        (m) => !isNonCadrePatronPosition(m.jabatan, m.unit_bidang)
      ).length,
    [activeWsMembers]
  );

  const activePatronCount = activeWsMembers.length - activeCadreCount;

  const banomMembers = useMemo(() => {
    return allMembers
      .filter((m) => !m.organisasi || m.organisasi === workspace.banom)
      .sort((a, b) => (a.namaLengkap || '').localeCompare(b.namaLengkap || ''));
  }, [allMembers, workspace.banom]);

  const scopedMembers = useMemo(() => {
    return banomMembers.filter((m) =>
      doesMemberMatchWorkspaceScope(m, workspace, linkedActiveMemberIds)
    );
  }, [banomMembers, workspace, linkedActiveMemberIds]);

  const matchesUnsurGroup = (m: WorkspaceMember, group: PengurusUnsurFilter): boolean => {
    if (group === 'ALL') return true;
    const isPatron = isNonCadrePatronPosition(m.jabatan, m.unit_bidang);
    if (group === 'PELINDUNG') return isPatron;
    if (isPatron) return false;
    const unit = (m.unit_bidang || '').toLowerCase();
    if (group === 'DEPT') return unit.includes('departemen');
    if (group === 'BADAN') return /\b(badan|cbp|kpp|dkc|dkp|scc)\b/.test(unit);
    if (group === 'LEMBAGA') return unit.includes('lembaga');
    return (
      !unit.includes('departemen') &&
      !/\b(badan|cbp|kpp|dkc|dkp|scc)\b/.test(unit) &&
      !unit.includes('lembaga')
    );
  };

  const availableUnsurOptions = useMemo(() => {
    const modeMembers = pengurusStatusMode === 'active' ? activeWsMembers : archivedWsMembers;
    const allOpts: Array<{ value: PengurusUnsurFilter; label: string }> = [
      { value: 'ALL', label: 'Semua Unsur Struktur' },
      { value: 'PH', label: 'Pengurus Harian (BPH)' },
      { value: 'DEPT', label: 'Departemen' },
      { value: 'BADAN', label: workspace.banom === 'IPPNU' ? 'Badan / KPP' : 'Badan / CBP' },
      { value: 'LEMBAGA', label: 'Lembaga' },
      { value: 'PELINDUNG', label: 'Pelindung / Pembina (Pihak Sekolah/Pesantren)' },
    ];
    return allOpts.filter(
      (opt) => opt.value === 'ALL' || modeMembers.some((m) => matchesUnsurGroup(m, opt.value))
    );
  }, [pengurusStatusMode, activeWsMembers, archivedWsMembers, workspace.banom]);

  const effectiveUnsurFilter: PengurusUnsurFilter = availableUnsurOptions.some(
    (opt) => opt.value === unsurFilter
  )
    ? unsurFilter
    : 'ALL';

  const filteredPengurus = useMemo(() => {
    const q = normalizeTextToken(searchTerm);
    return enrichedPengurusAll
      .filter(({ wsMember }) =>
        pengurusStatusMode === 'active'
          ? wsMember.is_active !== false
          : wsMember.is_active === false
      )
      .filter(({ wsMember }) => matchesUnsurGroup(wsMember, effectiveUnsurFilter))
      .filter(({ wsMember, matchedMember }) => {
        if (!q) return true;
        const fields = [
          wsMember.nama,
          wsMember.jabatan,
          wsMember.unit_bidang,
          wsMember.nia,
          wsMember.nia_cabang,
          wsMember.nia_pusat,
          wsMember.email,
          matchedMember?.namaLengkap,
          matchedMember?.nomorIndukAnggota,
          matchedMember?.niaCabang,
          matchedMember?.niaPusat,
          matchedMember?.noHp,
          matchedMember?.email,
          matchedMember?.namaSekolah,
          matchedMember?.alamatLengkap,
          matchedMember?.jenjangKaderisasi,
        ]
          .filter(Boolean)
          .join(' ');
        return normalizeTextToken(fields).includes(q);
      });
  }, [enrichedPengurusAll, pengurusStatusMode, effectiveUnsurFilter, searchTerm]);

  const filteredAnggota = useMemo<EnrichedAnggotaRow[]>(() => {
    const q = normalizeTextToken(searchTerm);
    const source = memberScopeMode === 'scoped' ? scopedMembers : banomMembers;
    return source
      .filter((m) => {
        if (
          statusKeanggotaanFilter !== 'Semua' &&
          (m.statusKeanggotaan || 'Aktif') !== statusKeanggotaanFilter
        ) {
          return false;
        }
        if (kaderisasiFilter !== 'Semua') {
          const badges = extractKaderisasiBadges(m).map((b) => b.jenjang);
          if (kaderisasiFilter === 'Belum Kaderisasi') {
            if (badges.length > 0) return false;
          } else if (!badges.includes(kaderisasiFilter)) {
            return false;
          }
        }
        if (!q) return true;
        const fields = [
          m.namaLengkap,
          m.nomorIndukAnggota,
          m.niaCabang,
          m.niaPusat,
          m.noHp,
          m.email,
          m.namaSekolah,
          m.alamatSekolah,
          m.alamatLengkap,
          m.jenjangKaderisasi,
          m.statusPimpinan,
        ]
          .filter(Boolean)
          .join(' ');
        return normalizeTextToken(fields).includes(q);
      })
      .map((member) => ({
        member,
        activePengurusPositions: positionsByMemberId.get(member.id) || [],
      }));
  }, [
    memberScopeMode,
    scopedMembers,
    banomMembers,
    statusKeanggotaanFilter,
    kaderisasiFilter,
    searchTerm,
    positionsByMemberId,
  ]);

  const handleExportPengurusExcel = () => {
    if (filteredPengurus.length === 0) {
      showToast('Tidak ada data pengurus untuk diekspor.', 'info');
      return;
    }
    const rows = filteredPengurus.map(({ wsMember, matchedMember }, index) => {
      const isPatron = isNonCadrePatronPosition(wsMember.jabatan, wsMember.unit_bidang);
      const memberDual = resolveMemberDualNia(matchedMember);
      const wsDual = resolveMemberDualNia(wsMember);
      const niaCabangVal = isPatron
        ? 'Non-NIA (Eksternal)'
        : memberDual.niaCabang || wsDual.niaCabang || '-';
      const niaPusatVal = isPatron
        ? 'Non-NIA (Eksternal)'
        : memberDual.niaPusat || wsDual.niaPusat || '-';

      return {
        No: index + 1,
        'Kategori Unsur': isPatron
          ? `${getNonCadrePatronOriginLabel(wsMember.jabatan, wsMember.unit_bidang)} (Non-Kader)`
          : 'Pengurus Kader IPNU/IPPNU',
        'Nama Lengkap': isPatron ? wsMember.nama : matchedMember?.namaLengkap || wsMember.nama,
        'NIA Kab. Cirebon (Caruban Core)': niaCabangVal,
        'NIA Pusat (PP)': niaPusatVal,
        'Jabatan SK': wsMember.jabatan,
        'Unit / Bidang': wsMember.unit_bidang,
        'Peran Ruang Kerja': isPatron
          ? 'Pelindung / Pembina (Non-Akses)'
          : getWorkspaceRoleLabel(wsMember.role_workspace, false),
        'Status SK': wsMember.is_active === false ? 'Riwayat PAW/Reshuffle' : 'Aktif',
        'No. HP / WhatsApp': isPatron ? '-' : matchedMember?.noHp || '-',
        Email: isPatron ? wsMember.email || '-' : matchedMember?.email || wsMember.email || '-',
        'Tanggal Lahir': isPatron ? '-' : matchedMember?.tanggalLahir || '-',
        'Asal Sekolah / Komisariat / Lembaga': isPatron
          ? workspace.nama_lembaga
          : matchedMember?.namaSekolah || '-',
        'Alamat Lengkap': isPatron ? '-' : matchedMember?.alamatLengkap || '-',
        'Jenjang Kaderisasi': isPatron
          ? 'Tidak Berlaku (Non-Kader)'
          : extractKaderisasiBadges(matchedMember)
              .map((b) => b.jenjang)
              .join(', ') ||
            matchedMember?.jenjangKaderisasi ||
            '-',
        'Masa Akses': isPatron
          ? 'Jabatan Kehormatan / Struktural SK'
          : `${wsMember.access_valid_from || '-'} s.d. ${wsMember.access_valid_until || '-'}`,
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data Kepengurusan');
    const safeName = workspace.nama_lembaga.replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `Data_Kepengurusan_Identitas_${safeName}.xlsx`);
    showToast(`Berhasil mengekspor ${rows.length} data pengurus ke Excel.`, 'success');
  };

  const handleExportAnggotaExcel = () => {
    if (filteredAnggota.length === 0) {
      showToast('Tidak ada data anggota untuk diekspor.', 'info');
      return;
    }
    const rows = filteredAnggota.map(({ member, activePengurusPositions }, index) => {
      const { niaCabang, niaPusat, primaryNia } = resolveMemberDualNia(member);
      return {
      No: index + 1,
      'Nama Lengkap': member.namaLengkap,
      'NIA Utama': primaryNia || '-',
      'NIA Kab. Cirebon (Caruban Core)': niaCabang || '-',
      'NIA Pusat (PP)': niaPusat || '-',
      Banom: member.organisasi || workspace.banom,
      Tingkatan: member.statusPimpinan || '-',
      'Status Keanggotaan': member.statusKeanggotaan || 'Aktif',
      'Jabatan SK Lembaga Ini':
        activePengurusPositions.map((p) => p.jabatan).join(', ') || '-',
      'Tanggal Lahir': member.tanggalLahir || '-',
      'No. HP / WhatsApp': member.noHp || '-',
      Email: member.email || '-',
      'Asal Sekolah / Komisariat': member.namaSekolah || '-',
      'Kelas / Tingkat': member.kelasTingkat || '-',
      'Alamat Sekolah': member.alamatSekolah || '-',
      'Alamat Domisili Lengkap': member.alamatLengkap || '-',
      'Jenjang Kaderisasi':
        extractKaderisasiBadges(member)
          .map((b) => b.jenjang)
          .join(', ') ||
        member.jenjangKaderisasi ||
        'Belum Kaderisasi',
      'Minat & Bakat': Array.isArray(member.minatBakat)
        ? member.minatBakat.join(', ')
        : '-',
      };
    });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Data Anggota');
    const safeName = workspace.nama_lembaga.replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `Data_Anggota_Identitas_${safeName}.xlsx`);
    showToast(`Berhasil mengekspor ${rows.length} data anggota ke Excel.`, 'success');
  };

  const openPengurusIdentity = (row: EnrichedPengurusRow) => {
    const allPos = row.matchedMember
      ? positionsByMemberId.get(row.matchedMember.id) || [row.wsMember]
      : [row.wsMember];
    setSelectedIdentity({
      title: 'Identitas Lengkap Pengurus SK',
      member: row.matchedMember,
      wsMember: row.wsMember,
      allActivePositions: allPos,
    });
  };

  const openAnggotaIdentity = (row: EnrichedAnggotaRow) => {
    setSelectedIdentity({
      title: 'Kartu Identitas Anggota & Kader',
      member: row.member,
      wsMember: row.activePengurusPositions[0] || null,
      allActivePositions: row.activePengurusPositions,
    });
  };

  const openCreatePengurusModal = () => {
    setEditingPengurusId(null);
    setPengurusForm({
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
    setIsPengurusModalOpen(true);
  };

  const openEditPengurusModal = (wsMember: WorkspaceMember) => {
    setEditingPengurusId(wsMember.id);
    setPengurusForm({
      nama: wsMember.nama || '',
      nia: wsMember.nia || '',
      nia_cabang: wsMember.nia_cabang || wsMember.nia || '',
      nia_pusat: wsMember.nia_pusat || '',
      email: wsMember.email || '',
      uid: wsMember.uid || '',
      member_id: wsMember.member_id || '',
      unit_bidang: wsMember.unit_bidang || 'Pengurus Harian',
      jabatan: wsMember.jabatan || '',
      role_workspace: wsMember.role_workspace || 'BPH_BIDANG',
      tupoksi: wsMember.tupoksi || '',
      is_koorzon: Boolean(wsMember.is_koorzon),
      assigned_zona: wsMember.assigned_zona || '',
      covered_kecamatan_text: Array.isArray(wsMember.covered_kecamatan)
        ? wsMember.covered_kecamatan.join(', ')
        : '',
      access_valid_from: wsMember.access_valid_from || workspace.tgl_mulai_sk || '',
      access_valid_until: wsMember.access_valid_until || workspace.tgl_berakhir_sk || '',
    });
    setIsPengurusModalOpen(true);
  };

  const handleSavePengurus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.uid || !canEditPengurus) return;
    if (!pengurusForm.nama.trim() || !pengurusForm.jabatan.trim()) {
      showToast('Nama lengkap dan jabatan pengurus wajib diisi.', 'error');
      return;
    }
    setSavingPengurus(true);
    try {
      const actorRoleWs =
        role === 'developer'
          ? 'DEVELOPER'
          : role === 'admin'
            ? 'ADMIN'
            : capability.roleWorkspace || 'WAKIL_ADMIN';
      await saveWorkspaceMemberDirect({
        workspace,
        memberId: editingPengurusId || undefined,
        roleWorkspace: actorRoleWs,
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
        data: {
          nama: pengurusForm.nama.trim(),
          nia: (pengurusForm.nia_cabang || pengurusForm.nia || pengurusForm.nia_pusat).trim(),
          nia_cabang: pengurusForm.nia_cabang.trim(),
          nia_pusat: pengurusForm.nia_pusat.trim(),
          email: pengurusForm.email.trim(),
          uid: pengurusForm.uid.trim(),
          member_id: pengurusForm.member_id.trim(),
          unit_bidang: pengurusForm.unit_bidang.trim() || 'Pengurus Harian',
          jabatan: pengurusForm.jabatan.trim(),
          role_workspace: pengurusForm.role_workspace,
          tupoksi: pengurusForm.tupoksi.trim(),
          is_koorzon: workspace.tingkatan === 'PC' ? pengurusForm.is_koorzon : false,
          assigned_zona:
            workspace.tingkatan === 'PC' && pengurusForm.is_koorzon
              ? pengurusForm.assigned_zona.trim()
              : '',
          covered_kecamatan:
            workspace.tingkatan === 'PC' && pengurusForm.is_koorzon
              ? pengurusForm.covered_kecamatan_text
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [],
          access_valid_from: pengurusForm.access_valid_from,
          access_valid_until: pengurusForm.access_valid_until,
        },
      });
      showToast(
        editingPengurusId
          ? 'Data kepengurusan berhasil diperbarui.'
          : 'Pengurus baru berhasil ditambahkan.',
        'success'
      );
      setIsPengurusModalOpen(false);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan data kepengurusan.', 'error');
    } finally {
      setSavingPengurus(false);
    }
  };

  const handleDeletePengurus = async () => {
    if (!user?.uid || !canEditPengurus || !confirmDeletePengurus) return;
    setDeletingPengurus(true);
    try {
      await deleteWorkspaceMemberDirect({
        workspace,
        member: confirmDeletePengurus,
        roleWorkspace:
          role === 'developer'
            ? 'DEVELOPER'
            : role === 'admin'
              ? 'ADMIN'
              : capability.roleWorkspace || 'WAKIL_ADMIN',
        actor: {
          uid: user.uid,
          actorName: userData?.displayName || user.displayName || user.email || 'Admin',
          actorEmail: user.email,
        },
      });
      showToast('Data pengurus dihapus dari ruang kerja.', 'success');
      setConfirmDeletePengurus(null);
    } catch (err: any) {
      showToast(err?.message || 'Gagal menghapus data pengurus.', 'error');
    } finally {
      setDeletingPengurus(false);
    }
  };

  const handleBatchAlignTupoksi = async () => {
    if (!user?.uid || !canEditPengurus) return;
    setSyncingTupoksiBatch(true);
    try {
      const updatedCount = await syncWorkspaceMembersDefaultTupoksi({
        workspace,
        members: wsMembers,
        roleWorkspace:
          role === 'developer'
            ? 'DEVELOPER'
            : role === 'admin'
              ? 'ADMIN'
              : capability.roleWorkspace || 'WAKIL_ADMIN',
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
      showToast(err?.message || 'Gagal menyelaraskan Tupoksi.', 'error');
    } finally {
      setSyncingTupoksiBatch(false);
    }
  };

  const renderAvatar = (name: string, photo?: string) => {
    const initials = String(name || 'K')
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase() || '')
      .join('');
    if (photo) {
      return (
        <img
          src={photo}
          alt={name}
          className="w-10 h-10 rounded-xl object-cover border border-[var(--border-main)] shrink-0"
        />
      );
    }
    return (
      <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 font-black text-xs flex items-center justify-center shrink-0">
        {initials || 'K'}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            Pengurus Kader SK Aktif
          </p>
          <p className="text-2xl font-black text-[var(--text-main)] mt-1 tabular-nums">
            {activeCadreCount}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold mt-0.5">
            {linkedIdentityCount > 0
              ? `${linkedIdentityCount} tertaut Data Anggota`
              : `${activeWsMembers.length} tercatat di SK`}
            {activePatronCount > 0 ? ` · +${activePatronCount} Pelindung/Pembina` : ''}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            Riwayat PAW / Lama
          </p>
          <p className="text-2xl font-black text-[var(--text-main)] mt-1 tabular-nums">
            {archivedWsMembers.length}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Tercatat di riwayat SK
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            Anggota Lingkup Lembaga
          </p>
          <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
            {scopedMembers.length}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
            {workspace.banom} · {workspace.tingkatan}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4">
          <p className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
            Total Direktori {workspace.banom}
          </p>
          <p className="text-2xl font-black text-[var(--text-main)] mt-1 tabular-nums">
            {banomMembers.length}
          </p>
          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
            Anggota terdata se-Kabupaten
          </p>
        </div>
      </div>

      {/* Sub-Tab Selector & Action Controls */}
      <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[var(--border-main)] pb-4">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-main)] w-full md:w-auto">
            <button
              type="button"
              onClick={() => setSubTab('pengurus')}
              className={cn(
                'px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer',
                subTab === 'pengurus'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <UserCheck size={14} />
              <span>Data Kepengurusan ({activeWsMembers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('anggota')}
              className={cn(
                'px-4 py-2 rounded-lg text-xs font-black transition-all flex items-center justify-center gap-2 cursor-pointer',
                subTab === 'anggota'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
              )}
            >
              <Users size={14} />
              <span>Data Anggota &amp; Identitas ({scopedMembers.length})</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === 'pengurus' && canEditPengurus && (
              <>
                <button
                  type="button"
                  onClick={openCreatePengurusModal}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Tambah Pengurus</span>
                </button>
                {pengurusStatusMode === 'active' && activeWsMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsConfirmSyncTupoksiOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer"
                    title="Selaraskan uraian Tupoksi seluruh pengurus aktif sesuai standar jabatan IPNU/IPPNU"
                  >
                    <Sparkles size={13} />
                    <span>Selaraskan Tupoksi</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={
                subTab === 'pengurus'
                  ? handleExportPengurusExcel
                  : handleExportAnggotaExcel
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer"
            >
              <Download size={14} />
              <span>Ekspor Excel + Identitas</span>
            </button>
            <Link
              to="/anggota"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] hover:bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-main)]"
            >
              <ExternalLink size={13} />
              <span>Buka Master Anggota</span>
            </Link>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search
              size={15}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                subTab === 'pengurus'
                  ? 'Cari nama pengurus, jabatan, NIA, no. HP, email, sekolah, atau alamat...'
                  : 'Cari nama anggota, NIA, sekolah/komisariat, no. HP, email, atau alamat...'
              }
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] text-xs text-[var(--text-main)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-emerald-500"
            />
          </div>

          {subTab === 'pengurus' ? (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={pengurusStatusMode}
                onChange={(e) =>
                  setPengurusStatusMode(e.target.value as 'active' | 'history')
                }
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
              >
                <option value="active">Pengurus Aktif ({activeWsMembers.length})</option>
                <option value="history">Riwayat PAW / Lama ({archivedWsMembers.length})</option>
              </select>

              <select
                value={effectiveUnsurFilter}
                onChange={(e) => setUnsurFilter(e.target.value as PengurusUnsurFilter)}
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
              >
                {availableUnsurOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={memberScopeMode}
                onChange={(e) =>
                  setMemberScopeMode(e.target.value as 'scoped' | 'all_banom')
                }
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
              >
                <option value="scoped">Lingkup Lembaga Ini ({scopedMembers.length})</option>
                <option value="all_banom">
                  Semua Anggota {workspace.banom} ({banomMembers.length})
                </option>
              </select>

              <select
                value={statusKeanggotaanFilter}
                onChange={(e) => setStatusKeanggotaanFilter(e.target.value)}
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
              >
                <option value="Semua">Semua Status</option>
                <option value="Aktif">Aktif</option>
                <option value="Pengurus">Pengurus</option>
                <option value="Alumni">Alumni</option>
              </select>

              <select
                value={kaderisasiFilter}
                onChange={(e) => setKaderisasiFilter(e.target.value)}
                className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-semibold text-[var(--text-main)]"
              >
                <option value="Semua">Semua Kaderisasi</option>
                <option value="MAKESTA">MAKESTA</option>
                <option value="LAKMUD">LAKMUD</option>
                <option value="LAKUT">LAKUT</option>
                <option value="LAKNAS">LAKNAS</option>
                <option value="LATIN">LATIN</option>
                <option value="Belum Kaderisasi">Belum Kaderisasi</option>
              </select>
            </div>
          )}
        </div>

        {/* SUB-TAB 1: DATA KEPENGURUSAN + IDENTITAS */}
        {subTab === 'pengurus' && (
          <div className="space-y-3">
            {filteredPengurus.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-main)] p-8 text-center space-y-2">
                <p className="text-sm font-bold text-[var(--text-main)]">
                  Tidak ada data pengurus yang sesuai filter
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Coba ubah kata kunci pencarian atau pilih unsur struktur lainnya.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
                {filteredPengurus.map((row) => {
                  const { wsMember, matchedMember } = row;
                  const isPatron = isNonCadrePatronPosition(
                    wsMember.jabatan,
                    wsMember.unit_bidang
                  );
                  if (isPatron) {
                    const originLabel = getNonCadrePatronOriginLabel(
                      wsMember.jabatan,
                      wsMember.unit_bidang
                    );
                    return (
                      <div
                        key={wsMember.id}
                        className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 flex flex-col justify-between gap-3.5 hover:border-amber-500/50 transition-colors"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              {renderAvatar(wsMember.nama)}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="text-sm font-black text-[var(--text-main)] truncate">
                                    {safeRenderText(wsMember.nama)}
                                  </h3>
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30">
                                    {originLabel}
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                                  {safeRenderText(wsMember.jabatan)}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {safeRenderText(wsMember.unit_bidang)} · Unsur Non-Kader IPNU/IPPNU
                                </p>
                              </div>
                            </div>

                            <span className="text-[10px] font-bold text-amber-600 dark:text-amber-300 bg-amber-500/10 border border-amber-500/25 px-2.5 py-1 rounded-lg shrink-0">
                              Non-NIA
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-[var(--bg-card)] rounded-xl p-3 border border-[var(--border-main)]">
                            <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                              <GraduationCap size={12} className="text-amber-500 shrink-0" />
                              <span className="truncate">Naungan: {safeRenderText(workspace.nama_lembaga)}</span>
                            </div>
                            <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                              <ShieldCheck size={12} className="text-emerald-500 shrink-0" />
                              <span className="truncate">Kedudukan: {safeRenderText(wsMember.jabatan)}</span>
                            </div>
                            {wsMember.email && (
                              <div className="sm:col-span-2 flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                                <Mail size={12} className="text-sky-500 shrink-0" />
                                <span className="truncate">{safeRenderText(wsMember.email)}</span>
                              </div>
                            )}
                            <div className="sm:col-span-2 text-[11px] text-[var(--text-muted)] line-clamp-2">
                              {safeRenderText(
                                wsMember.tupoksi,
                                'Pihak sekolah / madrasah / pesantren atau pembina resmi yang tercantum di SK kepengurusan tanpa NIA kader.'
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                            Tanpa NIA &amp; Kaderisasi IPNU/IPPNU
                          </span>

                          <div className="flex items-center gap-1.5">
                            {canEditPengurus && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditPengurusModal(wsMember)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-[var(--bg-app)] text-xs font-bold text-[var(--text-main)] cursor-pointer transition-colors"
                                  title="Edit data pengurus"
                                >
                                  <Edit3 size={12} />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePengurus(wsMember)}
                                  className="inline-flex items-center justify-center p-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 cursor-pointer transition-colors"
                                  title="Hapus pengurus"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openPengurusIdentity(row)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer transition-colors"
                            >
                              <IdCard size={13} />
                              <span>Detail Unsur</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const cleanField = (val?: string | null) => {
                    const s = String(val || '').trim();
                    return s && s !== '-' ? s : '';
                  };
                  const displayName = matchedMember?.namaLengkap || wsMember.nama;
                  const memberDual = resolveMemberDualNia(matchedMember);
                  const wsDual = resolveMemberDualNia(wsMember);
                  const niaCabangDisplay = memberDual.niaCabang || wsDual.niaCabang;
                  const niaPusatDisplay = memberDual.niaPusat || wsDual.niaPusat;
                  const displayNia =
                    niaCabangDisplay ||
                    niaPusatDisplay ||
                    memberDual.primaryNia ||
                    wsDual.primaryNia ||
                    '';
                  const displayPhone = cleanField(matchedMember?.noHp);
                  const displayEmail = cleanField(matchedMember?.email || wsMember.email);
                  const displaySchool = cleanField(matchedMember?.namaSekolah);
                  const displayAddress = cleanField(matchedMember?.alamatLengkap);
                  const displayBirth = cleanField(matchedMember?.tanggalLahir);
                  const hasIdentityDetails = Boolean(
                    displayPhone || displayEmail || displaySchool || displayAddress || displayBirth
                  );
                  const kaderBadges = extractKaderisasiBadges(matchedMember);

                  return (
                    <div
                      key={wsMember.id}
                      className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 flex flex-col justify-between gap-3.5 hover:border-emerald-500/40 transition-colors"
                    >
                      <div className="space-y-3">
                        {/* Top Header: Avatar + Name + Role */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            {renderAvatar(displayName, matchedMember?.foto)}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-black text-[var(--text-main)] truncate">
                                  {safeRenderText(displayName)}
                                </h3>
                                {matchedMember && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25">
                                    <Link2 size={10} /> Identitas Tertaut
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                {safeRenderText(wsMember.jabatan)}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {safeRenderText(wsMember.unit_bidang)} ·{' '}
                                {getWorkspaceRoleLabel(
                                  wsMember.role_workspace,
                                  false
                                )}
                              </p>
                            </div>
                          </div>

                          {(niaCabangDisplay || niaPusatDisplay || displayNia) && (
                            <div className="flex flex-col items-end gap-1 shrink-0">
                              {niaCabangDisplay && niaPusatDisplay && niaCabangDisplay !== niaPusatDisplay ? (
                                <>
                                  <span className="text-[10px] font-mono font-bold text-emerald-500 bg-[var(--bg-card)] border border-emerald-500/30 px-2 py-0.5 rounded-md" title="NIA Kab. Cirebon (Caruban Core)">
                                    Kab. Cirebon: {niaCabangDisplay}
                                  </span>
                                  <span className="text-[10px] font-mono font-bold text-sky-400 bg-[var(--bg-card)] border border-sky-500/30 px-2 py-0.5 rounded-md" title="NIA Resmi Pimpinan Pusat (PP)">
                                    Pusat (PP): {niaPusatDisplay}
                                  </span>
                                </>
                              ) : (
                                <span
                                  className="text-[11px] font-mono font-bold text-[var(--text-main)] bg-[var(--bg-card)] border border-[var(--border-main)] px-2.5 py-1 rounded-lg"
                                  title={niaPusatDisplay && !niaCabangDisplay ? 'NIA Resmi Pimpinan Pusat (PP)' : 'NIA Kab. Cirebon (Caruban Core)'}
                                >
                                  {niaPusatDisplay && !niaCabangDisplay
                                    ? `Pusat (PP): ${niaPusatDisplay}`
                                    : safeRenderText(displayNia)}
                                </span>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Identity Grid (only shown when fields exist) */}
                        {hasIdentityDetails && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-[var(--bg-card)] rounded-xl p-3 border border-[var(--border-main)]">
                            {displayPhone && (
                              <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                                <Phone size={12} className="text-emerald-500 shrink-0" />
                                <span className="truncate">{safeRenderText(displayPhone)}</span>
                              </div>
                            )}
                            {displayEmail && (
                              <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                                <Mail size={12} className="text-sky-500 shrink-0" />
                                <span className="truncate">{safeRenderText(displayEmail)}</span>
                              </div>
                            )}
                            {displaySchool && (
                              <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                                <GraduationCap size={12} className="text-amber-500 shrink-0" />
                                <span className="truncate">{safeRenderText(displaySchool)}</span>
                              </div>
                            )}
                            {displayBirth && (
                              <div className="flex items-center gap-2 min-w-0 text-[var(--text-main)]">
                                <Calendar size={12} className="text-violet-500 shrink-0" />
                                <span className="truncate">Lahir: {safeRenderText(displayBirth)}</span>
                              </div>
                            )}
                            {displayAddress && (
                              <div className="sm:col-span-2 flex items-start gap-2 min-w-0 text-[var(--text-muted)]">
                                <MapPin size={12} className="text-rose-500 shrink-0 mt-0.5" />
                                <span className="line-clamp-1">{safeRenderText(displayAddress)}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {wsMember.tupoksi?.trim() && (
                          <p className="text-[11px] text-[var(--text-muted)] leading-relaxed line-clamp-2 bg-[var(--bg-card)] rounded-xl px-3 py-2 border border-[var(--border-main)]">
                            <span className="font-bold text-[var(--text-main)]">Tupoksi: </span>
                            {safeRenderText(wsMember.tupoksi)}
                          </p>
                        )}
                      </div>

                      {/* Bottom Footer: Kaderisasi Badges & Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {kaderBadges.map((b) => (
                            <span
                              key={b.jenjang}
                              className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25"
                            >
                              {b.jenjang}
                            </span>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          {canEditPengurus && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditPengurusModal(wsMember)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] hover:bg-[var(--bg-app)] text-xs font-bold text-[var(--text-main)] cursor-pointer transition-colors"
                                title="Edit data pengurus & tupoksi"
                              >
                                <Edit3 size={12} />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePengurus(wsMember)}
                                className="inline-flex items-center justify-center p-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 cursor-pointer transition-colors"
                                title="Hapus pengurus"
                              >
                                <Trash2 size={13} />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => openPengurusIdentity(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition-colors"
                          >
                            <IdCard size={13} />
                            <span>Lihat Identitas</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* SUB-TAB 2: DATA ANGGOTA + IDENTITAS */}
        {subTab === 'anggota' && (
          <div className="space-y-3">
            {filteredAnggota.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--border-main)] p-8 text-center space-y-2">
                <p className="text-sm font-bold text-[var(--text-main)]">
                  Belum ada data anggota pada filter ini
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {memberScopeMode === 'scoped'
                    ? `Belum ditemukan anggota dengan asal sekolah/wilayah yang cocok dengan ${workspace.nama_lembaga}. Anda dapat mengganti filter ke "Semua Anggota ${workspace.banom}" di atas.`
                    : 'Coba ubah kata kunci pencarian atau filter kaderisasi.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-[var(--border-main)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[var(--bg-app)] border-b border-[var(--border-main)] text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                      <th className="py-3 px-4">Anggota &amp; NIA</th>
                      <th className="py-3 px-4">Identitas Kontak &amp; TTL</th>
                      <th className="py-3 px-4">Sekolah / Domisili</th>
                      <th className="py-3 px-4">Kaderisasi &amp; Jabatan SK</th>
                      <th className="py-3 px-4 text-right">Identitas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-main)] bg-[var(--bg-card)]">
                    {filteredAnggota.map((row) => {
                      const { member, activePengurusPositions } = row;
                      const kaderBadges = extractKaderisasiBadges(member);
                      return (
                        <tr
                          key={member.id}
                          className="hover:bg-[var(--bg-app)]/70 transition-colors"
                        >
                          <td className="py-3.5 px-4 align-top">
                            <div className="flex items-start gap-3">
                              {renderAvatar(member.namaLengkap, member.foto)}
                              <div className="min-w-0 space-y-0.5">
                                <p className="font-black text-[var(--text-main)]">
                                  {safeRenderText(member.namaLengkap)}
                                </p>
                                  {(() => {
                                  const { niaCabang: cabangVal, niaPusat: pusatVal, primaryNia } = resolveMemberDualNia(member);
                                  if (cabangVal && pusatVal && cabangVal !== pusatVal) {
                                    return (
                                      <div className="flex flex-wrap gap-1.5 text-[10px] font-mono font-bold">
                                        <span className="text-emerald-600 dark:text-emerald-400" title="NIA Kab. Cirebon (Caruban Core)">
                                          Kab. Cirebon: {cabangVal}
                                        </span>
                                        <span className="text-sky-600 dark:text-sky-400" title="NIA Resmi Pimpinan Pusat (PP)">
                                          Pusat (PP): {pusatVal}
                                        </span>
                                      </div>
                                    );
                                  }
                                  if (!cabangVal && !primaryNia && !pusatVal) {
                                    return null;
                                  }
                                  return (
                                    <p className="font-mono text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                      {pusatVal && !cabangVal
                                        ? `Pusat (PP): ${pusatVal}`
                                        : safeRenderText(cabangVal || primaryNia, '')}
                                    </p>
                                  );
                                })()}
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-app)] border border-[var(--border-main)] text-[var(--text-muted)]">
                                    {member.organisasi || workspace.banom}
                                    {member.statusPimpinan ? ` · ${member.statusPimpinan}` : ''}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-sky-500/20">
                                    {member.statusKeanggotaan || 'Aktif'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-top space-y-1 text-[11px]">
                            <p className="flex items-center gap-1.5 text-[var(--text-main)]">
                              <Phone size={11} className="text-emerald-500 shrink-0" />
                              <span>{safeRenderText(member.noHp, '-')}</span>
                            </p>
                            <p className="flex items-center gap-1.5 text-[var(--text-main)]">
                              <Mail size={11} className="text-sky-500 shrink-0" />
                              <span className="break-all">{safeRenderText(member.email, '-')}</span>
                            </p>
                            <p className="flex items-center gap-1.5 text-[var(--text-muted)]">
                              <Calendar size={11} className="text-violet-500 shrink-0" />
                              <span>Lahir: {safeRenderText(member.tanggalLahir, '-')}</span>
                            </p>
                          </td>

                          <td className="py-3.5 px-4 align-top space-y-1 text-[11px] max-w-[260px]">
                            <p className="font-bold text-[var(--text-main)]">
                              {safeRenderText(member.namaSekolah, '-')}
                              {member.kelasTingkat && member.kelasTingkat !== '-'
                                ? ` (${member.kelasTingkat})`
                                : ''}
                            </p>
                            <p className="text-[var(--text-muted)] line-clamp-2">
                              {safeRenderText(member.alamatLengkap, '-')}
                            </p>
                          </td>

                          <td className="py-3.5 px-4 align-top space-y-1.5">
                            {kaderBadges.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {kaderBadges.map((b) => (
                                  <span
                                    key={b.jenjang}
                                    className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/25"
                                  >
                                    {b.jenjang}
                                  </span>
                                ))}
                              </div>
                            )}
                            {activePengurusPositions.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {activePengurusPositions.map((pos) => (
                                  <span
                                    key={pos.id}
                                    className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                                  >
                                    SK: {pos.jabatan}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 align-top text-right">
                            <button
                              type="button"
                              onClick={() => openAnggotaIdentity(row)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                            >
                              <IdCard size={13} />
                              <span>Identitas</span>
                            </button>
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
      </div>

      {/* Modal: Kartu Identitas Lengkap (Pengurus SK / Anggota / Unsur Pelindung) */}
      {selectedIdentity && (() => {
        const isPatronModal = Boolean(
          selectedIdentity.wsMember &&
            isNonCadrePatronPosition(
              selectedIdentity.wsMember.jabatan,
              selectedIdentity.wsMember.unit_bidang
            )
        );
        const memberDual = resolveMemberDualNia(selectedIdentity.member);
        const wsDual = resolveMemberDualNia(selectedIdentity.wsMember);
        const modalNiaCabang = memberDual.niaCabang || wsDual.niaCabang;
        const modalNiaPusat = memberDual.niaPusat || wsDual.niaPusat;

        return (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-3xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden shadow-2xl flex flex-col max-h-[92dvh]">
            <div className="px-5 py-4 border-b border-[var(--border-main)] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} className={isPatronModal ? 'text-amber-500' : 'text-emerald-500'} />
                <h3 className="text-sm font-black text-[var(--text-main)]">
                  {isPatronModal
                    ? 'Profil Unsur Pelindung / Pembina Eksternal (Non-NIA)'
                    : selectedIdentity.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIdentity(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 text-xs">
              {isPatronModal && selectedIdentity.wsMember ? (
                <>
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="w-16 h-16 rounded-2xl border border-amber-500/30 bg-[var(--bg-card)] shrink-0 flex items-center justify-center text-amber-500">
                      <GraduationCap size={28} />
                    </div>
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-amber-600 text-white">
                          {getNonCadrePatronOriginLabel(
                            selectedIdentity.wsMember.jabatan,
                            selectedIdentity.wsMember.unit_bidang
                          )}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-muted)]">
                          Unsur Non-Kader · Tanpa NIA IPNU/IPPNU
                        </span>
                      </div>
                      <h4 className="text-lg font-black text-[var(--text-main)]">
                        {safeRenderText(selectedIdentity.wsMember.nama)}
                      </h4>
                      <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
                        {safeRenderText(selectedIdentity.wsMember.jabatan)} ·{' '}
                        {safeRenderText(selectedIdentity.wsMember.unit_bidang)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3">
                    <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                      Keterangan Kedudukan pada SK ({workspace.nomor_sk})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">Pimpinan / Lembaga Naungan</p>
                        <p className="font-bold text-[var(--text-main)] mt-0.5">
                          {safeRenderText(workspace.nama_lembaga)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">Masa Berlaku SK</p>
                        <p className="font-bold text-[var(--text-main)] mt-0.5">
                          {toReadableDateString(selectedIdentity.wsMember.access_valid_from)} –{' '}
                          {toReadableDateString(selectedIdentity.wsMember.access_valid_until)}
                        </p>
                      </div>
                      {selectedIdentity.wsMember.email && (
                        <div className="sm:col-span-2">
                          <p className="text-[10px] text-[var(--text-muted)]">Email Kontak</p>
                          <p className="font-bold text-[var(--text-main)] mt-0.5">
                            {safeRenderText(selectedIdentity.wsMember.email)}
                          </p>
                        </div>
                      )}
                      <div className="sm:col-span-2">
                        <p className="text-[10px] text-[var(--text-muted)]">Peran / Keterangan SK</p>
                        <p className="text-[var(--text-main)] mt-0.5 leading-relaxed">
                          {safeRenderText(
                            selectedIdentity.wsMember.tupoksi,
                            'Pelindung / Pembina / Pihak Sekolah atau Pesantren yang mengayomi lembaga tanpa keanggotaan NIA IPNU/IPPNU.'
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
              {/* Top Profile Header */}
              <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-[var(--bg-app)] to-[var(--bg-app)] p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-20 h-24 rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] overflow-hidden shrink-0 flex items-center justify-center">
                  {selectedIdentity.member?.foto ? (
                    <img
                      src={selectedIdentity.member.foto}
                      alt={
                        selectedIdentity.member.namaLengkap ||
                        selectedIdentity.wsMember?.nama ||
                        'Foto Kader'
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Users size={30} className="text-[var(--text-muted)]" />
                  )}
                </div>

                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase bg-emerald-600 text-white">
                      {selectedIdentity.member?.organisasi || workspace.banom} ·{' '}
                      {selectedIdentity.member?.statusPimpinan || workspace.tingkatan}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[var(--bg-card)] border border-[var(--border-main)] text-[var(--text-main)]">
                      {selectedIdentity.member?.statusKeanggotaan || 'Pengurus Aktif'}
                    </span>
                  </div>
                  <h4 className="text-lg font-black text-[var(--text-main)]">
                    {safeRenderText(
                      selectedIdentity.member?.namaLengkap ||
                        selectedIdentity.wsMember?.nama
                    )}
                  </h4>
                  {modalNiaCabang && modalNiaPusat && modalNiaCabang !== modalNiaPusat ? (
                    <div className="flex flex-wrap gap-2 font-mono text-[11px] font-bold">
                      <span className="text-emerald-600 dark:text-emerald-400">
                        NIA Kab. Cirebon (Caruban Core): {modalNiaCabang}
                      </span>
                      <span className="text-sky-600 dark:text-sky-400">
                        NIA Pusat (PP): {modalNiaPusat}
                      </span>
                    </div>
                  ) : (modalNiaPusat ||
                      modalNiaCabang ||
                      selectedIdentity.member?.nomorIndukAnggota ||
                      selectedIdentity.wsMember?.nia) ? (
                    <p className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      {modalNiaPusat && !modalNiaCabang
                        ? `NIA Pusat (PP): ${modalNiaPusat}`
                        : `NIA Kab. Cirebon (Caruban Core): ${safeRenderText(
                            modalNiaCabang ||
                              selectedIdentity.member?.nomorIndukAnggota ||
                              selectedIdentity.wsMember?.nia,
                            ''
                          )}`}
                    </p>
                  ) : null}
                  {selectedIdentity.allActivePositions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {selectedIdentity.allActivePositions.map((pos) => (
                        <span
                          key={pos.id}
                          className="px-2.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30"
                        >
                          {pos.jabatan} ({pos.unit_bidang})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Identitas Pribadi & Kontak */}
              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                  Identitas Pribadi &amp; Kontak
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Nomor HP / WhatsApp</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.noHp, '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Email</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5 break-all">
                      {safeRenderText(
                        selectedIdentity.member?.email ||
                          selectedIdentity.wsMember?.email,
                        '-'
                      )}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Tanggal Lahir</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.tanggalLahir, '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Minat &amp; Bakat</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {Array.isArray(selectedIdentity.member?.minatBakat) &&
                      selectedIdentity.member.minatBakat.length > 0
                        ? selectedIdentity.member.minatBakat.join(', ')
                        : '-'}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-[10px] text-[var(--text-muted)]">Alamat Domisili Lengkap</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.alamatLengkap, '-')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Asal Pimpinan / Pendidikan */}
              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                  Asal Sekolah / Komisariat / Pimpinan
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Nama Sekolah / Lembaga</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.namaSekolah, '-')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-[var(--text-muted)]">Kelas / Tingkat</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.kelasTingkat, '-')}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-[10px] text-[var(--text-muted)]">Alamat Sekolah / Komisariat</p>
                    <p className="font-bold text-[var(--text-main)] mt-0.5">
                      {safeRenderText(selectedIdentity.member?.alamatSekolah, '-')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Riwayat Kaderisasi */}
              <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-3">
                <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                  <Award size={13} className="text-amber-500" />
                  <span>Riwayat Kaderisasi Formal</span>
                </p>
                {(() => {
                  const badges = extractKaderisasiBadges(selectedIdentity.member);
                  if (badges.length === 0) {
                    return (
                      <p className="text-xs text-[var(--text-muted)]">
                        Belum terdapat riwayat kaderisasi formal yang tercatat.
                      </p>
                    );
                  }
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {badges.map((b) => (
                        <div
                          key={b.jenjang}
                          className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-amber-600 dark:text-amber-400">
                              {b.jenjang}
                            </p>
                            {b.sertifikatUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewCert({
                                    url: b.sertifikatUrl!,
                                    name: b.sertifikatName || `Sertifikat_${b.jenjang}`,
                                    type: b.sertifikatType,
                                    title: `Sertifikat ${b.jenjang} — ${selectedIdentity.title}`,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[10px] font-bold text-amber-600 dark:text-amber-300 cursor-pointer"
                              >
                                <Eye size={11} />
                                <span>Sertifikat</span>
                              </button>
                            )}
                          </div>
                          {(b.waktu || b.tempat) && (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {[b.waktu, b.tempat].filter(Boolean).join(' · ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {/* Legalitas Jabatan di SK (jika pengurus) */}
              {selectedIdentity.wsMember && (
                <div className="rounded-2xl border border-[var(--border-main)] bg-[var(--bg-app)] p-4 space-y-2.5">
                  <p className="text-[11px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                    Posisi dalam SK Kepengurusan ({workspace.nomor_sk})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)]">Jabatan &amp; Unsur</p>
                      <p className="font-bold text-[var(--text-main)] mt-0.5">
                        {selectedIdentity.wsMember.jabatan} ·{' '}
                        {selectedIdentity.wsMember.unit_bidang}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-muted)]">Masa Akses SK</p>
                      <p className="font-bold text-[var(--text-main)] mt-0.5">
                        {toReadableDateString(selectedIdentity.wsMember.access_valid_from)} –{' '}
                        {toReadableDateString(selectedIdentity.wsMember.access_valid_until)}
                      </p>
                    </div>
                    {selectedIdentity.wsMember.tupoksi && (
                      <div className="sm:col-span-2">
                        <p className="text-[10px] text-[var(--text-muted)]">Tupoksi</p>
                        <p className="text-[var(--text-main)] mt-0.5 leading-relaxed">
                          {selectedIdentity.wsMember.tupoksi}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--border-main)] flex flex-wrap items-center justify-between gap-2">
              {isPatronModal ? (
                <span className="text-[11px] text-[var(--text-muted)]">
                  Unsur eksternal / lembaga naungan tidak masuk direktori KTA IPNU/IPPNU.
                </span>
              ) : selectedIdentity.member?.nomorIndukAnggota ? (
                <Link
                  to={`/anggota?search=${encodeURIComponent(
                    selectedIdentity.member.nomorIndukAnggota
                  )}`}
                  onClick={() => setSelectedIdentity(null)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-bold text-emerald-600 dark:text-emerald-400"
                >
                  <ExternalLink size={13} />
                  <span>Buka &amp; Cetak KTA di Data Anggota</span>
                </Link>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                {canEditPengurus && selectedIdentity.wsMember && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedIdentity.wsMember!;
                      setSelectedIdentity(null);
                      openEditPengurusModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    <Edit3 size={13} />
                    <span>Edit Data Pengurus</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedIdentity(null)}
                  className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-bold text-[var(--text-main)] hover:bg-[var(--bg-app)] cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Admin & Developer Add / Edit Pengurus Modal */}
      {isPengurusModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePengurus}
            className="w-full max-w-2xl rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] p-5 space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <div>
                <h3 className="text-sm font-black text-[var(--text-main)]">
                  {editingPengurusId
                    ? 'Edit Data Kepengurusan (Admin & Developer)'
                    : 'Tambah Data Kepengurusan (Admin & Developer)'}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Perubahan otomatis tersinkron ke Struktur SK, Verifikasi QR, dan Master PK (untuk tingkat PK).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPengurusModalOpen(false)}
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
                  list="roster-all-members"
                  value={pengurusForm.nama}
                  onChange={(e) => {
                    const val = e.target.value;
                    const matched = allMembers.find(
                      (dm) => (dm.namaLengkap || '').toLowerCase() === val.trim().toLowerCase()
                    );
                    setPengurusForm((p) => ({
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
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
                <datalist id="roster-all-members">
                  {allMembers.slice(0, 120).map((dm) => (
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
                  value={pengurusForm.nia_cabang}
                  onChange={(e) =>
                    setPengurusForm((p) => ({
                      ...p,
                      nia_cabang: e.target.value,
                      nia: e.target.value || p.nia_pusat || p.nia,
                    }))
                  }
                  placeholder="Contoh: 10.20.03.26.0001"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  NIA Pusat (PP)
                </label>
                <input
                  type="text"
                  value={pengurusForm.nia_pusat}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, nia_pusat: e.target.value }))}
                  placeholder="Opsional"
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Unit / Bidang *
                </label>
                <input
                  type="text"
                  required
                  list="roster-unit-presets"
                  value={pengurusForm.unit_bidang}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, unit_bidang: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
                <datalist id="roster-unit-presets">
                  <option value="Pengurus Harian" />
                  <option value="Departemen Organisasi" />
                  <option value="Departemen Pendidikan, Pengkaderan & Pengembangan SDM" />
                  <option value="Departemen Dakwah & Pengabdian Masyarakat" />
                  <option value="Departemen Jaringan Sekolah & Pondok Pesantren" />
                  <option value="Departemen Olahraga, Seni & Budaya" />
                  <option value={workspace.banom === 'IPPNU' ? 'Badan Korps Pelajar Putri (KPP)' : 'Badan Corp Brigade Pembangunan (CBP)'} />
                  <option value="Lembaga Pers dan Penerbitan (LPP)" />
                  <option value="Pelindung / Pembina" />
                </datalist>
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Jabatan *
                </label>
                <input
                  type="text"
                  required
                  value={pengurusForm.jabatan}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, jabatan: e.target.value }))}
                  placeholder="Contoh: Ketua, Sekretaris, Koordinator..."
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  Otorisasi Ruang Kerja
                </label>
                <select
                  value={pengurusForm.role_workspace}
                  onChange={(e) =>
                    setPengurusForm((p) => ({ ...p, role_workspace: e.target.value as WorkspaceRole }))
                  }
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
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
                  value={pengurusForm.email}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, email: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs text-[var(--text-main)]"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                  UID Firebase (Opsional)
                </label>
                <input
                  type="text"
                  value={pengurusForm.uid}
                  onChange={(e) => setPengurusForm((p) => ({ ...p, uid: e.target.value }))}
                  className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-3 py-2 text-xs font-mono text-[var(--text-main)]"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                    Akses Dari
                  </label>
                  <input
                    type="date"
                    value={pengurusForm.access_valid_from}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, access_valid_from: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs text-[var(--text-main)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                    Akses Sampai
                  </label>
                  <input
                    type="date"
                    value={pengurusForm.access_valid_until}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, access_valid_until: e.target.value }))
                    }
                    className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] px-2.5 py-2 text-xs text-[var(--text-main)]"
                  />
                </div>
              </div>
            </div>

            {workspace.tingkatan === 'PC' && (
              <div className="rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-main)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pengurusForm.is_koorzon}
                    onChange={(e) =>
                      setPengurusForm((p) => ({ ...p, is_koorzon: e.target.checked }))
                    }
                    className="rounded border-[var(--border-main)]"
                  />
                  <span>Tandai sebagai Koordinator Zona (Koorzon)</span>
                </label>
                {pengurusForm.is_koorzon && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Zona Binaan
                      </label>
                      <input
                        type="text"
                        value={pengurusForm.assigned_zona}
                        onChange={(e) =>
                          setPengurusForm((p) => ({ ...p, assigned_zona: e.target.value }))
                        }
                        placeholder="Contoh: Zona 1"
                        className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-main)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-[var(--text-muted)] block mb-1">
                        Kecamatan Binaan (pisahkan koma)
                      </label>
                      <input
                        type="text"
                        value={pengurusForm.covered_kecamatan_text}
                        onChange={(e) =>
                          setPengurusForm((p) => ({
                            ...p,
                            covered_kecamatan_text: e.target.value,
                          }))
                        }
                        placeholder="Weru, Sumber, Plered"
                        className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-card)] px-3 py-2 text-xs text-[var(--text-main)]"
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
                      pengurusForm.jabatan || 'Anggota',
                      pengurusForm.unit_bidang || 'Pengurus Harian',
                      inferSectionTypeFromUnit(pengurusForm.jabatan, pengurusForm.unit_bidang),
                      pengurusForm.is_koorzon
                    );
                    setPengurusForm((p) => ({ ...p, tupoksi: suggested }));
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  <Sparkles size={12} />
                  <span>Sesuaikan Tupoksi Otomatis</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={pengurusForm.tupoksi}
                onChange={(e) => setPengurusForm((p) => ({ ...p, tupoksi: e.target.value }))}
                placeholder="Kosongkan untuk otomatis diisi sesuai jabatan & bidang, atau tulis uraian khusus..."
                className="w-full rounded-xl border border-[var(--border-main)] bg-[var(--bg-app)] p-3 text-xs text-[var(--text-main)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-main)]">
              <button
                type="button"
                onClick={() => setIsPengurusModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingPengurus}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {savingPengurus ? 'Menyimpan...' : 'Simpan Perubahan'}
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
              <h3 className="text-sm font-black text-[var(--text-main)]">
                Selaraskan Tupoksi Pengurus Aktif?
              </h3>
              <button
                type="button"
                onClick={() => setIsConfirmSyncTupoksiOpen(false)}
                className="p-1 text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Uraian Tupoksi seluruh <span className="font-bold">{activeWsMembers.length} pengurus aktif</span> akan diperbarui mengikuti standar terbaru berdasarkan jabatan dan unit bidang masing-masing.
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

      {/* Delete Pengurus Confirmation Modal */}
      {confirmDeletePengurus && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-[var(--bg-card)] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--border-main)] pb-3">
              <h3 className="text-sm font-black text-rose-500">Hapus Pengurus Ruang Kerja?</h3>
              <button
                type="button"
                onClick={() => setConfirmDeletePengurus(null)}
                className="p-1 text-[var(--text-muted)] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-[var(--text-main)] leading-relaxed">
              Kursi pengurus{' '}
              <span className="font-bold">{safeRenderText(confirmDeletePengurus.nama)}</span> (
              {safeRenderText(confirmDeletePengurus.jabatan)}) akan dihapus permanen dari ruang kerja ini.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeletePengurus(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border-main)] text-xs font-semibold text-[var(--text-muted)] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingPengurus}
                onClick={handleDeletePengurus}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {deletingPengurus ? 'Menghapus...' : 'Hapus Permanen'}
              </button>
            </div>
          </div>
        </div>
      )}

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
