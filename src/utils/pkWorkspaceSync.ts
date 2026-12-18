import {
  isDefaultCirebonPlaceholder,
  isValidLatLng,
  resolveEntityCoordinates,
} from './coordinateSync';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { resolveEffectiveWorkspaceSkDates } from './pedomanIpnuIppnu';
import { getSkCountdownInfo } from './timestampUtils';
import { isNonCadrePatronPosition } from './workspaceRosterUtils';
import type { MasterPK } from '../services/pkService';
import {
  computeMasterPkStatusAktif,
  formatPacInduk,
  inferJenisLembaga,
  mapStatusAktifToLegacyStatus,
} from './masterPkUtils';
import type {
  Workspace,
  WorkspaceMember,
  WorkspaceSkSummaryMember,
} from '../types/workspace';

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

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function inferKecamatanAndKoorzonFromWorkspace(params: {
  banom?: 'IPNU' | 'IPPNU' | string;
  nama_lembaga?: string;
  alamat?: string;
  zona_koorzon?: string;
  covered_kecamatan?: string[];
  explicitKecamatan?: string;
}): { kecamatan: string; zona: string; koorzon: string } {
  const org = String(params.banom || '').toUpperCase() === 'IPPNU' ? 'IPPNU' : 'IPNU';
  const zones = org === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;

  const findZoneByKecamatan = (rawKec: string) => {
    const clean = rawKec.trim().toLowerCase();
    if (!clean) return null;
    for (const z of zones) {
      const exact = z.kecamatan.find((k) => k.toLowerCase() === clean);
      if (exact) return { kecamatan: exact, zona: z.zona, koorzon: z.koorzon };
    }
    return null;
  };

  if (params.explicitKecamatan) {
    const matched = findZoneByKecamatan(params.explicitKecamatan);
    if (matched) return matched;
    const zoneMatch = zones.find(
      (z) => z.zona.toLowerCase() === String(params.zona_koorzon || '').trim().toLowerCase()
    );
    return {
      kecamatan: params.explicitKecamatan.trim(),
      zona: zoneMatch?.zona || params.zona_koorzon || 'Zona 1',
      koorzon: zoneMatch?.koorzon || zones[0]?.koorzon || 'Koorzon 1',
    };
  }

  // Prefer scanning the declared zone first, then fallback to all zones (longest kecamatan names first)
  const preferredZone = zones.find(
    (z) => z.zona.toLowerCase() === String(params.zona_koorzon || '').trim().toLowerCase()
  );
  const orderedZones = preferredZone
    ? [preferredZone, ...zones.filter((z) => z.zona !== preferredZone.zona)]
    : zones;

  const searchable = `${params.alamat || ''} ${params.nama_lembaga || ''}`.toLowerCase();
  if (searchable.trim()) {
    for (const z of orderedZones) {
      const sortedKec = [...z.kecamatan].sort((a, b) => b.length - a.length);
      for (const kec of sortedKec) {
        const regex = new RegExp(`\\b${escapeRegExp(kec.toLowerCase())}\\b`, 'i');
        if (regex.test(searchable)) {
          return {
            kecamatan: kec,
            zona: preferredZone?.zona || z.zona,
            koorzon: preferredZone?.koorzon || z.koorzon,
          };
        }
      }
    }
  }

  if (Array.isArray(params.covered_kecamatan) && params.covered_kecamatan.length === 1) {
    const singleMatched = findZoneByKecamatan(params.covered_kecamatan[0]);
    if (singleMatched) return singleMatched;
  }

  if (preferredZone) {
    return {
      kecamatan: '',
      zona: preferredZone.zona,
      koorzon: preferredZone.koorzon,
    };
  }

  return {
    kecamatan: '',
    zona: String(params.zona_koorzon || '').trim() || 'Zona 1',
    koorzon: zones[0]?.koorzon || 'Koorzon 1',
  };
}

export function generateFormattedPkId(
  namaPK: string,
  zona: string,
  existingPks: Array<Pick<MasterPK, 'zona' | 'pkId'>> = []
): string {
  const targetZona = (zona || 'Zona 1').trim();
  const inZone = existingPks.filter(
    (p) => String(p.zona || '').trim().toLowerCase() === targetZona.toLowerCase()
  );
  const existingIds = new Set(inZone.map((p) => String(p.pkId || '').toUpperCase()));
  const cleanNama =
    (namaPK || 'KOMISARIAT').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 48) ||
    'KOMISARIAT';
  const cleanZona =
    targetZona.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'ZONA1';

  let counter = inZone.length + 1;
  let candidate = `${cleanNama}_${cleanZona}_${String(counter).padStart(3, '0')}`;
  while (existingIds.has(candidate.toUpperCase())) {
    counter += 1;
    candidate = `${cleanNama}_${cleanZona}_${String(counter).padStart(3, '0')}`;
  }
  return candidate;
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
  members: Array<
    Pick<WorkspaceMember, 'nama' | 'jabatan' | 'unit_bidang'> & {
      role_workspace?: WorkspaceMember['role_workspace'];
      is_active?: boolean;
    }
  >,
  fallbackSummary?: WorkspaceSkSummaryMember[]
): {
  namaKetua?: string;
  namaSekretaris?: string;
  namaPembina?: string;
} {
  const sourceList =
    Array.isArray(members) && members.length > 0
      ? members.filter((m) => m && m.is_active !== false)
      : Array.isArray(fallbackSummary)
        ? fallbackSummary
        : [];

  const ketua = sourceList.find(
    (m) =>
      ('role_workspace' in m && m.role_workspace === 'VALIDATOR_KETUA') ||
      (/^\s*ketua\b/i.test(m.jabatan || '') && !/wakil\s+ketua/i.test(m.jabatan || ''))
  );
  const sekretaris = sourceList.find(
    (m) =>
      ('role_workspace' in m && m.role_workspace === 'WAKIL_ADMIN') ||
      (/\bsekretaris\b/i.test(m.jabatan || '') && !/wakil\s+sekretaris/i.test(m.jabatan || ''))
  );
  const pembina = sourceList.find((m) =>
    isNonCadrePatronPosition(m.jabatan, m.unit_bidang)
  );

  return {
    ...(ketua?.nama ? { namaKetua: ketua.nama.trim() } : {}),
    ...(sekretaris?.nama ? { namaSekretaris: sekretaris.nama.trim() } : {}),
    ...(pembina?.nama ? { namaPembina: pembina.nama.trim() } : {}),
  };
}

export function buildNewMasterPkPayloadFromWorkspace(
  workspace: Workspace,
  workspaceMembers: WorkspaceMember[],
  existingPks: Array<Pick<MasterPK, 'zona' | 'pkId'>> = [],
  overrides?: { kecamatan?: string }
): Omit<MasterPK, 'id'> {
  const resolvedDates = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: workspace.tgl_mulai_sk,
    tglBerakhirSk: workspace.tgl_berakhir_sk,
    tingkatan: workspace.tingkatan,
  });

  const organisasi: 'IPNU' | 'IPPNU' =
    workspace.banom === 'IPPNU' ? 'IPPNU' : 'IPNU';

  const geoInfo = inferKecamatanAndKoorzonFromWorkspace({
    banom: organisasi,
    nama_lembaga: workspace.nama_lembaga,
    alamat: workspace.koordinat_gps?.alamat,
    zona_koorzon: workspace.zona_koorzon,
    covered_kecamatan: workspace.covered_kecamatan,
    explicitKecamatan: overrides?.kecamatan,
  });

  const resolvedCoords = resolveEntityCoordinates({
    primaryLat: workspace.koordinat_gps?.lat,
    primaryLng: workspace.koordinat_gps?.lng,
    kecamatan: geoInfo.kecamatan,
    alamat: workspace.koordinat_gps?.alamat || '',
    organisasi,
  });

  const roles = extractPkLeadershipFromWorkspaceMembers(
    workspaceMembers,
    workspace.sk_susunan_ringkas
  );

  const namaPK = (workspace.nama_lembaga || 'Pimpinan Komisariat').trim().slice(0, 200);
  const pkId = generateFormattedPkId(namaPK, geoInfo.zona, existingPks);
  const tglMulai = resolvedDates.tglMulaiSk || workspace.tgl_mulai_sk || '';
  const tglBerakhir = resolvedDates.effectiveEndDate || workspace.tgl_berakhir_sk || '';
  const startYear = tglMulai ? tglMulai.slice(0, 4) : '';
  const endYear = tglBerakhir ? tglBerakhir.slice(0, 4) : '';
  const periodeTerakhir = startYear && endYear ? `${startYear}-${endYear}` : '';
  const statusAktif = computeMasterPkStatusAktif(tglBerakhir, periodeTerakhir);
  const nomorSp = String(workspace.nomor_sk || '-').trim() || '-';
  const fileSpUrl = String(workspace.sk_file_url || '').trim();

  return {
    pkId,
    namaPk: namaPK,
    namaPK,
    jenisLembaga: inferJenisLembaga(namaPK),
    organisasi,
    kecamatan: geoInfo.kecamatan,
    pacInduk: formatPacInduk(geoInfo.kecamatan, organisasi),
    zona: geoInfo.zona,
    koorzon: geoInfo.koorzon,
    periodeTerakhir,
    nomorSpTerakhir: nomorSp,
    tanggalMulaiTerakhir: tglMulai,
    tanggalBerakhirTerakhir: tglBerakhir,
    statusAktif,
    statusArsipTerakhir: fileSpUrl || nomorSp !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus',
    fileSpUrl,
    fileLampiranUrl: fileSpUrl,
    status: mapStatusAktifToLegacyStatus(statusAktif),
    alamat: String(workspace.koordinat_gps?.alamat || '').trim(),
    lat: resolvedCoords.lat,
    lng: resolvedCoords.lng,
    namaKetua: roles.namaKetua || '',
    namaSekretaris: roles.namaSekretaris || '',
    namaPembina: roles.namaPembina || '',
    noHp: '',
    emailKomisariat: '',
    tanggalBerdiri:
      tglMulai ||
      new Date().toISOString().slice(0, 10),
    jumlahAnggota: 0,
    statusVisitasi: 'Unvisited',
    priority: 'Medium',
    taskType: 'Regular Visit',
    workspace_id: workspace.id,
    nomor_sk: nomorSp,
    status_sk: statusAktif === 'Perlu Revitalisasi' ? 'expired' : workspace.status_sk,
    tgl_mulai_sk: tglMulai,
    tgl_berakhir_sk: tglBerakhir,
  };
}

export function buildMasterPkPatchFromWorkspace(
  pk: Partial<MasterPK>,
  workspace: Workspace,
  workspaceMembers?: WorkspaceMember[],
  options?: {
    overwriteLeadership?: boolean;
    overwriteStatus?: boolean;
    kecamatanOverride?: string;
  }
): Partial<MasterPK> {
  const resolved = resolveEffectiveWorkspaceSkDates({
    tglMulaiSk: workspace.tgl_mulai_sk,
    tglBerakhirSk: workspace.tgl_berakhir_sk,
    tingkatan: workspace.tingkatan,
  });

  const patch: Partial<MasterPK> = {};

  if (pk.workspace_id !== workspace.id) patch.workspace_id = workspace.id;
  if (workspace.nomor_sk && pk.nomorSpTerakhir !== workspace.nomor_sk) {
    patch.nomorSpTerakhir = workspace.nomor_sk;
    patch.nomor_sk = workspace.nomor_sk;
  }
  if (workspace.status_sk && pk.status_sk !== workspace.status_sk) {
    patch.status_sk = workspace.status_sk;
  }
  if (resolved.tglMulaiSk && pk.tanggalMulaiTerakhir !== resolved.tglMulaiSk) {
    patch.tanggalMulaiTerakhir = resolved.tglMulaiSk;
    patch.tgl_mulai_sk = resolved.tglMulaiSk;
  }
  if (resolved.effectiveEndDate && pk.tanggalBerakhirTerakhir !== resolved.effectiveEndDate) {
    patch.tanggalBerakhirTerakhir = resolved.effectiveEndDate;
    patch.tgl_berakhir_sk = resolved.effectiveEndDate;
  }
  if (workspace.sk_file_url && pk.fileSpUrl !== workspace.sk_file_url) {
    patch.fileSpUrl = workspace.sk_file_url;
    patch.fileLampiranUrl = workspace.sk_file_url;
    patch.statusArsipTerakhir = 'SK Lengkap';
  }
  const effectiveStart = resolved.tglMulaiSk || workspace.tgl_mulai_sk || pk.tanggalMulaiTerakhir || '';
  const effectiveEnd = resolved.effectiveEndDate || workspace.tgl_berakhir_sk || pk.tanggalBerakhirTerakhir || '';
  const computedMk =
    effectiveStart && effectiveEnd ? `${effectiveStart.slice(0, 4)}-${effectiveEnd.slice(0, 4)}` : pk.periodeTerakhir;
  if (computedMk && pk.periodeTerakhir !== computedMk) {
    patch.periodeTerakhir = computedMk;
  }

  const nextStatusAktif = computeMasterPkStatusAktif(effectiveEnd, computedMk);
  const nextLegacyStatus = mapStatusAktifToLegacyStatus(nextStatusAktif);
  if (workspace.status_sk === 'active') {
    if (pk.statusAktif !== nextStatusAktif) {
      patch.statusAktif = nextStatusAktif;
    }
    if (pk.status !== nextLegacyStatus) {
      patch.status = nextLegacyStatus;
    }
  } else if (
    options?.overwriteStatus &&
    (workspace.status_sk === 'expired' || workspace.status_sk === 'rejected')
  ) {
    if (pk.statusAktif !== 'Perlu Revitalisasi') {
      patch.statusAktif = 'Perlu Revitalisasi';
    }
    if (pk.status !== 'Non Aktif') {
      patch.status = 'Non Aktif';
    }
  }

  if (!String(pk.kecamatan || '').trim()) {
    const geo = inferKecamatanAndKoorzonFromWorkspace({
      banom: workspace.banom,
      nama_lembaga: workspace.nama_lembaga,
      alamat: workspace.koordinat_gps?.alamat || pk.alamat,
      zona_koorzon: workspace.zona_koorzon || pk.zona,
      covered_kecamatan: workspace.covered_kecamatan,
      explicitKecamatan: options?.kecamatanOverride,
    });
    if (geo.kecamatan) {
      patch.kecamatan = geo.kecamatan;
      patch.pacInduk = formatPacInduk(geo.kecamatan, workspace.banom);
    }
    if (!String(pk.zona || '').trim() && geo.zona) patch.zona = geo.zona;
    if (!String(pk.koorzon || '').trim() && geo.koorzon) patch.koorzon = geo.koorzon;
  }

  if (!String(pk.zona || '').trim() && !patch.zona && workspace.zona_koorzon) {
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

  const hasMembersOrSummary =
    (workspaceMembers && workspaceMembers.length > 0) ||
    (workspace.sk_susunan_ringkas && workspace.sk_susunan_ringkas.length > 0);
  if (hasMembersOrSummary) {
    const roles = extractPkLeadershipFromWorkspaceMembers(
      workspaceMembers || [],
      workspace.sk_susunan_ringkas
    );
    const force = Boolean(options?.overwriteLeadership);
    if (roles.namaKetua && (force || !String(pk.namaKetua || '').trim()) && pk.namaKetua !== roles.namaKetua) {
      patch.namaKetua = roles.namaKetua;
    }
    if (
      roles.namaSekretaris &&
      (force || !String(pk.namaSekretaris || '').trim()) &&
      pk.namaSekretaris !== roles.namaSekretaris
    ) {
      patch.namaSekretaris = roles.namaSekretaris;
    }
    if (
      roles.namaPembina &&
      (force || !String(pk.namaPembina || '').trim()) &&
      pk.namaPembina !== roles.namaPembina
    ) {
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
