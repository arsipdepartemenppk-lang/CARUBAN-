import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { IPNU_ZONES, IPPNU_ZONES } from '../constants/zones';
import { isValidLatLng, resolveEntityCoordinates } from '../utils/coordinateSync';
import { handleFirestoreError, OperationType } from '../utils/firebaseUtils';
import {
  BatchedWriteOp,
  commitBatchedWrites,
  makeDocRef,
  stripUndefinedDeep,
} from '../utils/firestoreBatch';
import { Workspace } from '../types/workspace';
import {
  buildPeriodeDocId,
  comparePeriodesDesc,
  computeMasterPkStatusAktif,
  EMPTY_MASTER_PK_STRUKTUR,
  extractBphLeadersFromGrouped,
  filterValidPkStrukturItems,
  flatStrukturToGrouped,
  formatPacInduk,
  groupedStrukturToFlat,
  inferJenisLembaga,
  isKonsideranOrNoiseStrukturEntry,
  isPengesahanOnlyRecord,
  JenisLembaga,
  KelengkapanArsipSk,
  mapStatusAktifToLegacyStatus,
  MasterPkPeriode,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  normalizeInstitutionMatchKey,
  PkStrukturItem,
  sanitizeGroupedStruktur,
  sanitizeMasterPkParentPayload,
  sanitizeMasterPkPeriodePayload,
} from '../utils/masterPkUtils';
import { syncStrukturToMemberHistory } from '../utils/memberHistorySync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { matchPkToWorkspace } from '../utils/pkWorkspaceSync';
import { decryptData, encryptData } from '../utils/securityEncryption';

export type {
  JenisLembaga,
  KelengkapanArsipSk,
  MasterPkPeriode,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  PkStrukturItem,
};

export interface MasterPK {
  id: string;
  pkId: string;
  // Canonical new schema fields
  namaPk: string;
  jenisLembaga: JenisLembaga;
  kecamatan: string;
  pacInduk: string;
  zona: string;
  periodeTerakhir: string;
  nomorSpTerakhir: string;
  tanggalMulaiTerakhir: string;
  tanggalBerakhirTerakhir: string;
  statusAktif: MasterPkStatusAktif;
  statusArsipTerakhir: KelengkapanArsipSk;
  // Operational & backward-compatible fields
  namaPK: string;
  alamat: string;
  koorzon: string;
  status: 'Aktif' | 'Non Aktif' | 'Vakum';
  organisasi: 'IPNU' | 'IPPNU';
  namaKetua: string;
  noHp: string;
  emailKomisariat: string;
  tanggalBerdiri: string;
  jumlahAnggota: number;
  jumlahKunjungan?: number;
  statusVisitasi: 'Visitasi' | 'Unvisited';
  priority: 'High' | 'Medium' | 'Low';
  taskType: 'Regular Visit' | 'Special Task';
  excellentRating?: number;
  lat?: number;
  lng?: number;
  logoUrl?: string;
  workspace_id?: string;
  nomor_sk?: string;
  status_sk?: string;
  tgl_mulai_sk?: string;
  tgl_berakhir_sk?: string;
  masaKhidmat?: string;
  namaPembina?: string;
  namaSekretaris?: string;
  strukturKepengurusan?: PkStrukturItem[];
  struktur?: MasterPkStrukturGrouped;
  driveFileId?: string;
  driveFileName?: string;
  driveFileUrl?: string;
  fileSpUrl?: string;
  fileLampiranUrl?: string;
  periodesCount?: number;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export const COLLECTION_NAME = 'master_pk';
export const LEGACY_PKS_COLLECTION = 'pks';

function inferKoorzonFromZona(zona?: string, organisasi: 'IPNU' | 'IPPNU' = 'IPNU'): string {
  const zones = organisasi === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
  const matched = zones.find(
    (z) => z.zona.toLowerCase() === String(zona || '').trim().toLowerCase()
  );
  return matched?.koorzon || 'Koorzon 1';
}

function inferZonaForBanomKecamatan(
  kecamatan: string,
  organisasi: 'IPNU' | 'IPPNU',
  fallbackZona: string
): string {
  const norm = kecamatan.toLowerCase().replace(/[^a-z]/g, '');
  if (norm) {
    const zones = organisasi === 'IPPNU' ? IPPNU_ZONES : IPNU_ZONES;
    const matched = zones.find((z) =>
      z.kecamatan.some((k) => {
        const kn = k.toLowerCase().replace(/[^a-z]/g, '');
        return kn === norm || norm.includes(kn) || kn.includes(norm);
      })
    );
    if (matched) return matched.zona;
  }
  return fallbackZona || 'Zona 1';
}

export function resolveEffectiveMasterPkOrganisasi(raw: Record<string, any>): {
  organisasi: 'IPNU' | 'IPPNU';
  wasCorrectedFromPac: boolean;
} {
  const rawOrg = String(raw.organisasi ?? raw.banom ?? '').trim().toUpperCase();
  const rawPac = String(raw.pacInduk || '').trim();
  const rawNama = String(raw.namaPk || raw.namaPK || '').trim();

  if (rawOrg === 'IPPNU' || /\bIPPNU\b/i.test(rawOrg)) {
    return { organisasi: 'IPPNU', wasCorrectedFromPac: false };
  }
  // If explicitly labeled IPNU yet PAC Induk is unequivocally PAC IPPNU (and PK name doesn't say IPNU),
  // correct the misclassified record so IPPNU filtering and duplicate consolidation work accurately.
  if (
    /\bIPPNU\b/i.test(rawPac) &&
    !/\bIPNU\b/i.test(rawPac) &&
    !/\bIPNU\b/i.test(rawNama)
  ) {
    return { organisasi: 'IPPNU', wasCorrectedFromPac: true };
  }
  return { organisasi: 'IPNU', wasCorrectedFromPac: false };
}

export function mapMasterPkDoc(id: string, raw: Record<string, any>): MasterPK {
  const namaPk = String(raw.namaPk || raw.namaPK || '').trim();
  const { organisasi, wasCorrectedFromPac } = resolveEffectiveMasterPkOrganisasi(raw);
  const kecamatan = String(raw.kecamatan || '').trim();
  const rawZona = String(raw.zona || 'Zona 1').trim() || 'Zona 1';
  const zona = wasCorrectedFromPac
    ? inferZonaForBanomKecamatan(kecamatan, organisasi, rawZona)
    : rawZona;
  const pacInduk = String(raw.pacInduk || formatPacInduk(kecamatan, organisasi)).trim();
  const jenisLembaga: JenisLembaga = (['Sekolah', 'Madrasah', 'Pondok Pesantren', 'Perguruan Tinggi'].includes(
    raw.jenisLembaga
  )
    ? raw.jenisLembaga
    : inferJenisLembaga(namaPk)) as JenisLembaga;

  const periodeTerakhir = String(raw.periodeTerakhir || raw.masaKhidmat || '').trim();
  const nomorSpTerakhir = String(raw.nomorSpTerakhir || raw.nomor_sk || '-').trim() || '-';
  const tanggalMulaiTerakhir = String(raw.tanggalMulaiTerakhir || raw.tgl_mulai_sk || '').trim();
  const tanggalBerakhirTerakhir = String(
    raw.tanggalBerakhirTerakhir || raw.tgl_berakhir_sk || ''
  ).trim();

  const statusAktif: MasterPkStatusAktif =
    tanggalBerakhirTerakhir || periodeTerakhir
      ? computeMasterPkStatusAktif(tanggalBerakhirTerakhir, periodeTerakhir)
      : raw.statusAktif === 'Aktif' ||
          raw.statusAktif === 'Masa Tenggang' ||
          raw.statusAktif === 'Perlu Revitalisasi'
        ? raw.statusAktif
        : raw.status === 'Aktif'
          ? 'Aktif'
          : raw.status === 'Vakum'
            ? 'Masa Tenggang'
            : 'Perlu Revitalisasi';

  const legacyStatus = mapStatusAktifToLegacyStatus(statusAktif);

  const fileSpUrl = String(
    raw.fileSpUrl || (nomorSpTerakhir !== '-' && raw.driveFileUrl ? raw.driveFileUrl : '')
  ).trim();
  const fileLampiranUrl = String(raw.fileLampiranUrl || raw.driveFileUrl || '').trim();

  const statusArsipTerakhir: KelengkapanArsipSk =
    raw.statusArsipTerakhir === 'SK Lengkap' || raw.statusArsipTerakhir === 'Arsip Susunan Pengurus'
      ? raw.statusArsipTerakhir
      : fileSpUrl || (nomorSpTerakhir && nomorSpTerakhir !== '-')
        ? 'SK Lengkap'
        : 'Arsip Susunan Pengurus';

  const groupedStruktur: MasterPkStrukturGrouped = sanitizeGroupedStruktur(
    raw.struktur
      ? {
          pelindung: Array.isArray(raw.struktur.pelindung) ? raw.struktur.pelindung : [],
          dewanPembina: Array.isArray(raw.struktur.dewanPembina) ? raw.struktur.dewanPembina : [],
          bph: Array.isArray(raw.struktur.bph) ? raw.struktur.bph : [],
          departemen: Array.isArray(raw.struktur.departemen) ? raw.struktur.departemen : [],
          lembaga: Array.isArray(raw.struktur.lembaga) ? raw.struktur.lembaga : [],
        }
      : flatStrukturToGrouped(Array.isArray(raw.strukturKepengurusan) ? raw.strukturKepengurusan : [])
  );

  const flatFromRaw =
    Array.isArray(raw.strukturKepengurusan) && raw.strukturKepengurusan.length > 0
      ? filterValidPkStrukturItems(raw.strukturKepengurusan as PkStrukturItem[])
      : [];
  const flatStruktur =
    flatFromRaw.length > 0 ? flatFromRaw : groupedStrukturToFlat(groupedStruktur);

  const leaders = extractBphLeadersFromGrouped(groupedStruktur);

  return {
    id,
    pkId: String(raw.pkId || '').trim(),
    namaPk,
    namaPK: namaPk,
    jenisLembaga,
    kecamatan,
    pacInduk,
    zona,
    koorzon: String(
      (wasCorrectedFromPac ? inferKoorzonFromZona(zona, organisasi) : raw.koorzon) ||
        inferKoorzonFromZona(zona, organisasi)
    ),
    periodeTerakhir,
    masaKhidmat: periodeTerakhir,
    nomorSpTerakhir,
    nomor_sk: nomorSpTerakhir,
    tanggalMulaiTerakhir,
    tgl_mulai_sk: tanggalMulaiTerakhir,
    tanggalBerakhirTerakhir,
    tgl_berakhir_sk: tanggalBerakhirTerakhir,
    statusAktif,
    status: legacyStatus,
    status_sk: statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
    statusArsipTerakhir,
    organisasi,
    alamat: String(raw.alamat || '').trim(),
    namaKetua: (!isKonsideranOrNoiseStrukturEntry('Ketua', raw.namaKetua) ? String(raw.namaKetua || '').trim() : '') || leaders.namaKetua || '',
    namaSekretaris: (!isKonsideranOrNoiseStrukturEntry('Sekretaris', raw.namaSekretaris) ? String(raw.namaSekretaris || '').trim() : '') || leaders.namaSekretaris || '',
    namaPembina: (!isKonsideranOrNoiseStrukturEntry('Dewan Pembina', raw.namaPembina) ? String(raw.namaPembina || '').trim() : '') || leaders.namaPembina || '',
    noHp: String(raw.noHp || '').trim(),
    emailKomisariat: String(raw.emailKomisariat || '').trim(),
    tanggalBerdiri: String(raw.tanggalBerdiri || tanggalMulaiTerakhir || '').trim(),
    jumlahAnggota: Number(raw.jumlahAnggota || 0),
    jumlahKunjungan: Number(raw.jumlahKunjungan || 0),
    statusVisitasi: raw.statusVisitasi === 'Visitasi' ? 'Visitasi' : 'Unvisited',
    priority:
      raw.priority === 'High' || raw.priority === 'Low' ? raw.priority : 'Medium',
    taskType: raw.taskType === 'Special Task' ? 'Special Task' : 'Regular Visit',
    excellentRating: typeof raw.excellentRating === 'number' ? raw.excellentRating : undefined,
    lat: typeof raw.lat === 'number' ? raw.lat : undefined,
    lng: typeof raw.lng === 'number' ? raw.lng : undefined,
    logoUrl: raw.logoUrl || undefined,
    workspace_id: raw.workspace_id || undefined,
    strukturKepengurusan: flatStruktur,
    struktur: groupedStruktur,
    driveFileId: raw.driveFileId || '',
    driveFileName: raw.driveFileName || '',
    driveFileUrl: raw.driveFileUrl || fileLampiranUrl || fileSpUrl || '',
    fileSpUrl,
    fileLampiranUrl,
    periodesCount: typeof raw.periodesCount === 'number' ? raw.periodesCount : undefined,
    createdAt: raw.createdAt,
    createdBy: raw.createdBy,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

export function mapPeriodeDoc(id: string, raw: Record<string, any>): MasterPkPeriode {
  const struktur: MasterPkStrukturGrouped = sanitizeGroupedStruktur(
    raw.struktur
      ? {
          pelindung: Array.isArray(raw.struktur.pelindung) ? raw.struktur.pelindung : [],
          dewanPembina: Array.isArray(raw.struktur.dewanPembina) ? raw.struktur.dewanPembina : [],
          bph: Array.isArray(raw.struktur.bph) ? raw.struktur.bph : [],
          departemen: Array.isArray(raw.struktur.departemen) ? raw.struktur.departemen : [],
          lembaga: Array.isArray(raw.struktur.lembaga) ? raw.struktur.lembaga : [],
        }
      : Array.isArray(raw.strukturKepengurusan)
        ? flatStrukturToGrouped(raw.strukturKepengurusan)
        : { ...EMPTY_MASTER_PK_STRUKTUR }
  );

  const leaders = extractBphLeadersFromGrouped(struktur);
  const nomorSp = String(raw.nomorSp || raw.nomor_sk || '-').trim() || '-';
  const fileSpUrl = String(raw.fileSpUrl || '').trim();
  const fileLampiranUrl = String(raw.fileLampiranUrl || raw.driveFileUrl || '').trim();
  const kelengkapanArsip: KelengkapanArsipSk =
    raw.kelengkapanArsip === 'SK Lengkap' || raw.kelengkapanArsip === 'Arsip Susunan Pengurus'
      ? raw.kelengkapanArsip
      : fileSpUrl || nomorSp !== '-'
        ? 'SK Lengkap'
        : 'Arsip Susunan Pengurus';

  return {
    id,
    masaKhidmat: String(raw.masaKhidmat || '').trim(),
    nomorSp,
    tanggalDitetapkan: String(raw.tanggalDitetapkan || raw.tgl_mulai_sk || '').trim(),
    tanggalBerakhir: String(raw.tanggalBerakhir || raw.tgl_berakhir_sk || '').trim(),
    isPeriodeTerbaru: Boolean(raw.isPeriodeTerbaru),
    kelengkapanArsip,
    fileSpUrl,
    fileLampiranUrl,
    fileName: raw.fileName || raw.driveFileName || '',
    driveFileId: raw.driveFileId || '',
    organisasi: raw.organisasi === 'IPPNU' ? 'IPPNU' : raw.organisasi === 'IPNU' ? 'IPNU' : undefined,
    namaKetua: String(raw.namaKetua || leaders.namaKetua || '').trim(),
    namaSekretaris: String(raw.namaSekretaris || leaders.namaSekretaris || '').trim(),
    namaPembina: String(raw.namaPembina || leaders.namaPembina || '').trim(),
    struktur,
    createdAt: raw.createdAt,
    createdBy: raw.createdBy,
    updatedAt: raw.updatedAt,
    updatedBy: raw.updatedBy,
  };
}

function buildParentWritePayload(
  input: Partial<MasterPK>,
  isCreate: boolean
): Record<string, any> {
  const namaPk = String(input.namaPk || input.namaPK || '').trim();
  const organisasi: 'IPNU' | 'IPPNU' =
    String(input.organisasi || '').trim().toUpperCase() === 'IPPNU' ? 'IPPNU' : 'IPNU';
  const kecamatan = String(input.kecamatan || '').trim();
  const zona = String(input.zona || 'Zona 1').trim() || 'Zona 1';
  const rawPacInput = input.pacInduk !== undefined ? String(input.pacInduk).trim() : '';
  const pacConflictsWithOrg =
    (organisasi === 'IPNU' && /\bIPPNU\b/i.test(rawPacInput)) ||
    (organisasi === 'IPPNU' && /\bIPNU\b/i.test(rawPacInput) && !/\bIPPNU\b/i.test(rawPacInput));
  const pacInduk = String(
    !rawPacInput || pacConflictsWithOrg
      ? formatPacInduk(kecamatan, organisasi)
      : rawPacInput
  ).trim();
  const jenisLembaga =
    input.jenisLembaga || inferJenisLembaga(namaPk || 'Sekolah');

  const periodeTerakhir = String(input.periodeTerakhir ?? input.masaKhidmat ?? '').trim();
  const nomorSpTerakhir = String(input.nomorSpTerakhir ?? input.nomor_sk ?? '-').trim() || '-';
  const tanggalMulaiTerakhir = String(
    input.tanggalMulaiTerakhir ?? input.tgl_mulai_sk ?? ''
  ).trim();
  const tanggalBerakhirTerakhir = String(
    input.tanggalBerakhirTerakhir ?? input.tgl_berakhir_sk ?? ''
  ).trim();

  const statusAktif =
    input.statusAktif ||
    computeMasterPkStatusAktif(tanggalBerakhirTerakhir, periodeTerakhir);

  const fileSpUrl = String(input.fileSpUrl ?? '').trim();
  const fileLampiranUrl = String(input.fileLampiranUrl ?? input.driveFileUrl ?? '').trim();
  const statusArsipTerakhir: KelengkapanArsipSk = fileSpUrl
    ? 'SK Lengkap'
    : input.statusArsipTerakhir ||
      (nomorSpTerakhir !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus');

  const payload: Record<string, any> = {};

  if (isCreate || input.pkId !== undefined) payload.pkId = input.pkId || '';
  if (isCreate || input.namaPk !== undefined || input.namaPK !== undefined) {
    payload.namaPk = namaPk;
  }
  if (isCreate || input.jenisLembaga !== undefined || namaPk) {
    payload.jenisLembaga = jenisLembaga;
  }
  if (isCreate || input.kecamatan !== undefined) payload.kecamatan = kecamatan;
  if (
    isCreate ||
    input.pacInduk !== undefined ||
    input.kecamatan !== undefined ||
    input.organisasi !== undefined
  ) {
    payload.pacInduk = pacInduk;
  }
  if (isCreate || input.zona !== undefined) payload.zona = zona;
  if (isCreate || input.koorzon !== undefined) {
    payload.koorzon = input.koorzon || inferKoorzonFromZona(zona, organisasi);
  }
  if (isCreate || input.organisasi !== undefined) payload.organisasi = organisasi;

  if (isCreate || input.periodeTerakhir !== undefined || input.masaKhidmat !== undefined) {
    payload.periodeTerakhir = periodeTerakhir;
  }
  if (isCreate || input.nomorSpTerakhir !== undefined || input.nomor_sk !== undefined) {
    payload.nomorSpTerakhir = nomorSpTerakhir;
  }
  if (
    isCreate ||
    input.tanggalMulaiTerakhir !== undefined ||
    input.tgl_mulai_sk !== undefined
  ) {
    payload.tanggalMulaiTerakhir = tanggalMulaiTerakhir;
  }
  if (
    isCreate ||
    input.tanggalBerakhirTerakhir !== undefined ||
    input.tgl_berakhir_sk !== undefined
  ) {
    payload.tanggalBerakhirTerakhir = tanggalBerakhirTerakhir;
  }
  if (
    isCreate ||
    input.statusAktif !== undefined ||
    input.status !== undefined ||
    input.tanggalBerakhirTerakhir !== undefined ||
    input.tgl_berakhir_sk !== undefined ||
    input.periodeTerakhir !== undefined ||
    input.masaKhidmat !== undefined
  ) {
    payload.statusAktif = statusAktif;
    payload.status_sk = statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active';
  }
  if (
    isCreate ||
    input.statusArsipTerakhir !== undefined ||
    input.fileSpUrl !== undefined ||
    input.nomorSpTerakhir !== undefined ||
    input.nomor_sk !== undefined
  ) {
    payload.statusArsipTerakhir = statusArsipTerakhir;
  }

  const optionalKeys = [
    'alamat',
    'namaKetua',
    'namaSekretaris',
    'namaPembina',
    'noHp',
    'emailKomisariat',
    'tanggalBerdiri',
    'jumlahAnggota',
    'jumlahKunjungan',
    'statusVisitasi',
    'priority',
    'taskType',
    'excellentRating',
    'lat',
    'lng',
    'logoUrl',
    'workspace_id',
    'driveFileId',
    'driveFileName',
    'driveFileUrl',
    'fileSpUrl',
    'fileLampiranUrl',
    'periodesCount',
  ] as const;

  for (const key of optionalKeys) {
    if (input[key] !== undefined) {
      payload[key] = input[key];
    }
  }

  return payload;
}

const normalizePkTitle = (raw?: string) => normalizeInstitutionMatchKey(raw);

async function findMatchingPimpinanForPK(pkDocId: string, pkId?: string, namaPK?: string) {
  const byDocSnap = await getDocs(
    query(collection(db, 'pimpinan'), where('pkDocId', '==', pkDocId), limit(1))
  );
  if (!byDocSnap.empty) return byDocSnap.docs[0];

  if (pkId) {
    const byPkIdSnap = await getDocs(
      query(collection(db, 'pimpinan'), where('pkId', '==', pkId), limit(1))
    );
    if (!byPkIdSnap.empty) return byPkIdSnap.docs[0];
  }

  const targetKey = normalizePkTitle(namaPK);
  if (targetKey) {
    const byJenisSnap = await getDocs(
      query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(200))
    );
    return (
      byJenisSnap.docs.find((d) => {
        const item = d.data();
        const rawName =
          item._isEncrypted && item.namaLembaga
            ? decryptData(item.namaLembaga)
            : item.namaLembaga;
        return normalizePkTitle(rawName) === targetKey;
      }) || null
    );
  }

  return null;
}

function buildStrukturEntriesForHistory(struktur?: MasterPkStrukturGrouped) {
  if (!struktur) return [];
  const list: Array<{ nama: string; jabatan: string; bidang: string }> = [];
  for (const b of struktur.bph || []) {
    if (b?.nama && b?.jabatan) {
      list.push({ nama: b.nama, jabatan: b.jabatan, bidang: 'Badan Pengurus Harian' });
    }
  }
  for (const d of struktur.departemen || []) {
    if (d.koordinator) {
      list.push({
        nama: d.koordinator,
        jabatan: `Koordinator ${d.namaDepartemen}`,
        bidang: d.namaDepartemen,
      });
    }
    for (const a of d.anggota || []) {
      if (a) {
        list.push({
          nama: a,
          jabatan: `Anggota ${d.namaDepartemen}`,
          bidang: d.namaDepartemen,
        });
      }
    }
  }
  for (const l of struktur.lembaga || []) {
    for (const a of l.anggota || []) {
      if (a?.nama) {
        list.push({
          nama: a.nama,
          jabatan: `${a.jabatan || 'Anggota'} ${l.namaLembaga}`,
          bidang: l.namaLembaga,
        });
      }
    }
  }
  return list;
}

async function recomputeParentFromPeriodes(
  pkDocId: string,
  userId: string
): Promise<MasterPkPeriode[]> {
  const perSnap = await getDocs(collection(db, COLLECTION_NAME, pkDocId, 'periodes'));
  const periodes = perSnap.docs
    .map((d) => mapPeriodeDoc(d.id, d.data()))
    .sort(comparePeriodesDesc);

  if (periodes.length === 0) {
    return [];
  }

  const parentSnap = await getDoc(doc(db, COLLECTION_NAME, pkDocId));
  const parentData = parentSnap.exists() ? mapMasterPkDoc(parentSnap.id, parentSnap.data()) : null;

  const latest = periodes[0];
  const ops: BatchedWriteOp[] = [];
  const nowIso = new Date().toISOString();

  periodes.forEach((p, idx) => {
    const shouldBeLatest = idx === 0;
    if (p.isPeriodeTerbaru !== shouldBeLatest) {
      p.isPeriodeTerbaru = shouldBeLatest;
      ops.push({
        type: 'update',
        ref: doc(db, COLLECTION_NAME, pkDocId, 'periodes', p.id),
        data: {
          isPeriodeTerbaru: shouldBeLatest,
          updatedAt: nowIso,
          updatedBy: userId,
        },
      });
    }
  });

  const statusAktif = computeMasterPkStatusAktif(latest.tanggalBerakhir, latest.masaKhidmat);
  const leaders = extractBphLeadersFromGrouped(latest.struktur);

  const parentPatch = sanitizeMasterPkParentPayload({
    ...(parentData?.namaPk ? { namaPk: parentData.namaPk } : {}),
    ...(parentData?.organisasi ? { organisasi: parentData.organisasi } : {}),
    ...(parentData?.zona ? { zona: parentData.zona } : {}),
    periodeTerakhir: latest.masaKhidmat,
    nomorSpTerakhir: latest.nomorSp || '-',
    tanggalMulaiTerakhir: latest.tanggalDitetapkan || '',
    tanggalBerakhirTerakhir: latest.tanggalBerakhir || '',
    statusAktif,
    status_sk: statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
    statusArsipTerakhir: latest.kelengkapanArsip,
    fileSpUrl: latest.fileSpUrl || '',
    fileLampiranUrl: latest.fileLampiranUrl || '',
    driveFileUrl: latest.fileLampiranUrl || latest.fileSpUrl || parentData?.driveFileUrl || '',
    driveFileName: latest.fileName || parentData?.driveFileName || '',
    driveFileId: latest.driveFileId || parentData?.driveFileId || '',
    namaKetua: latest.namaKetua || leaders.namaKetua || parentData?.namaKetua || '',
    namaSekretaris: latest.namaSekretaris || leaders.namaSekretaris || parentData?.namaSekretaris || '',
    namaPembina: latest.namaPembina || leaders.namaPembina || parentData?.namaPembina || '',
    periodesCount: periodes.length,
    updatedAt: nowIso,
    updatedBy: userId,
  });

  ops.push({
    type: 'update',
    ref: doc(db, COLLECTION_NAME, pkDocId),
    data: parentPatch,
  });

  await commitBatchedWrites(db, ops);
  return periodes;
}

export const pkService = {
  getPKsBaseQuery: () => query(collection(db, COLLECTION_NAME), orderBy('namaPk', 'asc')),
  getPKsQuery: () => query(collection(db, COLLECTION_NAME), orderBy('namaPk', 'asc'), limit(50)),

  mapDoc: mapMasterPkDoc,
  mapPeriodeDoc,

  listPeriodes: async (pkDocId: string): Promise<MasterPkPeriode[]> => {
    try {
      const snap = await getDocs(collection(db, COLLECTION_NAME, pkDocId, 'periodes'));
      return snap.docs.map((d) => mapPeriodeDoc(d.id, d.data())).sort(comparePeriodesDesc);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.GET,
        `${COLLECTION_NAME}/${pkDocId}/periodes`,
        auth
      );
      throw error;
    }
  },

  savePeriode: async (
    pkDocId: string,
    periodeId: string | null,
    input: Omit<MasterPkPeriode, 'id' | 'isPeriodeTerbaru'> & { isPeriodeTerbaru?: boolean },
    userId: string
  ): Promise<MasterPkPeriode[]> => {
    try {
      const nowIso = new Date().toISOString();
      const targetId =
        periodeId ||
        buildPeriodeDocId(
          input.masaKhidmat,
          input.nomorSp,
          input.organisasi || 'IPNU',
          input.driveFileId
        );

      const struktur = sanitizeGroupedStruktur(
        input.struktur || { ...EMPTY_MASTER_PK_STRUKTUR }
      );
      const leaders = extractBphLeadersFromGrouped(struktur);
      const nomorSp = String(input.nomorSp || '-').trim() || '-';
      const fileSpUrl = String(input.fileSpUrl || '').trim();
      const fileLampiranUrl = String(input.fileLampiranUrl || '').trim();
      const kelengkapanArsip: KelengkapanArsipSk =
        input.kelengkapanArsip ||
        (fileSpUrl || nomorSp !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus');

      const cleanPeriodePayload = stripUndefinedDeep(
        sanitizeMasterPkPeriodePayload({
          masaKhidmat: String(input.masaKhidmat || '').trim(),
          nomorSp,
          tanggalDitetapkan: String(input.tanggalDitetapkan || '').trim(),
          tanggalBerakhir: String(input.tanggalBerakhir || '').trim(),
          isPeriodeTerbaru: Boolean(input.isPeriodeTerbaru),
          kelengkapanArsip,
          fileSpUrl,
          fileLampiranUrl,
          fileName: input.fileName || '',
          driveFileId: input.driveFileId || '',
          organisasi: input.organisasi || 'IPNU',
          namaKetua: input.namaKetua || leaders.namaKetua || '',
          namaSekretaris: input.namaSekretaris || leaders.namaSekretaris || '',
          namaPembina: input.namaPembina || leaders.namaPembina || '',
          struktur,
          updatedAt: nowIso,
          updatedBy: userId,
        })
      );

      const perRef = doc(db, COLLECTION_NAME, pkDocId, 'periodes', targetId);
      const existingSnap = await getDoc(perRef);
      const batch = writeBatch(db);
      if (existingSnap.exists()) {
        batch.update(perRef, cleanPeriodePayload);
      } else {
        batch.set(perRef, {
          ...cleanPeriodePayload,
          createdAt: nowIso,
          createdBy: userId,
        });
      }
      await batch.commit();

      const updatedPeriodes = await recomputeParentFromPeriodes(pkDocId, userId);

      // Link saved pengurus into historical cadre profile (non-blocking)
      try {
        const parentSnap = await getDoc(doc(db, COLLECTION_NAME, pkDocId));
        if (parentSnap.exists()) {
          const parent = mapMasterPkDoc(parentSnap.id, parentSnap.data());
          const entries = buildStrukturEntriesForHistory(struktur);
          if (entries.length > 0) {
            await syncStrukturToMemberHistory({
              entries,
              tingkatan: 'PK',
              organisasi: parent.organisasi,
              lembagaId: pkDocId,
              namaLembaga: parent.namaPk,
              masaKhidmat: cleanPeriodePayload.masaKhidmat,
              nomorSp: cleanPeriodePayload.nomorSp,
              kelengkapanArsip,
              tanggalMulai: cleanPeriodePayload.tanggalDitetapkan,
              tanggalBerakhir: cleanPeriodePayload.tanggalBerakhir,
              sumber: 'master_pk',
            });
          }
        }
      } catch (histErr) {
        console.warn('Non-blocking member history sync notice:', histErr);
      }

      return updatedPeriodes;
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.WRITE,
        `${COLLECTION_NAME}/${pkDocId}/periodes`,
        auth
      );
      throw error;
    }
  },

  deletePeriode: async (
    pkDocId: string,
    periodeId: string,
    userId: string
  ): Promise<MasterPkPeriode[]> => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, COLLECTION_NAME, pkDocId, 'periodes', periodeId));
      await batch.commit();
      return await recomputeParentFromPeriodes(pkDocId, userId);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `${COLLECTION_NAME}/${pkDocId}/periodes/${periodeId}`,
        auth
      );
      throw error;
    }
  },

  addPK: async (data: Partial<MasterPK>, userId: string) => {
    try {
      const resolvedCoords = resolveEntityCoordinates({
        primaryLat: data.lat,
        primaryLng: data.lng,
        kecamatan: data.kecamatan,
        alamat: data.alamat,
        organisasi: data.organisasi,
      });

      const groupedStruktur = sanitizeGroupedStruktur(
        data.struktur
          ? data.struktur
          : flatStrukturToGrouped(data.strukturKepengurusan || [])
      );
      const leaders = extractBphLeadersFromGrouped(groupedStruktur);

      const pkRef = makeDocRef(db, COLLECTION_NAME);
      const nowIso = new Date().toISOString();

      // Match existing PK workspace if not explicitly linked
      let matchedWs: Workspace | null = null;
      if (!data.workspace_id) {
        try {
          const wsSnap = await getDocs(
            query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))
          );
          const pkWorkspaces = wsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Workspace));
          const tempStub = mapMasterPkDoc(pkRef.id, {
            ...data,
            namaPk: data.namaPk || data.namaPK || '',
            organisasi: data.organisasi || 'IPNU',
          });
          matchedWs = matchPkToWorkspace(tempStub, pkWorkspaces);
        } catch {
          // ignore non-blocking workspace match failure
        }
      }

      // Compute initial real member count if not provided
      let effectiveJumlahAnggota = Number(data.jumlahAnggota || 0);
      if (effectiveJumlahAnggota === 0 && (data.namaPk || data.namaPK)) {
        try {
          const normTarget = normalizeInstitutionMatchKey(data.namaPk || data.namaPK);
          const memSnap = await getDocs(query(collection(db, 'members'), limit(1000)));
          effectiveJumlahAnggota = memSnap.docs.filter((d) => {
            const m = d.data();
            let school = m.namaSekolah || m.namaPK || '';
            if (m._isEncrypted && school) {
              try {
                school = decryptData(school);
              } catch {
                // fallback
              }
            }
            const normSchool = normalizeInstitutionMatchKey(school);
            return (
              (m.pkId && (m.pkId === pkRef.id || (data.pkId && m.pkId === data.pkId))) ||
              (normSchool &&
                normTarget &&
                (normSchool === normTarget ||
                  normSchool.includes(normTarget) ||
                  normTarget.includes(normSchool)))
            );
          }).length;
        } catch {
          // ignore non-blocking member count read
        }
      }

      const rawParentPayload = buildParentWritePayload(
        {
          ...data,
          namaKetua: data.namaKetua || leaders.namaKetua || '',
          namaSekretaris: data.namaSekretaris || leaders.namaSekretaris || '',
          namaPembina: data.namaPembina || leaders.namaPembina || '',
          jumlahAnggota: effectiveJumlahAnggota,
          ...(matchedWs && !data.workspace_id ? { workspace_id: matchedWs.id } : {}),
          lat: resolvedCoords.lat,
          lng: resolvedCoords.lng,
          periodesCount: 1,
        },
        true
      );
      const parentPayload = sanitizeMasterPkParentPayload(rawParentPayload);

      const batch = writeBatch(db);
      batch.set(
        pkRef,
        stripUndefinedDeep({
          ...parentPayload,
          createdAt: nowIso,
          createdBy: userId,
          updatedAt: nowIso,
          updatedBy: userId,
        })
      );

      // Always create initial period record
      const initialPeriodName =
        parentPayload.periodeTerakhir || computeDefaultMasaKhidmatPeriod('PK');
      const periodeId = buildPeriodeDocId(
        initialPeriodName,
        parentPayload.nomorSpTerakhir,
        parentPayload.organisasi,
        parentPayload.driveFileId
      );

      batch.set(
        doc(db, COLLECTION_NAME, pkRef.id, 'periodes', periodeId),
        stripUndefinedDeep(
          sanitizeMasterPkPeriodePayload({
            masaKhidmat: initialPeriodName,
            nomorSp: parentPayload.nomorSpTerakhir || '-',
            tanggalDitetapkan: parentPayload.tanggalMulaiTerakhir || '',
            tanggalBerakhir: parentPayload.tanggalBerakhirTerakhir || '',
            isPeriodeTerbaru: true,
            kelengkapanArsip: parentPayload.statusArsipTerakhir || 'Arsip Susunan Pengurus',
            fileSpUrl: parentPayload.fileSpUrl || '',
            fileLampiranUrl: parentPayload.fileLampiranUrl || '',
            fileName: parentPayload.driveFileName || '',
            driveFileId: parentPayload.driveFileId || '',
            organisasi: parentPayload.organisasi,
            namaKetua: parentPayload.namaKetua || leaders.namaKetua || '',
            namaSekretaris: parentPayload.namaSekretaris || leaders.namaSekretaris || '',
            namaPembina: parentPayload.namaPembina || leaders.namaPembina || '',
            struktur: groupedStruktur,
            createdAt: nowIso,
            createdBy: userId,
            updatedAt: nowIso,
            updatedBy: userId,
          })
        )
      );

      await batch.commit();

      // Secondary integrations (non-blocking for core Master PK save)
      try {
        const existingPimpinan = await findMatchingPimpinanForPK(
          pkRef.id,
          parentPayload.pkId,
          parentPayload.namaPk
        );
        const secBatch = writeBatch(db);
        let hasSecWrites = false;

        if (!existingPimpinan) {
          const pimRef = makeDocRef(db, 'pimpinan');
          const pimPayload: any = {
            namaLembaga: parentPayload.namaPk,
            jenis: 'PK',
            namaKetua: parentPayload.namaKetua || '',
            noHp: parentPayload.noHp || '',
            email: parentPayload.emailKomisariat || '',
            alamatDomisili: parentPayload.alamat || '',
            masaKhidmat: initialPeriodName,
            statusPimpinan: mapStatusAktifToLegacyStatus(parentPayload.statusAktif),
            organisasi: parentPayload.organisasi || 'IPNU',
            kecamatan: parentPayload.kecamatan || '',
            zona: parentPayload.zona || '',
            koorzon: parentPayload.koorzon || '',
            lat: resolvedCoords.lat,
            lng: resolvedCoords.lng,
            pkDocId: pkRef.id,
            pkId: parentPayload.pkId || '',
            jumlahAnggota: parentPayload.jumlahAnggota || 0,
            syncedFrom: COLLECTION_NAME,
            createdAt: nowIso,
            createdBy: userId,
          };
          ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
            if (pimPayload[f]) {
              const { encrypted } = encryptData(pimPayload[f]);
              pimPayload[f] = encrypted;
            }
          });
          pimPayload._isEncrypted = true;
          secBatch.set(pimRef, pimPayload);
          hasSecWrites = true;
        } else {
          secBatch.update(doc(db, 'pimpinan', existingPimpinan.id), {
            pkDocId: pkRef.id,
            pkId: parentPayload.pkId || '',
            syncedFrom: COLLECTION_NAME,
            updatedAt: nowIso,
          });
          hasSecWrites = true;
        }

        const targetWsId = parentPayload.workspace_id || matchedWs?.id;
        if (targetWsId) {
          secBatch.update(doc(db, 'workspaces', targetWsId), {
            master_pk_id: pkRef.id,
            ...(parentPayload.zona && (!matchedWs || !matchedWs.zona_koorzon)
              ? { zona_koorzon: parentPayload.zona }
              : {}),
            updated_at: nowIso,
          });
          hasSecWrites = true;
        }

        if (hasSecWrites) {
          await secBatch.commit();
        }
      } catch (syncErr) {
        console.warn('Secondary integration sync after addPK notice:', syncErr);
      }

      try {
        const entries = buildStrukturEntriesForHistory(groupedStruktur);
        if (entries.length > 0) {
          await syncStrukturToMemberHistory({
            entries,
            tingkatan: 'PK',
            organisasi: parentPayload.organisasi,
            lembagaId: pkRef.id,
            namaLembaga: parentPayload.namaPk,
            masaKhidmat: initialPeriodName,
            nomorSp: parentPayload.nomorSpTerakhir,
            kelengkapanArsip: parentPayload.statusArsipTerakhir,
            tanggalMulai: parentPayload.tanggalMulaiTerakhir,
            tanggalBerakhir: parentPayload.tanggalBerakhirTerakhir,
            sumber: 'master_pk',
          });
        }
      } catch (histErr) {
        console.warn('Non-blocking member history sync notice:', histErr);
      }

      return pkRef;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME, auth);
      throw error;
    }
  },

  updatePK: async (id: string, data: Partial<MasterPK>, userId: string) => {
    try {
      const existingSnap = await getDoc(doc(db, COLLECTION_NAME, id));
      const existingMapped = existingSnap.exists()
        ? mapMasterPkDoc(existingSnap.id, existingSnap.data())
        : null;

      const nextData: Partial<MasterPK> = { ...data };
      if (
        nextData.lat !== undefined ||
        nextData.lng !== undefined ||
        nextData.kecamatan !== undefined ||
        nextData.alamat !== undefined
      ) {
        const resolved = resolveEntityCoordinates({
          primaryLat: nextData.lat ?? existingMapped?.lat,
          primaryLng: nextData.lng ?? existingMapped?.lng,
          kecamatan: nextData.kecamatan ?? existingMapped?.kecamatan,
          alamat: nextData.alamat ?? existingMapped?.alamat,
          organisasi: nextData.organisasi ?? existingMapped?.organisasi,
        });
        nextData.lat = resolved.lat;
        nextData.lng = resolved.lng;
      }

      const nowIso = new Date().toISOString();
      const rawParentPayload = buildParentWritePayload(nextData, false);
      const parentPayload = sanitizeMasterPkParentPayload(rawParentPayload);

      const batch = writeBatch(db);
      batch.update(
        doc(db, COLLECTION_NAME, id),
        stripUndefinedDeep({
          ...parentPayload,
          updatedAt: nowIso,
          updatedBy: userId,
        })
      );
      await batch.commit();

      // Synchronize periodes subcollection & member history when period/leadership/struktur fields are provided
      const hasPeriodOrStrukturEdit =
        data.struktur !== undefined ||
        data.strukturKepengurusan !== undefined ||
        data.nomor_sk !== undefined ||
        data.nomorSpTerakhir !== undefined ||
        data.masaKhidmat !== undefined ||
        data.periodeTerakhir !== undefined ||
        data.tgl_mulai_sk !== undefined ||
        data.tgl_berakhir_sk !== undefined ||
        data.tanggalMulaiTerakhir !== undefined ||
        data.tanggalBerakhirTerakhir !== undefined ||
        data.fileSpUrl !== undefined ||
        data.fileLampiranUrl !== undefined ||
        data.namaKetua !== undefined ||
        data.namaSekretaris !== undefined ||
        data.namaPembina !== undefined;

      if (hasPeriodOrStrukturEdit) {
        try {
          const existingPeriodes = await pkService.listPeriodes(id);
          const requestedMasaKhidmat = String(
            data.periodeTerakhir ?? data.masaKhidmat ?? existingMapped?.periodeTerakhir ?? ''
          ).trim();
          const normRequestedMk = requestedMasaKhidmat.replace(/[^0-9]/g, '');
          const requestedPeriodeId = (data as any).editingPeriodeId as string | undefined;

          const matchedPeriode =
            (requestedPeriodeId
              ? existingPeriodes.find((p) => p.id === requestedPeriodeId)
              : undefined) ||
            (normRequestedMk
              ? existingPeriodes.find(
                  (p) => p.masaKhidmat.replace(/[^0-9]/g, '') === normRequestedMk
                )
              : undefined) ||
            existingPeriodes.find((p) => p.isPeriodeTerbaru) ||
            existingPeriodes[0];

          const nextGroupedStruktur = sanitizeGroupedStruktur(
            data.struktur
              ? data.struktur
              : data.strukturKepengurusan !== undefined
                ? flatStrukturToGrouped(data.strukturKepengurusan)
                : matchedPeriode?.struktur || existingMapped?.struktur || EMPTY_MASTER_PK_STRUKTUR
          );

          const nextNomorSp =
            String(
              data.nomorSpTerakhir ??
                data.nomor_sk ??
                matchedPeriode?.nomorSp ??
                existingMapped?.nomorSpTerakhir ??
                '-'
            ).trim() || '-';
          const nextFileSpUrl = String(
            data.fileSpUrl ?? matchedPeriode?.fileSpUrl ?? existingMapped?.fileSpUrl ?? ''
          ).trim();
          const nextFileLampiranUrl = String(
            data.fileLampiranUrl ??
              matchedPeriode?.fileLampiranUrl ??
              existingMapped?.fileLampiranUrl ??
              data.driveFileUrl ??
              existingMapped?.driveFileUrl ??
              ''
          ).trim();
          const nextKelengkapan: KelengkapanArsipSk = nextFileSpUrl
            ? 'SK Lengkap'
            : data.statusArsipTerakhir ||
              (nextNomorSp !== '-'
                ? 'SK Lengkap'
                : matchedPeriode?.kelengkapanArsip || 'Arsip Susunan Pengurus');

          const leaders = extractBphLeadersFromGrouped(nextGroupedStruktur);

          await pkService.savePeriode(
            id,
            matchedPeriode?.id || null,
            {
              masaKhidmat:
                requestedMasaKhidmat ||
                matchedPeriode?.masaKhidmat ||
                computeDefaultMasaKhidmatPeriod('PK'),
              nomorSp: nextNomorSp,
              tanggalDitetapkan: String(
                data.tanggalMulaiTerakhir ??
                  data.tgl_mulai_sk ??
                  matchedPeriode?.tanggalDitetapkan ??
                  existingMapped?.tanggalMulaiTerakhir ??
                  ''
              ).trim(),
              tanggalBerakhir: String(
                data.tanggalBerakhirTerakhir ??
                  data.tgl_berakhir_sk ??
                  matchedPeriode?.tanggalBerakhir ??
                  existingMapped?.tanggalBerakhirTerakhir ??
                  ''
              ).trim(),
              isPeriodeTerbaru: matchedPeriode ? matchedPeriode.isPeriodeTerbaru : true,
              kelengkapanArsip: nextKelengkapan,
              fileSpUrl: nextFileSpUrl,
              fileLampiranUrl: nextFileLampiranUrl,
              fileName: String(data.driveFileName ?? matchedPeriode?.fileName ?? '').trim(),
              driveFileId: String(data.driveFileId ?? matchedPeriode?.driveFileId ?? '').trim(),
              organisasi: data.organisasi ?? existingMapped?.organisasi ?? 'IPNU',
              namaKetua: String(
                data.namaKetua ?? leaders.namaKetua ?? matchedPeriode?.namaKetua ?? ''
              ).trim(),
              namaSekretaris: String(
                data.namaSekretaris ??
                  leaders.namaSekretaris ??
                  matchedPeriode?.namaSekretaris ??
                  ''
              ).trim(),
              namaPembina: String(
                data.namaPembina ?? leaders.namaPembina ?? matchedPeriode?.namaPembina ?? ''
              ).trim(),
              struktur: nextGroupedStruktur,
            },
            userId
          );
        } catch (perErr) {
          console.warn('Sync updatePK to periodes subcollection notice:', perErr);
        }
      }

      // Secondary integrations: Pimpinan & Workspace two-way sync (non-blocking)
      try {
        const effectiveNama =
          parentPayload.namaPk || existingMapped?.namaPk || data.namaPk || data.namaPK || '';
        const effectivePkId = parentPayload.pkId || existingMapped?.pkId || '';

        const matchingDoc = await findMatchingPimpinanForPK(id, effectivePkId, effectiveNama);
        if (matchingDoc) {
          const existingPim = matchingDoc.data();
          const shouldEncrypt = existingPim._isEncrypted === true;
          const wrapField = (val: string) =>
            shouldEncrypt && val ? encryptData(val).encrypted : val;

          const updatePayload: any = {
            pkDocId: id,
            syncedFrom: COLLECTION_NAME,
            updatedAt: nowIso,
          };
          if (effectivePkId) updatePayload.pkId = effectivePkId;
          if (effectiveNama) updatePayload.namaLembaga = wrapField(effectiveNama);
          if (data.namaKetua !== undefined) updatePayload.namaKetua = wrapField(data.namaKetua);
          if (data.noHp !== undefined) updatePayload.noHp = wrapField(data.noHp);
          if (data.emailKomisariat !== undefined)
            updatePayload.email = wrapField(data.emailKomisariat);
          if (data.alamat !== undefined) updatePayload.alamatDomisili = wrapField(data.alamat);
          if (parentPayload.statusAktif !== undefined) {
            updatePayload.statusPimpinan = mapStatusAktifToLegacyStatus(parentPayload.statusAktif);
          }
          if (data.organisasi !== undefined) updatePayload.organisasi = data.organisasi;
          if (data.kecamatan !== undefined) updatePayload.kecamatan = data.kecamatan;
          if (data.zona !== undefined) updatePayload.zona = data.zona;
          if (data.koorzon !== undefined) updatePayload.koorzon = data.koorzon;
          if (data.jumlahAnggota !== undefined) updatePayload.jumlahAnggota = data.jumlahAnggota;
          if (parentPayload.periodeTerakhir) {
            updatePayload.masaKhidmat = parentPayload.periodeTerakhir;
          }
          if (isValidLatLng(nextData.lat, nextData.lng)) {
            updatePayload.lat = Number(nextData.lat);
            updatePayload.lng = Number(nextData.lng);
          }

          const pimBatch = writeBatch(db);
          pimBatch.update(doc(db, 'pimpinan', matchingDoc.id), updatePayload);
          await pimBatch.commit();
        }
      } catch (syncErr) {
        console.warn('Sync update to pimpinan warning:', syncErr);
      }

      try {
        const wsId = parentPayload.workspace_id || existingMapped?.workspace_id;
        if (wsId) {
          const wsUpdate: Record<string, any> = {
            master_pk_id: id,
            updated_at: nowIso,
          };
          if (parentPayload.zona) wsUpdate.zona_koorzon = parentPayload.zona;
          if (isValidLatLng(nextData.lat, nextData.lng)) {
            wsUpdate.koordinat_gps = { lat: Number(nextData.lat), lng: Number(nextData.lng) };
          }
          const wsBatch = writeBatch(db);
          wsBatch.update(doc(db, 'workspaces', wsId), wsUpdate);
          await wsBatch.commit();
        }
      } catch (wsErr) {
        console.warn('Sync update to workspace notice:', wsErr);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  deletePK: async (id: string) => {
    try {
      const ops: BatchedWriteOp[] = [];
      const perSnap = await getDocs(collection(db, COLLECTION_NAME, id, 'periodes'));
      for (const perDoc of perSnap.docs) {
        ops.push({ type: 'delete', ref: doc(db, COLLECTION_NAME, id, 'periodes', perDoc.id) });
      }
      ops.push({ type: 'delete', ref: doc(db, COLLECTION_NAME, id) });

      try {
        const byDocSnap = await getDocs(
          query(collection(db, 'pimpinan'), where('pkDocId', '==', id), limit(1))
        );
        if (!byDocSnap.empty) {
          ops.push({ type: 'delete', ref: doc(db, 'pimpinan', byDocSnap.docs[0].id) });
        }
      } catch (syncErr) {
        console.warn('Sync delete to pimpinan warning:', syncErr);
      }

      await commitBatchedWrites(db, ops);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${id}`, auth);
      throw error;
    }
  },

  generatePkId: async (namaPK: string, zona: string) => {
    const countSnap = await getCountFromServer(
      query(collection(db, COLLECTION_NAME), where('zona', '==', zona))
    );
    const count = countSnap.data().count + 1;
    const cleanNama = namaPK.replace(/\s+/g, '').toUpperCase().slice(0, 48);
    const cleanZona = zona.replace(/\s+/g, '').toUpperCase();
    return `${cleanNama}_${cleanZona}_${String(count).padStart(3, '0')}`;
  },

  mergeDuplicateMasterPks: async (userId: string): Promise<{
    mergedGroups: number;
    duplicateDocsRemoved: number;
    legacyPksMigrated: number;
    periodesConsolidated: number;
  }> => {
    try {
      const [masterSnap, legacySnap, wsSnap, pimSnap] = await Promise.all([
        getDocs(query(collection(db, COLLECTION_NAME), limit(1000))),
        getDocs(query(collection(db, LEGACY_PKS_COLLECTION), limit(1000))).catch(() => null),
        getDocs(query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))).catch(
          () => null
        ),
        getDocs(query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(500))).catch(
          () => null
        ),
      ]);

      type GroupItem = {
        source: 'master_pk' | 'pks';
        id: string;
        raw: Record<string, any>;
        mapped: MasterPK;
        periodes: MasterPkPeriode[];
      };

      const masterItems: GroupItem[] = [];
      const masterDocs = masterSnap.docs;
      for (let i = 0; i < masterDocs.length; i += 10) {
        const chunk = masterDocs.slice(i, i + 10);
        const chunkItems = await Promise.all(
          chunk.map(async (d) => {
            const raw = d.data();
            let periodes: MasterPkPeriode[] = [];
            try {
              const perSnap = await getDocs(collection(db, COLLECTION_NAME, d.id, 'periodes'));
              periodes = perSnap.docs.map((pd) => mapPeriodeDoc(pd.id, pd.data()));
            } catch (perErr) {
              console.warn(`Could not read periodes for ${d.id}:`, perErr);
            }
            return {
              source: 'master_pk' as const,
              id: d.id,
              raw,
              mapped: mapMasterPkDoc(d.id, raw),
              periodes,
            };
          })
        );
        masterItems.push(...chunkItems);
      }

      const legacyItems: GroupItem[] = (legacySnap?.docs || []).map((d) => {
        const raw = d.data();
        return {
          source: 'pks' as const,
          id: d.id,
          raw,
          mapped: mapMasterPkDoc(d.id, raw),
          periodes: [],
        };
      });

      const allItems = [...masterItems, ...legacyItems];
      const groups = new Map<string, GroupItem[]>();

      for (const item of allItems) {
        const instKey = normalizeInstitutionMatchKey(item.mapped.namaPk) || item.id.toLowerCase();
        const groupKey = `${instKey}::${item.mapped.organisasi}`;
        const list = groups.get(groupKey) || [];
        list.push(item);
        groups.set(groupKey, list);
      }

      const parentUpsertOps: BatchedWriteOp[] = [];
      const periodeUpsertOps: BatchedWriteOp[] = [];
      const obsoletePeriodeDeleteOps: BatchedWriteOp[] = [];
      const obsoleteParentDeleteOps: BatchedWriteOp[] = [];
      const legacyDeleteOps: BatchedWriteOp[] = [];
      const workspaceRelinkOps: BatchedWriteOp[] = [];
      const pimpinanRelinkOps: BatchedWriteOp[] = [];

      const nowIso = new Date().toISOString();
      let mergedGroups = 0;
      let duplicateDocsRemoved = 0;
      let legacyPksMigrated = 0;
      let periodesConsolidated = 0;

      for (const items of groups.values()) {
        const hasLegacy = items.some((i) => i.source === 'pks');
        const hasDuplicates = items.length > 1;
        const missingInitialPeriode =
          items.length === 1 && items[0].source === 'master_pk' && items[0].periodes.length === 0;

        // Check if single master_pk has duplicate periodes inside its own subcollection
        let hasInternalDuplicatePeriodes = false;
        if (items.length === 1 && items[0].source === 'master_pk' && items[0].periodes.length > 1) {
          const uniqueKeys = new Set(
            items[0].periodes.map((p) => {
              const mkKey = String(p.masaKhidmat || '').replace(/[^0-9]/g, '');
              const spKey =
                p.nomorSp && p.nomorSp !== '-'
                  ? p.nomorSp.toLowerCase().replace(/[^a-z0-9]/g, '')
                  : '';
              return mkKey || spKey || p.driveFileId || p.id;
            })
          );
          hasInternalDuplicatePeriodes = uniqueKeys.size < items[0].periodes.length;
        }

        if (!hasLegacy && !hasDuplicates && !missingInitialPeriode && !hasInternalDuplicatePeriodes) {
          continue;
        }

        if (hasDuplicates || hasLegacy || hasInternalDuplicatePeriodes) mergedGroups++;

        // Choose canonical master_pk doc
        const sortedCandidates = [...items].sort((a, b) => {
          if (a.source !== b.source) return a.source === 'master_pk' ? -1 : 1;
          const wsDiff = (b.mapped.workspace_id ? 1 : 0) - (a.mapped.workspace_id ? 1 : 0);
          if (wsDiff !== 0) return wsDiff;
          const perDiff = b.periodes.length - a.periodes.length;
          if (perDiff !== 0) return perDiff;
          return comparePeriodesDesc(
            {
              tanggalBerakhir: a.mapped.tanggalBerakhirTerakhir,
              masaKhidmat: a.mapped.periodeTerakhir,
              kelengkapanArsip: a.mapped.statusArsipTerakhir,
            },
            {
              tanggalBerakhir: b.mapped.tanggalBerakhirTerakhir,
              masaKhidmat: b.mapped.periodeTerakhir,
              kelengkapanArsip: b.mapped.statusArsipTerakhir,
            }
          );
        });

        const primary = sortedCandidates[0];
        const canonicalId =
          primary.source === 'master_pk'
            ? primary.id
            : makeDocRef(db, COLLECTION_NAME).id;
        const existingPeriodeIdsOnCanonical = new Set(
          primary.source === 'master_pk' ? primary.periodes.map((p) => p.id) : []
        );

        // Gather all periods from subcollections + flat fallback snapshots on each item
        const periodMap = new Map<string, MasterPkPeriode>();
        const upsertPeriod = (candidate: MasterPkPeriode) => {
          const mkKey = String(candidate.masaKhidmat || '').replace(/[^0-9]/g, '');
          const spKey =
            candidate.nomorSp && candidate.nomorSp !== '-'
              ? candidate.nomorSp.toLowerCase().replace(/[^a-z0-9]/g, '')
              : '';
          const key = mkKey || spKey || candidate.driveFileId || candidate.id;
          const prev = periodMap.get(key);
          if (!prev) {
            periodMap.set(key, candidate);
          } else {
            const prevIsCanonical =
              primary.source === 'master_pk' && existingPeriodeIdsOnCanonical.has(prev.id);
            const nextIsCanonical =
              primary.source === 'master_pk' && existingPeriodeIdsOnCanonical.has(candidate.id);
            const prevScore =
              (prev.kelengkapanArsip === 'SK Lengkap' ? 1000 : 0) +
              groupedStrukturToFlat(prev.struktur).length;
            const nextScore =
              (candidate.kelengkapanArsip === 'SK Lengkap' ? 1000 : 0) +
              groupedStrukturToFlat(candidate.struktur).length;
            const chosenId = prevIsCanonical
              ? prev.id
              : nextIsCanonical
                ? candidate.id
                : prev.id || candidate.id;
            if (nextScore >= prevScore) {
              periodMap.set(key, {
                ...prev,
                ...candidate,
                id: chosenId,
                fileSpUrl: candidate.fileSpUrl || prev.fileSpUrl,
                fileLampiranUrl: candidate.fileLampiranUrl || prev.fileLampiranUrl,
                nomorSp:
                  candidate.nomorSp && candidate.nomorSp !== '-'
                    ? candidate.nomorSp
                    : prev.nomorSp,
                kelengkapanArsip:
                  candidate.kelengkapanArsip === 'SK Lengkap' ||
                  prev.kelengkapanArsip === 'SK Lengkap'
                    ? 'SK Lengkap'
                    : 'Arsip Susunan Pengurus',
                createdAt: prev.createdAt || candidate.createdAt,
                createdBy: prev.createdBy || candidate.createdBy,
              });
            } else {
              periodMap.set(key, {
                ...prev,
                id: chosenId,
                fileSpUrl: prev.fileSpUrl || candidate.fileSpUrl,
                fileLampiranUrl: prev.fileLampiranUrl || candidate.fileLampiranUrl,
                nomorSp:
                  prev.nomorSp && prev.nomorSp !== '-'
                    ? prev.nomorSp
                    : candidate.nomorSp,
                kelengkapanArsip:
                  candidate.kelengkapanArsip === 'SK Lengkap' ||
                  prev.kelengkapanArsip === 'SK Lengkap'
                    ? 'SK Lengkap'
                    : 'Arsip Susunan Pengurus',
              });
            }
          }
        };

        for (const item of sortedCandidates) {
          for (const p of item.periodes) {
            upsertPeriod(p);
          }
          if (item.periodes.length === 0) {
            const m = item.mapped;
            const grouped =
              m.struktur && groupedStrukturToFlat(m.struktur).length > 0
                ? m.struktur
                : flatStrukturToGrouped(m.strukturKepengurusan || []);
            if (
              m.periodeTerakhir ||
              (m.nomorSpTerakhir && m.nomorSpTerakhir !== '-') ||
              groupedStrukturToFlat(grouped).length > 0
            ) {
              const pId = buildPeriodeDocId(
                m.periodeTerakhir,
                m.nomorSpTerakhir,
                m.organisasi,
                m.driveFileId
              );
              upsertPeriod({
                id: pId,
                masaKhidmat: m.periodeTerakhir || computeDefaultMasaKhidmatPeriod('PK'),
                nomorSp: m.nomorSpTerakhir || '-',
                tanggalDitetapkan: m.tanggalMulaiTerakhir || '',
                tanggalBerakhir: m.tanggalBerakhirTerakhir || '',
                isPeriodeTerbaru: false,
                kelengkapanArsip: m.statusArsipTerakhir,
                fileSpUrl: m.fileSpUrl || '',
                fileLampiranUrl: m.fileLampiranUrl || m.driveFileUrl || '',
                fileName: m.driveFileName || '',
                driveFileId: m.driveFileId || '',
                organisasi: m.organisasi,
                namaKetua: m.namaKetua,
                namaSekretaris: m.namaSekretaris,
                namaPembina: m.namaPembina,
                struktur: grouped,
              });
            }
          }
        }

        const allConsolidated = Array.from(periodMap.values()).sort(comparePeriodesDesc);
        const nonSpPeriodes = allConsolidated.filter(
          (p) =>
            !isPengesahanOnlyRecord({
              struktur: p.struktur,
              namaKetua: p.namaKetua,
              namaSekretaris: p.namaSekretaris,
              nomorSp: p.nomorSp,
              fileSpUrl: p.fileSpUrl,
              fileName: p.fileName,
            })
        );
        const consolidatedPeriodes =
          nonSpPeriodes.length > 0 ? nonSpPeriodes : allConsolidated;
        periodesConsolidated += consolidatedPeriodes.length;

        const latestPeriode = consolidatedPeriodes[0];
        const mergedMetadata = sortedCandidates.reduce<Partial<MasterPK>>((acc, item) => {
          const m = item.mapped;
          return {
            pkId: acc.pkId || m.pkId,
            namaPk: acc.namaPk || m.namaPk,
            organisasi: acc.organisasi || m.organisasi,
            jenisLembaga: acc.jenisLembaga || m.jenisLembaga,
            kecamatan:
              acc.kecamatan && acc.kecamatan !== 'Kab. Cirebon' ? acc.kecamatan : m.kecamatan,
            zona: acc.zona || m.zona,
            koorzon: acc.koorzon || m.koorzon,
            alamat: acc.alamat || m.alamat,
            noHp: acc.noHp || m.noHp,
            emailKomisariat: acc.emailKomisariat || m.emailKomisariat,
            tanggalBerdiri: acc.tanggalBerdiri || m.tanggalBerdiri,
            jumlahAnggota: Math.max(acc.jumlahAnggota || 0, m.jumlahAnggota || 0),
            jumlahKunjungan: Math.max(acc.jumlahKunjungan || 0, m.jumlahKunjungan || 0),
            statusVisitasi:
              acc.statusVisitasi === 'Visitasi' || m.statusVisitasi === 'Visitasi'
                ? 'Visitasi'
                : 'Unvisited',
            priority: acc.priority || m.priority,
            taskType: acc.taskType || m.taskType,
            lat: isValidLatLng(acc.lat, acc.lng) ? acc.lat : m.lat,
            lng: isValidLatLng(acc.lat, acc.lng) ? acc.lng : m.lng,
            logoUrl: acc.logoUrl || m.logoUrl,
            workspace_id: acc.workspace_id || m.workspace_id,
          };
        }, {});

        const parentPayload = stripUndefinedDeep(
          sanitizeMasterPkParentPayload(
            buildParentWritePayload(
              {
                ...mergedMetadata,
                namaPk: mergedMetadata.namaPk || primary.mapped.namaPk || 'Komisariat Tanpa Nama',
                organisasi: mergedMetadata.organisasi || primary.mapped.organisasi || 'IPNU',
                zona: mergedMetadata.zona || primary.mapped.zona || 'Zona 1',
                periodeTerakhir: latestPeriode?.masaKhidmat || primary.mapped.periodeTerakhir,
                nomorSpTerakhir: latestPeriode?.nomorSp || primary.mapped.nomorSpTerakhir,
                tanggalMulaiTerakhir:
                  latestPeriode?.tanggalDitetapkan || primary.mapped.tanggalMulaiTerakhir,
                tanggalBerakhirTerakhir:
                  latestPeriode?.tanggalBerakhir || primary.mapped.tanggalBerakhirTerakhir,
                statusArsipTerakhir:
                  latestPeriode?.kelengkapanArsip || primary.mapped.statusArsipTerakhir,
                fileSpUrl: latestPeriode?.fileSpUrl ?? primary.mapped.fileSpUrl,
                fileLampiranUrl:
                  latestPeriode?.fileLampiranUrl ?? primary.mapped.fileLampiranUrl,
                driveFileId: latestPeriode?.driveFileId ?? primary.mapped.driveFileId,
                driveFileName: latestPeriode?.fileName ?? primary.mapped.driveFileName,
                driveFileUrl:
                  latestPeriode?.fileLampiranUrl ||
                  latestPeriode?.fileSpUrl ||
                  primary.mapped.driveFileUrl,
                namaKetua: latestPeriode?.namaKetua || primary.mapped.namaKetua,
                namaSekretaris: latestPeriode?.namaSekretaris || primary.mapped.namaSekretaris,
                namaPembina: latestPeriode?.namaPembina || primary.mapped.namaPembina,
                periodesCount: consolidatedPeriodes.length,
              },
              primary.source !== 'master_pk'
            )
          )
        );

        if (primary.source === 'master_pk') {
          parentUpsertOps.push({
            type: 'update',
            ref: doc(db, COLLECTION_NAME, canonicalId),
            data: {
              ...parentPayload,
              updatedAt: nowIso,
              updatedBy: userId,
            },
          });
        } else {
          parentUpsertOps.push({
            type: 'set',
            ref: doc(db, COLLECTION_NAME, canonicalId),
            data: {
              ...parentPayload,
              createdAt: primary.mapped.createdAt || nowIso,
              createdBy: primary.mapped.createdBy || userId,
              updatedAt: nowIso,
              updatedBy: userId,
            },
          });
        }

        const keptPeriodeIdsOnCanonical = new Set<string>();
        consolidatedPeriodes.forEach((p, idx) => {
          const finalPeriodeId =
            p.id ||
            buildPeriodeDocId(
              p.masaKhidmat,
              p.nomorSp,
              p.organisasi || mergedMetadata.organisasi,
              p.driveFileId
            );
          keptPeriodeIdsOnCanonical.add(finalPeriodeId);
          const alreadyExistsOnCanonical =
            primary.source === 'master_pk' && existingPeriodeIdsOnCanonical.has(finalPeriodeId);

          const basePeriodeData = stripUndefinedDeep(
            sanitizeMasterPkPeriodePayload({
              masaKhidmat: p.masaKhidmat || '',
              nomorSp: p.nomorSp || '-',
              tanggalDitetapkan: p.tanggalDitetapkan || '',
              tanggalBerakhir: p.tanggalBerakhir || '',
              isPeriodeTerbaru: idx === 0,
              kelengkapanArsip:
                p.kelengkapanArsip ||
                (p.fileSpUrl || (p.nomorSp && p.nomorSp !== '-')
                  ? 'SK Lengkap'
                  : 'Arsip Susunan Pengurus'),
              fileSpUrl: p.fileSpUrl || '',
              fileLampiranUrl: p.fileLampiranUrl || '',
              fileName: p.fileName || '',
              driveFileId: p.driveFileId || '',
              organisasi: p.organisasi || mergedMetadata.organisasi || 'IPNU',
              namaKetua: p.namaKetua || '',
              namaSekretaris: p.namaSekretaris || '',
              namaPembina: p.namaPembina || '',
              struktur: p.struktur || EMPTY_MASTER_PK_STRUKTUR,
              ...(alreadyExistsOnCanonical
                ? {}
                : {
                    createdAt: p.createdAt || nowIso,
                    createdBy: p.createdBy || userId,
                  }),
              updatedAt: nowIso,
              updatedBy: userId,
            })
          );

          periodeUpsertOps.push({
            type: alreadyExistsOnCanonical ? 'update' : 'set',
            ref: doc(db, COLLECTION_NAME, canonicalId, 'periodes', finalPeriodeId),
            data: basePeriodeData,
          });
        });

        // Remove superseded duplicate/SP-only periodes on the canonical document
        if (primary.source === 'master_pk') {
          for (const existingPerId of existingPeriodeIdsOnCanonical) {
            if (!keptPeriodeIdsOnCanonical.has(existingPerId)) {
              obsoletePeriodeDeleteOps.push({
                type: 'delete',
                ref: doc(db, COLLECTION_NAME, canonicalId, 'periodes', existingPerId),
              });
            }
          }
        }

        // Clean up duplicate master_pk docs and legacy pks docs in group
        const obsoleteIds = new Set<string>();
        for (const item of sortedCandidates) {
          if (item.source === 'master_pk' && item.id !== canonicalId) {
            obsoleteIds.add(item.id);
            duplicateDocsRemoved++;
            for (const subP of item.periodes) {
              obsoletePeriodeDeleteOps.push({
                type: 'delete',
                ref: doc(db, COLLECTION_NAME, item.id, 'periodes', subP.id),
              });
            }
            obsoleteParentDeleteOps.push({
              type: 'delete',
              ref: doc(db, COLLECTION_NAME, item.id),
            });
          } else if (item.source === 'pks') {
            obsoleteIds.add(item.id);
            legacyPksMigrated++;
            legacyDeleteOps.push({
              type: 'delete',
              ref: doc(db, LEGACY_PKS_COLLECTION, item.id),
            });
          }
        }

        // Re-point any workspaces or pimpinan referencing obsolete IDs
        for (const wsDoc of wsSnap?.docs || []) {
          const wsData = wsDoc.data();
          if (wsData.master_pk_id && obsoleteIds.has(wsData.master_pk_id)) {
            workspaceRelinkOps.push({
              type: 'update',
              ref: doc(db, 'workspaces', wsDoc.id),
              data: { master_pk_id: canonicalId, updated_at: nowIso },
            });
          }
        }
        for (const pimDoc of pimSnap?.docs || []) {
          const pimData = pimDoc.data();
          if (pimData.pkDocId && obsoleteIds.has(pimData.pkDocId)) {
            pimpinanRelinkOps.push({
              type: 'update',
              ref: doc(db, 'pimpinan', pimDoc.id),
              data: { pkDocId: canonicalId, syncedFrom: COLLECTION_NAME, updatedAt: nowIso },
            });
          }
        }
      }

      const commitWithFallback = async (
        ops: BatchedWriteOp[],
        phaseLabel: string,
        throwIfAllFail = true
      ) => {
        if (ops.length === 0) return;
        try {
          await commitBatchedWrites(db, ops);
        } catch (batchErr: any) {
          console.warn(`${phaseLabel} batch fallback to single writes:`, batchErr);
          let succeeded = 0;
          let firstErr: any = batchErr;
          for (const op of ops) {
            try {
              await commitBatchedWrites(db, [op]);
              succeeded++;
            } catch (singleErr: any) {
              if (!firstErr) firstErr = singleErr;
              console.warn(`Skip ${phaseLabel} (${op.ref.path}):`, singleErr);
            }
          }
          if (throwIfAllFail && succeeded === 0) {
            throw firstErr;
          }
        }
      };

      // Phased commits: canonical parents -> consolidated periodes -> delete duplicate sub-periodes -> delete duplicate parents -> non-blocking secondary cleanup/relinks
      await commitWithFallback(parentUpsertOps, 'Canonical Master PK', true);
      await commitWithFallback(periodeUpsertOps, 'Consolidated Periode SK', true);
      await commitWithFallback(obsoletePeriodeDeleteOps, 'Obsolete Periode Delete', false);
      await commitWithFallback(obsoleteParentDeleteOps, 'Duplicate Master PK Delete', true);
      await commitWithFallback(legacyDeleteOps, 'Legacy PKS Delete', false);
      await commitWithFallback(workspaceRelinkOps, 'Workspace Relink', false);
      await commitWithFallback(pimpinanRelinkOps, 'Pimpinan Relink', false);

      return {
        mergedGroups,
        duplicateDocsRemoved,
        legacyPksMigrated,
        periodesConsolidated,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, COLLECTION_NAME, auth);
      throw error;
    }
  },

  previewAndCleanupPengesahanAndVakumPks: async (
    userId: string,
    options?: {
      dryRun?: boolean;
      includePengesahanOnly?: boolean;
      includeVakum?: boolean;
      includeNonAktifRevitalisasi?: boolean;
    }
  ): Promise<{
    dryRun: boolean;
    pengesahanOnlyPeriodesCount: number;
    pengesahanOnlyParentsCount: number;
    legacyPengesahanCount: number;
    vakumMasterPkCount: number;
    vakumPimpinanCount: number;
    revitalisasiCount: number;
    deletedPeriodesCount: number;
    deletedParentsCount: number;
    deletedLegacyCount: number;
    deletedPimpinanCount: number;
    recomputedParentsCount: number;
    unlinkedWorkspacesCount: number;
    samples: Array<{
      id: string;
      collection: 'master_pk' | 'pks' | 'pimpinan';
      nama: string;
      organisasi: string;
      category: 'pengesahan_only' | 'vakum' | 'revitalisasi';
      reason: string;
    }>;
  }> => {
    const dryRun = options?.dryRun ?? true;
    const includePengesahanOnly = options?.includePengesahanOnly ?? true;
    const includeVakum = options?.includeVakum ?? true;
    const includeNonAktifRevitalisasi = options?.includeNonAktifRevitalisasi ?? false;
    let lastDeletePath = COLLECTION_NAME;

    try {
      const [masterSnap, legacySnap, pimSnap, wsSnap] = await Promise.all([
        getDocs(query(collection(db, COLLECTION_NAME), limit(1000))),
        getDocs(query(collection(db, LEGACY_PKS_COLLECTION), limit(1000))).catch(() => null),
        getDocs(query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(1000))).catch(
          () => null
        ),
        getDocs(query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))).catch(
          () => null
        ),
      ]);

      // Fetch periodes subcollections in bounded parallel chunks of 10
      const periodesByMasterId = new Map<string, MasterPkPeriode[]>();
      const masterDocs = masterSnap.docs;
      for (let i = 0; i < masterDocs.length; i += 10) {
        const chunk = masterDocs.slice(i, i + 10);
        await Promise.all(
          chunk.map(async (d) => {
            try {
              const pSnap = await getDocs(collection(db, COLLECTION_NAME, d.id, 'periodes'));
              periodesByMasterId.set(
                d.id,
                pSnap.docs.map((pd) => mapPeriodeDoc(pd.id, pd.data()))
              );
            } catch {
              periodesByMasterId.set(d.id, []);
            }
          })
        );
      }

      const pimEntries = (pimSnap?.docs || []).map((d) => {
        const raw = d.data();
        let nama = raw.namaLembaga || '';
        if (raw._isEncrypted && nama) {
          try {
            nama = decryptData(nama);
          } catch {
            // keep raw
          }
        }
        return {
          id: d.id,
          raw,
          nama: String(nama || '').trim(),
          normKey: normalizeInstitutionMatchKey(nama),
          statusPimpinan: String(raw.statusPimpinan || '').trim(),
          organisasi: String(raw.organisasi || 'IPNU').trim(),
          pkDocId: String(raw.pkDocId || '').trim(),
          pkId: String(raw.pkId || '').trim(),
        };
      });

      const deletedMasterIds = new Set<string>();
      const periodeDeleteOps: BatchedWriteOp[] = [];
      const parentDeleteOps: BatchedWriteOp[] = [];
      const legacyDeleteOps: BatchedWriteOp[] = [];
      const pimpinanDeleteOps: BatchedWriteOp[] = [];
      const parentsToRecompute = new Set<string>();
      const samples: Array<{
        id: string;
        collection: 'master_pk' | 'pks' | 'pimpinan';
        nama: string;
        organisasi: string;
        category: 'pengesahan_only' | 'vakum' | 'revitalisasi';
        reason: string;
      }> = [];

      let pengesahanOnlyPeriodesCount = 0;
      let pengesahanOnlyParentsCount = 0;
      let legacyPengesahanCount = 0;
      let vakumMasterPkCount = 0;
      let vakumPimpinanCount = 0;
      let revitalisasiCount = 0;

      for (const d of masterDocs) {
        const raw = d.data();
        const mapped = mapMasterPkDoc(d.id, raw);
        const periodes = periodesByMasterId.get(d.id) || [];
        const normKey = normalizeInstitutionMatchKey(mapped.namaPk);

        const linkedPim = pimEntries.find(
          (p) =>
            p.pkDocId === d.id ||
            (mapped.pkId && p.pkId === mapped.pkId) ||
            (normKey && p.normKey === normKey && p.organisasi === mapped.organisasi)
        );

        const rawStatus = String(raw.status || '').trim();
        const isVakum =
          rawStatus === 'Vakum' ||
          mapped.status === 'Vakum' ||
          mapped.statusAktif === 'Masa Tenggang' ||
          linkedPim?.statusPimpinan === 'Vakum';
        const isRevitalisasi = !isVakum && mapped.statusAktif === 'Perlu Revitalisasi';
        if (isRevitalisasi) {
          revitalisasiCount++;
        }

        const spOnlyPeriodes = periodes.filter((p) =>
          isPengesahanOnlyRecord({
            struktur: p.struktur,
            namaKetua: p.namaKetua,
            namaSekretaris: p.namaSekretaris,
            nomorSp: p.nomorSp,
            fileSpUrl: p.fileSpUrl,
            fileName: p.fileName,
          })
        );
        const validPeriodes = periodes.filter((p) => !spOnlyPeriodes.some((sp) => sp.id === p.id));

        const parentItselfIsPengesahanOnly =
          validPeriodes.length === 0 &&
          isPengesahanOnlyRecord({
            struktur: mapped.struktur,
            strukturKepengurusan: mapped.strukturKepengurusan,
            namaKetua: mapped.namaKetua,
            namaSekretaris: mapped.namaSekretaris,
            nomorSp: mapped.nomorSpTerakhir,
            fileSpUrl: mapped.fileSpUrl,
            fileName: mapped.driveFileName,
          });

        if (isVakum && includeVakum) {
          vakumMasterPkCount++;
          deletedMasterIds.add(d.id);
          for (const p of periodes) {
            periodeDeleteOps.push({
              type: 'delete',
              ref: doc(db, COLLECTION_NAME, d.id, 'periodes', p.id),
            });
          }
          parentDeleteOps.push({ type: 'delete', ref: doc(db, COLLECTION_NAME, d.id) });
          samples.push({
            id: d.id,
            collection: 'master_pk',
            nama: mapped.namaPk || d.id,
            organisasi: mapped.organisasi,
            category: 'vakum',
            reason:
              rawStatus === 'Vakum' || linkedPim?.statusPimpinan === 'Vakum'
                ? 'Status Komisariat Vakum'
                : 'Masa Tenggang / Vakum',
          });
          continue;
        }

        if (isRevitalisasi && includeNonAktifRevitalisasi) {
          deletedMasterIds.add(d.id);
          for (const p of periodes) {
            periodeDeleteOps.push({
              type: 'delete',
              ref: doc(db, COLLECTION_NAME, d.id, 'periodes', p.id),
            });
          }
          parentDeleteOps.push({ type: 'delete', ref: doc(db, COLLECTION_NAME, d.id) });
          samples.push({
            id: d.id,
            collection: 'master_pk',
            nama: mapped.namaPk || d.id,
            organisasi: mapped.organisasi,
            category: 'revitalisasi',
            reason: 'Status Perlu Revitalisasi / SP Non-Aktif',
          });
          continue;
        }

        if (includePengesahanOnly) {
          if (parentItselfIsPengesahanOnly) {
            pengesahanOnlyParentsCount++;
            pengesahanOnlyPeriodesCount += spOnlyPeriodes.length;
            deletedMasterIds.add(d.id);
            for (const p of periodes) {
              periodeDeleteOps.push({
                type: 'delete',
                ref: doc(db, COLLECTION_NAME, d.id, 'periodes', p.id),
              });
            }
            parentDeleteOps.push({ type: 'delete', ref: doc(db, COLLECTION_NAME, d.id) });
            samples.push({
              id: d.id,
              collection: 'master_pk',
              nama: mapped.namaPk || d.id,
              organisasi: mapped.organisasi,
              category: 'pengesahan_only',
              reason: 'Hanya Surat Pengesahan (tanpa daftar pengurus)',
            });
          } else if (spOnlyPeriodes.length > 0) {
            pengesahanOnlyPeriodesCount += spOnlyPeriodes.length;
            for (const sp of spOnlyPeriodes) {
              periodeDeleteOps.push({
                type: 'delete',
                ref: doc(db, COLLECTION_NAME, d.id, 'periodes', sp.id),
              });
            }
            parentsToRecompute.add(d.id);
            samples.push({
              id: d.id,
              collection: 'master_pk',
              nama: mapped.namaPk || d.id,
              organisasi: mapped.organisasi,
              category: 'pengesahan_only',
              reason: `${spOnlyPeriodes.length} periode hanya berisi Surat Pengesahan`,
            });
          }
        }
      }

      // Check legacy pks docs
      for (const d of legacySnap?.docs || []) {
        const raw = d.data();
        const mapped = mapMasterPkDoc(d.id, raw);
        const rawStatus = String(raw.status || '').trim();
        const isVakum =
          rawStatus === 'Vakum' || mapped.status === 'Vakum' || mapped.statusAktif === 'Masa Tenggang';
        const isRevitalisasi = !isVakum && mapped.statusAktif === 'Perlu Revitalisasi';
        const isSpOnly = isPengesahanOnlyRecord({
          struktur: mapped.struktur,
          strukturKepengurusan: mapped.strukturKepengurusan,
          namaKetua: mapped.namaKetua,
          namaSekretaris: mapped.namaSekretaris,
          nomorSp: mapped.nomorSpTerakhir,
          fileSpUrl: mapped.fileSpUrl,
          fileName: mapped.driveFileName,
        });

        if (
          (isVakum && includeVakum) ||
          (isRevitalisasi && includeNonAktifRevitalisasi) ||
          (isSpOnly && includePengesahanOnly)
        ) {
          if (isSpOnly) legacyPengesahanCount++;
          else if (isVakum) vakumMasterPkCount++;
          legacyDeleteOps.push({ type: 'delete', ref: doc(db, LEGACY_PKS_COLLECTION, d.id) });
          samples.push({
            id: d.id,
            collection: 'pks',
            nama: mapped.namaPk || d.id,
            organisasi: mapped.organisasi,
            category: isSpOnly ? 'pengesahan_only' : isVakum ? 'vakum' : 'revitalisasi',
            reason: isSpOnly
              ? 'Arsip lama hanya Surat Pengesahan'
              : isVakum
                ? 'Arsip lama berstatus Vakum'
                : 'Arsip lama berstatus Non-Aktif / Revitalisasi',
          });
        }
      }

      // Check pimpinan PK entries that are Vakum or linked to deleted master_pk records
      for (const pim of pimEntries) {
        const linkedDeleted = pim.pkDocId && deletedMasterIds.has(pim.pkDocId);
        const isPimVakum = pim.statusPimpinan === 'Vakum' && includeVakum;
        const isPimNonAktif = pim.statusPimpinan === 'Non Aktif' && includeNonAktifRevitalisasi;

        if (linkedDeleted || isPimVakum || isPimNonAktif) {
          if (isPimVakum) vakumPimpinanCount++;
          pimpinanDeleteOps.push({ type: 'delete', ref: doc(db, 'pimpinan', pim.id) });
          if (!linkedDeleted) {
            samples.push({
              id: pim.id,
              collection: 'pimpinan',
              nama: pim.nama || pim.id,
              organisasi: pim.organisasi,
              category: isPimVakum ? 'vakum' : 'revitalisasi',
              reason: isPimVakum
                ? 'Database Pimpinan PK berstatus Vakum'
                : 'Database Pimpinan PK berstatus Non Aktif',
            });
          }
        }
      }

      // Check workspace links to deleted master_pk docs
      const workspaceUnlinkOps: BatchedWriteOp[] = [];
      const nowIso = new Date().toISOString();
      for (const wsDoc of wsSnap?.docs || []) {
        const wsData = wsDoc.data();
        if (wsData.master_pk_id && deletedMasterIds.has(String(wsData.master_pk_id))) {
          workspaceUnlinkOps.push({
            type: 'update',
            ref: doc(db, 'workspaces', wsDoc.id),
            data: { master_pk_id: '', updated_at: nowIso },
          });
        }
      }

      let actualDeletedPeriodes = 0;
      let actualDeletedParents = 0;
      let actualDeletedLegacy = 0;
      let actualDeletedPimpinan = 0;
      let actualRecomputed = 0;

      if (!dryRun) {
        if (periodeDeleteOps.length > 0) {
          try {
            await commitBatchedWrites(db, periodeDeleteOps);
            actualDeletedPeriodes = periodeDeleteOps.length;
          } catch {
            for (const op of periodeDeleteOps) {
              try {
                await commitBatchedWrites(db, [op]);
                actualDeletedPeriodes++;
              } catch (singleErr) {
                lastDeletePath = op.ref.path;
                throw singleErr;
              }
            }
          }
        }
        if (parentDeleteOps.length > 0) {
          try {
            await commitBatchedWrites(db, parentDeleteOps);
            actualDeletedParents = parentDeleteOps.length;
          } catch {
            for (const op of parentDeleteOps) {
              try {
                await commitBatchedWrites(db, [op]);
                actualDeletedParents++;
              } catch (singleErr) {
                lastDeletePath = op.ref.path;
                throw singleErr;
              }
            }
          }
        }
        if (legacyDeleteOps.length > 0) {
          try {
            await commitBatchedWrites(db, legacyDeleteOps);
            actualDeletedLegacy = legacyDeleteOps.length;
          } catch {
            for (const op of legacyDeleteOps) {
              try {
                await commitBatchedWrites(db, [op]);
                actualDeletedLegacy++;
              } catch (singleErr) {
                console.warn(`Skip legacy pks cleanup (${op.ref.path}):`, singleErr);
              }
            }
          }
        }
        if (pimpinanDeleteOps.length > 0) {
          try {
            await commitBatchedWrites(db, pimpinanDeleteOps);
            actualDeletedPimpinan = pimpinanDeleteOps.length;
          } catch {
            for (const op of pimpinanDeleteOps) {
              try {
                await commitBatchedWrites(db, [op]);
                actualDeletedPimpinan++;
              } catch (singleErr) {
                console.warn(`Skip pimpinan cleanup (${op.ref.path}):`, singleErr);
              }
            }
          }
        }
        if (workspaceUnlinkOps.length > 0) {
          try {
            await commitBatchedWrites(db, workspaceUnlinkOps);
          } catch {
            for (const op of workspaceUnlinkOps) {
              try {
                await commitBatchedWrites(db, [op]);
              } catch (singleWsErr) {
                console.warn(`Skip workspace unlink (${op.ref.path}):`, singleWsErr);
              }
            }
          }
        }
        for (const pkId of parentsToRecompute) {
          if (!deletedMasterIds.has(pkId)) {
            try {
              await recomputeParentFromPeriodes(pkId, userId);
              actualRecomputed++;
            } catch (recErr) {
              console.warn(`Non-blocking recomputeParentFromPeriodes(${pkId}) notice:`, recErr);
            }
          }
        }
      }

      return {
        dryRun,
        pengesahanOnlyPeriodesCount,
        pengesahanOnlyParentsCount,
        legacyPengesahanCount,
        vakumMasterPkCount,
        vakumPimpinanCount,
        revitalisasiCount,
        deletedPeriodesCount: dryRun ? 0 : actualDeletedPeriodes,
        deletedParentsCount: dryRun ? 0 : actualDeletedParents,
        deletedLegacyCount: dryRun ? 0 : actualDeletedLegacy,
        deletedPimpinanCount: dryRun ? 0 : actualDeletedPimpinan,
        recomputedParentsCount: dryRun ? 0 : actualRecomputed,
        unlinkedWorkspacesCount: workspaceUnlinkOps.length,
        samples: samples.slice(0, 60),
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, lastDeletePath, auth);
      throw error;
    }
  },
};
