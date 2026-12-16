import { collection, getDocs, query } from 'firebase/firestore';
import { db } from '../firebase';
import { pkService, MasterPK, PkStrukturItem } from './pkService';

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
    ? payload.records.map((rec: ParsedDrivePkRecord) => {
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
  const existingSnap = await getDocs(query(collection(db, 'pks')));
  const existingPks = existingSnap.docs.map((d) => ({ id: d.id, ...d.data() } as MasterPK));

  let importedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let activeCount = 0;
  let vakumCount = 0;
  let nonAktifCount = 0;

  for (const item of records) {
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

    if (existingMatch) {
      await pkService.updatePK(
        existingMatch.id,
        {
          namaPK: item.namaPK,
          organisasi: item.organisasi,
          kecamatan: item.kecamatan || existingMatch.kecamatan || '',
          zona: item.zona || existingMatch.zona || 'Zona 1',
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
        },
        userId
      );
      updatedCount++;
      importedCount++;
    } else {
      const pkId = await pkService.generatePkId(item.namaPK, item.zona || 'Zona 1');
      await pkService.addPK(
        {
          pkId,
          namaPK: item.namaPK,
          alamat: item.kecamatan ? `Kec. ${item.kecamatan}, Kab. Cirebon` : 'Kab. Cirebon',
          zona: item.zona || 'Zona 1',
          koorzon: item.koorzon || 'Koorzon 1',
          status: evaluatedStatus,
          organisasi: item.organisasi,
          kecamatan: item.kecamatan || '',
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
          nomor_sk: item.nomor_sk || '',
          status_sk: statusSk,
          masaKhidmat: item.masaKhidmat || '',
          tgl_mulai_sk: item.tgl_mulai_sk || '',
          tgl_berakhir_sk: item.tgl_berakhir_sk || '',
          driveFileId: item.driveFileId || '',
          driveFileName: item.driveFileName || '',
          driveFileUrl: item.driveFileUrl || '',
        },
        userId
      );
      createdCount++;
      importedCount++;
    }
  }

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
