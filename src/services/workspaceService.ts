import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { encryptData } from '../utils/securityEncryption';
import { encryptMemberRecord } from '../utils/memberUserSync';
import { toJSDate } from '../utils/dateUtils';
import { isWithinAccessWindow } from '../utils/timestampUtils';
import { isPcSekretarisJabatan } from '../utils/rbac';
import {
  getDefaultTupoksiForRole,
  inferSectionTypeFromUnit,
  isValidSkStructureEntry,
  normalizeNameLookupKey,
  type LookupMemberCandidate,
  type ParsedSkEntry,
} from '../utils/skParser';
import { isNonCadrePatronPosition } from '../utils/workspaceRosterUtils';
import { sanitizeTorPayload } from '../utils/torTemplates';
import type {
  PendingUpdate,
  PendingUpdateTargetCollection,
  Workspace,
  WorkspaceAuditLog,
  WorkspaceBanom,
  WorkspaceCapability,
  WorkspaceMember,
  WorkspaceNotulensi,
  WorkspacePolicy,
  WorkspaceProgram,
  WorkspaceRole,
  WorkspaceSkSummaryMember,
  WorkspaceTingkatan,
} from '../types/workspace';
import { computeDefaultSkEndDate } from '../utils/pedomanIpnuIppnu';
import {
  buildMasterPkPatchFromWorkspace,
  buildNewMasterPkPayloadFromWorkspace,
  buildWorkspacePatchFromMasterPk,
  matchWorkspaceToPk,
} from '../utils/pkWorkspaceSync';
import {
  buildInstitutionLockDocId,
  buildSpLockDocId,
  extractWorkspaceSpKeys,
  findActiveWorkspaceForInstitution,
  findDuplicateWorkspaceForSp,
  isWorkspacePeriodStillActive,
  normalizeSpNumberKey,
} from '../utils/spWorkspaceUniqueness';
import { stripUndefinedDeep } from '../utils/firestoreBatch';
import { flatStrukturToGrouped, sanitizeMasterPkParentPayload } from '../utils/masterPkUtils';
import { syncStrukturToMemberHistory } from '../utils/memberHistorySync';
import { COLLECTION_NAME as MASTER_PK_COLLECTION, mapMasterPkDoc, MasterPK, pkService } from './pkService';

export function buildSkSusunanRingkas(
  members: Array<{
    unit_bidang?: string;
    jabatan?: string;
    nama?: string;
    is_active?: boolean;
  }>
): WorkspaceSkSummaryMember[] {
  return (members || [])
    .filter(
      (m) =>
        m &&
        m.is_active !== false &&
        isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
    )
    .slice(0, 250)
    .map((m) => ({
      unit_bidang: String(m.unit_bidang || 'Pengurus Harian').trim(),
      jabatan: String(m.jabatan || '').trim(),
      nama: String(m.nama || '').trim(),
    }));
}

async function refreshWorkspaceSkSusunanRingkas(workspaceId: string): Promise<void> {
  try {
    const memSnap = await getDocs(
      query(collection(db, 'workspace_members'), where('workspace_id', '==', workspaceId))
    );
    const list = memSnap.docs.map((d) => d.data() as WorkspaceMember);
    await updateDoc(doc(db, 'workspaces', workspaceId), {
      sk_susunan_ringkas: buildSkSusunanRingkas(list),
      updated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Refresh sk_susunan_ringkas notice:', err);
  }
}

export interface WorkspaceActorInfo {
  uid: string;
  actorName: string;
  actorEmail?: string | null;
}

export function getWorkspaceRoleLabel(role?: WorkspaceRole | string | null, isKoorzon?: boolean): string {
  if (isKoorzon && role === 'BPH_BIDANG') {
    return 'BPH / Koorzon';
  }
  switch (role) {
    case 'DEVELOPER':
      return 'Developer (Kendali Penuh)';
    case 'WAKIL_ADMIN':
      return 'Sekretaris Induk (Wakil Admin)';
    case 'VALIDATOR_KETUA':
      return 'Ketua (Validator)';
    case 'BENDAHARA':
      return 'Bendahara';
    case 'BPH_BIDANG':
      return 'BPH Bidang';
    default:
      return role || 'Pengurus';
  }
}

export function resolveWorkspaceCapability(
  workspace: Workspace | null,
  membership: WorkspaceMember | null,
  now: Date = new Date(),
  systemRole?: string | null
): WorkspaceCapability {
  const isDeveloper = systemRole === 'developer';

  if (isDeveloper && workspace) {
    return {
      isPersonalMode: false,
      isWorkspaceMode: true,
      isDeveloperFullControl: true,
      workspace,
      membership,
      roleWorkspace: membership?.role_workspace || 'WAKIL_ADMIN',
      isWakilAdmin: true,
      isWakilAdminInWindow: true,
      isKetuaValidator: true,
      isBendahara: true,
      isBphBidang: false,
      isKoorzon: true,
      assignedZona: membership?.assigned_zona || workspace.zona_koorzon || 'Semua Zona',
      coveredKecamatan:
        Array.isArray(membership?.covered_kecamatan) && membership.covered_kecamatan.length > 0
          ? membership.covered_kecamatan
          : Array.isArray(workspace.covered_kecamatan)
            ? workspace.covered_kecamatan
            : [],
      unitBidang: membership?.unit_bidang || 'Developer Sistem',
      canManageLettersLockedTier: true,
      canSignLetters: true,
      canManageFinance: true,
      canCreateAgendaOrProgram: true,
      canManageStructure: true,
      canManagePolicies: true,
      isReadOnlyDirectory: false,
      canProposeDirectoryUpdate: true,
      canInputVisitasiOrCore: true,
      canAccessKoorzonCockpit: true,
    };
  }

  const isAdmin = systemRole === 'admin';

  if (!workspace || workspace.status_sk !== 'active' || (!membership && !isAdmin) || (membership && membership.is_active === false)) {
    return {
      isPersonalMode: true,
      isWorkspaceMode: false,
      isDeveloperFullControl: false,
      workspace: null,
      membership: null,
      roleWorkspace: null,
      isWakilAdmin: false,
      isWakilAdminInWindow: false,
      isKetuaValidator: false,
      isBendahara: false,
      isBphBidang: false,
      isKoorzon: false,
      assignedZona: '',
      coveredKecamatan: [],
      unitBidang: '',
      canManageLettersLockedTier: false,
      canSignLetters: false,
      canManageFinance: false,
      canCreateAgendaOrProgram: false,
      canManageStructure: false,
      canManagePolicies: false,
      isReadOnlyDirectory: true,
      canProposeDirectoryUpdate: false,
      canInputVisitasiOrCore: false,
      canAccessKoorzonCockpit: false,
    };
  }

  const effectiveMembership: WorkspaceMember = membership || {
    id: `admin_${workspace.id}`,
    workspace_id: workspace.id,
    nia: '',
    nama: 'Admin Utama',
    unit_bidang: 'Pengurus Harian',
    jabatan: 'Admin Utama',
    role_workspace: 'WAKIL_ADMIN',
    tupoksi: 'Moderasi & Supervisi Admin Utama',
    is_koorzon: false,
    assigned_zona: workspace.zona_koorzon || '',
    covered_kecamatan: workspace.covered_kecamatan || [],
    access_valid_from: workspace.tgl_mulai_sk,
    access_valid_until: workspace.tgl_berakhir_sk,
    is_active: true,
  };

  const roleWorkspace = effectiveMembership.role_workspace;
  const isWakilAdmin = roleWorkspace === 'WAKIL_ADMIN';
  const isWakilAdminInWindow =
    isWakilAdmin &&
    (isAdmin || isWithinAccessWindow(effectiveMembership.access_valid_from, effectiveMembership.access_valid_until, now));
  const isKetuaValidator = roleWorkspace === 'VALIDATOR_KETUA';
  const isBendahara = roleWorkspace === 'BENDAHARA';
  const isBphBidang = roleWorkspace === 'BPH_BIDANG';
  const isKoorzon = Boolean(effectiveMembership.is_koorzon);

  return {
    isPersonalMode: false,
    isWorkspaceMode: true,
    isDeveloperFullControl: false,
    workspace,
    membership: effectiveMembership,
    roleWorkspace,
    isWakilAdmin,
    isWakilAdminInWindow,
    isKetuaValidator,
    isBendahara,
    isBphBidang,
    isKoorzon,
    assignedZona: effectiveMembership.assigned_zona || workspace.zona_koorzon || '',
    coveredKecamatan: Array.isArray(effectiveMembership.covered_kecamatan)
      ? effectiveMembership.covered_kecamatan
      : Array.isArray(workspace.covered_kecamatan)
        ? workspace.covered_kecamatan
        : [],
    unitBidang: effectiveMembership.unit_bidang || 'Pengurus Harian',
    canManageLettersLockedTier: isWakilAdmin || isKetuaValidator,
    canSignLetters: isKetuaValidator,
    canManageFinance: isBendahara || isKetuaValidator || isWakilAdmin,
    canCreateAgendaOrProgram: true,
    canManageStructure: isWakilAdmin || isKetuaValidator,
    canManagePolicies: isWakilAdmin || isKetuaValidator || isBendahara,
    isReadOnlyDirectory: !isWakilAdminInWindow && !isKoorzon,
    canProposeDirectoryUpdate:
      isWakilAdminInWindow || (isKoorzon && workspace.tingkatan === 'PC'),
    canInputVisitasiOrCore:
      isKoorzon || isWakilAdmin || isKetuaValidator || workspace.tingkatan === 'PK',
    canAccessKoorzonCockpit: isAdmin || isKoorzon,
  };
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function logWorkspaceAudit(params: {
  workspaceId: string;
  workspaceName?: string;
  actor: WorkspaceActorInfo;
  roleWorkspace: string;
  action: string;
  summary: string;
  targetCollection?: string;
  targetId?: string;
  metadata?: Record<string, any>;
}): Promise<void> {
  if (!params.actor?.uid || !params.workspaceId) return;
  const logId = makeDocId('audit');
  const payload: Omit<WorkspaceAuditLog, 'id'> = {
    workspace_id: params.workspaceId,
    workspace_name: params.workspaceName || '',
    uid: params.actor.uid,
    actor_name: params.actor.actorName || params.actor.actorEmail || 'Pengguna',
    actor_email: params.actor.actorEmail || '',
    role_workspace: params.roleWorkspace || 'PERSONAL',
    action: params.action,
    target_collection: params.targetCollection || '',
    target_id: params.targetId || '',
    summary: params.summary.slice(0, 980),
    metadata: params.metadata || {},
    created_at: new Date().toISOString(),
  };

  try {
    await setDoc(doc(db, 'audit_logs', logId), payload);
  } catch (error) {
    console.warn('Workspace audit log notice:', error);
  }
}

export interface UserAccountCandidate {
  id: string;
  uid?: string;
  email?: string;
  displayName?: string;
  nama?: string;
  nomorIndukAnggota?: string;
  niaPusat?: string;
  niaCabang?: string;
  memberId?: string;
  role?: string;
}

export interface MatchedSkEntry extends ParsedSkEntry {
  matchedUserLabel?: string;
  matchedBy?: 'nia' | 'email' | 'name' | 'member' | 'none';
}

function normalizeNiaKey(nia?: string | null): string {
  return String(nia || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

/**
 * Mencocokkan daftar pengurus hasil parser SK terhadap koleksi `users` dan `members`
 * berdasarkan Dual-NIA (NIA Pusat & NIA Cabang), email, maupun nama ternormalisasi (menghapus sapaan Rekan/Rekanita & gelar).
 * Jabatan unsur Pelindung/Pembina/Kepala Sekolah/Pesantren dikecualikan dari penautan NIA kader.
 */
export function resolveSkEntriesToAccounts(
  entries: ParsedSkEntry[],
  users: UserAccountCandidate[] = [],
  decryptedMembers: LookupMemberCandidate[] = []
): {
  entries: MatchedSkEntry[];
  matchedUsersCount: number;
  matchedMemberCount: number;
} {
  let matchedUsersCount = 0;
  let matchedMemberCount = 0;

  const userByUid = new Map<string, UserAccountCandidate>();
  const userByNia = new Map<string, UserAccountCandidate>();
  const userByEmail = new Map<string, UserAccountCandidate>();
  const userByName = new Map<string, UserAccountCandidate>();

  users.forEach((u) => {
    const uid = String(u.uid || u.id || '').trim();
    if (!uid) return;
    userByUid.set(uid, u);
    [u.nomorIndukAnggota, u.niaPusat, u.niaCabang].forEach((rawNia) => {
      const niaKey = normalizeNiaKey(rawNia);
      if (niaKey && !userByNia.has(niaKey)) userByNia.set(niaKey, u);
    });
    const emailKey = String(u.email || '').trim().toLowerCase();
    if (emailKey && !userByEmail.has(emailKey)) userByEmail.set(emailKey, u);
    const nameKey = normalizeNameLookupKey(String(u.displayName || u.nama || ''));
    if (nameKey && !userByName.has(nameKey)) userByName.set(nameKey, u);
  });

  const memberByNia = new Map<string, LookupMemberCandidate>();
  const memberByName = new Map<string, LookupMemberCandidate>();

  decryptedMembers.forEach((m) => {
    [m.nomorIndukAnggota, m.niaPusat, m.niaCabang].forEach((rawNia) => {
      const niaKey = normalizeNiaKey(rawNia);
      if (niaKey && !memberByNia.has(niaKey)) memberByNia.set(niaKey, m);
    });
    const nameKey = normalizeNameLookupKey(String(m.namaLengkap || ''));
    if (nameKey && !memberByName.has(nameKey)) memberByName.set(nameKey, m);
  });

  const resolved: MatchedSkEntry[] = entries.map((entry) => {
    const isPatron =
      Boolean(entry.is_non_cadre_patron) ||
      entry.section_type === 'PELINDUNG_PEMBINA' ||
      isNonCadrePatronPosition(entry.jabatan, entry.unit_bidang);

    if (isPatron) {
      return {
        ...entry,
        is_non_cadre_patron: true,
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        nia: '',
        nia_pusat: '',
        nia_cabang: '',
        member_id: '',
        uid: undefined,
        match_confidence: 'exact',
        matchedUserLabel: undefined,
        matchedBy: 'none',
      };
    }

    const entryNiaKeys = [entry.nia, entry.nia_pusat, entry.nia_cabang]
      .map((n) => normalizeNiaKey(n))
      .filter(Boolean);
    const entryEmailKey = String(entry.email || '').trim().toLowerCase();
    const entryNameKey = normalizeNameLookupKey(entry.nama);

    // 1. Resolve Member record (checking both NIA Pusat & NIA Cabang, then normalized name)
    let matchedMember: LookupMemberCandidate | undefined;
    for (const nk of entryNiaKeys) {
      if (memberByNia.has(nk)) {
        matchedMember = memberByNia.get(nk);
        break;
      }
    }
    if (!matchedMember && entryNameKey) {
      matchedMember = memberByName.get(entryNameKey);
    }

    const member_id = entry.member_id || matchedMember?.id || '';
    const nia_pusat = (entry.nia_pusat || matchedMember?.niaPusat || '').trim();
    const nia_cabang = (entry.nia_cabang || matchedMember?.niaCabang || '').trim();
    let nia = (
      entry.nia ||
      matchedMember?.nomorIndukAnggota ||
      nia_cabang ||
      nia_pusat ||
      ''
    ).trim();
    let email = (entry.email || matchedMember?.email || '').trim();

    // 2. Resolve User account
    let matchedUser: UserAccountCandidate | undefined;
    let matchedBy: MatchedSkEntry['matchedBy'] = 'none';

    if (entry.uid && userByUid.has(entry.uid)) {
      matchedUser = userByUid.get(entry.uid);
      matchedBy = 'member';
    } else if (matchedMember?.userId && userByUid.has(matchedMember.userId)) {
      matchedUser = userByUid.get(matchedMember.userId);
      matchedBy = 'member';
    } else {
      const matchedNiaUserKey = [
        ...entryNiaKeys,
        normalizeNiaKey(nia),
        normalizeNiaKey(nia_pusat),
        normalizeNiaKey(nia_cabang),
      ]
        .filter(Boolean)
        .find((k) => userByNia.has(k));

      if (matchedNiaUserKey) {
        matchedUser = userByNia.get(matchedNiaUserKey);
        matchedBy = 'nia';
      } else if (entryEmailKey && userByEmail.has(entryEmailKey)) {
        matchedUser = userByEmail.get(entryEmailKey);
        matchedBy = 'email';
      } else if (email && userByEmail.has(email.toLowerCase())) {
        matchedUser = userByEmail.get(email.toLowerCase());
        matchedBy = 'email';
      } else if (entryNameKey && userByName.has(entryNameKey)) {
        matchedUser = userByName.get(entryNameKey);
        matchedBy = 'name';
      } else if (entryNameKey) {
        const targetTokens = entryNameKey.split(' ').filter((t) => t.length >= 2);
        if (targetTokens.length >= 2) {
          let bestUser: UserAccountCandidate | undefined;
          let bestScore = 0;
          for (const u of users) {
            const uKey = normalizeNameLookupKey(String(u.displayName || u.nama || ''));
            if (!uKey) continue;
            const uTokens = uKey.split(' ').filter((t) => t.length >= 2);
            const overlap = targetTokens.filter((t) => uTokens.includes(t)).length;
            const score = overlap / Math.max(targetTokens.length, uTokens.length);
            if (overlap >= 2 && score >= 0.75 && score > bestScore) {
              bestScore = score;
              bestUser = u;
            }
          }
          if (bestUser) {
            matchedUser = bestUser;
            matchedBy = 'name';
          }
        }
      }
    }

    const uid = matchedUser ? String(matchedUser.uid || matchedUser.id || '').trim() : entry.uid;
    if (!nia && matchedUser?.nomorIndukAnggota) {
      nia = matchedUser.nomorIndukAnggota.trim();
    }
    if (!email && matchedUser?.email) {
      email = matchedUser.email.trim();
    }

    if (uid) matchedUsersCount += 1;
    if (member_id || nia || nia_pusat || nia_cabang) matchedMemberCount += 1;

    return {
      ...entry,
      uid: uid || undefined,
      nia,
      nia_pusat: nia_pusat || undefined,
      nia_cabang: nia_cabang || undefined,
      email: email || undefined,
      member_id,
      match_confidence:
        uid || member_id
          ? matchedBy === 'name' && !nia && !nia_pusat && !nia_cabang
            ? 'partial'
            : 'exact'
          : entry.match_confidence,
      matchedUserLabel: matchedUser
        ? matchedUser.displayName || matchedUser.email || matchedUser.id
        : undefined,
      matchedBy,
    };
  });

  return {
    entries: resolved,
    matchedUsersCount,
    matchedMemberCount,
  };
}

export interface CreateWorkspaceInput {
  banom: WorkspaceBanom;
  tingkatan: WorkspaceTingkatan;
  nama_lembaga: string;
  zona_koorzon: string;
  kecamatan?: string;
  covered_kecamatan?: string[];
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  koordinat_gps: { lat: number; lng: number; alamat?: string };
  sk_file_url?: string;
  sk_file_name?: string;
  master_pk_id?: string;
  autoActivate?: boolean;
  syncPcSekretarisFlag?: boolean;
  actor: WorkspaceActorInfo;
  members: Array<
    Omit<
      WorkspaceMember,
      'id' | 'workspace_id' | 'access_valid_from' | 'access_valid_until' | 'sk_version' | 'is_active'
    >
  >;
}

export async function createWorkspaceWithMembers(
  input: CreateWorkspaceInput
): Promise<string> {
  const normalizedSp = normalizeSpNumberKey(input.nomor_sk);
  const spKey = buildSpLockDocId(input.nomor_sk, input.banom);
  if (!normalizedSp || !spKey) {
    throw new Error('Nomor SP pengesahan wajib diisi dengan nomor SP yang sah (bukan kosong atau "-").');
  }

  const instKey = buildInstitutionLockDocId({
    banom: input.banom,
    tingkatan: input.tingkatan,
    nama_lembaga: input.nama_lembaga,
  });

  // Cek duplikasi terhadap seluruh ruang kerja yang sudah ada (nomor SP & lembaga aktif masa kepengurusan)
  try {
    const existingSnap = await getDocs(query(collection(db, 'workspaces'), limit(500)));
    const existingWorkspaces = existingSnap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as any) } as Workspace)
    );
    const duplicate = findDuplicateWorkspaceForSp({
      nomorSk: input.nomor_sk,
      workspaces: existingWorkspaces,
    });
    if (duplicate) {
      throw new Error(
        `Nomor SP "${input.nomor_sk.trim()}" sudah digunakan oleh Ruang Kerja "${duplicate.nama_lembaga}" (${duplicate.banom} · ${duplicate.tingkatan}). 1 SP hanya dapat membuat 1 Ruang Kerja Kepengurusan.`
      );
    }

    const activeInstitutionWs = findActiveWorkspaceForInstitution({
      banom: input.banom,
      tingkatan: input.tingkatan,
      nama_lembaga: input.nama_lembaga,
      master_pk_id: input.master_pk_id,
      workspaces: existingWorkspaces,
    });
    if (activeInstitutionWs) {
      throw new Error(
        `Lembaga "${activeInstitutionWs.nama_lembaga}" (${activeInstitutionWs.banom} · ${activeInstitutionWs.tingkatan}) masih memiliki Ruang Kerja aktif (SP "${activeInstitutionWs.nomor_sk}"). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama.`
      );
    }
  } catch (precheckErr: any) {
    const msg = String(precheckErr?.message || '');
    if (
      msg.includes('1 SP hanya dapat membuat 1 Ruang Kerja') ||
      msg.includes('1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif')
    ) {
      throw precheckErr;
    }
  }

  // Bersihkan lock lembaga lama yang sudah kedaluwarsa/ditolak/yatim sebelum transaksi
  // agar aturan firestore.rules `workspace_sp_locks` allow create bisa mengambil alih lock secara bersih
  if (instKey) {
    try {
      const existingInstLockSnap = await getDoc(doc(db, 'workspace_sp_locks', instKey));
      if (existingInstLockSnap.exists()) {
        const instLockData = existingInstLockSnap.data() as Record<string, any>;
        const oldWsId = String(instLockData?.workspace_id || '').trim();
        if (!oldWsId) {
          await deleteDoc(doc(db, 'workspace_sp_locks', instKey));
        } else {
          const oldWsSnap = await getDoc(doc(db, 'workspaces', oldWsId));
          if (!oldWsSnap.exists()) {
            await deleteDoc(doc(db, 'workspace_sp_locks', instKey));
          } else {
            const oldWs = { id: oldWsSnap.id, ...(oldWsSnap.data() as any) } as Workspace;
            if (!isWorkspacePeriodStillActive(oldWs)) {
              await deleteDoc(doc(db, 'workspace_sp_locks', instKey));
            }
          }
        }
      }
    } catch {
      // Non-fatal: transaksi di bawah tetap memvalidasi ulang kepemilikan lock
    }
  }

  const now = new Date().toISOString();
  const workspaceId = makeDocId('ws');
  const status_sk = input.autoActivate ? 'active' : 'pending';

  const workspaceDoc: Omit<Workspace, 'id'> = {
    banom: input.banom,
    tingkatan: input.tingkatan,
    nama_lembaga: input.nama_lembaga.trim(),
    zona_koorzon: input.zona_koorzon.trim(),
    covered_kecamatan: input.covered_kecamatan || [],
    nomor_sk: input.nomor_sk.trim(),
    sp_key: spKey,
    tgl_mulai_sk: input.tgl_mulai_sk,
    tgl_berakhir_sk: input.tgl_berakhir_sk,
    koordinat_gps: input.koordinat_gps,
    status_sk,
    sk_version: 1,
    sk_susunan_ringkas: buildSkSusunanRingkas(input.members),
    ...(input.sk_file_url ? { sk_file_url: input.sk_file_url } : {}),
    ...(input.sk_file_name ? { sk_file_name: input.sk_file_name } : {}),
    ...(input.master_pk_id ? { master_pk_id: input.master_pk_id.trim() } : {}),
    sk_history: [
      {
        sk_version: 1,
        nomor_sk: input.nomor_sk.trim(),
        tgl_mulai_sk: input.tgl_mulai_sk,
        tgl_berakhir_sk: input.tgl_berakhir_sk,
        catatan: 'SP Kepengurusan Awal',
        updated_at: now,
        updated_by: input.actor.uid,
        updated_by_name: input.actor.actorName,
      },
    ],
    ...(input.autoActivate
      ? {
          approved_by: input.actor.uid,
          approved_by_name: input.actor.actorName,
          approved_at: now,
        }
      : {}),
    created_by: input.actor.uid,
    created_by_name: input.actor.actorName,
    created_at: now,
    updated_at: now,
  };

  try {
    await runTransaction(db, async (tx) => {
      const lockRef = doc(db, 'workspace_sp_locks', spKey);
      const lockSnap = await tx.get(lockRef);

      if (lockSnap.exists()) {
        const lockData = lockSnap.data() as Record<string, any>;
        const existingWsId = String(lockData?.workspace_id || '').trim();
        if (existingWsId) {
          const existingWsSnap = await tx.get(doc(db, 'workspaces', existingWsId));
          if (existingWsSnap.exists() && existingWsSnap.data()?.status_sk !== 'rejected') {
            const existingName =
              existingWsSnap.data()?.nama_lembaga || lockData?.nama_lembaga || existingWsId;
            throw new Error(
              `Nomor SP "${input.nomor_sk.trim()}" sudah terdaftar pada Ruang Kerja "${existingName}". 1 SP hanya dapat membuat 1 Ruang Kerja Kepengurusan.`
            );
          }
        }
      }

      const instLockRef = instKey ? doc(db, 'workspace_sp_locks', instKey) : null;
      if (instLockRef) {
        const instLockSnap = await tx.get(instLockRef);
        if (instLockSnap.exists()) {
          const instData = instLockSnap.data() as Record<string, any>;
          const existingInstWsId = String(instData?.workspace_id || '').trim();
          if (existingInstWsId) {
            const existingInstWsSnap = await tx.get(doc(db, 'workspaces', existingInstWsId));
            if (existingInstWsSnap.exists()) {
              const existingInstWs = {
                id: existingInstWsSnap.id,
                ...(existingInstWsSnap.data() as any),
              } as Workspace;
              if (isWorkspacePeriodStillActive(existingInstWs)) {
                throw new Error(
                  `Lembaga "${existingInstWs.nama_lembaga || instData?.nama_lembaga || existingInstWsId}" masih memiliki Ruang Kerja aktif (SP "${existingInstWs.nomor_sk || instData?.nomor_sk || '-'}"). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama.`
                );
              }
            }
          }
        }
      }

      tx.set(doc(db, 'workspaces', workspaceId), workspaceDoc);
      tx.set(lockRef, {
        sp_key: spKey,
        nomor_sk: input.nomor_sk.trim(),
        banom: input.banom,
        tingkatan: input.tingkatan,
        nama_lembaga: input.nama_lembaga.trim(),
        workspace_id: workspaceId,
        created_by: input.actor.uid,
        created_at: now,
      });
      if (instLockRef) {
        tx.set(instLockRef, {
          sp_key: instKey,
          nomor_sk: input.nomor_sk.trim(),
          banom: input.banom,
          tingkatan: input.tingkatan,
          nama_lembaga: input.nama_lembaga.trim(),
          workspace_id: workspaceId,
          created_by: input.actor.uid,
          created_at: now,
        });
      }
    });

    const batch = writeBatch(db);
    const seenMemberIds = new Set<string>();

    input.members.forEach((m, idx) => {
      const uidClean = String(m.uid || '').trim();
      const docId =
        uidClean && !seenMemberIds.has(`${workspaceId}_${uidClean}`)
          ? `${workspaceId}_${uidClean}`
          : `${workspaceId}_m_${idx}_${Date.now()}`;
      seenMemberIds.add(docId);

      const defaultFrom = input.tgl_mulai_sk || now.slice(0, 10);
      const defaultUntil = input.tgl_berakhir_sk || now.slice(0, 10);

      const memberDoc: Record<string, any> = {
        workspace_id: workspaceId,
        member_id: m.member_id || '',
        uid: uidClean || null,
        nia: (m.nia || m.nia_cabang || m.nia_pusat || '').trim(),
        ...(m.nia_pusat ? { nia_pusat: String(m.nia_pusat).trim() } : {}),
        ...(m.nia_cabang ? { nia_cabang: String(m.nia_cabang).trim() } : {}),
        nama: m.nama.trim(),
        email: (m.email || '').trim(),
        unit_bidang: m.unit_bidang.trim() || 'Pengurus Harian',
        jabatan: m.jabatan.trim(),
        role_workspace: m.role_workspace,
        tupoksi: m.tupoksi || '',
        is_koorzon: Boolean(m.is_koorzon),
        assigned_zona: m.assigned_zona || '',
        covered_kecamatan: Array.isArray(m.covered_kecamatan) ? m.covered_kecamatan : [],
        access_valid_from: defaultFrom,
        access_valid_until: defaultUntil,
        sk_version: 1,
        is_active: true,
        created_at: now,
        updated_at: now,
      };

      if (input.autoActivate) {
        const fromDate = toJSDate(defaultFrom) || new Date();
        const untilDate = toJSDate(defaultUntil) || new Date();
        untilDate.setHours(23, 59, 59, 999);
        memberDoc.access_valid_from_ts = Timestamp.fromDate(fromDate);
        memberDoc.access_valid_until_ts = Timestamp.fromDate(untilDate);
      }

      batch.set(doc(db, 'workspace_members', docId), memberDoc);
    });

    await batch.commit();

    // If Admin publishes an active PC SK, sync isPcSekretaris flag onto matched Sekretaris PC user docs
    if (input.autoActivate && input.syncPcSekretarisFlag && input.tingkatan === 'PC') {
      const sekMembers = input.members.filter(
        (m) =>
          m.uid &&
          (m.role_workspace === 'WAKIL_ADMIN' || isPcSekretarisJabatan(m.jabatan))
      );
      for (const sm of sekMembers) {
        if (!sm.uid) continue;
        try {
          await updateDoc(doc(db, 'users', sm.uid), {
            jabatan: sm.jabatan,
            isPcSekretaris: true,
            updatedAt: now,
          });
        } catch {
          // Non-fatal if caller doesn't have direct user-profile write permission
        }
      }
    }

    // Otomatis catat/sinkronkan SK Komisariat (PK) ke Database Master PK (master_pk)
    if (input.tingkatan === 'PK') {
      const createdWorkspace: Workspace = {
        id: workspaceId,
        ...workspaceDoc,
      };
      const createdMembers: WorkspaceMember[] = input.members.map((m, idx) => ({
        id: `${workspaceId}_m_${idx}`,
        workspace_id: workspaceId,
        nia: (m.nia || m.nia_cabang || m.nia_pusat || '').trim(),
        nama: m.nama.trim(),
        unit_bidang: m.unit_bidang.trim() || 'Pengurus Harian',
        jabatan: m.jabatan.trim(),
        role_workspace: m.role_workspace,
        tupoksi: m.tupoksi || '',
        is_koorzon: Boolean(m.is_koorzon),
        assigned_zona: m.assigned_zona || '',
        covered_kecamatan: Array.isArray(m.covered_kecamatan) ? m.covered_kecamatan : [],
        access_valid_from: input.tgl_mulai_sk || now.slice(0, 10),
        access_valid_until: input.tgl_berakhir_sk || now.slice(0, 10),
        is_active: true,
      }));
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: createdWorkspace,
          members: createdMembers,
          actor: input.actor,
          roleWorkspace: input.autoActivate ? 'PUBLISHER_SK' : 'PROPOSER',
          overwriteLeadership: true,
          kecamatanOverride: input.kecamatan,
        });
      } catch (syncErr) {
        console.warn('Auto-sync SK PK ke Master PK notice:', syncErr);
      }
    }

    // Jejak histori kader lintas periode (PK -> PAC -> PC)
    if (input.autoActivate && input.members.length > 0) {
      try {
        const startYr = (input.tgl_mulai_sk || now.slice(0, 10)).slice(0, 4);
        const endYr = (input.tgl_berakhir_sk || now.slice(0, 10)).slice(0, 4);
        await syncStrukturToMemberHistory({
          entries: input.members.map((m) => ({
            nama: m.nama.trim(),
            jabatan: m.jabatan.trim(),
            bidang: m.unit_bidang?.trim() || 'Pengurus Harian',
          })),
          tingkatan: input.tingkatan,
          organisasi: input.banom,
          lembagaId: input.master_pk_id || workspaceId,
          namaLembaga: input.nama_lembaga.trim(),
          masaKhidmat: startYr && endYr ? `${startYr}-${endYr}` : '',
          nomorSp: input.nomor_sk.trim(),
          kelengkapanArsip: input.sk_file_url || input.nomor_sk ? 'SK Lengkap' : 'Arsip Susunan Pengurus',
          tanggalMulai: input.tgl_mulai_sk,
          tanggalBerakhir: input.tgl_berakhir_sk,
          sumber: 'workspace_sk',
        });
      } catch (histErr) {
        console.warn('Non-blocking workspace member history notice:', histErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId,
      workspaceName: workspaceDoc.nama_lembaga,
      actor: input.actor,
      roleWorkspace: input.autoActivate ? 'PUBLISHER_SK' : 'PROPOSER',
      action: 'WORKSPACE_SK_CREATED',
      targetCollection: 'workspaces',
      targetId: workspaceId,
      summary: `Menerbitkan SP Ruang Kerja ${workspaceDoc.nama_lembaga} (SP ${workspaceDoc.nomor_sk}) dengan ${input.members.length} pengurus (${input.members.filter((m) => Boolean(m.uid)).length} akun pengguna tertaut otomatis).`,
    });

    return workspaceId;
  } catch (error: any) {
    const msg = String(error?.message || '');
    if (
      msg.includes('1 SP hanya dapat membuat 1 Ruang Kerja') ||
      msg.includes('1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, 'workspaces');
  }
}

export async function reshuffleWorkspaceMembers(params: {
  workspace: Workspace;
  existingMembers: WorkspaceMember[];
  nextMembers: Array<
    Omit<
      WorkspaceMember,
      'id' | 'workspace_id' | 'access_valid_from' | 'access_valid_until' | 'sk_version' | 'is_active'
    >
  >;
  nomor_sk_baru: string;
  tgl_mulai_baru: string;
  tgl_berakhir_baru: string;
  catatan_reshuffle: string;
  sk_file_url?: string;
  sk_file_name?: string;
  actor: WorkspaceActorInfo;
  roleWorkspace: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const prevVersion = Number(params.workspace.sk_version || 1);
  const nextVersion = prevVersion + 1;
  const newSpKey = buildSpLockDocId(params.nomor_sk_baru, params.workspace.banom);

  if (newSpKey) {
    const existingSnap = await getDocs(query(collection(db, 'workspaces'), limit(500)));
    const existingWorkspaces = existingSnap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as any) } as Workspace)
    );
    const duplicate = findDuplicateWorkspaceForSp({
      nomorSk: params.nomor_sk_baru,
      workspaces: existingWorkspaces,
      excludeWorkspaceId: params.workspace.id,
    });
    if (duplicate) {
      throw new Error(
        `Nomor SP "${params.nomor_sk_baru.trim()}" sudah dipakai oleh Ruang Kerja "${duplicate.nama_lembaga}". 1 SP hanya dapat digunakan untuk 1 Ruang Kerja Kepengurusan.`
      );
    }
  }

  try {
    const batch = writeBatch(db);

    // Preserve previous active seats into archival snapshots without deleting performance history
    params.existingMembers
      .filter((m) => m.is_active !== false)
      .forEach((oldMember, idx) => {
        const archiveId = `${params.workspace.id}_hist_v${prevVersion}_${idx}_${Date.now()}`;
        batch.set(doc(db, 'workspace_members', archiveId), {
          ...oldMember,
          id: archiveId,
          is_active: false,
          ended_at: now,
          reshuffle_note: params.catatan_reshuffle || `Digantikan oleh SP v${nextVersion}`,
          updated_at: now,
        });

        // Deactivate the active doc slot (will be overwritten cleanly if same uid remains active in new SP)
        batch.update(doc(db, 'workspace_members', oldMember.id), {
          is_active: false,
          ended_at: now,
          reshuffle_note: params.catatan_reshuffle || `Digantikan oleh SP v${nextVersion}`,
          updated_at: now,
        });
      });

    const defaultFrom = params.tgl_mulai_baru || params.workspace.tgl_mulai_sk || now.slice(0, 10);
    const defaultUntil = params.tgl_berakhir_baru || params.workspace.tgl_berakhir_sk || now.slice(0, 10);
    const fromDate = toJSDate(defaultFrom) || new Date();
    const untilDate = toJSDate(defaultUntil) || new Date();
    untilDate.setHours(23, 59, 59, 999);

    const seenSlots = new Set<string>();
    params.nextMembers.forEach((m, idx) => {
      const uidClean = String(m.uid || '').trim();
      const docId =
        uidClean && !seenSlots.has(`${params.workspace.id}_${uidClean}`)
          ? `${params.workspace.id}_${uidClean}`
          : `${params.workspace.id}_v${nextVersion}_${idx}_${Date.now()}`;
      seenSlots.add(docId);

      batch.set(doc(db, 'workspace_members', docId), {
        workspace_id: params.workspace.id,
        member_id: m.member_id || '',
        uid: uidClean || null,
        nia: (m.nia || m.nia_cabang || m.nia_pusat || '').trim(),
        ...(m.nia_pusat ? { nia_pusat: String(m.nia_pusat).trim() } : {}),
        ...(m.nia_cabang ? { nia_cabang: String(m.nia_cabang).trim() } : {}),
        nama: m.nama.trim(),
        email: (m.email || '').trim(),
        unit_bidang: m.unit_bidang.trim() || 'Pengurus Harian',
        jabatan: m.jabatan.trim(),
        role_workspace: m.role_workspace,
        tupoksi: m.tupoksi || '',
        is_koorzon: Boolean(m.is_koorzon),
        assigned_zona: m.assigned_zona || '',
        covered_kecamatan: Array.isArray(m.covered_kecamatan) ? m.covered_kecamatan : [],
        access_valid_from: defaultFrom,
        access_valid_until: defaultUntil,
        access_valid_from_ts: Timestamp.fromDate(fromDate),
        access_valid_until_ts: Timestamp.fromDate(untilDate),
        sk_version: nextVersion,
        is_active: true,
        reshuffle_note: params.catatan_reshuffle,
        created_at: now,
        updated_at: now,
      });
    });

    const nextHistory = [
      ...(Array.isArray(params.workspace.sk_history) ? params.workspace.sk_history : []),
      {
        sk_version: nextVersion,
        nomor_sk: params.nomor_sk_baru.trim(),
        tgl_mulai_sk: params.tgl_mulai_baru,
        tgl_berakhir_sk: params.tgl_berakhir_baru,
        catatan: params.catatan_reshuffle || `Reshuffle / PAW v${nextVersion}`,
        updated_at: now,
        updated_by: params.actor.uid,
        updated_by_name: params.actor.actorName,
      },
    ];

    batch.update(doc(db, 'workspaces', params.workspace.id), {
      nomor_sk: params.nomor_sk_baru.trim(),
      ...(newSpKey ? { sp_key: newSpKey } : {}),
      tgl_mulai_sk: params.tgl_mulai_baru,
      tgl_berakhir_sk: params.tgl_berakhir_baru,
      sk_version: nextVersion,
      sk_history: nextHistory,
      sk_susunan_ringkas: buildSkSusunanRingkas(params.nextMembers),
      ...(params.sk_file_url ? { sk_file_url: params.sk_file_url } : {}),
      ...(params.sk_file_name ? { sk_file_name: params.sk_file_name } : {}),
      updated_at: now,
    });

    if (newSpKey) {
      batch.set(doc(db, 'workspace_sp_locks', newSpKey), {
        sp_key: newSpKey,
        nomor_sk: params.nomor_sk_baru.trim(),
        banom: params.workspace.banom,
        tingkatan: params.workspace.tingkatan,
        nama_lembaga: params.workspace.nama_lembaga,
        workspace_id: params.workspace.id,
        created_by: params.actor.uid,
        created_at: now,
      });
    }

    await batch.commit();

    if (params.workspace.tingkatan === 'PK') {
      const updatedWs: Workspace = {
        ...params.workspace,
        nomor_sk: params.nomor_sk_baru.trim(),
        tgl_mulai_sk: params.tgl_mulai_baru,
        tgl_berakhir_sk: params.tgl_berakhir_baru,
        sk_version: nextVersion,
        sk_history: nextHistory,
        sk_susunan_ringkas: buildSkSusunanRingkas(params.nextMembers),
        ...(params.sk_file_url ? { sk_file_url: params.sk_file_url } : {}),
        ...(params.sk_file_name ? { sk_file_name: params.sk_file_name } : {}),
      };
      const activeNextMembers: WorkspaceMember[] = params.nextMembers.map((m, idx) => ({
        id: `${params.workspace.id}_v${nextVersion}_${idx}`,
        workspace_id: params.workspace.id,
        nia: (m.nia || m.nia_cabang || m.nia_pusat || '').trim(),
        nama: m.nama.trim(),
        unit_bidang: m.unit_bidang.trim() || 'Pengurus Harian',
        jabatan: m.jabatan.trim(),
        role_workspace: m.role_workspace,
        tupoksi: m.tupoksi || '',
        is_koorzon: Boolean(m.is_koorzon),
        assigned_zona: m.assigned_zona || '',
        covered_kecamatan: Array.isArray(m.covered_kecamatan) ? m.covered_kecamatan : [],
        access_valid_from: defaultFrom,
        access_valid_until: defaultUntil,
        is_active: true,
      }));
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: updatedWs,
          members: activeNextMembers,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace,
          overwriteLeadership: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync reshuffle PK ke Master PK notice:', syncErr);
      }
    }

    if (params.nextMembers.length > 0) {
      try {
        const startYr = (params.tgl_mulai_baru || params.workspace.tgl_mulai_sk || now.slice(0, 10)).slice(0, 4);
        const endYr = (params.tgl_berakhir_baru || params.workspace.tgl_berakhir_sk || now.slice(0, 10)).slice(0, 4);
        await syncStrukturToMemberHistory({
          entries: params.nextMembers.map((m) => ({
            nama: m.nama.trim(),
            jabatan: m.jabatan.trim(),
            bidang: m.unit_bidang?.trim() || 'Pengurus Harian',
          })),
          tingkatan: params.workspace.tingkatan,
          organisasi: params.workspace.banom,
          lembagaId: params.workspace.master_pk_id || params.workspace.id,
          namaLembaga: params.workspace.nama_lembaga,
          masaKhidmat: startYr && endYr ? `${startYr}-${endYr}` : '',
          nomorSp: params.nomor_sk_baru.trim(),
          kelengkapanArsip: params.sk_file_url || params.nomor_sk_baru ? 'SK Lengkap' : 'Arsip Susunan Pengurus',
          tanggalMulai: params.tgl_mulai_baru,
          tanggalBerakhir: params.tgl_berakhir_baru,
          sumber: 'workspace_sk',
        });
      } catch (histErr) {
        console.warn('Non-blocking reshuffle member history notice:', histErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'WORKSPACE_RESHUFFLE_PAW',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Melakukan Reshuffle/PAW SP v${nextVersion} (${params.nomor_sk_baru}) dengan ${params.nextMembers.length} pengurus aktif tanpa menghapus riwayat kinerja sebelumnya.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function approveWorkspaceAndSetWindow(params: {
  workspace: Workspace;
  members: WorkspaceMember[];
  accessValidFrom: string;
  accessValidUntil: string;
  actor: WorkspaceActorInfo;
}): Promise<void> {
  const now = new Date().toISOString();
  const fromDate = toJSDate(params.accessValidFrom) || new Date();
  const untilDate = toJSDate(params.accessValidUntil) || new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(params.accessValidUntil.trim())) {
    untilDate.setHours(23, 59, 59, 999);
  }

  // Pastikan 1 lembaga hanya memiliki 1 ruang kerja aktif pada masa kepengurusan berjalan
  try {
    const wsSnap = await getDocs(query(collection(db, 'workspaces'), limit(500)));
    const allWorkspaces = wsSnap.docs.map(
      (d) => ({ id: d.id, ...(d.data() as any) } as Workspace)
    );
    const activeConflict = findActiveWorkspaceForInstitution({
      banom: params.workspace.banom,
      tingkatan: params.workspace.tingkatan,
      nama_lembaga: params.workspace.nama_lembaga,
      master_pk_id: params.workspace.master_pk_id,
      workspaces: allWorkspaces.filter((w) => w.status_sk === 'active'),
      excludeWorkspaceId: params.workspace.id,
    });
    if (activeConflict) {
      throw new Error(
        `Tidak dapat mengaktifkan: Lembaga "${activeConflict.nama_lembaga}" sudah memiliki Ruang Kerja aktif (SP "${activeConflict.nomor_sk}"). 1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif pada masa kepengurusan yang sama.`
      );
    }
  } catch (precheckErr: any) {
    if (String(precheckErr?.message || '').includes('1 lembaga hanya boleh memiliki 1 Ruang Kerja aktif')) {
      throw precheckErr;
    }
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspace.id), {
      status_sk: 'active',
      approved_by: params.actor.uid,
      approved_by_name: params.actor.actorName,
      approved_at: now,
      updated_at: now,
    });

    params.members
      .filter((m) => m.is_active !== false)
      .forEach((m) => {
        batch.update(doc(db, 'workspace_members', m.id), {
          access_valid_from: params.accessValidFrom,
          access_valid_until: params.accessValidUntil,
          access_valid_from_ts: Timestamp.fromDate(fromDate),
          access_valid_until_ts: Timestamp.fromDate(untilDate),
          updated_at: now,
        });
      });

    await batch.commit();

    const instKey = buildInstitutionLockDocId({
      banom: params.workspace.banom,
      tingkatan: params.workspace.tingkatan,
      nama_lembaga: params.workspace.nama_lembaga,
    });
    if (instKey) {
      try {
        await setDoc(doc(db, 'workspace_sp_locks', instKey), {
          sp_key: instKey,
          nomor_sk: params.workspace.nomor_sk,
          banom: params.workspace.banom,
          tingkatan: params.workspace.tingkatan,
          nama_lembaga: params.workspace.nama_lembaga,
          workspace_id: params.workspace.id,
          created_by: params.actor.uid,
          created_at: now,
        });
      } catch {
        // Non-fatal if rules deny overwrite of an older lock
      }
    }

    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: { ...params.workspace, status_sk: 'active' },
          members: params.members,
          actor: params.actor,
          roleWorkspace: 'ADMIN_UTAMA',
          overwriteLeadership: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync approve PK ke Master PK notice:', syncErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: 'ADMIN_UTAMA',
      action: 'WORKSPACE_SK_APPROVED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Menyetujui aktivasi SP ${params.workspace.nomor_sk} dan menetapkan jendela akses Wakil Admin (${params.accessValidFrom} s.d. ${params.accessValidUntil}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function updateMemberAccessWindow(params: {
  workspace: Workspace;
  member: WorkspaceMember;
  accessValidFrom: string;
  accessValidUntil: string;
  actor: WorkspaceActorInfo;
}): Promise<void> {
  const now = new Date().toISOString();
  const fromDate = toJSDate(params.accessValidFrom) || new Date();
  const untilDate = toJSDate(params.accessValidUntil) || new Date();
  if (/^\d{4}-\d{2}-\d{2}$/.test(params.accessValidUntil.trim())) {
    untilDate.setHours(23, 59, 59, 999);
  }

  try {
    await updateDoc(doc(db, 'workspace_members', params.member.id), {
      access_valid_from: params.accessValidFrom,
      access_valid_until: params.accessValidUntil,
      access_valid_from_ts: Timestamp.fromDate(fromDate),
      access_valid_until_ts: Timestamp.fromDate(untilDate),
      updated_at: now,
    });

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: 'ADMIN_UTAMA',
      action: 'WAKIL_ADMIN_WINDOW_UPDATED',
      targetCollection: 'workspace_members',
      targetId: params.member.id,
      summary: `Mengatur masa akses ${params.member.nama} (${params.member.jabatan}): ${params.accessValidFrom} s.d. ${params.accessValidUntil}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspace_members/${params.member.id}`);
  }
}

export async function rejectWorkspaceSK(params: {
  workspace: Workspace;
  reason: string;
  actor: WorkspaceActorInfo;
}): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'workspaces', params.workspace.id), {
      status_sk: 'rejected',
      rejection_reason: params.reason,
      updated_at: now,
    });
    for (const spLockKey of extractWorkspaceSpKeys(params.workspace)) {
      await deleteDoc(doc(db, 'workspace_sp_locks', spLockKey)).catch(() => {});
    }
    const instKey = buildInstitutionLockDocId({
      banom: params.workspace.banom,
      tingkatan: params.workspace.tingkatan,
      nama_lembaga: params.workspace.nama_lembaga,
    });
    if (instKey) {
      try {
        const instSnap = await getDoc(doc(db, 'workspace_sp_locks', instKey));
        if (instSnap.exists() && String(instSnap.data()?.workspace_id || '') === params.workspace.id) {
          await deleteDoc(doc(db, 'workspace_sp_locks', instKey));
        }
      } catch {
        // Non-fatal
      }
    }
    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: { ...params.workspace, status_sk: 'rejected' },
          actor: params.actor,
          roleWorkspace: 'ADMIN_UTAMA',
          overwriteStatus: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync reject PK ke Master PK notice:', syncErr);
      }
    }
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: 'ADMIN_UTAMA',
      action: 'WORKSPACE_SK_REJECTED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Menolak aktivasi SP ${params.workspace.nomor_sk}: ${params.reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function proposePendingUpdate(params: {
  workspace: Workspace;
  roleWorkspace: string;
  target_collection: PendingUpdateTargetCollection;
  target_doc_id: string;
  action_type: 'create' | 'update';
  old_data: Record<string, any>;
  new_data: Record<string, any>;
  reason: string;
  actor: WorkspaceActorInfo;
}): Promise<string> {
  const now = new Date().toISOString();
  const updateId = makeDocId('pu');

  const payload: Omit<PendingUpdate, 'id'> = {
    workspace_id: params.workspace.id,
    workspace_name: params.workspace.nama_lembaga,
    target_collection: params.target_collection,
    target_doc_id: params.target_doc_id || `new_${Date.now()}`,
    action_type: params.action_type,
    old_data: params.old_data || {},
    new_data: params.new_data || {},
    proposed_by: params.actor.uid,
    proposed_by_name: params.actor.actorName,
    proposed_by_role: params.roleWorkspace,
    reason: params.reason,
    status: 'pending',
    created_at: now,
  };

  try {
    await setDoc(doc(db, 'pending_updates', updateId), payload);
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'PENDING_UPDATE_PROPOSED',
      targetCollection: params.target_collection,
      targetId: payload.target_doc_id,
      summary: `Mengajukan ${params.action_type === 'create' ? 'penambahan' : 'perubahan'} data pada ${params.target_collection}: ${params.reason}`,
    });
    return updateId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'pending_updates');
  }
}

function buildEncryptedTargetPayload(
  targetCollection: PendingUpdateTargetCollection,
  rawData: Record<string, any>,
  reviewerUid: string
): Record<string, any> {
  const now = new Date().toISOString();
  if (targetCollection === 'members') {
    return encryptMemberRecord({
      ...rawData,
      updatedAt: now,
      updatedBy: reviewerUid,
    });
  }

  if (targetCollection === 'pimpinan') {
    const next: Record<string, any> = { ...rawData, updatedAt: now, updatedBy: reviewerUid };
    ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
      if (next[f]) {
        const { encrypted } = encryptData(next[f]);
        next[f] = encrypted;
      }
    });
    next._isEncrypted = true;
    return next;
  }

  return {
    ...rawData,
    updatedAt: now,
    updatedBy: reviewerUid,
  };
}

export async function approvePendingUpdate(params: {
  update: PendingUpdate;
  actor: WorkspaceActorInfo;
}): Promise<void> {
  const { update, actor } = params;
  const now = new Date().toISOString();
  try {
    const transformedData = buildEncryptedTargetPayload(
      update.target_collection,
      update.new_data,
      actor.uid
    );

    if (update.target_collection === 'master_pk' || update.target_collection === 'pks') {
      const pkData = { ...(update.new_data || {}) };
      if (update.action_type === 'create' || update.target_doc_id.startsWith('new_')) {
        await pkService.addPK(pkData, update.proposed_by || actor.uid);
      } else {
        const existingMasterRef = doc(db, MASTER_PK_COLLECTION, update.target_doc_id);
        const existingMasterSnap = await getDoc(existingMasterRef);
        if (existingMasterSnap.exists()) {
          await pkService.updatePK(update.target_doc_id, pkData, actor.uid);
        } else {
          await pkService.addPK(pkData, update.proposed_by || actor.uid);
        }
      }
    } else if (update.action_type === 'create' || update.target_doc_id.startsWith('new_')) {
      const targetCol = update.target_collection;
      await addDoc(collection(db, targetCol), {
        ...transformedData,
        createdAt: now,
        createdBy: update.proposed_by,
      });
    } else {
      const targetRef = doc(db, update.target_collection, update.target_doc_id);
      const snap = await getDoc(targetRef);
      if (snap.exists()) {
        await updateDoc(targetRef, transformedData);
      } else {
        await setDoc(targetRef, { ...transformedData, createdAt: now }, { merge: true });
      }
    }

    await updateDoc(doc(db, 'pending_updates', update.id), {
      status: 'approved',
      reviewed_by: actor.uid,
      reviewed_by_name: actor.actorName,
      reviewed_at: now,
    });

    await logWorkspaceAudit({
      workspaceId: update.workspace_id,
      workspaceName: update.workspace_name || '',
      actor,
      roleWorkspace: 'ADMIN_UTAMA',
      action: 'PENDING_UPDATE_APPROVED',
      targetCollection: update.target_collection,
      targetId: update.target_doc_id,
      summary: `Menyetujui usulan perubahan ${update.target_collection} (${update.target_doc_id}) dari ${update.proposed_by_name || update.proposed_by}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pending_updates/${update.id}`);
  }
}

export async function rejectPendingUpdate(params: {
  update: PendingUpdate;
  reason: string;
  actor: WorkspaceActorInfo;
}): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'pending_updates', params.update.id), {
      status: 'rejected',
      reviewed_by: params.actor.uid,
      reviewed_by_name: params.actor.actorName,
      reviewed_at: now,
      rejection_reason: params.reason || 'Ditolak oleh Admin Utama',
    });
    await logWorkspaceAudit({
      workspaceId: params.update.workspace_id,
      workspaceName: params.update.workspace_name || '',
      actor: params.actor,
      roleWorkspace: 'ADMIN_UTAMA',
      action: 'PENDING_UPDATE_REJECTED',
      targetCollection: params.update.target_collection,
      targetId: params.update.target_doc_id,
      summary: `Menolak usulan perubahan ${params.update.target_collection} (${params.update.target_doc_id}): ${params.reason}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pending_updates/${params.update.id}`);
  }
}

export async function saveWorkspacePolicy(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  policyId?: string;
  data: Omit<WorkspacePolicy, 'id' | 'workspace_id' | 'created_by' | 'created_by_name' | 'created_at' | 'updated_at'>;
}): Promise<string> {
  const now = new Date().toISOString();
  const id = params.policyId || makeDocId('pol');

  try {
    if (params.policyId) {
      await updateDoc(doc(db, 'workspace_policies', id), {
        ...params.data,
        workspace_id: params.workspace.id,
        updated_at: now,
      });
    } else {
      await setDoc(doc(db, 'workspace_policies', id), {
        ...params.data,
        workspace_id: params.workspace.id,
        created_by: params.actor.uid,
        created_by_name: params.actor.actorName,
        created_at: now,
        updated_at: now,
      });
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: params.policyId ? 'POLICY_UPDATED' : 'POLICY_CREATED',
      targetCollection: 'workspace_policies',
      targetId: id,
      summary: `${params.policyId ? 'Memperbarui' : 'Mencatat'} kebijakan "${params.data.judul}" (${params.data.nomor_keputusan}).`,
    });

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspace_policies/${id}`);
  }
}

export async function saveWorkspaceProgram(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  programId?: string;
  data: Omit<WorkspaceProgram, 'id' | 'workspace_id' | 'created_by' | 'created_by_name' | 'created_at' | 'updated_at'>;
}): Promise<string> {
  const now = new Date().toISOString();
  const id = params.programId || makeDocId('prog');
  const sanitizedTor = sanitizeTorPayload(params.data.tor);
  const cleanData: Record<string, any> = {};
  Object.entries(params.data).forEach(([k, v]) => {
    if (k === 'tor') return;
    if (v !== undefined) cleanData[k] = v;
  });
  if (sanitizedTor) {
    cleanData.tor = sanitizedTor;
  } else if (params.programId) {
    cleanData.tor = deleteField();
  }

  try {
    if (params.programId) {
      await updateDoc(doc(db, 'workspace_programs', id), {
        ...cleanData,
        workspace_id: params.workspace.id,
        updated_at: now,
      });
    } else {
      await setDoc(doc(db, 'workspace_programs', id), {
        ...cleanData,
        workspace_id: params.workspace.id,
        created_by: params.actor.uid,
        created_by_name: params.actor.actorName,
        created_at: now,
        updated_at: now,
      });
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: params.programId ? 'PROGRAM_UPDATED' : 'PROGRAM_CREATED',
      targetCollection: 'workspace_programs',
      targetId: id,
      summary: `${params.programId ? 'Memperbarui' : 'Menambahkan'} program kerja "${params.data.nama_program}" (${params.data.unit_bidang}) — Status: ${params.data.status_realisasi}.`,
    });

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspace_programs/${id}`);
  }
}

export async function removeWorkspaceProgram(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  program: WorkspaceProgram;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspace_programs', params.program.id));
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'PROGRAM_DELETED',
      targetCollection: 'workspace_programs',
      targetId: params.program.id,
      summary: `Menghapus program kerja "${params.program.nama_program}" (${params.program.unit_bidang}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspace_programs/${params.program.id}`);
  }
}

export async function updateWorkspaceDirect(params: {
  workspace: Workspace;
  updates: Partial<
    Pick<
      Workspace,
      | 'banom'
      | 'tingkatan'
      | 'nama_lembaga'
      | 'zona_koorzon'
      | 'covered_kecamatan'
      | 'nomor_sk'
      | 'tgl_mulai_sk'
      | 'tgl_berakhir_sk'
      | 'status_sk'
      | 'koordinat_gps'
      | 'sk_file_url'
      | 'sk_file_name'
      | 'sk_susunan_ringkas'
      | 'master_pk_id'
    >
  >;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'workspaces', params.workspace.id), {
      ...params.updates,
      updated_at: now,
    });

    const nextStart = params.updates.tgl_mulai_sk ?? params.workspace.tgl_mulai_sk;
    const nextEnd = params.updates.tgl_berakhir_sk ?? params.workspace.tgl_berakhir_sk;
    const datesChanged =
      (params.updates.tgl_mulai_sk !== undefined &&
        params.updates.tgl_mulai_sk !== params.workspace.tgl_mulai_sk) ||
      (params.updates.tgl_berakhir_sk !== undefined &&
        params.updates.tgl_berakhir_sk !== params.workspace.tgl_berakhir_sk);

    if (datesChanged && nextStart && nextEnd) {
      const fromDate = toJSDate(nextStart) || new Date();
      fromDate.setHours(0, 0, 0, 0);
      const untilDate = toJSDate(nextEnd) || new Date();
      untilDate.setHours(23, 59, 59, 999);

      const memSnap = await getDocs(
        query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
      );
      const activeMembers = memSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) } as WorkspaceMember))
        .filter((m) => m.is_active !== false);

      if (activeMembers.length > 0) {
        const batch = writeBatch(db);
        activeMembers.forEach((m) => {
          batch.update(doc(db, 'workspace_members', m.id), {
            access_valid_from: nextStart,
            access_valid_until: nextEnd,
            access_valid_from_ts: Timestamp.fromDate(fromDate),
            access_valid_until_ts: Timestamp.fromDate(untilDate),
            updated_at: now,
          });
        });
        await batch.commit();
      }
    }

    const mergedWorkspace: Workspace = {
      ...params.workspace,
      ...params.updates,
    };
    if (mergedWorkspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: mergedWorkspace,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace || 'DEVELOPER',
          overwriteLeadership: true,
          overwriteStatus: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync direct update PK ke Master PK notice:', syncErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.updates.nama_lembaga || params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'WORKSPACE_DIRECT_UPDATED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Memperbarui profil & legalitas ruang kerja "${params.updates.nama_lembaga || params.workspace.nama_lembaga}" secara langsung.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function syncWorkspaceStatutoryEndDate(params: {
  workspace: Workspace;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<string> {
  const now = new Date().toISOString();
  const startBase = params.workspace.tgl_mulai_sk || now.slice(0, 10);
  const nextEndDate = computeDefaultSkEndDate(
    startBase,
    params.workspace.tingkatan
  );
  const fromDate = toJSDate(startBase) || new Date();
  fromDate.setHours(0, 0, 0, 0);
  const untilDate = toJSDate(nextEndDate) || new Date();
  untilDate.setHours(23, 59, 59, 999);

  try {
    const memSnap = await getDocs(
      query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
    );
    const activeMembers = memSnap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) } as WorkspaceMember))
      .filter((m) => m.is_active !== false);

    const batch = writeBatch(db);
    batch.update(doc(db, 'workspaces', params.workspace.id), {
      tgl_mulai_sk: startBase,
      tgl_berakhir_sk: nextEndDate,
      sk_susunan_ringkas: buildSkSusunanRingkas(activeMembers),
      updated_at: now,
    });

    activeMembers.forEach((m) => {
      batch.update(doc(db, 'workspace_members', m.id), {
        access_valid_from: startBase,
        access_valid_until: nextEndDate,
        access_valid_from_ts: Timestamp.fromDate(fromDate),
        access_valid_until_ts: Timestamp.fromDate(untilDate),
        updated_at: now,
      });
    });

    await batch.commit();

    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: {
            ...params.workspace,
            tgl_mulai_sk: startBase,
            tgl_berakhir_sk: nextEndDate,
            sk_susunan_ringkas: buildSkSusunanRingkas(activeMembers),
          },
          members: activeMembers,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace || 'SEKRETARIS_PC',
        });
      } catch (syncErr) {
        console.warn('Auto-sync statutory end date PK ke Master PK notice:', syncErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'SEKRETARIS_PC',
      action: 'WORKSPACE_SK_DURATION_SYNCED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Menyesuaikan masa khidmat SP ${params.workspace.tingkatan} ke pedoman baku hingga ${nextEndDate} dan menyinkronkan lampiran QR SP.`,
    });

    return nextEndDate;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function attachWorkspaceSkDocument(params: {
  workspace: Workspace;
  sk_file_url?: string;
  sk_file_name?: string;
  syncLampiran?: boolean;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  try {
    const payload: Record<string, any> = { updated_at: now };
    if (params.sk_file_url) payload.sk_file_url = params.sk_file_url;
    if (params.sk_file_name) payload.sk_file_name = params.sk_file_name;

    let fetchedMembers: WorkspaceMember[] | undefined;
    if (params.syncLampiran) {
      const memSnap = await getDocs(
        query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
      );
      fetchedMembers = memSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as WorkspaceMember));
      payload.sk_susunan_ringkas = buildSkSusunanRingkas(fetchedMembers);
    }

    await updateDoc(doc(db, 'workspaces', params.workspace.id), payload);

    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: {
            ...params.workspace,
            ...(params.sk_file_url ? { sk_file_url: params.sk_file_url } : {}),
            ...(params.sk_file_name ? { sk_file_name: params.sk_file_name } : {}),
            ...(payload.sk_susunan_ringkas ? { sk_susunan_ringkas: payload.sk_susunan_ringkas } : {}),
          },
          members: fetchedMembers,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace || 'SEKRETARIS_PC',
          overwriteLeadership: Boolean(params.syncLampiran),
        });
      } catch (syncErr) {
        console.warn('Auto-sync SK document PK ke Master PK notice:', syncErr);
      }
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'SEKRETARIS_PC',
      action: 'WORKSPACE_SK_DOCUMENT_SYNCED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: params.sk_file_name
        ? `Melampirkan berkas SP resmi (${params.sk_file_name}) ke verifikasi QR.`
        : `Menyinkronkan susunan pengurus pada salinan QR SP Kepengurusan.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspaces/${params.workspace.id}`);
  }
}

export async function deleteWorkspaceWithMembers(params: {
  workspace: Workspace;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  try {
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'WORKSPACE_DELETED',
      targetCollection: 'workspaces',
      targetId: params.workspace.id,
      summary: `Menghapus Ruang Kerja ${params.workspace.nama_lembaga} (SP ${params.workspace.nomor_sk}).`,
    });

    const instKey = buildInstitutionLockDocId({
      banom: params.workspace.banom,
      tingkatan: params.workspace.tingkatan,
      nama_lembaga: params.workspace.nama_lembaga,
    });
    let shouldDeleteInstLock = false;
    if (instKey) {
      try {
        const instSnap = await getDoc(doc(db, 'workspace_sp_locks', instKey));
        shouldDeleteInstLock =
          instSnap.exists() && String(instSnap.data()?.workspace_id || '') === params.workspace.id;
      } catch {
        shouldDeleteInstLock = false;
      }
    }

    const memSnap = await getDocs(
      query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
    );
    const batch = writeBatch(db);
    memSnap.docs.forEach((d) => batch.delete(doc(db, 'workspace_members', d.id)));
    extractWorkspaceSpKeys(params.workspace).forEach((spLockKey) => {
      batch.delete(doc(db, 'workspace_sp_locks', spLockKey));
    });
    if (shouldDeleteInstLock && instKey) {
      batch.delete(doc(db, 'workspace_sp_locks', instKey));
    }
    batch.delete(doc(db, 'workspaces', params.workspace.id));
    await batch.commit();

    if (params.workspace.tingkatan === 'PK') {
      try {
        const linkedSnap = await getDocs(
          query(collection(db, MASTER_PK_COLLECTION), where('workspace_id', '==', params.workspace.id), limit(50))
        );
        if (!linkedSnap.empty) {
          // Cek apakah masih ada Ruang Kerja aktif lain untuk lembaga/PK yang sama (misal saat hapus duplikat)
          let survivorWs: Workspace | null = null;
          try {
            const wsSnap = await getDocs(query(collection(db, 'workspaces'), limit(500)));
            const remainingWorkspaces = wsSnap.docs
              .map((d) => ({ id: d.id, ...(d.data() as any) } as Workspace))
              .filter((w) => w.id !== params.workspace.id);
            survivorWs = findActiveWorkspaceForInstitution({
              banom: params.workspace.banom,
              tingkatan: params.workspace.tingkatan,
              nama_lembaga: params.workspace.nama_lembaga,
              master_pk_id: params.workspace.master_pk_id,
              workspaces: remainingWorkspaces,
            });
          } catch {
            survivorWs = null;
          }

          const unlinkBatch = writeBatch(db);
          const now = new Date().toISOString();
          linkedSnap.docs.forEach((pkDoc) => {
            if (survivorWs) {
              unlinkBatch.update(doc(db, MASTER_PK_COLLECTION, pkDoc.id), {
                workspace_id: survivorWs.id,
                nomorSpTerakhir: survivorWs.nomor_sk || '-',
                status_sk: survivorWs.status_sk || 'active',
                tanggalMulaiTerakhir: survivorWs.tgl_mulai_sk || '',
                tanggalBerakhirTerakhir: survivorWs.tgl_berakhir_sk || '',
                lastSyncedAt: now,
                updatedAt: now,
                updatedBy: params.actor.uid,
              });
            } else {
              unlinkBatch.update(doc(db, MASTER_PK_COLLECTION, pkDoc.id), {
                workspace_id: '',
                nomorSpTerakhir: '-',
                status_sk: '',
                tanggalMulaiTerakhir: '',
                tanggalBerakhirTerakhir: '',
                lastSyncedAt: now,
                updatedAt: now,
                updatedBy: params.actor.uid,
              });
            }
          });
          await unlinkBatch.commit();

          // Pastikan lock lembaga diarahkan ulang ke workspace yang bertahan bila belum terkunci
          if (instKey && survivorWs) {
            try {
              await setDoc(doc(db, 'workspace_sp_locks', instKey), {
                sp_key: instKey,
                nomor_sk: survivorWs.nomor_sk,
                banom: survivorWs.banom,
                tingkatan: survivorWs.tingkatan,
                nama_lembaga: survivorWs.nama_lembaga,
                workspace_id: survivorWs.id,
                created_by: params.actor.uid,
                created_at: now,
              });
            } catch {
              // Non-fatal
            }
          }
        }
      } catch (unlinkErr) {
        console.warn('Unlink deleted workspace from Master PK notice:', unlinkErr);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspaces/${params.workspace.id}`);
  }
}

export async function saveWorkspaceMemberDirect(params: {
  workspace: Workspace;
  memberId?: string;
  data: {
    nama: string;
    nia?: string;
    nia_pusat?: string;
    nia_cabang?: string;
    email?: string;
    uid?: string;
    member_id?: string;
    unit_bidang: string;
    jabatan: string;
    role_workspace: WorkspaceRole;
    tupoksi?: string;
    is_koorzon?: boolean;
    assigned_zona?: string;
    covered_kecamatan?: string[];
    access_valid_from?: string;
    access_valid_until?: string;
  };
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<string> {
  const now = new Date().toISOString();
  const jabatanClean = params.data.jabatan.trim();
  const unitBidangClean = params.data.unit_bidang.trim() || 'Pengurus Harian';
  const isPatron = isNonCadrePatronPosition(jabatanClean, unitBidangClean);
  const effectiveIsKoorzon = !isPatron && Boolean(params.data.is_koorzon);
  const uidClean = isPatron ? '' : String(params.data.uid || '').trim();
  const fromStr = params.data.access_valid_from || params.workspace.tgl_mulai_sk || now.slice(0, 10);
  const untilStr = params.data.access_valid_until || params.workspace.tgl_berakhir_sk || now.slice(0, 10);
  const fromDate = toJSDate(fromStr) || new Date();
  const untilDate = toJSDate(untilStr) || new Date();
  untilDate.setHours(23, 59, 59, 999);

  const targetId =
    params.memberId ||
    (uidClean ? `${params.workspace.id}_${uidClean}` : makeDocId(`${params.workspace.id}_m`));

  const resolvedTupoksi =
    (params.data.tupoksi || '').trim() ||
    getDefaultTupoksiForRole(
      jabatanClean,
      unitBidangClean,
      inferSectionTypeFromUnit(jabatanClean, unitBidangClean),
      effectiveIsKoorzon
    );

  const niaPusatClean = isPatron ? '' : (params.data.nia_pusat || '').trim();
  const niaCabangClean = isPatron ? '' : (params.data.nia_cabang || '').trim();
  const niaClean = isPatron
    ? ''
    : (params.data.nia || niaCabangClean || niaPusatClean || '').trim();

  const payload: Record<string, any> = {
    workspace_id: params.workspace.id,
    member_id: isPatron ? '' : (params.data.member_id || ''),
    uid: uidClean || null,
    nia: niaClean,
    ...(isPatron || params.data.nia_pusat !== undefined ? { nia_pusat: niaPusatClean } : {}),
    ...(isPatron || params.data.nia_cabang !== undefined ? { nia_cabang: niaCabangClean } : {}),
    nama: params.data.nama.trim(),
    email: (params.data.email || '').trim(),
    unit_bidang: unitBidangClean,
    jabatan: jabatanClean,
    role_workspace: isPatron ? 'BPH_BIDANG' : params.data.role_workspace,
    tupoksi: resolvedTupoksi,
    is_koorzon: effectiveIsKoorzon,
    assigned_zona: effectiveIsKoorzon ? (params.data.assigned_zona || '').trim() : '',
    covered_kecamatan:
      effectiveIsKoorzon && Array.isArray(params.data.covered_kecamatan)
        ? params.data.covered_kecamatan
        : [],
    access_valid_from: fromStr,
    access_valid_until: untilStr,
    access_valid_from_ts: Timestamp.fromDate(fromDate),
    access_valid_until_ts: Timestamp.fromDate(untilDate),
    sk_version: Number(params.workspace.sk_version || 1),
    is_active: true,
    updated_at: now,
  };

  try {
    if (params.memberId) {
      await updateDoc(doc(db, 'workspace_members', targetId), payload);
    } else {
      await setDoc(doc(db, 'workspace_members', targetId), {
        ...payload,
        created_at: now,
      });
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: params.memberId ? 'WORKSPACE_MEMBER_UPDATED' : 'WORKSPACE_MEMBER_CREATED',
      targetCollection: 'workspace_members',
      targetId,
      summary: `${params.memberId ? 'Memperbarui' : 'Menambahkan'} pengurus ${payload.nama} (${payload.jabatan} · ${payload.role_workspace}).`,
    });

    await refreshWorkspaceSkSusunanRingkas(params.workspace.id);

    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: params.workspace,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace || 'DEVELOPER',
          overwriteLeadership: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync member save PK ke Master PK notice:', syncErr);
      }
    }

    return targetId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `workspace_members/${targetId}`);
  }
}

export async function deleteWorkspaceMemberDirect(params: {
  workspace: Workspace;
  member: WorkspaceMember;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspace_members', params.member.id));
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'WORKSPACE_MEMBER_DELETED',
      targetCollection: 'workspace_members',
      targetId: params.member.id,
      summary: `Menghapus kursi pengurus ${params.member.nama} (${params.member.jabatan}).`,
    });
    await refreshWorkspaceSkSusunanRingkas(params.workspace.id);

    if (params.workspace.tingkatan === 'PK') {
      try {
        await ensureMasterPkSyncedForWorkspace({
          workspace: params.workspace,
          actor: params.actor,
          roleWorkspace: params.roleWorkspace || 'DEVELOPER',
          overwriteLeadership: true,
        });
      } catch (syncErr) {
        console.warn('Auto-sync member delete PK ke Master PK notice:', syncErr);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspace_members/${params.member.id}`);
  }
}

export async function syncWorkspaceMembersDefaultTupoksi(params: {
  workspace: Workspace;
  members: WorkspaceMember[];
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<number> {
  const activeMembers = params.members.filter(
    (m) => m.is_active !== false && isValidSkStructureEntry(m.jabatan, m.nama, m.unit_bidang)
  );
  if (activeMembers.length === 0) return 0;

  const now = new Date().toISOString();
  const changed: Array<{ id: string; tupoksi: string }> = [];

  activeMembers.forEach((m) => {
    const nextTupoksi = getDefaultTupoksiForRole(
      m.jabatan,
      m.unit_bidang,
      inferSectionTypeFromUnit(m.jabatan, m.unit_bidang),
      Boolean(m.is_koorzon)
    );
    if (nextTupoksi && nextTupoksi !== (m.tupoksi || '').trim()) {
      changed.push({ id: m.id, tupoksi: nextTupoksi });
    }
  });

  if (changed.length === 0) return 0;

  try {
    const chunkSize = 400;
    for (let i = 0; i < changed.length; i += chunkSize) {
      const batch = writeBatch(db);
      changed.slice(i, i + chunkSize).forEach((item) => {
        batch.update(doc(db, 'workspace_members', item.id), {
          tupoksi: item.tupoksi,
          updated_at: now,
        });
      });
      await batch.commit();
    }

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'ADMIN',
      action: 'TUPOKSI_BATCH_ALIGNED',
      targetCollection: 'workspace_members',
      targetId: params.workspace.id,
      summary: `Menyelaraskan uraian Tupoksi standar untuk ${changed.length} pengurus aktif sesuai jabatan SP.`,
    });

    return changed.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspace_members/${params.workspace.id}`);
  }
}

export async function deleteWorkspacePolicy(params: {
  workspace: Workspace;
  policy: WorkspacePolicy;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspace_policies', params.policy.id));
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'POLICY_DELETED',
      targetCollection: 'workspace_policies',
      targetId: params.policy.id,
      summary: `Menghapus kebijakan "${params.policy.judul}" (${params.policy.nomor_keputusan}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspace_policies/${params.policy.id}`);
  }
}

export async function updateWorkspaceKasTransaction(params: {
  workspace: Workspace;
  transactionId: string;
  data: {
    tanggal: string;
    jenis: 'masuk' | 'keluar';
    uraian: string;
    nominal: number;
    bidang: string;
  };
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'kas_transaksi', params.transactionId), {
      ...params.data,
      updatedAt: new Date().toISOString(),
      updatedBy: params.actor.uid,
    });
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'KAS_TRANSAKSI_UPDATED',
      targetCollection: 'kas_transaksi',
      targetId: params.transactionId,
      summary: `Memperbarui transaksi kas (${params.data.jenis}) Rp ${params.data.nominal}: ${params.data.uraian}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `kas_transaksi/${params.transactionId}`);
  }
}

export async function deleteWorkspaceKasTransaction(params: {
  workspace: Workspace;
  transaction: { id: string; uraian: string; nominal: number };
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'kas_transaksi', params.transaction.id));
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'DEVELOPER',
      action: 'KAS_TRANSAKSI_DELETED',
      targetCollection: 'kas_transaksi',
      targetId: params.transaction.id,
      summary: `Menghapus transaksi kas "${params.transaction.uraian}" (Rp ${params.transaction.nominal}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `kas_transaksi/${params.transaction.id}`);
  }
}

function sanitizeNotulensiPayload(
  data: Omit<WorkspaceNotulensi, 'id' | 'workspace_id' | 'created_by' | 'created_by_name' | 'created_at' | 'updated_at'>
) {
  return {
    judul_rapat: String(data.judul_rapat || '').trim().slice(0, 240),
    jenis_rapat: String(data.jenis_rapat || 'Rapat Harian').trim().slice(0, 120),
    tanggal: String(data.tanggal || new Date().toISOString().slice(0, 10)).trim().slice(0, 40),
    waktu_mulai: String(data.waktu_mulai || '').trim().slice(0, 20),
    waktu_selesai: String(data.waktu_selesai || '').trim().slice(0, 20),
    tempat: String(data.tempat || '').trim().slice(0, 240),
    pimpinan_rapat: String(data.pimpinan_rapat || '').trim().slice(0, 160),
    notulis_nama: String(data.notulis_nama || '').trim().slice(0, 160),
    linked_agenda_id: String(data.linked_agenda_id || '').trim().slice(0, 160),
    linked_agenda_title: String(data.linked_agenda_title || '').trim().slice(0, 240),
    peserta_hadir: (Array.isArray(data.peserta_hadir) ? data.peserta_hadir : [])
      .map((item) => String(item || '').trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 200),
    pembahasan: String(data.pembahasan || '').trim().slice(0, 15000),
    keputusan_rapat: (Array.isArray(data.keputusan_rapat) ? data.keputusan_rapat : [])
      .map((item) => String(item || '').trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, 100),
    tindak_lanjut: (Array.isArray(data.tindak_lanjut) ? data.tindak_lanjut : [])
      .filter((item) => item && String(item.tugas || '').trim())
      .slice(0, 100)
      .map((item) => ({
        tugas: String(item.tugas || '').trim().slice(0, 400),
        penanggung_jawab: String(item.penanggung_jawab || '-').trim().slice(0, 160),
        tenggat: String(item.tenggat || '').trim().slice(0, 40),
        status: (item.status === 'Proses' || item.status === 'Selesai' ? item.status : 'Belum') as
          | 'Belum'
          | 'Proses'
          | 'Selesai',
      })),
    status: (data.status === 'Final' ? 'Final' : 'Draft') as 'Draft' | 'Final',
  };
}

export async function createWorkspaceNotulensi(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  data: Omit<WorkspaceNotulensi, 'id' | 'workspace_id' | 'created_by' | 'created_by_name' | 'created_at' | 'updated_at'>;
}): Promise<string> {
  const now = new Date().toISOString();
  const id = makeDocId('notulensi');
  const clean = sanitizeNotulensiPayload(params.data);

  try {
    await setDoc(doc(db, 'workspace_notulensi', id), {
      ...clean,
      workspace_id: params.workspace.id,
      created_by: params.actor.uid,
      created_by_name: params.actor.actorName.slice(0, 200),
      created_at: now,
      updated_at: now,
    });

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'NOTULENSI_CREATED',
      targetCollection: 'workspace_notulensi',
      targetId: id,
      summary: `Mencatat notulensi ${clean.jenis_rapat} "${clean.judul_rapat}" (${clean.tanggal}) · Status: ${clean.status}.`,
    });

    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `workspace_notulensi/${id}`);
  }
}

export async function updateWorkspaceNotulensi(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  notulensiId: string;
  data: Omit<WorkspaceNotulensi, 'id' | 'workspace_id' | 'created_by' | 'created_by_name' | 'created_at' | 'updated_at'>;
}): Promise<void> {
  const now = new Date().toISOString();
  const clean = sanitizeNotulensiPayload(params.data);

  try {
    await updateDoc(doc(db, 'workspace_notulensi', params.notulensiId), {
      ...clean,
      updated_at: now,
    });

    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'NOTULENSI_UPDATED',
      targetCollection: 'workspace_notulensi',
      targetId: params.notulensiId,
      summary: `Memperbarui notulensi "${clean.judul_rapat}" (${clean.tanggal}) · Status: ${clean.status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `workspace_notulensi/${params.notulensiId}`);
  }
}

export async function deleteWorkspaceNotulensi(params: {
  workspace: Workspace;
  roleWorkspace: string;
  actor: WorkspaceActorInfo;
  notulensi: WorkspaceNotulensi;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'workspace_notulensi', params.notulensi.id));
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace,
      action: 'NOTULENSI_DELETED',
      targetCollection: 'workspace_notulensi',
      targetId: params.notulensi.id,
      summary: `Menghapus notulensi "${params.notulensi.judul_rapat}" (${params.notulensi.tanggal}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `workspace_notulensi/${params.notulensi.id}`);
  }
}

export async function ensureMasterPkSyncedForWorkspace(params: {
  workspace: Workspace;
  members?: WorkspaceMember[];
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
  overwriteLeadership?: boolean;
  overwriteStatus?: boolean;
  kecamatanOverride?: string;
}): Promise<{ masterPkId: string | null; action: 'created' | 'updated' | 'unchanged' | 'skipped' }> {
  if (params.workspace.tingkatan !== 'PK') {
    return { masterPkId: null, action: 'skipped' };
  }

  const now = new Date().toISOString();
  const [pksSnap, wsMembers] = await Promise.all([
    getDocs(query(collection(db, MASTER_PK_COLLECTION), limit(500))),
    params.members
      ? Promise.resolve(params.members)
      : getDocs(
          query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
        ).then((snap) =>
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as WorkspaceMember))
        ),
  ]);

  const allPks = pksSnap.docs.map((d) => mapMasterPkDoc(d.id, d.data()));
  const matchedPk = matchWorkspaceToPk(params.workspace, allPks);

  const syncPeriodToSubcollection = async (pkDocId: string) => {
    const startDate = params.workspace.tgl_mulai_sk || '';
    const endDate = params.workspace.tgl_berakhir_sk || '';
    const masaKhidmat =
      startDate && endDate ? `${startDate.slice(0, 4)}-${endDate.slice(0, 4)}` : '';
    const sourceList =
      wsMembers.filter((m) => m.is_active !== false).length > 0
        ? wsMembers.filter((m) => m.is_active !== false)
        : params.workspace.sk_susunan_ringkas || [];
    if (!masaKhidmat && sourceList.length === 0) return;

    const grouped = flatStrukturToGrouped(
      sourceList.map((m) => ({
        jabatan: m.jabatan,
        nama: m.nama,
        kategori: /pelindung|pembina/i.test(m.jabatan || '')
          ? 'Pelindung & Pembina'
          : /^departemen\b/i.test(m.unit_bidang || '')
            ? 'Departemen'
            : /^(lembaga|cbp|kpp|lpp)\b/i.test(m.unit_bidang || '')
              ? 'Lembaga'
              : 'Badan Pengurus Harian',
      }))
    );

    const nomorSp = String(params.workspace.nomor_sk || '-').trim() || '-';
    const fileSpUrl = String(params.workspace.sk_file_url || '').trim();
    await pkService.savePeriode(
      pkDocId,
      null,
      {
        masaKhidmat,
        nomorSp,
        tanggalDitetapkan: startDate,
        tanggalBerakhir: endDate,
        kelengkapanArsip: fileSpUrl || nomorSp !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus',
        fileSpUrl,
        fileLampiranUrl: fileSpUrl,
        fileName: params.workspace.sk_file_name || '',
        organisasi: params.workspace.banom,
        struktur: grouped,
      },
      params.actor.uid
    );
  };

  if (matchedPk) {
    const pkPatch = buildMasterPkPatchFromWorkspace(matchedPk, params.workspace, wsMembers, {
      overwriteLeadership: params.overwriteLeadership,
      overwriteStatus: params.overwriteStatus,
      kecamatanOverride: params.kecamatanOverride,
    });
    const cleanPatch: Record<string, any> = { ...pkPatch };
    delete cleanPatch.namaPK;
    delete cleanPatch.status;
    delete cleanPatch.masaKhidmat;
    delete cleanPatch.nomor_sk;
    delete cleanPatch.tgl_mulai_sk;
    delete cleanPatch.tgl_berakhir_sk;

    const sanitizedPatch = sanitizeMasterPkParentPayload(cleanPatch);

    let updatedPk = false;
    if (Object.keys(sanitizedPatch).length > 0) {
      await updateDoc(doc(db, MASTER_PK_COLLECTION, matchedPk.id), {
        ...sanitizedPatch,
        lastSyncedAt: now,
        updatedAt: now,
        updatedBy: params.actor.uid,
      });
      updatedPk = true;
    }

    await syncPeriodToSubcollection(matchedPk.id).catch((err) => {
      console.warn('Save workspace PK period to subcollection notice:', err);
    });

    const effectivePk: MasterPK = { ...matchedPk, ...pkPatch };
    const wsPatch = buildWorkspacePatchFromMasterPk(params.workspace, effectivePk);
    if (Object.keys(wsPatch).length > 0) {
      try {
        await updateDoc(doc(db, 'workspaces', params.workspace.id), {
          ...wsPatch,
          updated_at: now,
        });
      } catch (err) {
        console.warn('Backfill workspace master_pk_id notice:', err);
      }
    }

    if (updatedPk) {
      await logWorkspaceAudit({
        workspaceId: params.workspace.id,
        workspaceName: params.workspace.nama_lembaga,
        actor: params.actor,
        roleWorkspace: params.roleWorkspace || 'PUBLISHER_SK',
        action: 'MASTER_PK_AUTO_UPDATED',
        targetCollection: MASTER_PK_COLLECTION,
        targetId: matchedPk.id,
        summary: `Memperbarui otomatis Master PK "${effectivePk.namaPk}" dari SP Ruang Kerja "${params.workspace.nama_lembaga}" (${params.workspace.nomor_sk}).`,
      });
    }

    return { masterPkId: matchedPk.id, action: updatedPk ? 'updated' : 'unchanged' };
  }

  const newPkPayload = buildNewMasterPkPayloadFromWorkspace(
    params.workspace,
    wsMembers,
    allPks,
    { kecamatan: params.kecamatanOverride }
  );

  const cleanCreatePayload: Record<string, any> = { ...newPkPayload };
  delete cleanCreatePayload.namaPK;
  delete cleanCreatePayload.status;
  delete cleanCreatePayload.masaKhidmat;
  delete cleanCreatePayload.nomor_sk;
  delete cleanCreatePayload.tgl_mulai_sk;
  delete cleanCreatePayload.tgl_berakhir_sk;
  const sanitizedCreatePayload = sanitizeMasterPkParentPayload(cleanCreatePayload);

  const createdRef = await addDoc(collection(db, MASTER_PK_COLLECTION), {
    ...sanitizedCreatePayload,
    createdAt: now,
    createdBy: params.actor.uid,
    updatedAt: now,
    updatedBy: params.actor.uid,
    lastSyncedAt: now,
  });

  await syncPeriodToSubcollection(createdRef.id).catch((err) => {
    console.warn('Save initial workspace PK period to subcollection notice:', err);
  });

  try {
    await updateDoc(doc(db, 'workspaces', params.workspace.id), {
      master_pk_id: createdRef.id,
      ...(newPkPayload.zona && !String(params.workspace.zona_koorzon || '').trim()
        ? { zona_koorzon: newPkPayload.zona }
        : {}),
      updated_at: now,
    });
  } catch (err) {
    console.warn('Backfill workspace master_pk_id after PK creation notice:', err);
  }

  await logWorkspaceAudit({
    workspaceId: params.workspace.id,
    workspaceName: params.workspace.nama_lembaga,
    actor: params.actor,
    roleWorkspace: params.roleWorkspace || 'PUBLISHER_SK',
    action: 'MASTER_PK_AUTO_CREATED',
    targetCollection: MASTER_PK_COLLECTION,
    targetId: createdRef.id,
    summary: `Mendaftarkan otomatis Komisariat "${newPkPayload.namaPk}" (${newPkPayload.pkId}) ke Database Master PK dari SP ${params.workspace.nomor_sk}.`,
  });

  return { masterPkId: createdRef.id, action: 'created' };
}

export async function syncSinglePkAndWorkspace(params: {
  pk: MasterPK | null;
  workspace: Workspace;
  actor: WorkspaceActorInfo;
  roleWorkspace?: string;
}): Promise<{ updatedPk: boolean; updatedWorkspace: boolean; createdPkId?: string | null }> {
  if (!params.pk) {
    const res = await ensureMasterPkSyncedForWorkspace({
      workspace: params.workspace,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'ADMIN_UTAMA',
      overwriteLeadership: true,
    });
    return {
      updatedPk: res.action === 'created' || res.action === 'updated',
      updatedWorkspace: res.action === 'created',
      createdPkId: res.masterPkId,
    };
  }

  const now = new Date().toISOString();
  let updatedPk = false;
  let updatedWorkspace = false;

  const memSnap = await getDocs(
    query(collection(db, 'workspace_members'), where('workspace_id', '==', params.workspace.id))
  );
  const wsMembers = memSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as WorkspaceMember));

  const pkPatch = buildMasterPkPatchFromWorkspace(params.pk, params.workspace, wsMembers);
  const cleanPatch = stripUndefinedDeep(sanitizeMasterPkParentPayload(pkPatch));

  if (Object.keys(cleanPatch).length > 0) {
    try {
      await updateDoc(
        doc(db, MASTER_PK_COLLECTION, params.pk.id),
        stripUndefinedDeep(
          sanitizeMasterPkParentPayload({
            ...cleanPatch,
            lastSyncedAt: now,
            updatedAt: now,
            updatedBy: params.actor.uid,
          })
        )
      );
      updatedPk = true;
    } catch (err) {
      console.warn('Direct Master PK sync skipped (requires admin/sekretaris permission):', err);
    }
  }

  const wsPatch = buildWorkspacePatchFromMasterPk(params.workspace, params.pk);
  if (Object.keys(wsPatch).length > 0) {
    try {
      await updateDoc(doc(db, 'workspaces', params.workspace.id), {
        ...wsPatch,
        updated_at: now,
      });
      updatedWorkspace = true;
    } catch (err) {
      console.warn('Direct Workspace PK sync skipped:', err);
    }
  }

  if (updatedPk || updatedWorkspace) {
    await logWorkspaceAudit({
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.nama_lembaga,
      actor: params.actor,
      roleWorkspace: params.roleWorkspace || 'ADMIN_UTAMA',
      action: 'PK_WORKSPACE_SYNCED',
      targetCollection: MASTER_PK_COLLECTION,
      targetId: params.pk.id,
      summary: `Menyinkronkan data Master PK "${params.pk.namaPk}" dengan Ruang Kerja PK "${params.workspace.nama_lembaga}".`,
    });
  }

  return { updatedPk, updatedWorkspace };
}


