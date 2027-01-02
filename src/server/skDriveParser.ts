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

export type { ParsedDrivePkRecord, ParsedSkStrukturItem };
export { evaluateSkValidityStatus, parseSkTextToRecord };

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
  requireAuth: express.RequestHandler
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
}
