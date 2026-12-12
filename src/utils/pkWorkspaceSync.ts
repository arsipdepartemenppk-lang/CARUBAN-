import {
  isDefaultCirebonPlaceholder,
  isValidLatLng,
} from './coordinateSync';
import { resolveEffectiveWorkspaceSkDates } from './pedomanIpnuIppnu';
import { getSkCountdownInfo } from './timestampUtils';
import { isNonCadrePatronPosition } from './workspaceRosterUtils';
import type { MasterPK } from '../services/pkService';
import type { Workspace, WorkspaceMember } from '../types/workspace';

export interface PkCompletenessReport {
  score: number;
  completedCount: number;
  totalCount: number;
  missingMasterFields: string[];
  missingWorkspaceFields: string[];
  statusLabel: 'Lengkap' | 'Perlu Dilengkapi' | 'Kritis';
}

export function normalizePkEntityName(name?: string | null): string {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/\b(pimpinan\s+komisariat|komisariat)\b/gi, ' ')
    .replace(/\b(ipnu|ippnu|pk)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchPkToWorkspace(
  pk: Pick<MasterPK, 'id' | 'namaPK' | 'organisasi' | 'workspace_id'>,
  workspaces: Workspace[]
): Workspace | null {
  if (!Array.isArray(workspaces) || workspaces.length === 0) return null;

  // 1. Explicit link by workspace_id or master_pk_id
  const directMatch = workspaces.find(
    (ws) =>
      (pk.workspace_id && ws.id === pk.workspace_id) ||
      (ws.master_pk_id && pk.id && ws.master_pk_id === pk.id)
  );
  if (directMatch) return directMatch;

  // 2. Normalized institution name + banom match among PK workspaces
  const pkNorm = normalizePkEntityName(pk.namaPK);
  if (!pkNorm) return null;

  const pkBanom = (pk.organisasi || 'IPNU').toUpperCase();
  const candidates = workspaces.filter((ws) => {
    if (ws.tingkatan !== 'PK') return false;
    if ((ws.banom || '').toUpperCase() !== pkBanom) return false;
    const wsNorm = normalizePkEntityName(ws.nama_lembaga);
    if (!wsNorm) return false;
    if (wsNorm === pkNorm) return true;
    if (pkNorm.length >= 6 && wsNorm.length >= 6) {
      return wsNorm.includes(pkNorm) || pkNorm.includes(wsNorm);
    }
    return false;
  });

  if (candidates.length === 0) return null;

  const statusOrder: Record<string, number> = {
    active: 0,
    pending: 1,
    expired: 2,
    rejected: 3,
  };

  return [...candidates].sort((a, b) => {
    const sDiff = (statusOrder[a.status_sk] ?? 9) - (statusOrder[b.status_sk] ?? 9);
    if (sDiff !== 0) return sDiff;
    return String(b.updated_at || b.created_at || '').localeCompare(
      String(a.updated_at || a.created_at || '')
    );
  })[0];
}

export function matchWorkspaceToPk(
  workspace: Pick<Workspace, 'id' | 'tingkatan' | 'banom' | 'nama_lembaga' | 'master_pk_id'>,
  pks: MasterPK[]
): MasterPK | null {
  if (!workspace || workspace.tingkatan !== 'PK' || !Array.isArray(pks) || pks.length === 0) {
    return null;
  }

  const direct = pks.find(
    (pk) =>
      (workspace.master_pk_id && pk.id === workspace.master_pk_id) ||
      (pk.workspace_id && pk.workspace_id === workspace.id)
  );
  if (direct) return direct;

  const wsNorm = normalizePkEntityName(workspace.nama_lembaga);
  if (!wsNorm) return null;
  const wsBanom = (workspace.banom || 'IPNU').toUpperCase();

  return (
    pks.find((pk) => {
      if ((pk.organisasi || 'IPNU').toUpperCase() !== wsBanom) return false;
      const pkNorm = normalizePkEntityName(pk.namaPK);
      if (!pkNorm) return false;
      if (pkNorm === wsNorm) return true;
      if (wsNorm.length >= 6 && pkNorm.length >= 6) {
        return pkNorm.includes(wsNorm) || wsNorm.includes(pkNorm);
      }
      return false;
    }) || null
  );
}

export function evaluatePkCompleteness(
  pk: Partial<MasterPK>,
  linkedWorkspace?: Workspace | null
): PkCompletenessReport {
  const missingMasterFields: string[] = [];
  const missingWorkspaceFields: string[] = [];

  const checkMaster = (ok: boolean, label: string) => {
    if (!ok) missingMasterFields.push(label);
    return ok;
  };

  const masterChecks = [
    checkMaster(Boolean(String(pk.namaKetua || '').trim()), 'Nama Ketua PK'),
    checkMaster(Boolean(String(pk.noHp || '').trim()), 'No. WhatsApp / HP'),
    checkMaster(Boolean(String(pk.namaSekretaris || '').trim()), 'Nama Sekretaris PK'),
    checkMaster(Boolean(String(pk.emailKomisariat || '').trim()), 'Email Komisariat'),
    checkMaster(Boolean(String(pk.namaPembina || '').trim()), 'Pembina / Kepala Sekolah'),
    checkMaster(Boolean(String(pk.kecamatan || '').trim()), 'Kecamatan'),
    checkMaster(Boolean(String(pk.alamat || '').trim()), 'Alamat Sekretariat'),
    checkMaster(
      isValidLatLng(pk.lat, pk.lng) && !isDefaultCirebonPlaceholder(pk.lat, pk.lng),
      'Koordinat GPS Presisi'
    ),
    checkMaster(Number(pk.jumlahAnggota || 0) > 0, 'Data Anggota (> 0 Kader)'),
  ];

  const hasWorkspaceSk = Boolean(linkedWorkspace && linkedWorkspace.status_sk === 'active');
  if (!linkedWorkspace) {
    missingWorkspaceFields.push('Belum terbit SK / Ruang Kerja PK');
  } else if (linkedWorkspace.status_sk !== 'active') {
    missingWorkspaceFields.push(`Status SK Workspace: ${linkedWorkspace.status_sk}`);
  }

  const hasSkPdf = Boolean(linkedWorkspace?.sk_file_url);
  if (!hasSkPdf) {
    missingWorkspaceFields.push('Berkas PDF SK belum diunggah');
  }

  let hasValidCountdown = false;
  if (linkedWorkspace) {
    const resolved = resolveEffectiveWorkspaceSkDates({
      tglMulaiSk: linkedWorkspace.tgl_mulai_sk,
      tglBerakhirSk: linkedWorkspace.tgl_berakhir_sk,
      tingkatan: linkedWorkspace.tingkatan,
    });
    const countdown = getSkCountdownInfo(resolved.effectiveEndDate);
    hasValidCountdown = countdown.status !== 'expired';
    if (!hasValidCountdown) {
      missingWorkspaceFields.push('Masa berlaku SK sudah kedaluwarsa');
    }
  } else {
    missingWorkspaceFields.push('Masa khidmat SK belum tercatat');
  }

  const totalCount = masterChecks.length + 3;
  const completedCount =
    masterChecks.filter(Boolean).length +
    (hasWorkspaceSk ? 1 : 0) +
    (hasSkPdf ? 1 : 0) +
    (hasValidCountdown ? 1 : 0);

  const score = Math.round((completedCount / totalCount) * 100);
  const statusLabel: PkCompletenessReport['statusLabel'] =
    score >= 85 ? 'Lengkap' : score >= 55 ? 'Perlu Dilengkapi' : 'Kritis';

  return {
    score,
    completedCount,
    totalCount,
    missingMasterFields,
    missingWorkspaceFields,
    statusLabel,
  };
}

export function extractPkLeadershipFromWorkspaceMembers(
  members: WorkspaceMember[]
): {
  namaKetua?: string;
  namaSekretaris?: string;
  namaPembina?: string;
} {
  const active = (members || []).filter((m) => m && m.is_active !== false);
  const ketua = active.find(
    (m) =>
      m.role_workspace === 'VALIDATOR_KETUA' ||
      /^\s*ketua\s*$/i.test(m.jabatan || '')
  );
  const sekretaris = active.find(
    (m) =>
      m.role_workspace === 'WAKIL_ADMIN' ||
      /\bsekretaris\b/i.test(m.jabatan || '') && !/wakil\s+sekretaris/i.test(m.jabatan || '')
  );
  const pembina = active.find((m) =>
    isNonCadrePatronPosition(m.jabatan, m.unit_bidang)
  );

  return {
    ...(ketua?.nama ? { namaKetua: ketua.nama.trim() } : {}),
    ...(sekretaris?.nama ? { namaSekretaris: sekretaris.nama.trim() } : {}),
    ...(pembina?.nama ? { namaPembina: pembina.nama.trim() } : {}),
  };
}

export function buildMasterPkPatchFromWorkspace(
  pk: Partial<MasterPK>,
  workspace: Workspace,
  workspaceMembers?: WorkspaceMember[]
): Partial<MasterPK> {
  const resolved = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: workspace.tgl_mulai_sk,
    tglBerakhirSk: workspace.tgl_berakhir_sk,
    tingkatan: workspace.tingkatan,
  });

  const patch: Partial<MasterPK> = {};

  if (pk.workspace_id !== workspace.id) patch.workspace_id = workspace.id;
  if (workspace.nomor_sk && pk.nomor_sk !== workspace.nomor_sk) {
    patch.nomor_sk = workspace.nomor_sk;
  }
  if (workspace.status_sk && pk.status_sk !== workspace.status_sk) {
    patch.status_sk = workspace.status_sk;
  }
  if (resolved.tglMulaiSk && pk.tgl_mulai_sk !== resolved.tglMulaiSk) {
    patch.tgl_mulai_sk = resolved.tglMulaiSk;
  }
  if (resolved.effectiveEndDate && pk.tgl_berakhir_sk !== resolved.effectiveEndDate) {
    patch.tgl_berakhir_sk = resolved.effectiveEndDate;
  }

  if (!String(pk.zona || '').trim() && workspace.zona_koorzon) {
    patch.zona = workspace.zona_koorzon;
  }
  if (!String(pk.alamat || '').trim() && workspace.koordinat_gps?.alamat) {
    patch.alamat = workspace.koordinat_gps.alamat;
  }
  if (
    (!isValidLatLng(pk.lat, pk.lng) || isDefaultCirebonPlaceholder(pk.lat, pk.lng)) &&
    isValidLatLng(workspace.koordinat_gps?.lat, workspace.koordinat_gps?.lng) &&
    !isDefaultCirebonPlaceholder(workspace.koordinat_gps?.lat, workspace.koordinat_gps?.lng)
  ) {
    patch.lat = workspace.koordinat_gps.lat;
    patch.lng = workspace.koordinat_gps.lng;
  }

  if (workspaceMembers && workspaceMembers.length > 0) {
    const roles = extractPkLeadershipFromWorkspaceMembers(workspaceMembers);
    if (!String(pk.namaKetua || '').trim() && roles.namaKetua) {
      patch.namaKetua = roles.namaKetua;
    }
    if (!String(pk.namaSekretaris || '').trim() && roles.namaSekretaris) {
      patch.namaSekretaris = roles.namaSekretaris;
    }
    if (!String(pk.namaPembina || '').trim() && roles.namaPembina) {
      patch.namaPembina = roles.namaPembina;
    }
  }

  return patch;
}

export function buildWorkspacePatchFromMasterPk(
  workspace: Workspace,
  pk: MasterPK
): Partial<Pick<Workspace, 'master_pk_id' | 'zona_koorzon' | 'koordinat_gps'>> {
  const patch: Partial<Pick<Workspace, 'master_pk_id' | 'zona_koorzon' | 'koordinat_gps'>> = {};

  if (pk.id && workspace.master_pk_id !== pk.id) {
    patch.master_pk_id = pk.id;
  }
  if (!String(workspace.zona_koorzon || '').trim() && pk.zona) {
    patch.zona_koorzon = pk.zona;
  }

  const wsAddrMissing = !String(workspace.koordinat_gps?.alamat || '').trim();
  const wsCoordsPlaceholder =
    !isValidLatLng(workspace.koordinat_gps?.lat, workspace.koordinat_gps?.lng) ||
    isDefaultCirebonPlaceholder(workspace.koordinat_gps?.lat, workspace.koordinat_gps?.lng);
  const pkCoordsValid =
    isValidLatLng(pk.lat, pk.lng) && !isDefaultCirebonPlaceholder(pk.lat, pk.lng);

  if ((wsAddrMissing && pk.alamat) || (wsCoordsPlaceholder && pkCoordsValid)) {
    patch.koordinat_gps = {
      lat:
        wsCoordsPlaceholder && pkCoordsValid
          ? Number(pk.lat)
          : Number(workspace.koordinat_gps?.lat ?? pk.lat ?? -6.7076),
      lng:
        wsCoordsPlaceholder && pkCoordsValid
          ? Number(pk.lng)
          : Number(workspace.koordinat_gps?.lng ?? pk.lng ?? 108.5048),
      alamat:
        String(workspace.koordinat_gps?.alamat || '').trim() ||
        String(pk.alamat || '').trim(),
    };
  }

  return patch;
}
