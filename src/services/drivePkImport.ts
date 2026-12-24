import { collection, doc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { authFetch } from '../utils/authFetch';
import { uploadDocumentFile, type UploadedFileResult } from '../utils/uploadUtils';
import { extractPdfText } from '../utils/skParser';
import { Workspace } from '../types/workspace';
import { isValidLatLng, resolveEntityCoordinates } from '../utils/coordinateSync';
import { BatchedWriteOp, commitBatchedWrites, makeDocRef } from '../utils/firestoreBatch';
import {
  buildPeriodeDocId,
  comparePeriodesDesc,
  computeMasterPkStatusAktif,
  EMPTY_MASTER_PK_STRUKTUR,
  extractBphLeadersFromGrouped,
  flatStrukturToGrouped,
  formatPacInduk,
  groupedStrukturToFlat,
  inferJenisLembaga,
  isPengesahanOnlyRecord,
  JenisLembaga,
  KelengkapanArsipSk,
  mapStatusAktifToLegacyStatus,
  MasterPkPeriode,
  MasterPkStatusAktif,
  MasterPkStrukturGrouped,
  normalizeInstitutionMatchKey,
  sanitizeGroupedStruktur,
  sanitizeMasterPkParentPayload,
  sanitizeMasterPkPeriodePayload,
} from '../utils/masterPkUtils';
import {
  SyncMemberHistoryBatch,
  syncStrukturPeriodsToMemberHistory,
} from '../utils/memberHistorySync';
import { computeDefaultMasaKhidmatPeriod } from '../utils/pedomanIpnuIppnu';
import { matchPkToWorkspace } from '../utils/pkWorkspaceSync';
import { decryptData, encryptData } from '../utils/securityEncryption';
import {
  COLLECTION_NAME as MASTER_PK_COLLECTION,
  LEGACY_PKS_COLLECTION,
  mapMasterPkDoc,
  mapPeriodeDoc,
  MasterPK,
  PkStrukturItem,
} from './pkService';

import {
  attachSpHintsAndDeduplicate,
  DEFAULT_PK_DRIVE_FOLDER_ID,
  extractCleanDriveFolderId,
  type DriveFolderEntry,
  type ParsedDrivePkRecord as ParserDrivePkRecord,
  type SpOnlyHint,
} from '../utils/skDocumentParser';

export const TARGET_DRIVE_FOLDER_ID = DEFAULT_PK_DRIVE_FOLDER_ID;
export const TARGET_DRIVE_FOLDER_URL = `https://drive.google.com/drive/folders/${TARGET_DRIVE_FOLDER_ID}?usp=drive_link`;

export interface ParsedDrivePkRecord {
  driveFileId: string;
  driveFileName: string;
  driveFileUrl: string;
  folderName?: string;
  namaPK: string;
  jenisLembaga?: JenisLembaga;
  pacInduk?: string;
  organisasi: 'IPNU' | 'IPPNU';
  kecamatan: string;
  zona: string;
  koorzon: string;
  namaKetua: string;
  namaSekretaris: string;
  namaPembina: string;
  strukturKepengurusan: PkStrukturItem[];
  struktur?: MasterPkStrukturGrouped;
  nomor_sk: string;
  masaKhidmat: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  kelengkapanArsip?: KelengkapanArsipSk;
  fileSpUrl?: string;
  fileLampiranUrl?: string;
  statusAktif?: MasterPkStatusAktif;
  status: 'Aktif' | 'Vakum' | 'Non Aktif';
  status_sk: 'active' | 'expired';
}

export { normalizeInstitutionMatchKey };

export function extractDriveFolderId(input?: string): string {
  return extractCleanDriveFolderId(input, TARGET_DRIVE_FOLDER_ID);
}

export function evaluateSkActiveStatus(
  _tglMulai?: string,
  tglBerakhir?: string,
  masaKhidmat?: string
): 'Aktif' | 'Vakum' | 'Non Aktif' {
  const statusAktif = computeMasterPkStatusAktif(tglBerakhir, masaKhidmat);
  return mapStatusAktifToLegacyStatus(statusAktif);
}

function enrichParsedDriveRecord(rec: ParsedDrivePkRecord): ParsedDrivePkRecord {
  const statusAktif = computeMasterPkStatusAktif(rec.tgl_berakhir_sk, rec.masaKhidmat);
  const status = mapStatusAktifToLegacyStatus(statusAktif);
  const struktur =
    rec.struktur || flatStrukturToGrouped(rec.strukturKepengurusan || []);
  const nomorSp = String(rec.nomor_sk || '-').trim() || '-';
  const fileSpUrl = String(
    rec.fileSpUrl || (rec.kelengkapanArsip === 'SK Lengkap' && rec.driveFileUrl ? rec.driveFileUrl : '')
  ).trim();
  const fileLampiranUrl = String(rec.fileLampiranUrl || rec.driveFileUrl || '').trim();
  const kelengkapanArsip: KelengkapanArsipSk =
    rec.kelengkapanArsip ||
    (fileSpUrl || nomorSp !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus');

  return {
    ...rec,
    jenisLembaga: rec.jenisLembaga || inferJenisLembaga(rec.namaPK),
    pacInduk: rec.pacInduk ?? formatPacInduk(rec.kecamatan, rec.organisasi),
    struktur,
    nomor_sk: nomorSp,
    kelengkapanArsip,
    fileSpUrl,
    fileLampiranUrl,
    statusAktif,
    status,
    status_sk: statusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
  };
}

export interface DriveScanProgressInfo {
  processed: number;
  total: number;
  folderName: string;
}

export async function scanKomisariatFromDriveFolder(
  folderUrlOrId?: string,
  refresh = false,
  onProgress?: (info: DriveScanProgressInfo) => void
): Promise<{
  folderId: string;
  folderName: string;
  totalFilesScanned: number;
  skippedWithoutStrukturCount: number;
  records: ParsedDrivePkRecord[];
}> {
  const folderId = extractDriveFolderId(folderUrlOrId);
  const res = await authFetch(
    `/api/drive-pk/scan?folderId=${encodeURIComponent(folderId)}${refresh ? '&refresh=1' : ''}`
  );
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `Gagal membaca folder SP Google Drive (HTTP ${res.status})`);
  }

  const folderName = String(payload.folderName || 'Folder SP Komisariat');
  const totalFilesScanned = Number(payload.totalFilesScanned || 0);
  let skippedWithoutStrukturCount = Number(payload.skippedWithoutStrukturCount || 0);
  let finalRawRecords: ParsedDrivePkRecord[] = Array.isArray(payload.records) ? payload.records : [];

  if (payload.hasMore && Array.isArray(payload.remainingFiles) && payload.remainingFiles.length > 0) {
    const remaining: DriveFolderEntry[] = payload.remainingFiles;
    const accumulatedRaw: ParserDrivePkRecord[] = Array.isArray(payload.rawRecords)
      ? [...payload.rawRecords]
      : [];
    const accumulatedHints: SpOnlyHint[] = Array.isArray(payload.spHints)
      ? [...payload.spHints]
      : [];

    let processedCount = Number(payload.processedCount || accumulatedRaw.length);
    onProgress?.({
      processed: processedCount,
      total: totalFilesScanned || processedCount + remaining.length,
      folderName,
    });

    const CHUNK_SIZE = 18;
    for (let i = 0; i < remaining.length; i += CHUNK_SIZE) {
      const chunk = remaining.slice(i, i + CHUNK_SIZE);
      const batchRes = await authFetch('/api/drive-pk/parse-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: chunk }),
      });
      const batchData = await batchRes.json().catch(() => ({}));
      if (!batchRes.ok) {
        throw new Error(batchData?.error || `Gagal memproses berkas lanjutan Google Drive (HTTP ${batchRes.status})`);
      }
      if (Array.isArray(batchData.rawRecords)) {
        accumulatedRaw.push(...batchData.rawRecords);
      }
      if (Array.isArray(batchData.spHints)) {
        accumulatedHints.push(...batchData.spHints);
      }
      skippedWithoutStrukturCount += Number(batchData.skippedWithoutStrukturCount || 0);
      processedCount += chunk.length;
      onProgress?.({
        processed: Math.min(processedCount, totalFilesScanned || processedCount),
        total: totalFilesScanned || processedCount,
        folderName,
      });
    }

    finalRawRecords = attachSpHintsAndDeduplicate(accumulatedRaw, accumulatedHints);
  }

  const records: ParsedDrivePkRecord[] = finalRawRecords
    .filter(
      (rec: ParsedDrivePkRecord) =>
        Array.isArray(rec.strukturKepengurusan) &&
        rec.strukturKepengurusan.length > 0 &&
        !isPengesahanOnlyRecord({
          struktur: rec.struktur,
          strukturKepengurusan: rec.strukturKepengurusan,
          namaKetua: rec.namaKetua,
          namaSekretaris: rec.namaSekretaris,
          nomorSp: rec.nomor_sk,
          fileSpUrl: rec.fileSpUrl,
          fileName: rec.driveFileName,
        })
    )
    .map((rec: ParsedDrivePkRecord) => enrichParsedDriveRecord(rec));

  return {
    folderId: payload.folderId || folderId,
    folderName,
    totalFilesScanned: totalFilesScanned || records.length,
    skippedWithoutStrukturCount,
    records,
  };
}

function buildFallbackSpRecordFromFileName(
  fileName: string,
  fileUrl = ''
): ParsedDrivePkRecord {
  const stem = fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/_/g, ' ')
    .replace(/^\d+\s+/, '')
    .replace(
      /^(?:Surat\s+Pengesah(?:an)?|Surat\s+Keputusan|SP|SK|Lampiran)\s*[-–:]?\s*/i,
      ''
    )
    .replace(/\b\d{4}\s*[-–]\s*\d{4}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const orgMatch = /\bIPPNU\b/i.test(fileName) ? 'IPPNU' : 'IPNU';
  const mkMatch = fileName.match(/(\d{4}\s*[-–]\s*\d{4})/);
  const masaKhidmat = (mkMatch?.[1] || '').replace(/\s+/g, '').replace('–', '-');
  const namaPK = stem
    ? /^(?:PK|Pimpinan\s+Komisariat)\b/i.test(stem)
      ? stem
      : `PK ${orgMatch} ${stem}`
    : '';
  return enrichParsedDriveRecord({
    driveFileId: '',
    driveFileName: fileName,
    driveFileUrl: fileUrl,
    namaPK,
    organisasi: orgMatch,
    kecamatan: '',
    zona: 'Zona 1',
    koorzon: 'Koorzon 1',
    namaKetua: '',
    namaSekretaris: '',
    namaPembina: '',
    strukturKepengurusan: [],
    nomor_sk: '-',
    masaKhidmat,
    tgl_mulai_sk: '',
    tgl_berakhir_sk: '',
    kelengkapanArsip: 'SK Lengkap',
    fileSpUrl: fileUrl,
    fileLampiranUrl: fileUrl,
    status: 'Aktif',
    status_sk: 'active',
  });
}

export async function parseUploadedSkFile(
  file: File,
  uploadedFileUrl = ''
): Promise<ParsedDrivePkRecord & { isSpOnly?: boolean; isScanOnly?: boolean }> {
  const formData = new FormData();
  formData.append('file', file);

  if (file.name.toLowerCase().endsWith('.pdf')) {
    try {
      const clientText = await extractPdfText(file);
      if (clientText && clientText.trim().length > 0) {
        formData.append('extractedText', clientText);
      }
    } catch {
      // Fallback to server-side PDF extraction if client pdfjs fails
    }
  }

  const res = await authFetch('/api/drive-pk/parse-upload', {
    method: 'POST',
    body: formData,
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || 'Gagal membaca berkas Surat Pengesahan (SP)');
  }

  if (!payload.record) {
    const fallback = buildFallbackSpRecordFromFileName(file.name, uploadedFileUrl);
    return {
      ...fallback,
      isSpOnly: true,
      isScanOnly: true,
    };
  }

  const rec = payload.record as ParsedDrivePkRecord;
  const enriched = enrichParsedDriveRecord({
    ...rec,
    driveFileName: rec.driveFileName || file.name,
    driveFileUrl: uploadedFileUrl || rec.driveFileUrl || '',
    fileSpUrl: uploadedFileUrl || rec.fileSpUrl || '',
    fileLampiranUrl: rec.fileLampiranUrl || uploadedFileUrl || rec.driveFileUrl || '',
    kelengkapanArsip:
      uploadedFileUrl || rec.fileSpUrl || (rec.nomor_sk && rec.nomor_sk !== '-')
        ? 'SK Lengkap'
        : rec.kelengkapanArsip || 'SK Lengkap',
  });
  return {
    ...enriched,
    isSpOnly: Boolean(payload.isSpOnly) || enriched.strukturKepengurusan.length < 2,
    isScanOnly: Boolean(payload.isScanOnly),
  };
}

export async function uploadAndParseSpFile(
  file: File,
  userId: string,
  onProgress?: (progress: number) => void
): Promise<{
  uploaded: UploadedFileResult;
  parsed: ParsedDrivePkRecord & { isSpOnly?: boolean; isScanOnly?: boolean };
}> {
  if (!file) {
    throw new Error('Berkas Surat Pengesahan (SP) belum dipilih.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Ukuran berkas Surat Pengesahan (SP) maksimal 15 MB.');
  }
  if (!/\.(pdf|docx|doc|jpe?g|png|webp)$/i.test(file.name)) {
    throw new Error('Format berkas SP harus PDF, DOCX, DOC, atau gambar (JPG/PNG/WEBP).');
  }

  const uploaded = await uploadDocumentFile(file, 'sp-komisariat', userId, onProgress);

  try {
    if (/\.(jpe?g|png|webp)$/i.test(file.name)) {
      return {
        uploaded,
        parsed: {
          ...buildFallbackSpRecordFromFileName(uploaded.fileName || file.name, uploaded.url),
          isSpOnly: true,
          isScanOnly: true,
        },
      };
    }
    const parsed = await parseUploadedSkFile(file, uploaded.url);
    return { uploaded, parsed };
  } catch (parseErr) {
    console.warn('SP auto-parse skipped after successful file upload:', parseErr);
    return {
      uploaded,
      parsed: {
        ...buildFallbackSpRecordFromFileName(uploaded.fileName || file.name, uploaded.url),
        isSpOnly: true,
        isScanOnly: true,
      },
    };
  }
}

function buildPeriodKey(p: { masaKhidmat?: string; nomorSp?: string; driveFileId?: string; id?: string }) {
  const mk = String(p.masaKhidmat || '').replace(/[^0-9]/g, '');
  if (mk) return mk;
  const sp = String(p.nomorSp || '').trim();
  if (sp && sp !== '-') return sp.toLowerCase().replace(/[^a-z0-9]/g, '');
  return p.driveFileId || p.id || `per_${Date.now()}`;
}

export async function saveParsedRecordsToMasterPK(
  records: ParsedDrivePkRecord[],
  userId: string
): Promise<{
  importedCount: number;
  createdCount: number;
  updatedCount: number;
  activeCount: number;
  graceCount: number;
  revitalisasiCount: number;
  periodesSavedCount: number;
  cadreHistoryLinkedCount: number;
  workspacesLinkedCount: number;
  pimpinanSyncedCount: number;
  vakumCount: number;
  nonAktifCount: number;
}> {
  const [masterSnap, wsSnap, legacySnap, pimpinanSnap, membersSnap] = await Promise.all([
    getDocs(query(collection(db, MASTER_PK_COLLECTION), limit(1000))),
    getDocs(query(collection(db, 'workspaces'), where('tingkatan', '==', 'PK'), limit(500))).catch(
      () => null
    ),
    getDocs(query(collection(db, LEGACY_PKS_COLLECTION), limit(1000))).catch(() => null),
    getDocs(query(collection(db, 'pimpinan'), where('jenis', '==', 'PK'), limit(500))).catch(
      () => null
    ),
    getDocs(query(collection(db, 'members'), limit(2000))).catch(() => null),
  ]);

  const existingMasterPks = masterSnap.docs.map((d) => mapMasterPkDoc(d.id, d.data()));
  const existingLegacyPks = legacySnap
    ? legacySnap.docs.map((d) => mapMasterPkDoc(d.id, d.data()))
    : [];
  const pkWorkspaces: Workspace[] = wsSnap
    ? wsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as Workspace))
    : [];

  const existingPimpinans = pimpinanSnap
    ? pimpinanSnap.docs.map((d) => {
        const raw = d.data();
        let rawName = raw.namaLembaga;
        if (raw._isEncrypted && rawName) {
          try {
            rawName = decryptData(rawName);
          } catch {
            // Keep raw value if decryption fails
          }
        }
        return {
          id: d.id,
          raw,
          normName: normalizeInstitutionMatchKey(rawName),
        };
      })
    : [];

  const memberMatchIndex = membersSnap
    ? membersSnap.docs.map((d) => {
        const raw = d.data();
        let namaSekolah = raw.namaSekolah || raw.namaPK || '';
        if (raw._isEncrypted && namaSekolah) {
          try {
            namaSekolah = decryptData(namaSekolah);
          } catch {
            // keep raw if decryption fails
          }
        }
        return {
          id: d.id,
          pkId: String(raw.pkId || '').trim(),
          normSchool: normalizeInstitutionMatchKey(namaSekolah),
        };
      })
    : [];

  const zoneCounts = new Map<string, number>();
  for (const p of existingMasterPks) {
    const z = p.zona || 'Zona 1';
    zoneCounts.set(z, (zoneCounts.get(z) || 0) + 1);
  }

  const validRecords = records
    .filter(
      (item) =>
        Boolean(item.fileSpUrl) ||
        (Array.isArray(item.strukturKepengurusan) &&
          item.strukturKepengurusan.length > 0 &&
          !isPengesahanOnlyRecord({
            struktur: item.struktur,
            strukturKepengurusan: item.strukturKepengurusan,
            namaKetua: item.namaKetua,
            namaSekretaris: item.namaSekretaris,
            nomorSp: item.nomor_sk,
            fileSpUrl: item.fileSpUrl,
            fileName: item.driveFileName,
          }))
    )
    .map(enrichParsedDriveRecord);

  // Group all incoming SK files by unique (institutionKey + organisasi) so multi-period files consolidate into 1 parent master_pk doc
  const groupedByInstitution = new Map<string, ParsedDrivePkRecord[]>();
  for (const rec of validRecords) {
    const instKey = normalizeInstitutionMatchKey(rec.namaPK) || rec.driveFileId;
    const groupKey = `${instKey}::${rec.organisasi}`;
    const list = groupedByInstitution.get(groupKey) || [];
    list.push(rec);
    groupedByInstitution.set(groupKey, list);
  }

  // Preload existing periodes subcollections for matched parents in bounded parallel chunks of 10
  const matchedMasterIdsToLoad = new Set<string>();
  for (const groupRecords of groupedByInstitution.values()) {
    const rep = groupRecords[0];
    const nk = normalizeInstitutionMatchKey(rep.namaPK);
    const m = existingMasterPks.find(
      (p) =>
        p.organisasi === rep.organisasi &&
        ((rep.driveFileId && p.driveFileId === rep.driveFileId) ||
          normalizeInstitutionMatchKey(p.namaPk) === nk)
    );
    if (m) matchedMasterIdsToLoad.add(m.id);
  }
  const preloadedPeriodesByPkId = new Map<string, MasterPkPeriode[]>();
  const matchedIdList = Array.from(matchedMasterIdsToLoad);
  for (let i = 0; i < matchedIdList.length; i += 10) {
    const chunkIds = matchedIdList.slice(i, i + 10);
    await Promise.all(
      chunkIds.map(async (pkId) => {
        try {
          const perSnap = await getDocs(collection(db, MASTER_PK_COLLECTION, pkId, 'periodes'));
          preloadedPeriodesByPkId.set(
            pkId,
            perSnap.docs.map((pd) => mapPeriodeDoc(pd.id, pd.data()))
          );
        } catch (perReadErr) {
          console.warn('Could not read existing periodes before merge:', perReadErr);
        }
      })
    );
  }

  const parentOps: BatchedWriteOp[] = [];
  const periodeOps: BatchedWriteOp[] = [];
  const workspaceOps: BatchedWriteOp[] = [];
  const adminSyncOps: BatchedWriteOp[] = [];
  const memberHistoryBatches: SyncMemberHistoryBatch[] = [];
  const nowIso = new Date().toISOString();

  let importedCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let activeCount = 0;
  let graceCount = 0;
  let revitalisasiCount = 0;
  let periodesSavedCount = 0;
  let workspacesLinkedCount = 0;
  let pimpinanSyncedCount = 0;

  for (const groupRecords of groupedByInstitution.values()) {
    const representative = groupRecords[0];
    const normKey = normalizeInstitutionMatchKey(representative.namaPK);

    const existingMasterMatch: MasterPK | undefined = existingMasterPks.find(
      (p) =>
        p.organisasi === representative.organisasi &&
        ((representative.driveFileId && p.driveFileId === representative.driveFileId) ||
          normalizeInstitutionMatchKey(p.namaPk) === normKey)
    );
    const existingLegacyMatch: MasterPK | undefined = !existingMasterMatch
      ? existingLegacyPks.find(
          (p) =>
            p.organisasi === representative.organisasi &&
            normalizeInstitutionMatchKey(p.namaPk) === normKey
        )
      : undefined;

    const existingBase = existingMasterMatch || existingLegacyMatch;

    // Load pre-fetched periods subcollection if parent already exists in master_pk
    const periodMap = new Map<string, MasterPkPeriode>();
    const existingPeriodeIds = new Set<string>();
    if (existingMasterMatch) {
      const existingList = preloadedPeriodesByPkId.get(existingMasterMatch.id) || [];
      for (const mapped of existingList) {
        if (mapped.id) {
          existingPeriodeIds.add(mapped.id);
        }
        if (
          !isPengesahanOnlyRecord({
            struktur: mapped.struktur,
            namaKetua: mapped.namaKetua,
            namaSekretaris: mapped.namaSekretaris,
            nomorSp: mapped.nomorSp,
            fileSpUrl: mapped.fileSpUrl,
            fileName: mapped.fileName,
          })
        ) {
          periodMap.set(buildPeriodKey(mapped), mapped);
        }
      }
    } else if (existingLegacyMatch) {
      const groupedLegacy =
        existingLegacyMatch.struktur ||
        flatStrukturToGrouped(existingLegacyMatch.strukturKepengurusan || []);
      if (
        existingLegacyMatch.periodeTerakhir ||
        groupedStrukturToFlat(groupedLegacy).length > 0
      ) {
        const legacyPer: MasterPkPeriode = {
          id: buildPeriodeDocId(
            existingLegacyMatch.periodeTerakhir,
            existingLegacyMatch.nomorSpTerakhir,
            existingLegacyMatch.organisasi,
            existingLegacyMatch.driveFileId
          ),
          masaKhidmat: existingLegacyMatch.periodeTerakhir || '',
          nomorSp: existingLegacyMatch.nomorSpTerakhir || '-',
          tanggalDitetapkan: existingLegacyMatch.tanggalMulaiTerakhir || '',
          tanggalBerakhir: existingLegacyMatch.tanggalBerakhirTerakhir || '',
          isPeriodeTerbaru: false,
          kelengkapanArsip: existingLegacyMatch.statusArsipTerakhir,
          fileSpUrl: existingLegacyMatch.fileSpUrl || '',
          fileLampiranUrl:
            existingLegacyMatch.fileLampiranUrl || existingLegacyMatch.driveFileUrl || '',
          fileName: existingLegacyMatch.driveFileName || '',
          driveFileId: existingLegacyMatch.driveFileId || '',
          organisasi: existingLegacyMatch.organisasi,
          namaKetua: existingLegacyMatch.namaKetua || '',
          namaSekretaris: existingLegacyMatch.namaSekretaris || '',
          namaPembina: existingLegacyMatch.namaPembina || '',
          struktur: groupedLegacy,
        };
        periodMap.set(buildPeriodKey(legacyPer), legacyPer);
      }
    }

    // Upsert each incoming Drive record as a period entry
    for (const rec of groupRecords) {
      const groupedStruktur = sanitizeGroupedStruktur(
        rec.struktur || flatStrukturToGrouped(rec.strukturKepengurusan || [])
      );
      const leaders = extractBphLeadersFromGrouped(groupedStruktur);
      const nomorSp = String(rec.nomor_sk || '-').trim() || '-';
      const fileSpUrl =
        rec.fileSpUrl || (rec.kelengkapanArsip === 'SK Lengkap' ? rec.driveFileUrl : '');
      const fileLampiranUrl = rec.fileLampiranUrl || rec.driveFileUrl || '';
      const kelengkapanArsip: KelengkapanArsipSk =
        rec.kelengkapanArsip ||
        (fileSpUrl || nomorSp !== '-' ? 'SK Lengkap' : 'Arsip Susunan Pengurus');

      const incomingPeriode: MasterPkPeriode = {
        id: buildPeriodeDocId(rec.masaKhidmat, nomorSp, rec.organisasi, rec.driveFileId),
        masaKhidmat: rec.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
        nomorSp,
        tanggalDitetapkan: rec.tgl_mulai_sk || '',
        tanggalBerakhir: rec.tgl_berakhir_sk || '',
        isPeriodeTerbaru: false,
        kelengkapanArsip,
        fileSpUrl,
        fileLampiranUrl,
        fileName: rec.driveFileName || '',
        driveFileId: rec.driveFileId || '',
        organisasi: rec.organisasi,
        namaKetua: rec.namaKetua || leaders.namaKetua || '',
        namaSekretaris: rec.namaSekretaris || leaders.namaSekretaris || '',
        namaPembina: rec.namaPembina || leaders.namaPembina || '',
        struktur: groupedStruktur,
      };

      const pKey = buildPeriodKey(incomingPeriode);
      const prev = periodMap.get(pKey);
      if (prev) {
        const mergedKelengkapan: KelengkapanArsipSk =
          incomingPeriode.kelengkapanArsip === 'SK Lengkap' ||
          prev.kelengkapanArsip === 'SK Lengkap'
            ? 'SK Lengkap'
            : 'Arsip Susunan Pengurus';
        periodMap.set(pKey, {
          ...prev,
          ...incomingPeriode,
          id: prev.id,
          nomorSp:
            incomingPeriode.nomorSp !== '-' ? incomingPeriode.nomorSp : prev.nomorSp || '-',
          fileSpUrl: incomingPeriode.fileSpUrl || prev.fileSpUrl || '',
          fileLampiranUrl: incomingPeriode.fileLampiranUrl || prev.fileLampiranUrl || '',
          kelengkapanArsip: mergedKelengkapan,
          struktur:
            groupedStrukturToFlat(incomingPeriode.struktur).length >=
            groupedStrukturToFlat(prev.struktur).length
              ? incomingPeriode.struktur
              : prev.struktur,
        });
      } else {
        periodMap.set(pKey, incomingPeriode);
      }

      importedCount++;
      periodesSavedCount++;
    }

    const sortedPeriodes = Array.from(periodMap.values()).sort(comparePeriodesDesc);
    const latestPeriode = sortedPeriodes[0];

    const latestStatusAktif = computeMasterPkStatusAktif(
      latestPeriode.tanggalBerakhir,
      latestPeriode.masaKhidmat
    );
    if (latestStatusAktif === 'Aktif') activeCount++;
    else if (latestStatusAktif === 'Masa Tenggang') graceCount++;
    else revitalisasiCount++;

    const bestMetaRecord =
      groupRecords.find((r) => r.kecamatan && r.kecamatan !== 'Kab. Cirebon') ||
      representative;

    const targetKecamatan =
      bestMetaRecord.kecamatan && bestMetaRecord.kecamatan !== 'Kab. Cirebon'
        ? bestMetaRecord.kecamatan
        : existingBase?.kecamatan || 'Kab. Cirebon';
    const targetZona =
      bestMetaRecord.zona || existingBase?.zona || 'Zona 1';
    const targetKoorzon =
      bestMetaRecord.koorzon || existingBase?.koorzon || 'Koorzon 1';
    const targetPacInduk =
      formatPacInduk(targetKecamatan, representative.organisasi) ||
      existingBase?.pacInduk ||
      '';
    const targetJenisLembaga =
      representative.jenisLembaga ||
      existingBase?.jenisLembaga ||
      inferJenisLembaga(representative.namaPK);

    const resolvedCoords = resolveEntityCoordinates({
      primaryLat: existingBase?.lat,
      primaryLng: existingBase?.lng,
      kecamatan: targetKecamatan,
      alamat:
        existingBase?.alamat ||
        (targetKecamatan && targetKecamatan !== 'Kab. Cirebon'
          ? `Kec. ${targetKecamatan}, Kab. Cirebon`
          : 'Kab. Cirebon'),
      organisasi: representative.organisasi,
    });

    const latestLeaders = extractBphLeadersFromGrouped(latestPeriode.struktur);
    let targetPkDocId: string;
    let targetPkId: string;

    if (existingMasterMatch) {
      targetPkDocId = existingMasterMatch.id;
      targetPkId = existingMasterMatch.pkId || '';
    } else {
      const nextCount = (zoneCounts.get(targetZona) || 0) + 1;
      zoneCounts.set(targetZona, nextCount);
      const cleanNama = representative.namaPK.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 48);
      const cleanZona = targetZona.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      targetPkId =
        existingLegacyMatch?.pkId ||
        `${cleanNama}_${cleanZona}_${String(nextCount).padStart(3, '0')}`;
      targetPkDocId = makeDocRef(db, MASTER_PK_COLLECTION).id;
    }

    // Match against PK Workspaces for automatic two-way link
    const candidatePkStub: MasterPK = {
      id: targetPkDocId,
      pkId: targetPkId,
      namaPk: representative.namaPK,
      namaPK: representative.namaPK,
      jenisLembaga: targetJenisLembaga,
      kecamatan: targetKecamatan,
      pacInduk: targetPacInduk,
      zona: targetZona,
      koorzon: targetKoorzon,
      organisasi: representative.organisasi,
      periodeTerakhir: latestPeriode.masaKhidmat,
      nomorSpTerakhir: latestPeriode.nomorSp || '-',
      tanggalMulaiTerakhir: latestPeriode.tanggalDitetapkan || '',
      tanggalBerakhirTerakhir: latestPeriode.tanggalBerakhir || '',
      statusAktif: latestStatusAktif,
      statusArsipTerakhir: latestPeriode.kelengkapanArsip,
      status: mapStatusAktifToLegacyStatus(latestStatusAktif),
      alamat: existingBase?.alamat || '',
      namaKetua: latestPeriode.namaKetua || latestLeaders.namaKetua || existingBase?.namaKetua || '',
      noHp: existingBase?.noHp || '',
      emailKomisariat: existingBase?.emailKomisariat || '',
      tanggalBerdiri: existingBase?.tanggalBerdiri || '',
      jumlahAnggota: existingBase?.jumlahAnggota || 0,
      statusVisitasi: existingBase?.statusVisitasi || 'Unvisited',
      priority: existingBase?.priority || 'Medium',
      taskType: existingBase?.taskType || 'Regular Visit',
      workspace_id: existingBase?.workspace_id,
    };

    const matchedWorkspace =
      (existingBase?.workspace_id
        ? pkWorkspaces.find((ws) => ws.id === existingBase.workspace_id)
        : undefined) || matchPkToWorkspace(candidatePkStub, pkWorkspaces);

    const linkedWorkspaceId = matchedWorkspace?.id || existingBase?.workspace_id;

    // Count real members linked to this PK
    const matchedMemberCount =
      memberMatchIndex.length > 0
        ? memberMatchIndex.filter(
            (m) =>
              (m.pkId && (m.pkId === targetPkDocId || m.pkId === targetPkId)) ||
              (m.normSchool &&
                normKey &&
                (m.normSchool === normKey ||
                  m.normSchool.includes(normKey) ||
                  normKey.includes(m.normSchool)))
          ).length
        : existingBase?.jumlahAnggota || 0;

    const effectiveMemberCount = Math.max(matchedMemberCount, existingBase?.jumlahAnggota || 0);

    const sharedParentFields = sanitizeMasterPkParentPayload({
      pkId: targetPkId,
      namaPk: representative.namaPK,
      jenisLembaga: targetJenisLembaga,
      kecamatan: targetKecamatan,
      pacInduk: targetPacInduk,
      zona: targetZona,
      koorzon: targetKoorzon,
      organisasi: representative.organisasi,
      periodeTerakhir: latestPeriode.masaKhidmat,
      nomorSpTerakhir: latestPeriode.nomorSp || '-',
      tanggalMulaiTerakhir: latestPeriode.tanggalDitetapkan || '',
      tanggalBerakhirTerakhir: latestPeriode.tanggalBerakhir || '',
      statusAktif: latestStatusAktif,
      status_sk: latestStatusAktif === 'Perlu Revitalisasi' ? 'expired' : 'active',
      statusArsipTerakhir: latestPeriode.kelengkapanArsip,
      fileSpUrl: latestPeriode.fileSpUrl || '',
      fileLampiranUrl: latestPeriode.fileLampiranUrl || '',
      driveFileId: latestPeriode.driveFileId || '',
      driveFileName: latestPeriode.fileName || '',
      driveFileUrl: latestPeriode.fileLampiranUrl || latestPeriode.fileSpUrl || '',
      namaKetua: latestPeriode.namaKetua || latestLeaders.namaKetua || existingBase?.namaKetua || '',
      namaSekretaris:
        latestPeriode.namaSekretaris ||
        latestLeaders.namaSekretaris ||
        existingBase?.namaSekretaris ||
        '',
      namaPembina:
        latestPeriode.namaPembina || latestLeaders.namaPembina || existingBase?.namaPembina || '',
      jumlahAnggota: effectiveMemberCount,
      ...(linkedWorkspaceId ? { workspace_id: linkedWorkspaceId } : {}),
      lat: resolvedCoords.lat,
      lng: resolvedCoords.lng,
      periodesCount: sortedPeriodes.length,
      lastSyncedAt: nowIso,
      updatedAt: nowIso,
      updatedBy: userId,
    });

    if (existingMasterMatch) {
      parentOps.push({
        type: 'update',
        ref: doc(db, MASTER_PK_COLLECTION, targetPkDocId),
        data: sharedParentFields,
      });
      updatedCount++;
    } else {
      parentOps.push({
        type: 'set',
        ref: doc(db, MASTER_PK_COLLECTION, targetPkDocId),
        data: sanitizeMasterPkParentPayload({
          alamat:
            existingLegacyMatch?.alamat ||
            (targetKecamatan && targetKecamatan !== 'Kab. Cirebon'
              ? `Kec. ${targetKecamatan}, Kab. Cirebon`
              : 'Kab. Cirebon'),
          noHp: existingLegacyMatch?.noHp || '',
          emailKomisariat: existingLegacyMatch?.emailKomisariat || '',
          tanggalBerdiri:
            existingLegacyMatch?.tanggalBerdiri || latestPeriode.tanggalDitetapkan || '',
          jumlahKunjungan: existingLegacyMatch?.jumlahKunjungan || 0,
          statusVisitasi: existingLegacyMatch?.statusVisitasi || 'Unvisited',
          priority: existingLegacyMatch?.priority || 'Medium',
          taskType: existingLegacyMatch?.taskType || 'Regular Visit',
          ...sharedParentFields,
          createdAt: existingLegacyMatch?.createdAt || nowIso,
          createdBy: existingLegacyMatch?.createdBy || userId,
        }),
      });
      createdCount++;

      // Clean up superseded legacy pks record if migrated
      if (existingLegacyMatch) {
        adminSyncOps.push({
          type: 'delete',
          ref: doc(db, LEGACY_PKS_COLLECTION, existingLegacyMatch.id),
        });
      }
    }

    // Queue Workspace backfill (workspaces.master_pk_id <-> master_pk.workspace_id)
    if (matchedWorkspace) {
      const wsUpdate: Record<string, any> = {};
      if (matchedWorkspace.master_pk_id !== targetPkDocId) {
        wsUpdate.master_pk_id = targetPkDocId;
      }
      if (!matchedWorkspace.zona_koorzon && targetZona) {
        wsUpdate.zona_koorzon = targetZona;
      }
      if (
        (!matchedWorkspace.koordinat_gps ||
          !isValidLatLng(matchedWorkspace.koordinat_gps.lat, matchedWorkspace.koordinat_gps.lng)) &&
        isValidLatLng(resolvedCoords.lat, resolvedCoords.lng)
      ) {
        wsUpdate.koordinat_gps = { lat: resolvedCoords.lat, lng: resolvedCoords.lng };
      }
      if (Object.keys(wsUpdate).length > 0) {
        workspaceOps.push({
          type: 'update',
          ref: doc(db, 'workspaces', matchedWorkspace.id),
          data: {
            ...wsUpdate,
            updated_at: nowIso,
          },
        });
        workspacesLinkedCount++;
      }
    }

    // Write every period into subcollection master_pk/{pkId}/periodes/{periodeId}
    sortedPeriodes.forEach((per, idx) => {
      const perId =
        per.id ||
        buildPeriodeDocId(per.masaKhidmat, per.nomorSp, representative.organisasi, per.driveFileId);
      const isTerbaru = idx === 0;
      const sanitizedPeriode = sanitizeMasterPkPeriodePayload({
        masaKhidmat: per.masaKhidmat,
        nomorSp: per.nomorSp || '-',
        tanggalDitetapkan: per.tanggalDitetapkan || '',
        tanggalBerakhir: per.tanggalBerakhir || '',
        isPeriodeTerbaru: isTerbaru,
        kelengkapanArsip: per.kelengkapanArsip,
        fileSpUrl: per.fileSpUrl || '',
        fileLampiranUrl: per.fileLampiranUrl || '',
        fileName: per.fileName || '',
        driveFileId: per.driveFileId || '',
        organisasi: per.organisasi || representative.organisasi,
        namaKetua: per.namaKetua || '',
        namaSekretaris: per.namaSekretaris || '',
        namaPembina: per.namaPembina || '',
        struktur: per.struktur || EMPTY_MASTER_PK_STRUKTUR,
        createdAt: per.createdAt || nowIso,
        createdBy: per.createdBy || userId,
        updatedAt: nowIso,
        updatedBy: userId,
      });

      if (existingPeriodeIds.has(perId)) {
        const { createdAt: _cAt, createdBy: _cBy, ...updatePeriodePayload } = sanitizedPeriode;
        periodeOps.push({
          type: 'update',
          ref: doc(db, MASTER_PK_COLLECTION, targetPkDocId, 'periodes', perId),
          data: updatePeriodePayload,
        });
      } else {
        periodeOps.push({
          type: 'set',
          ref: doc(db, MASTER_PK_COLLECTION, targetPkDocId, 'periodes', perId),
          data: sanitizedPeriode,
        });
      }

      const entries: Array<{ nama: string; jabatan: string; bidang: string }> = [];
      for (const b of sanitizedPeriode.struktur?.bph || []) {
        if (b?.nama && b?.jabatan) {
          entries.push({ nama: b.nama, jabatan: b.jabatan, bidang: 'Badan Pengurus Harian' });
        }
      }
      for (const d of sanitizedPeriode.struktur?.departemen || []) {
        if (d.koordinator) {
          entries.push({
            nama: d.koordinator,
            jabatan: `Koordinator ${d.namaDepartemen}`,
            bidang: d.namaDepartemen,
          });
        }
        for (const a of d.anggota || []) {
          if (a) {
            entries.push({
              nama: a,
              jabatan: `Anggota ${d.namaDepartemen}`,
              bidang: d.namaDepartemen,
            });
          }
        }
      }
      for (const l of sanitizedPeriode.struktur?.lembaga || []) {
        for (const a of l.anggota || []) {
          if (a?.nama) {
            entries.push({
              nama: a.nama,
              jabatan: `${a.jabatan || 'Anggota'} ${l.namaLembaga}`,
              bidang: l.namaLembaga,
            });
          }
        }
      }

      if (entries.length > 0) {
        memberHistoryBatches.push({
          entries,
          tingkatan: 'PK',
          organisasi: representative.organisasi,
          lembagaId: targetPkDocId,
          namaLembaga: representative.namaPK,
          masaKhidmat: sanitizedPeriode.masaKhidmat,
          nomorSp: sanitizedPeriode.nomorSp,
          kelengkapanArsip: sanitizedPeriode.kelengkapanArsip,
          tanggalMulai: sanitizedPeriode.tanggalDitetapkan,
          tanggalBerakhir: sanitizedPeriode.tanggalBerakhir,
          sumber: 'drive_sk',
        });
      }
    });

    // Queue linked pimpinan record upsert (Phase 2 Admin sync)
    const legacyStatus = mapStatusAktifToLegacyStatus(latestStatusAktif);
    const matchedPim = existingPimpinans.find(
      (p) =>
        p.raw.pkDocId === targetPkDocId ||
        (existingLegacyMatch && p.raw.pkDocId === existingLegacyMatch.id) ||
        (targetPkId && p.raw.pkId === targetPkId) ||
        (normKey && p.normName === normKey)
    );

    if (matchedPim) {
      const shouldEncrypt = matchedPim.raw._isEncrypted === true;
      const wrapField = (val: string) => (shouldEncrypt && val ? encryptData(val).encrypted : val);
      const pimPatch: Record<string, any> = {
        pkDocId: targetPkDocId,
        pkId: targetPkId,
        statusPimpinan: legacyStatus,
        organisasi: representative.organisasi,
        kecamatan: targetKecamatan,
        zona: targetZona,
        koorzon: targetKoorzon,
        jumlahAnggota: effectiveMemberCount,
        masaKhidmat: latestPeriode.masaKhidmat || matchedPim.raw.masaKhidmat || '',
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        syncedFrom: MASTER_PK_COLLECTION,
        updatedAt: nowIso,
      };
      if (representative.namaPK) pimPatch.namaLembaga = wrapField(representative.namaPK);
      if (sharedParentFields.namaKetua) pimPatch.namaKetua = wrapField(sharedParentFields.namaKetua);
      adminSyncOps.push({ type: 'update', ref: doc(db, 'pimpinan', matchedPim.id), data: pimPatch });
      pimpinanSyncedCount++;
    } else if (pimpinanSnap !== null) {
      const newPimRef = makeDocRef(db, 'pimpinan');
      const pimPayload: Record<string, any> = {
        namaLembaga: representative.namaPK,
        jenis: 'PK',
        namaKetua: sharedParentFields.namaKetua || '',
        noHp: '',
        email: '',
        alamatDomisili:
          targetKecamatan && targetKecamatan !== 'Kab. Cirebon'
            ? `Kec. ${targetKecamatan}, Kab. Cirebon`
            : 'Kab. Cirebon',
        masaKhidmat: latestPeriode.masaKhidmat || computeDefaultMasaKhidmatPeriod('PK'),
        statusPimpinan: legacyStatus,
        organisasi: representative.organisasi,
        kecamatan: targetKecamatan,
        zona: targetZona,
        koorzon: targetKoorzon,
        lat: resolvedCoords.lat,
        lng: resolvedCoords.lng,
        pkDocId: targetPkDocId,
        pkId: targetPkId,
        jumlahAnggota: effectiveMemberCount,
        syncedFrom: MASTER_PK_COLLECTION,
        createdAt: nowIso,
        createdBy: userId,
      };
      ['namaKetua', 'noHp', 'email', 'alamatDomisili', 'namaLembaga'].forEach((f) => {
        if (pimPayload[f]) {
          pimPayload[f] = encryptData(pimPayload[f]).encrypted;
        }
      });
      pimPayload._isEncrypted = true;
      adminSyncOps.push({ type: 'set', ref: newPimRef, data: pimPayload });
      pimpinanSyncedCount++;
    }
  }

  const commitCoreOpsWithFallback = async (ops: BatchedWriteOp[]) => {
    if (ops.length === 0) return;
    try {
      await commitBatchedWrites(db, ops);
    } catch (batchErr) {
      let ok = 0;
      let firstErr: unknown = batchErr;
      for (const op of ops) {
        try {
          await commitBatchedWrites(db, [op]);
          ok++;
        } catch (singleErr) {
          if (firstErr === batchErr) firstErr = singleErr;
          console.warn('Drive SK single-op commit skipped:', op.ref.path, singleErr);
        }
      }
      if (ok === 0) {
        throw firstErr;
      }
    }
  };

  // Phase 1: Commit parent master_pk docs FIRST, then subcollection periodes
  await commitCoreOpsWithFallback(parentOps);
  await commitCoreOpsWithFallback(periodeOps);

  // Phase 2A: Link Workspaces -> master_pk_id
  if (workspaceOps.length > 0) {
    try {
      await commitBatchedWrites(db, workspaceOps);
    } catch (wsErr) {
      let wsOk = 0;
      for (const op of workspaceOps) {
        try {
          await commitBatchedWrites(db, [op]);
          wsOk++;
        } catch {
          // ignore individual workspace rule block
        }
      }
      workspacesLinkedCount = wsOk;
      if (wsOk === 0) {
        console.warn('Non-blocking workspace link notice:', wsErr);
      }
    }
  }

  // Phase 2B: Sync Database Pimpinan & clean up migrated legacy pks (Admin-only collection writes)
  if (adminSyncOps.length > 0) {
    try {
      await commitBatchedWrites(db, adminSyncOps);
    } catch (pimErr) {
      let pimOk = 0;
      for (const op of adminSyncOps) {
        try {
          await commitBatchedWrites(db, [op]);
          if (op.ref.path.startsWith('pimpinan/')) pimOk++;
        } catch {
          // ignore individual admin op error
        }
      }
      pimpinanSyncedCount = pimOk;
      if (pimOk === 0) {
        console.warn('Non-blocking pimpinan/pks sync notice:', pimErr);
      }
    }
  }

  // Phase 2C: Sync all pengurus into historical member profile tracking
  let cadreHistoryLinkedCount = 0;
  try {
    const histRes = await syncStrukturPeriodsToMemberHistory(memberHistoryBatches);
    cadreHistoryLinkedCount = histRes.linkedEntries;
  } catch (histErr) {
    console.warn('Non-blocking member history sync notice:', histErr);
  }

  return {
    importedCount,
    createdCount,
    updatedCount,
    activeCount,
    graceCount,
    revitalisasiCount,
    periodesSavedCount,
    cadreHistoryLinkedCount,
    workspacesLinkedCount,
    pimpinanSyncedCount,
    vakumCount: graceCount,
    nonAktifCount: revitalisasiCount,
  };
}

export async function importKomisariatFromDriveFolder(
  userId: string,
  folderUrlOrId?: string
) {
  const scanned = await scanKomisariatFromDriveFolder(folderUrlOrId, false);
  return saveParsedRecordsToMasterPK(scanned.records, userId);
}

