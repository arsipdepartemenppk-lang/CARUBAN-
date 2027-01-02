import express from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import {
  attachSpHintsAndDeduplicate,
  DEFAULT_PK_DRIVE_FOLDER_ID,
  DRIVE_ID_REGEX,
  DriveFolderEntry,
  evaluateSkValidityStatus,
  extractBufferAndParseWithSpHint,
  extractBufferForSpUpload,
  extractCleanDriveFolderId,
  ExtractedDocContent,
  findSusunanStartLineIndex,
  ParsedDrivePkRecord,
  ParsedSkStrukturItem,
  parseDriveFolderEntriesHtml,
  parseSkTextToRecord,
  selectUniqueSkFiles,
  SpOnlyHint,
} from '../utils/skDocumentParser';
import {
  EMPTY_MASTER_PK_STRUKTUR,
  extractBphLeadersFromGrouped,
  MasterPkStrukturGrouped,
  sanitizeGroupedStruktur,
} from '../utils/masterPkUtils';

export type { ParsedDrivePkRecord, ParsedSkStrukturItem };
export { evaluateSkValidityStatus, parseSkTextToRecord };

export interface AiStrukturExtractionResult {
  struktur: MasterPkStrukturGrouped;
  namaKetua?: string;
  namaSekretaris?: string;
  namaPembina?: string;
  nomorSp?: string;
  tanggalDitetapkan?: string;
  tanggalBerakhir?: string;
  masaKhidmat?: string;
}

export interface SkDriveParserRouteOptions {
  uploadsDir?: string;
  readMediaById?: (
    id: string
  ) => Promise<{ buffer: Uint8Array; filename?: string; mimeType?: string } | null>;
  extractStrukturWithAi?: (params: {
    bytes: Uint8Array;
    mimeType: string;
    fileName: string;
    organisasi?: 'IPNU' | 'IPPNU';
    namaPk?: string;
  }) => Promise<AiStrukturExtractionResult | null>;
}

const ALLOWED_EXTERNAL_SP_HOSTS = new Set([
  'res.cloudinary.com',
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
  'drive.google.com',
  'drive.usercontent.google.com',
  'docs.google.com',
  'lh3.googleusercontent.com',
]);

const MAX_SP_SYNC_BYTES = 15 * 1024 * 1024;

function countStrukturEntries(struktur?: Partial<MasterPkStrukturGrouped> | null): {
  pelindung: number;
  dewanPembina: number;
  bph: number;
  departemen: number;
  lembaga: number;
  total: number;
} {
  const pelindung = Array.isArray(struktur?.pelindung) ? struktur.pelindung.length : 0;
  const dewanPembina = Array.isArray(struktur?.dewanPembina) ? struktur.dewanPembina.length : 0;
  const bph = Array.isArray(struktur?.bph) ? struktur.bph.length : 0;
  const departemen = Array.isArray(struktur?.departemen)
    ? struktur.departemen.reduce(
        (acc, d) => acc + (d?.koordinator ? 1 : 0) + (Array.isArray(d?.anggota) ? d.anggota.length : 0),
        0
      )
    : 0;
  const lembaga = Array.isArray(struktur?.lembaga)
    ? struktur.lembaga.reduce(
        (acc, l) => acc + (Array.isArray(l?.anggota) ? l.anggota.length : 0),
        0
      )
    : 0;
  return {
    pelindung,
    dewanPembina,
    bph,
    departemen,
    lembaga,
    total: pelindung + dewanPembina + bph + departemen + lembaga,
  };
}

function hasUsableStruktur(struktur?: Partial<MasterPkStrukturGrouped> | null): boolean {
  const c = countStrukturEntries(struktur);
  return c.bph > 0 || c.departemen > 0 || c.lembaga > 0;
}

function detectMimeFromBytes(bytes: Uint8Array, fallbackName = '', fallbackMime = ''): string {
  if (bytes.length >= 4) {
    if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
      return 'application/pdf';
    }
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
      return 'image/png';
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return 'image/webp';
    }
    if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
  }
  const cleanMime = String(fallbackMime || '').split(';')[0].trim().toLowerCase();
  if (cleanMime && cleanMime !== 'application/octet-stream') {
    return cleanMime;
  }
  const lower = String(fallbackName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  return 'application/octet-stream';
}

function normalizeMasaKhidmatRange(
  rawMasa?: string,
  tglMulai?: string,
  tglBerakhir?: string
): string {
  const startYrMatch = String(tglMulai || '').match(/^(\d{4})-\d{2}-\d{2}$/);
  const endYrMatch = String(tglBerakhir || '').match(/^(\d{4})-\d{2}-\d{2}$/);
  const startYr = startYrMatch ? Number(startYrMatch[1]) : 0;
  const endYr = endYrMatch ? Number(endYrMatch[1]) : 0;
  const dateRangeValid =
    startYr >= 1990 && startYr <= 2100 && endYr >= startYr && endYr - startYr <= 5;

  const cleaned = String(rawMasa || '').replace(/\s+/g, '').replace('–', '-');
  const m = cleaned.match(/^(\d{4})-(\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 1990 && a <= 2100 && b >= a && b - a <= 5) {
      return `${a}-${b}`;
    }
    if (dateRangeValid) {
      return `${startYr}-${endYr}`;
    }
  }
  if (dateRangeValid) {
    return `${startYr}-${endYr}`;
  }
  return String(rawMasa || '').trim();
}

function extractDriveIdAndKindFromUrl(rawUrl: string): { id: string; isGoogleDoc: boolean } | null {
  const urlStr = String(rawUrl || '').trim();
  if (!urlStr) return null;
  const docMatch = urlStr.match(/docs\.google\.com\/document\/d\/([a-zA-Z0-9_-]{8,100})/i);
  if (docMatch) return { id: docMatch[1], isGoogleDoc: true };
  const fileMatch = urlStr.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{8,100})/i);
  if (fileMatch) return { id: fileMatch[1], isGoogleDoc: false };
  const openMatch = urlStr.match(/[?&]id=([a-zA-Z0-9_-]{8,100})/i);
  if (openMatch && /drive\.google\.com|drive\.usercontent\.google\.com|docs\.google\.com/i.test(urlStr)) {
    return { id: openMatch[1], isGoogleDoc: false };
  }
  return null;
}

const SK_CACHE_DIR = '/tmp/drive_sk_cache';
const folderScanCache = new Map<
  string,
  {
    timestamp: number;
    records: ParsedDrivePkRecord[];
    totalFilesScanned: number;
    skippedWithoutStrukturCount: number;
    folderName: string;
  }
>();

async function extractPdfContentWithPdfjs(bytes: Uint8Array): Promise<ExtractedDocContent> {
  const pdfjs: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    useSystemFonts: true,
    verbosity: 0,
  });
  const pdfDoc = await loadingTask.promise;
  const allLines: string[] = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();

    interface PositionedItem {
      str: string;
      x: number;
      y: number;
      width: number;
    }

    const items: PositionedItem[] = [];
    for (const raw of content.items as any[]) {
      if (!raw || typeof raw.str !== 'string') continue;
      const text = raw.str.replace(/\s+/g, ' ');
      if (!text.trim()) continue;
      const transform = Array.isArray(raw.transform) ? raw.transform : [1, 0, 0, 1, 0, 0];
      items.push({
        str: text,
        x: Number(transform[4] || 0),
        y: Number(transform[5] || 0),
        width: Number(raw.width || 0),
      });
    }

    items.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 3.5) return b.y - a.y;
      return a.x - b.x;
    });

    let currentRow: PositionedItem[] = [];
    let currentY: number | null = null;

    const flushRow = () => {
      if (currentRow.length === 0) return;
      currentRow.sort((a, b) => a.x - b.x);
      let line = '';
      let prevEndX: number | null = null;
      for (const cell of currentRow) {
        const piece = cell.str.trim();
        if (!piece) continue;
        if (prevEndX !== null) {
          const gap = cell.x - prevEndX;
          line += gap > 14 ? ' | ' : ' ';
        }
        line += piece;
        const estimatedWidth = cell.width > 0 ? cell.width : piece.length * 4.5;
        prevEndX = cell.x + estimatedWidth;
      }
      const trimmed = line.replace(/\s*\|\s*/g, ' | ').replace(/\s+/g, ' ').trim();
      if (trimmed) allLines.push(trimmed);
      currentRow = [];
    };

    for (const item of items) {
      if (currentY === null || Math.abs(item.y - currentY) <= 3.5) {
        if (currentY === null) currentY = item.y;
        currentRow.push(item);
      } else {
        flushRow();
        currentY = item.y;
        currentRow.push(item);
      }
    }
    flushRow();
  }

  const plainText = allLines.map((l) => l.replace(/\s*\|\s*/g, ' ')).join('\n');
  const susunanStartLine = findSusunanStartLineIndex(allLines);
  if (susunanStartLine === -1 && /SURAT\s+PENGESAHAN/i.test(plainText)) {
    return {
      plainText,
      lampiranRows: [],
      lampiranTailLines: [],
    };
  }
  const startLine = susunanStartLine > -1 ? susunanStartLine : 0;
  return {
    plainText,
    lampiranRows: [],
    lampiranTailLines: allLines.slice(startLine),
  };
}

export async function extractAndParseSkBuffer(
  buf: Buffer | Uint8Array,
  fileName: string,
  meta: { driveFileId: string; driveFileUrl: string; folderName?: string; isGoogleDoc?: boolean }
): Promise<ParsedDrivePkRecord | null> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const { record } = await extractBufferAndParseWithSpHint(
    bytes,
    fileName,
    meta,
    extractPdfContentWithPdfjs
  );
  return record;
}

async function listDriveFolderEntries(folderId: string): Promise<{
  folderName: string;
  entries: DriveFolderEntry[];
}> {
  const viewRes = await fetch(
    `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`,
    {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!viewRes.ok) {
    throw new Error(`Google Drive folder HTTP ${viewRes.status}`);
  }
  const html = await viewRes.text();
  return parseDriveFolderEntriesHtml(html);
}

async function fetchDriveFileBuffer(fileId: string, isGoogleDoc = false): Promise<Uint8Array> {
  fs.mkdirSync(SK_CACHE_DIR, { recursive: true });
  const baseCacheDir = path.resolve(SK_CACHE_DIR);
  const cachePath = path.resolve(baseCacheDir, `${fileId}${isGoogleDoc ? '_gdoc' : ''}.bin`);
  if (!cachePath.startsWith(baseCacheDir + path.sep)) {
    throw new Error('Invalid Drive file cache path');
  }
  if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 512) {
    return new Uint8Array(fs.readFileSync(cachePath));
  }

  const downloadUrls = isGoogleDoc
    ? [`https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=docx`]
    : [
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`,
      ];

  let lastErr: Error | null = null;
  for (const url of downloadUrls) {
    try {
      const dlRes = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      if (!dlRes.ok) {
        lastErr = new Error(`Download failed HTTP ${dlRes.status}`);
        continue;
      }
      const ct = (dlRes.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        lastErr = new Error('Drive returned HTML instead of binary');
        continue;
      }
      const buf = Buffer.from(await dlRes.arrayBuffer());
      if (buf.length > 512) {
        fs.writeFileSync(cachePath, buf);
      }
      return new Uint8Array(buf);
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr || new Error('Download failed');
}

export function registerSkDriveParserRoutes(
  app: express.Express,
  requireAuth: express.RequestHandler,
  options?: SkDriveParserRouteOptions
) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 15 * 1024 * 1024 },
  });

  app.get('/api/drive-pk/scan', requireAuth, async (req, res) => {
    try {
      const folderId = extractCleanDriveFolderId(
        String(req.query.folderId || DEFAULT_PK_DRIVE_FOLDER_ID),
        DEFAULT_PK_DRIVE_FOLDER_ID
      );
      if (!DRIVE_ID_REGEX.test(folderId)) {
        return res.status(400).json({ error: 'ID Folder Google Drive tidak valid' });
      }

      const forceRefresh = req.query.refresh === '1';
      const cached = folderScanCache.get(folderId);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 10 * 60 * 1000) {
        return res.json({
          ok: true,
          folderId,
          folderName: cached.folderName,
          totalFilesScanned: cached.totalFilesScanned,
          skippedWithoutStrukturCount: cached.skippedWithoutStrukturCount,
          hasMore: false,
          records: cached.records,
        });
      }

      const root = await listDriveFolderEntries(folderId);
      const allEntries: DriveFolderEntry[] = root.entries.map((e) => ({
        ...e,
        folderName: root.folderName,
      }));
      const visitedFolders = new Set<string>([folderId]);
      const folderQueue: Array<{ id: string; name: string; depth: number }> = root.entries
        .filter((e) => e.isFolder)
        .map((e) => ({ id: e.id, name: e.name, depth: 1 }));

      while (folderQueue.length > 0 && visitedFolders.size < 40) {
        const sub = folderQueue.shift()!;
        if (visitedFolders.has(sub.id)) continue;
        visitedFolders.add(sub.id);
        try {
          const subRes = await listDriveFolderEntries(sub.id);
          const resolvedName = sub.name || subRes.folderName;
          allEntries.push(
            ...subRes.entries.map((e) => ({
              ...e,
              folderName: resolvedName,
            }))
          );
          if (sub.depth < 2) {
            for (const nested of subRes.entries) {
              if (nested.isFolder && !visitedFolders.has(nested.id)) {
                folderQueue.push({ id: nested.id, name: nested.name, depth: sub.depth + 1 });
              }
            }
          }
        } catch {
          // Ignore inaccessible subfolder
        }
      }

      const uniqueFiles = selectUniqueSkFiles(allEntries);
      const parsedRaw: ParsedDrivePkRecord[] = [];
      const spHints: SpOnlyHint[] = [];
      let skippedWithoutStrukturCount = 0;

      const BATCH_SIZE = 8;
      for (let i = 0; i < uniqueFiles.length; i += BATCH_SIZE) {
        const batch = uniqueFiles.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (f) => {
            try {
              const bytes = await fetchDriveFileBuffer(f.id, Boolean(f.isGoogleDoc));
              return await extractBufferAndParseWithSpHint(
                bytes,
                f.name,
                {
                  driveFileId: f.id,
                  driveFileUrl: f.webViewLink,
                  folderName: f.folderName,
                  isGoogleDoc: Boolean(f.isGoogleDoc),
                },
                extractPdfContentWithPdfjs
              );
            } catch (err: any) {
              console.warn(`SK parse skip [${f.name}]:`, err?.message || err);
              return { record: null, spHint: null };
            }
          })
        );
        for (const resItem of batchResults) {
          const rec = resItem.record;
          const hasValidStruktur =
            rec &&
            Array.isArray(rec.strukturKepengurusan) &&
            rec.strukturKepengurusan.length > 0 &&
            rec.strukturKepengurusan.some(
              (s) =>
                s.kategori === 'Badan Pengurus Harian' ||
                s.kategori === 'Departemen' ||
                s.kategori === 'Lembaga'
            );
          if (rec && hasValidStruktur) {
            parsedRaw.push(rec);
          } else {
            if (resItem.spHint) spHints.push(resItem.spHint);
            skippedWithoutStrukturCount++;
          }
        }
      }

      const records = attachSpHintsAndDeduplicate(parsedRaw, spHints);

      folderScanCache.set(folderId, {
        timestamp: Date.now(),
        folderName: root.folderName,
        totalFilesScanned: uniqueFiles.length,
        skippedWithoutStrukturCount,
        records,
      });

      return res.json({
        ok: true,
        folderId,
        folderName: root.folderName,
        totalFilesScanned: uniqueFiles.length,
        skippedWithoutStrukturCount,
        hasMore: false,
        records,
      });
    } catch (error: any) {
      console.error('SK Drive Scan Error:', error);
      return res.status(502).json({
        error: error?.message || 'Gagal membaca dokumen SP dari folder Google Drive',
      });
    }
  });

  app.post('/api/drive-pk/parse-batch', requireAuth, async (req, res) => {
    try {
      const files = Array.isArray(req.body?.files) ? req.body.files.slice(0, 25) : [];
      const rawRecords: ParsedDrivePkRecord[] = [];
      const spHints: SpOnlyHint[] = [];
      let skippedWithoutStrukturCount = 0;

      await Promise.all(
        files.map(async (f: DriveFolderEntry) => {
          if (!f || !DRIVE_ID_REGEX.test(String(f.id || ''))) return;
          try {
            const bytes = await fetchDriveFileBuffer(f.id, Boolean(f.isGoogleDoc));
            const resItem = await extractBufferAndParseWithSpHint(
              bytes,
              String(f.name || ''),
              {
                driveFileId: f.id,
                driveFileUrl: String(f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`),
                folderName: f.folderName ? String(f.folderName) : undefined,
                isGoogleDoc: Boolean(f.isGoogleDoc),
              },
              extractPdfContentWithPdfjs
            );
            const rec = resItem.record;
            const hasValidStruktur =
              rec &&
              Array.isArray(rec.strukturKepengurusan) &&
              rec.strukturKepengurusan.length > 0 &&
              rec.strukturKepengurusan.some(
                (s) =>
                  s.kategori === 'Badan Pengurus Harian' ||
                  s.kategori === 'Departemen' ||
                  s.kategori === 'Lembaga'
              );
            if (rec && hasValidStruktur) {
              rawRecords.push(rec);
            } else {
              if (resItem.spHint) spHints.push(resItem.spHint);
              skippedWithoutStrukturCount++;
            }
          } catch {
            skippedWithoutStrukturCount++;
          }
        })
      );

      return res.json({
        ok: true,
        rawRecords,
        spHints,
        skippedWithoutStrukturCount,
      });
    } catch (error: any) {
      return res.status(502).json({
        error: error?.message || 'Gagal memproses batch SP Google Drive',
      });
    }
  });

  app.post('/api/drive-pk/parse-upload', requireAuth, upload.single('file'), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'Berkas Surat Pengesahan (SP) (.pdf / .docx / .doc / gambar) wajib diunggah' });
      }
      const overridePlainText =
        typeof req.body?.extractedText === 'string' ? req.body.extractedText : undefined;
      const result = await extractBufferForSpUpload(
        file.buffer,
        file.originalname,
        {
          driveFileId: '',
          driveFileUrl: '',
          overridePlainText,
        },
        extractPdfContentWithPdfjs
      );
      return res.json({
        ok: true,
        record: result.record,
        isSpOnly: result.isSpOnly,
        isScanOnly: result.isScanOnly,
      });
    } catch (error: any) {
      console.error('SP Upload Parse Error:', error);
      const statusCode = /Format berkas SP/i.test(String(error?.message || '')) ? 400 : 500;
      return res.status(statusCode).json({ error: error?.message || 'Gagal membaca berkas Surat Pengesahan (SP)' });
    }
  });

  app.post('/api/drive-pk/sync-from-url', requireAuth, async (req, res) => {
    try {
      const fileSpUrl = String(req.body?.fileSpUrl || '').trim();
      const fileLampiranUrl = String(req.body?.fileLampiranUrl || '').trim();
      const driveFileId = String(req.body?.driveFileId || '').trim();
      const requestedFileName = String(req.body?.fileName || '').trim();
      const organisasiHint: 'IPNU' | 'IPPNU' | undefined =
        String(req.body?.organisasi || '').toUpperCase() === 'IPPNU'
          ? 'IPPNU'
          : String(req.body?.organisasi || '').toUpperCase() === 'IPNU'
            ? 'IPNU'
            : undefined;
      const namaPkHint = String(req.body?.namaPk || '').trim();
      const masaKhidmatHint = String(req.body?.masaKhidmat || '').trim();
      const nomorSpHint = String(req.body?.nomorSp || '').trim();

      const candidates: Array<{ kind: 'url' | 'drive'; value: string; label: string }> = [];
      const seen = new Set<string>();
      const pushCandidate = (kind: 'url' | 'drive', value: string, label: string) => {
        const key = `${kind}:${value}`;
        if (!value || seen.has(key)) return;
        seen.add(key);
        candidates.push({ kind, value, label });
      };

      // Prioritize lampiran when distinct from fileSpUrl, then fileSpUrl, then driveFileId
      if (fileLampiranUrl && fileLampiranUrl !== fileSpUrl) {
        pushCandidate('url', fileLampiranUrl, requestedFileName || 'lampiran_sp.pdf');
      }
      if (fileSpUrl) {
        pushCandidate('url', fileSpUrl, requestedFileName || 'surat_pengesahan.pdf');
      }
      if (driveFileId && DRIVE_ID_REGEX.test(driveFileId)) {
        pushCandidate('drive', driveFileId, requestedFileName || `${driveFileId}.pdf`);
      }

      if (candidates.length === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Tidak ada berkas SP atau lampiran yang tertaut pada periode ini.',
        });
      }

      const resolveCandidateBytes = async (
        cand: { kind: 'url' | 'drive'; value: string; label: string }
      ): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string } | null> => {
        if (cand.kind === 'drive') {
          const bytes = await fetchDriveFileBuffer(cand.value, false);
          return {
            bytes,
            fileName: cand.label,
            mimeType: detectMimeFromBytes(bytes, cand.label),
          };
        }

        const rawUrl = cand.value;

        // 1. Local /api/media/<id>
        const mediaMatch = rawUrl.match(/(?:^|\/)api\/media\/([a-zA-Z0-9_-]{4,120})(?:[?#]|$)/);
        if (mediaMatch && options?.readMediaById) {
          const media = await options.readMediaById(mediaMatch[1]);
          if (media && media.buffer && media.buffer.length > 100) {
            const name = media.filename || cand.label;
            return {
              bytes: media.buffer,
              fileName: name,
              mimeType: detectMimeFromBytes(media.buffer, name, media.mimeType),
            };
          }
        }

        // 2. Local /uploads/<filename>
        const uploadsMatch = rawUrl.match(/(?:^|\/)uploads\/([a-zA-Z0-9._-]+)(?:[?#]|$)/);
        if (uploadsMatch && options?.uploadsDir) {
          const safeBase = path.basename(uploadsMatch[1]);
          const baseDir = path.resolve(options.uploadsDir);
          const fullPath = path.resolve(baseDir, safeBase);
          if (fullPath.startsWith(baseDir + path.sep) && fs.existsSync(fullPath)) {
            const stat = fs.statSync(fullPath);
            if (stat.size > 100 && stat.size <= MAX_SP_SYNC_BYTES) {
              const bytes = new Uint8Array(fs.readFileSync(fullPath));
              return {
                bytes,
                fileName: safeBase || cand.label,
                mimeType: detectMimeFromBytes(bytes, safeBase || cand.label),
              };
            }
          }
        }

        // 3. Google Drive link
        const driveInfo = extractDriveIdAndKindFromUrl(rawUrl);
        if (driveInfo && DRIVE_ID_REGEX.test(driveInfo.id)) {
          const bytes = await fetchDriveFileBuffer(driveInfo.id, driveInfo.isGoogleDoc);
          const name = driveInfo.isGoogleDoc
            ? cand.label.replace(/\.pdf$/i, '') + '.docx'
            : cand.label;
          return {
            bytes,
            fileName: name,
            mimeType: detectMimeFromBytes(bytes, name),
          };
        }

        // 4. Allowlisted external HTTPS URL (prevents SSRF)
        let parsedUrl: URL;
        try {
          parsedUrl = new URL(rawUrl);
        } catch {
          return null;
        }
        if (
          parsedUrl.protocol !== 'https:' ||
          !ALLOWED_EXTERNAL_SP_HOSTS.has(parsedUrl.hostname.toLowerCase())
        ) {
          return null;
        }
        const dlRes = await fetch(parsedUrl.toString(), {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreSK/1.0)' },
          redirect: 'follow',
          signal: AbortSignal.timeout(20000),
        });
        if (!dlRes.ok) return null;
        const ct = String(dlRes.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return null;
        const arrayBuf = await dlRes.arrayBuffer();
        if (arrayBuf.byteLength < 100 || arrayBuf.byteLength > MAX_SP_SYNC_BYTES) {
          return null;
        }
        const bytes = new Uint8Array(arrayBuf);
        const urlName = decodeURIComponent(path.basename(parsedUrl.pathname || '') || '') || cand.label;
        return {
          bytes,
          fileName: urlName,
          mimeType: detectMimeFromBytes(bytes, urlName, ct),
        };
      };

      let bestBinaryForAi: { bytes: Uint8Array; fileName: string; mimeType: string } | null = null;
      let lastMeta: {
        nomorSp: string;
        tanggalDitetapkan: string;
        tanggalBerakhir: string;
        masaKhidmat: string;
        namaKetua: string;
        namaSekretaris: string;
        namaPembina: string;
        fileName: string;
      } | null = null;

      for (const cand of candidates) {
        let resolved: { bytes: Uint8Array; fileName: string; mimeType: string } | null = null;
        try {
          resolved = await resolveCandidateBytes(cand);
        } catch {
          continue;
        }
        if (!resolved) continue;

        if (
          !bestBinaryForAi &&
          (resolved.mimeType === 'application/pdf' || resolved.mimeType.startsWith('image/'))
        ) {
          bestBinaryForAi = resolved;
        }

        try {
          const parsed = await extractBufferForSpUpload(
            resolved.bytes,
            resolved.fileName,
            {
              driveFileId: cand.kind === 'drive' ? cand.value : driveFileId,
              driveFileUrl: cand.kind === 'url' ? cand.value : fileSpUrl,
            },
            extractPdfContentWithPdfjs
          );
          const rec = parsed.record;
          if (rec) {
            const cleanStruktur = sanitizeGroupedStruktur(rec.struktur || EMPTY_MASTER_PK_STRUKTUR);
            const normalizedMasa = normalizeMasaKhidmatRange(
              rec.masaKhidmat || masaKhidmatHint,
              rec.tgl_mulai_sk,
              rec.tgl_berakhir_sk
            );
            lastMeta = {
              nomorSp: rec.nomor_sk || nomorSpHint,
              tanggalDitetapkan: rec.tgl_mulai_sk || '',
              tanggalBerakhir: rec.tgl_berakhir_sk || '',
              masaKhidmat: normalizedMasa,
              namaKetua: rec.namaKetua || '',
              namaSekretaris: rec.namaSekretaris || '',
              namaPembina: rec.namaPembina || '',
              fileName: resolved.fileName,
            };

            if (hasUsableStruktur(cleanStruktur)) {
              const leaders = extractBphLeadersFromGrouped(cleanStruktur);
              const counts = countStrukturEntries(cleanStruktur);
              return res.json({
                ok: true,
                method: 'deterministic',
                fileName: resolved.fileName,
                struktur: cleanStruktur,
                counts,
                namaKetua: leaders.namaKetua || rec.namaKetua || '',
                namaSekretaris: leaders.namaSekretaris || rec.namaSekretaris || '',
                namaPembina: leaders.namaPembina || rec.namaPembina || '',
                nomorSp: rec.nomor_sk || nomorSpHint || '',
                tanggalDitetapkan: rec.tgl_mulai_sk || '',
                tanggalBerakhir: rec.tgl_berakhir_sk || '',
                masaKhidmat: normalizedMasa,
              });
            }
          }
        } catch {
          // Continue to AI/OCR fallback below for scanned PDFs or image files
        }
      }

      // Fallback for scanned image PDFs or photo scans using server-side document/OCR extraction
      if (bestBinaryForAi && options?.extractStrukturWithAi) {
        try {
          const aiResult = await options.extractStrukturWithAi({
            bytes: bestBinaryForAi.bytes,
            mimeType: bestBinaryForAi.mimeType,
            fileName: bestBinaryForAi.fileName,
            organisasi: organisasiHint,
            namaPk: namaPkHint,
          });
          if (aiResult) {
            const cleanStruktur = sanitizeGroupedStruktur(aiResult.struktur || EMPTY_MASTER_PK_STRUKTUR);
            const counts = countStrukturEntries(cleanStruktur);
            if (counts.total > 0) {
              const leaders = extractBphLeadersFromGrouped(cleanStruktur);
              const tanggalDitetapkan = aiResult.tanggalDitetapkan || lastMeta?.tanggalDitetapkan || '';
              const tanggalBerakhir = aiResult.tanggalBerakhir || lastMeta?.tanggalBerakhir || '';
              const masaKhidmat = normalizeMasaKhidmatRange(
                aiResult.masaKhidmat || lastMeta?.masaKhidmat || masaKhidmatHint,
                tanggalDitetapkan,
                tanggalBerakhir
              );
              return res.json({
                ok: true,
                method: 'ocr_ai',
                fileName: bestBinaryForAi.fileName,
                struktur: cleanStruktur,
                counts,
                namaKetua: leaders.namaKetua || aiResult.namaKetua || lastMeta?.namaKetua || '',
                namaSekretaris:
                  leaders.namaSekretaris || aiResult.namaSekretaris || lastMeta?.namaSekretaris || '',
                namaPembina: leaders.namaPembina || aiResult.namaPembina || lastMeta?.namaPembina || '',
                nomorSp: aiResult.nomorSp || lastMeta?.nomorSp || nomorSpHint || '',
                tanggalDitetapkan,
                tanggalBerakhir,
                masaKhidmat,
              });
            }
          }
        } catch (aiErr: any) {
          console.warn('SP OCR AI fallback error:', aiErr?.message || aiErr);
          return res.status(502).json({
            ok: false,
            error:
              aiErr?.message ||
              'File SP terdeteksi sebagai hasil scan/gambar, namun pembacaan otomatis gagal. Silakan unggah ulang file SP yang lebih jelas atau isi struktur melalui Edit Lembaga.',
          });
        }
      }

      if (!bestBinaryForAi) {
        return res.status(404).json({
          ok: false,
          error:
            'Berkas SP tidak dapat diakses oleh server. Pastikan file masih tersedia (Google Drive diatur publik atau unggah ulang file SP di Edit Lembaga).',
        });
      }

      return res.json({
        ok: true,
        method: 'empty',
        fileName: bestBinaryForAi.fileName,
        struktur: { ...EMPTY_MASTER_PK_STRUKTUR },
        counts: countStrukturEntries(EMPTY_MASTER_PK_STRUKTUR),
        nomorSp: lastMeta?.nomorSp || nomorSpHint || '',
        tanggalDitetapkan: lastMeta?.tanggalDitetapkan || '',
        tanggalBerakhir: lastMeta?.tanggalBerakhir || '',
        masaKhidmat: lastMeta?.masaKhidmat || masaKhidmatHint || '',
        message:
          'Susunan pengurus belum ditemukan di dalam file SP tersebut (kemungkinan file hanya berisi halaman pengesahan tanpa lampiran struktur).',
      });
    } catch (error: any) {
      console.error('SP Sync From URL Error:', error);
      return res.status(500).json({
        ok: false,
        error: error?.message || 'Gagal menyinkronkan struktur kepengurusan dari berkas SP.',
      });
    }
  });
}
