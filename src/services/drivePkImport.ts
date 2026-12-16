import { collection, doc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { MasterPK, PkStrukturItem } from './pkService';
import { resolveEntityCoordinates } from '../utils/coordinateSync';
import { decryptData, encryptData } from '../utils/securityEncryption';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { BatchedWriteOp, commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';

export const TARGET_DRIVE_FOLDER_ID = '1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx';
export const TARGET_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${TARGET_DRIVE_FOLDER_ID}?usp=drive_link`;

export interface ParsedDrivePkRecord {
  driveFileId: string;
  driveFileName: string;
  driveFileUrl: string;
  namaPK: string;
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  zona: string;
  koorzon: string;
  namaKetua: string;
  namaSekretaris: string;
  namaPembina: string;
  strukturKepengurusan: PkStrukturItem[];
  nomor_sk: string;
  masaKhidmat: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  status: 'Aktif' | 'Vakum' | 'Non Aktif';
  status_sk: 'active' | 'expired';
}

export function extractDriveFolderId(input?: string): string {
  const raw = (input || '').trim();
  if (!raw) return TARGET_DRIVE_FOLDER_ID;
  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];
  return raw;
}

export function evaluateSkActiveStatus(
  _tglMulai?: string,
  tglBerakhir?: string,
  masaKhidmat?: string
): 'Aktif' | 'Vakum' | 'Non Aktif' {
  const today = new Date().toISOString().slice(0, 10);
  if (tglBerakhir && /^\d{4}-\d{2}-\d{2}$/.test(tglBerakhir)) {
    if (today <= tglBerakhir) return 'Aktif';
    const diffDays = Math.floor(
      (new Date(today).getTime() - new Date(tglBerakhir).getTime()) / (1000 * 60 * 60 * 24)
    );
    return diffDays <= 365 ? 'Vakum' : 'Non Aktif';
  }
  const yearMatch = (masaKhidmat || '').match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (yearMatch) {
    const endYear = parseInt(yearMatch[2], 10);
    const currentYear = new Date().getFullYear();
    if (currentYear < endYear) return 'Aktif';
    if (currentYear === endYear) return 'Vakum';
    return 'Non Aktif';
  }
  return 'Vakum';
}

export function normalizeInstitutionMatchKey(name?: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\bpondok\s+pesantren\b/g, 'ponpes')
    .replace(/\bpon-?pes\b/g, 'ponpes')
    .replace(/\bmadrasah\s+tsanawiyah\b/g, 'mts')
    .replace(/\bmadrasah\s+aliyah\b/g, 'ma')
    .replace(/\bnahdlatul\s+ulama\b/g, 'nu')
    .replace(/\bcirebon\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function scanKomisariatFromDriveFolder(
  folderUrlOrId?: string,
  refresh = false
): Promise<{
  folderId: string;
  folderName: string;
  totalFilesScanned: number;
  skippedWithoutStrukturCount: number;
  records: ParsedDrivePkRecord[];
}> {
  const folderId = extractDriveFolderId(folderUrlOrId);
  const res = await fetch(
    `/api/drive-pk/scan?folderId=${encodeURIComponent(folderId)}${refresh ? '&refresh=1' : ''}`
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || 'Gagal membaca folder SK Google Drive');
  }
  const records: ParsedDrivePkRecord[] = Array.isArray(payload.records)
    ? payload.records
        .filter(
          (rec: ParsedDrivePkRecord) =>
            Array.isArray(rec.strukturKepengurusan) && rec.strukturKepengurusan.length > 0
        )
        .map((rec: ParsedDrivePkRecord) => {
          const status = evaluateSkActiveStatus(rec.tgl_mulai_sk, rec.tgl_berakhir_sk, rec.masaKhidmat);
          return {
            ...rec,
            status,
            status_sk: status === 'Aktif' ? 'active' : 'expired',
          };
        })
    : [];

  return {
    folderId: payload.folderId || folderId,
    folderName: payload.folderName || 'Folder SK Komisariat',
    totalFilesScanned: Number(payload.totalFilesScanned || records.length),
    skippedWithoutStrukturCount: Number(payload.skippedWithoutStrukturCount || 0),
    records,
  };
}

export async function parseUploadedSkFile(file: File): Promise<ParsedDrivePkRecord> {
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/drive-pk/parse-upload', {
    method: 'POST',
    body: formData,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok || !payload.record) {
    throw new Error(payload?.error || 'Gagal membaca dokumen SK');
  }
  const rec = payload.record as ParsedDrivePkRecord;
  if (!Array.isArray(rec.strukturKepengurusan) || rec.strukturKepengurusan.length === 0) {
    throw new Error(
      'Dokumen tidak memiliki data Struktur Kepengurusan (Surat Pengesahan tanpa struktur tidak dimasukkan).'
    );
  }
  const status = evaluateSkActiveStatus(rec.tgl_mulai_sk, rec.tgl_berakhir_sk, rec.masaKhidmat);
  return {
    ...rec,
    status,
    status_sk: status === 'Aktif' ? 'active' : 'expired',
  };
}

export async function saveParsedRecordsToMasterPK(
  records: ParsedDrivePkRecord[],
  userId: string
): Promise<{
  importedCount: number;
  createdCount: number;
  updatedCount: number;
  activeCount: number;
  vakumCount: number;
  nonAktifCount: number;
}> {
  const [existingSnap, pimpinanSnap] = await Promise.all([
    getDocs(query(collection(db, 'pks'), limit(500))),
    getDocs(query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(500))),
  ]);

  const existingPks = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() } as MasterPK));
  const existingPimpinans = pimpinanSnap.docs.map((d) => {
    const raw = d.data();
    const rawName = raw._isEncrypted && raw.namaLembaga ? decryptData(raw.namaLembaga) : raw.namaLembaga;
    return {
      id: d.id,
      raw,
      normName: normalizeInstitutionMatchKey(rawName),
    };
  });

  const zoneCounts = new Map<string, number>();
  for (const p of existingPks) {
    const z = p.zona || 'Zona 1';
    zoneCounts.set(z, (zoneCounts.get(z) || 0) + 1);
  }

  let importedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let activeCount = 0;
  let vakumCount = 0;
  let nonAktifCount = 0;

  const ops: BatchedWriteOp[] = [];
  const nowIso = new Date().toISOString();

  const validRecords = records.filter(
    (item) => Array.isArray(item.strukturKepengurusan) && item.strukturKepengurusan.length > 0
  );

  for (const item of validRecords) {
    const evaluatedStatus = evaluateSkActiveStatus(
      item.tgl_mulai_sk,
      item.tgl_berakhir_sk,
      item.masaKhidmat
    );
    if (evaluatedStatus === 'Aktif') activeCount++;
    else if (evaluatedStatus === 'Vakum') vakumCount++;
    else nonAktifCount++;

    const normKey = normalizeInstitutionMatchKey(item.namaPK);
    const existingMatch = existingPks.find(
      (p) =>
        (item.driveFileId && p.driveFileId === item.driveFileId) ||
        normalizeInstitutionMatchKey(p.namaPK) === normKey
    );

    const statusSk = evaluatedStatus === 'Aktif' ? 'active' : 'expired';
    const struktur = (item.strukturKepengurusan || []).slice(0, 100);
    const targetZona = item.zona || existingMatch?.zona || 'Zona 1';
    const targetKecamatan = item.kecamatan || existingMatch?.kecamatan || '';

    const resolvedCoords = resolveEntityCoordinates({
      primaryLat: existingMatch?.lat,
      primaryLng: existingMatch?.lng,
      kecamatan: targetKecamatan,
      alamat: existingMatch?.alamat || (targetKecamatan ? `Kec. ${targetKecamatan}, Kab. Cirebon` : 'Kab. Cirebon'),
      organisasi: item.organisasi,
    });

    let targetPkDocId: string;
    let targetPkId: string;

    if (existingMatch) {
      targetPkDocId = existingMatch.id;
      targetPkId = existingMatch.pkId || '';
      ops.push({
        type: 'update',
        ref: doc(db, 'pks', existingMatch.id),
        data: {
          namaPK: item.namaPK,
          organisasi: item.organisasi,
          kecamatan: targetKecamatan,
          zona: targetZona,
          koorzon: item.koorzon || existingMatch.koorzon || 'Koorzon 1',
          namaKetua: item.namaKetua || existingMatch.namaKetua || '',
          namaSekretaris: item.namaSekretaris || existingMatch.namaSekretaris || '',
          namaPembina: item.namaPembina || existingMatch.namaPembina || '',
          strukturKepengurusan: struktur,
          status: evaluatedStatus,
          status_sk: statusSk,
          nomor_sk: item.nomor_sk || existingMatch.nomor_sk || '',
          masaKhidmat: item.masaKhidmat || existingMatch.masaKhidmat || '',
          tgl_mulai_sk: item.tgl_mulai_sk || existingMatch.tgl_mulai_sk || '',
          tgl_berakhir_sk: item.tgl_berakhir_sk || existingMatch.tgl_berakhir_sk || '',
          driveFileId: item.driveFileId || existingMatch.driveFileId || '',
          driveFileName: item.driveFileName || existingMatch.driveFileName || '',
          driveFileUrl: item.driveFileUrl || existingMatch.driveFileUrl || '',
          lat: resolvedCoords.lat,
          lng: resolvedCoords.lng,
          updatedAt: nowIso,
          updatedBy: userId,
        },
      });
      updatedCount++;
      importedCount++;
    } else {
      const nextCount = (zoneCounts.get(targetZona) || 0) + 1;
      zoneCounts.set(targetZona, nextCount);
      const cleanNama = item.namaPK.replace(/\s+/g, '').toUpperCase();
      const cleanZona = targetZona.replace(/\s+/g, '').toUpperCase();
      targetPkId = `${cleanNama}_${cleanZona}_${String(nextCount).padStart(3, '0')}`;

      const newPkRef = makeDocRef(db, 'pks');
      targetPkDocId = newPkRef.id;
      ops.push({
        type: 'set',
        ref: newPkRef,
        data: {
          pkId: targetPkId,
          namaPK: item.namaPK,
          alamat: targetKecamatan ? `Kec. ${targetKecamatan}, Kab. Cirebon` : 'Kab. Cirebon',
          zona: targetZona,
          koorzon: item.koorzon || 'Koorzon 1',
          status: evaluatedStatus,
          organisasi: item.organisasi,
          kecamatan: targetKecamatan,
          namaKetua: item.namaKetua || '',
          namaSekretaris: item.namaSekretaris || '',
          namaPembina: item.namaPembina || '',
          strukturKepengurusan: struktur,
          noHp: '',
          emailKomisariat: '',
          tanggalBerdiri: item.tgl_mulai_sk || '',
          jumlahAnggota: 0,
          statusVisitasi: 'Unvisited',
          priority: 'Medium',
          taskType: 'Regular Visit',
          lat: resolvedCoords.lat,
          lng: resolvedCoords.lng,
          nomor_sk: item.nomor_sk || '',
          status_sk: statusSk,
          masaKhidmat: item.masaKhidmat || '',
          tgl_mulai_sk: item.tgl_mulai_sk || '',
          tgl_berakhir_sk: item.tgl_berakhir_sk || '',
          driveFileId: item.driveFileId || '',
          driveFileName: item.driveFileName || '',
          driveFileUrl: item.driveFileUrl || '',
          createdAt: nowIso,
          createdBy: userId,
        },
      });
      createdCount++;
      importedCount++;
    }

    const matchedPim = existingPimpinans.find(
      (p) =>
        p.raw.pkDocId === targetPkDocId ||
        (targetPkId && p.raw.pkId === targetPkId) ||
        (normKey && p.normName === normKey)
    );

    if (matchedPim) {
      const shouldEncrypt = matchedPim.raw._isEncrypted === true;
      const wrapField = (val: string) => (shouldEncrypt && val ? encryptData(val).encrypted : val);
      const pimPatch: Record<string, any> = {
        pkDocId: targetPkDocId,
        pkId: targetPkId,
        statusPimpinan: evaluatedStatus,
        organisasi: item.organisasi,
        kecamatan: targetKecamatan,
        zona: targetZona,
        koorzon: item.koorzon || matchedPim.raw.koorzon || 'Koorzon 1',
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        updatedAt: nowIso,
      };
      if (item.namaPK) pimPatch.namaLembaga = wrapField(item.namaPK);
      if (item.namaKetua) pimPatch.namaKetua = wrapField(item.namaKetua);
      ops.push({ type: 'update', ref: doc(db, 'pimpinan', matchedPim.id), data: pimPatch });
    } else {
      const newPimRef = makeDocRef(db, 'pimpinan');
      const pimPayload: Record<string, any> = {
        namaLembaga: item.namaPK,
        jenis: 'PK',
        namaKetua: item.namaKetua || '',
        noHp: '',
        email: '',
        alamatDomisili: targetKecamatan ? `Kec. ${targetKecamatan}, Kab. Cirebon` : 'Kab. Cirebon',
        masaKhidmat: item.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
        statusPimpinan: evaluatedStatus,
        organisasi: item.organisasi,
        kecamatan: targetKecamatan,
        zona: targetZona,
        koorzon: item.koorzon || 'Koorzon 1',
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        pkDocId: targetPkDocId,
        pkId: targetPkId,
        jumlahAnggota: existingMatch?.jumlahAnggota || 0,
        syncedFrom: 'pks',
        createdAt: nowIso,
        createdBy: userId,
      };
      ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
        if (pimPayload[f]) {
          pimPayload[f] = encryptData(pimPayload[f]).encrypted;
        }
      });
      pimPayload._isEncrypted = true;
      ops.push({ type: 'set', ref: newPimRef, data: pimPayload });
    }
  }

  await commitBatchedWrites(db, ops);

  return {
    importedCount,
    createdCount,
    updatedCount,
    activeCount,
    vakumCount,
    nonAktifCount,
  };
}

export async function importKomisariatFromDriveFolder(
  userId: string,
  folderUrlOrId?: string
) {
  const scanned = await scanKomisariatFromDriveFolder(folderUrlOrId, false);
  return saveParsedRecordsToMasterPK(scanned.records, userId);
}
