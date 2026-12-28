import express from 'express';
import path from 'path';
import fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { EXTERNAL_PDF_URL_MAP } from '../data/externalBooksManifest';

const execFileAsync = promisify(execFile);

export function registerLibraryProxyRoutes(app: express.Express) {
  // --- Public Google Drive Folder Proxy for Perpustakaan Digital ---
  const DEFAULT_PUBLIC_DRIVE_FOLDER = '1ecYS0SDCFJolEj0Ibpi6fvK6lpfX1U1l';
  const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{10,80}$/;
  const publicFolderCache = new Map<
    string,
    { timestamp: number; payload: { folderName: string; shelves: any[]; files: any[] } }
  >();

  const decodeHtmlEntities = (str: string): string =>
    str
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");

  const inferMimeTypeFromEntry = (name: string, href: string, iconUrl: string): string => {
    const lower = name.toLowerCase();
    if (lower.endsWith('.pdf')) return 'application/pdf';
    if (lower.endsWith('.epub')) return 'application/epub+zip';
    if (lower.endsWith('.docx')) {
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    }
    if (lower.endsWith('.doc')) return 'application/msword';
    if (lower.endsWith('.pptx')) {
      return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    }
    if (lower.endsWith('.ppt')) return 'application/vnd.ms-powerpoint';
    if (lower.endsWith('.txt')) return 'text/plain';
    if (lower.endsWith('.md')) return 'text/markdown';
    if (href.includes('/document/d/') || iconUrl.includes('google-apps.document')) {
      return 'application/vnd.google-apps.document';
    }
    if (href.includes('/presentation/d/') || iconUrl.includes('google-apps.presentation')) {
      return 'application/vnd.google-apps.presentation';
    }
    if (href.includes('/drive/folders/') || iconUrl.includes('google-apps.folder')) {
      return 'application/vnd.google-apps.folder';
    }
    if (iconUrl.includes('application/pdf')) return 'application/pdf';
    return 'application/octet-stream';
  };

  const isSupportedPublicEbook = (name: string, mimeType: string): boolean => {
    if (mimeType === 'application/vnd.google-apps.folder') return false;
    if (mimeType.startsWith('image/') || mimeType.startsWith('video/') || mimeType.startsWith('audio/')) {
      return false;
    }
    const lower = name.toLowerCase();
    if (/\.(zip|rar|7z|tar|gz|exe|apk|dmg|iso|mp4|mkv|mp3|wav|jpg|jpeg|png|webp)$/i.test(lower)) {
      return false;
    }
    return (
      mimeType === 'application/pdf' ||
      mimeType === 'application/epub+zip' ||
      mimeType === 'application/vnd.google-apps.document' ||
      mimeType === 'application/vnd.google-apps.presentation' ||
      mimeType === 'application/msword' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      mimeType === 'application/vnd.ms-powerpoint' ||
      mimeType === 'text/plain' ||
      mimeType === 'text/markdown' ||
      /\.(pdf|epub|docx?|pptx?|txt|md)$/i.test(lower)
    );
  };

  const parseEmbeddedDriveFolder = async (folderId: string) => {
    const viewRes = await fetch(
      `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
        },
      }
    );
    if (!viewRes.ok) {
      throw new Error(`Google Drive folder HTTP ${viewRes.status}`);
    }
    const html = await viewRes.text();
    const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
    const folderName = decodeHtmlEntities((titleMatch?.[1] || 'Koleksi Google Drive').trim());

    const rawBlocks = html.split('<div class="flip-entry"').slice(1);
    const entries: {
      id: string;
      name: string;
      mimeType: string;
      thumbnailLink?: string;
      webViewLink: string;
      modifiedLabel?: string;
    }[] = [];

    for (const block of rawBlocks) {
      const idMatch = block.match(/id="entry-([a-zA-Z0-9_-]+)"/);
      const hrefMatch = block.match(/<a[^>]+href="([^"]+)"/);
      const nameMatch = block.match(/<div class="flip-entry-title">([^<]+)<\/div>/);
      const thumbMatch = block.match(/<div class="flip-entry-thumb"><img[^>]+src="([^"]+)"/);
      const iconMatch = block.match(/<div class="flip-entry-list-icon"><img[^>]+src="([^"]+)"/);
      const modMatch = block.match(/<div class="flip-entry-last-modified"><div>([^<]+)<\/div>/);

      if (!idMatch || !nameMatch) continue;
      const entryId = idMatch[1];
      const name = decodeHtmlEntities(nameMatch[1].trim());
      const href = decodeHtmlEntities(
        hrefMatch?.[1] || `https://drive.google.com/file/d/${entryId}/view?usp=drive_web`
      );
      const iconUrl = iconMatch?.[1] || '';
      const mimeType = inferMimeTypeFromEntry(name, href, iconUrl);
      const thumbRaw = thumbMatch?.[1] ? decodeHtmlEntities(thumbMatch[1]) : undefined;
      const thumbnailLink = thumbRaw ? thumbRaw.replace(/=s\d+$/, '=s640') : undefined;
      const modifiedLabel = modMatch?.[1] ? decodeHtmlEntities(modMatch[1].trim()) : undefined;

      entries.push({
        id: entryId,
        name,
        mimeType,
        thumbnailLink,
        webViewLink: href,
        modifiedLabel,
      });
    }

    return { folderName, entries };
  };

  app.get('/api/drive-library/public', async (req, res) => {
    try {
      const rawFolderId = String(req.query.folderId || DEFAULT_PUBLIC_DRIVE_FOLDER).trim();
      if (!DRIVE_ID_REGEX.test(rawFolderId)) {
        return res.status(400).json({ error: 'Invalid Google Drive folderId' });
      }
      const forceRefresh = req.query.refresh === '1';
      const cached = publicFolderCache.get(rawFolderId);
      if (!forceRefresh && cached && Date.now() - cached.timestamp < 5 * 60 * 1000) {
        return res.json(cached.payload);
      }

      const rootParsed = await parseEmbeddedDriveFolder(rawFolderId);
      const subfolders = rootParsed.entries.filter(
        (e) => e.mimeType === 'application/vnd.google-apps.folder'
      );
      const rootBooks = rootParsed.entries
        .filter((e) => isSupportedPublicEbook(e.name, e.mimeType))
        .map((e) => ({ ...e, shelf: rootParsed.folderName }));

      const shelves: { key: string; heading: string; files: any[] }[] = [];
      if (rootBooks.length > 0) {
        shelves.push({
          key: 'gdrive-public-root',
          heading: rootParsed.folderName,
          files: rootBooks,
        });
      }

      const subResults = await Promise.all(
        subfolders.slice(0, 20).map(async (sub) => {
          try {
            const subParsed = await parseEmbeddedDriveFolder(sub.id);
            const subFiles = subParsed.entries
              .filter((e) => isSupportedPublicEbook(e.name, e.mimeType))
              .map((e) => ({ ...e, shelf: sub.name }));
            return {
              key: `gdrive-public-sub-${sub.id}`,
              heading: sub.name,
              files: subFiles,
            };
          } catch {
            return {
              key: `gdrive-public-sub-${sub.id}`,
              heading: sub.name,
              files: [],
            };
          }
        })
      );

      for (const s of subResults) {
        if (s.files.length > 0) {
          shelves.push(s);
        }
      }

      const files = shelves.flatMap((s) => s.files);
      const payload = {
        folderName: rootParsed.folderName,
        shelves,
        files,
      };
      publicFolderCache.set(rawFolderId, { timestamp: Date.now(), payload });
      res.json(payload);
    } catch (error: any) {
      console.error('Public Drive Library List Error:', error?.message || error);
      res.status(502).json({
        error: error?.message || 'Gagal memuat daftar buku dari Google Drive publik',
      });
    }
  });

  const DRIVE_PDF_CACHE_DIR = '/tmp/drive_pdfs';
  const DRIVE_THUMB_CACHE_DIR = '/tmp/drive_thumbs';
  const thumbInFlight = new Map<string, Promise<{ buf: Buffer; contentType: string }>>();

  app.get('/api/drive-library/public-thumb/:fileId', async (req, res) => {
    try {
      const fileId = String(req.params.fileId || '').trim();
      if (!DRIVE_ID_REGEX.test(fileId)) {
        return res.status(400).json({ error: 'Invalid Google Drive fileId' });
      }

      fs.mkdirSync(DRIVE_THUMB_CACHE_DIR, { recursive: true });
      fs.mkdirSync(DRIVE_PDF_CACHE_DIR, { recursive: true });

      const cachedImgPath = path.resolve(DRIVE_THUMB_CACHE_DIR, `${fileId}.img`);
      const cachedMetaPath = path.resolve(DRIVE_THUMB_CACHE_DIR, `${fileId}.meta.json`);
      if (
        !cachedImgPath.startsWith(path.resolve(DRIVE_THUMB_CACHE_DIR) + path.sep) ||
        !cachedMetaPath.startsWith(path.resolve(DRIVE_THUMB_CACHE_DIR) + path.sep)
      ) {
        return res.status(400).json({ error: 'Invalid Google Drive fileId path' });
      }

      if (fs.existsSync(cachedImgPath) && fs.existsSync(cachedMetaPath)) {
        try {
          const meta = JSON.parse(fs.readFileSync(cachedMetaPath, 'utf8'));
          const imgBuf = fs.readFileSync(cachedImgPath);
          if (imgBuf.length > 500) {
            res.setHeader('Content-Type', meta.contentType || 'image/png');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(imgBuf);
          }
        } catch {
          // Rebuild thumbnail cache if corrupted
        }
      }

      let pending = thumbInFlight.get(fileId);
      if (!pending) {
        pending = (async () => {
          for (const sizeParam of ['w600', 'w480']) {
            try {
              const thumbRes = await fetch(
                `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=${sizeParam}`,
                {
                  headers: {
                    'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
                  },
                  redirect: 'follow',
                }
              );
              const ct = (thumbRes.headers.get('content-type') || '').toLowerCase();
              if (thumbRes.ok && ct.startsWith('image/')) {
                const buf = Buffer.from(await thumbRes.arrayBuffer());
                if (buf.length > 800) {
                  fs.writeFileSync(cachedImgPath, buf);
                  fs.writeFileSync(cachedMetaPath, JSON.stringify({ contentType: ct.split(';')[0] }));
                  return { buf, contentType: ct.split(';')[0] };
                }
              }
            } catch {
              // Fall through to PDF Page 1 Ghostscript render
            }
          }

          const pdfCachePath = path.resolve(DRIVE_PDF_CACHE_DIR, `${fileId}.pdf`);
          if (!pdfCachePath.startsWith(path.resolve(DRIVE_PDF_CACHE_DIR) + path.sep)) {
            throw new Error('Invalid PDF cache path');
          }
          if (!fs.existsSync(pdfCachePath) || fs.statSync(pdfCachePath).size < 1024) {
            const downloadUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
              fileId
            )}&export=download&confirm=t`;
            const dlRes = await fetch(downloadUrl, {
              headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
              },
              redirect: 'follow',
            });
            if (!dlRes.ok) {
              throw new Error(`Thumbnail upstream unavailable (${dlRes.status})`);
            }
            const ct = (dlRes.headers.get('content-type') || '').toLowerCase();
            if (ct.includes('text/html')) {
              throw new Error('Drive file returned HTML instead of binary');
            }
            const pdfBuf = Buffer.from(await dlRes.arrayBuffer());
            if (pdfBuf.subarray(0, 5).toString('ascii') !== '%PDF-') {
              throw new Error('Upstream file is not a valid PDF for page-1 rendering');
            }
            fs.writeFileSync(pdfCachePath, pdfBuf);
          }

          const outPngPath = path.resolve(DRIVE_THUMB_CACHE_DIR, `${fileId}.gs.png`);
          if (!outPngPath.startsWith(path.resolve(DRIVE_THUMB_CACHE_DIR) + path.sep)) {
            throw new Error('Invalid thumbnail output path');
          }
          await execFileAsync('/usr/bin/gs', [
            '-dNOPAUSE',
            '-dBATCH',
            '-q',
            '-sDEVICE=png16m',
            '-r78',
            '-dFirstPage=1',
            '-dLastPage=1',
            `-sOutputFile=${outPngPath}`,
            pdfCachePath,
          ]);
          const pngBuf = fs.readFileSync(outPngPath);
          try {
            fs.unlinkSync(outPngPath);
          } catch {
            // Ignore temp cleanup
          }
          fs.writeFileSync(cachedImgPath, pngBuf);
          fs.writeFileSync(cachedMetaPath, JSON.stringify({ contentType: 'image/png' }));
          return { buf: pngBuf, contentType: 'image/png' };
        })().finally(() => {
          thumbInFlight.delete(fileId);
        });
        thumbInFlight.set(fileId, pending);
      }

      const result = await pending;
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(result.buf);
    } catch (error: any) {
      console.error('Public Drive Thumb Error:', error?.message || error);
      return res.status(404).json({ error: error?.message || 'Cover thumbnail not available' });
    }
  });

  const drivePdfInFlight = new Map<string, Promise<string>>();

  const fetchWithRetry = async (
    url: string,
    init: RequestInit = {},
    options: { retries?: number; timeoutMs?: number } = {}
  ): Promise<Response> => {
    const retries = options.retries ?? 3;
    const timeoutMs = options.timeoutMs ?? 25000;
    let lastErr: any = null;

    for (let attempt = 0; attempt <= retries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          ...init,
          signal: controller.signal,
          redirect: 'follow',
        });
        clearTimeout(timer);
        if ((res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) && attempt < retries) {
          await res.body?.cancel().catch(() => {});
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
        return res;
      } catch (err) {
        clearTimeout(timer);
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
      }
    }
    throw lastErr || new Error('Upstream request failed');
  };

  const streamUpstreamToResponse = async (
    req: express.Request,
    res: express.Response,
    upstream: Response,
    contentType: string,
    options?: { cacheControl?: string; downloadFilename?: string; forceAcceptRanges?: boolean }
  ) => {
    res.status(upstream.status);
    res.setHeader('Content-Type', contentType);
    if (options?.forceAcceptRanges || upstream.headers.get('accept-ranges')) {
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    }
    res.setHeader('Cache-Control', options?.cacheControl || 'public, max-age=86400');
    if (options?.downloadFilename) {
      res.setHeader('Content-Disposition', `attachment; filename="${options.downloadFilename}"`);
    }
    const cr = upstream.headers.get('content-range');
    const cl = upstream.headers.get('content-length');
    if (cr) res.setHeader('Content-Range', cr);
    if (cl) res.setHeader('Content-Length', cl);

    if (req.method === 'HEAD') {
      await upstream.body?.cancel().catch(() => {});
      return res.end();
    }

    if (!upstream.body) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      return res.send(buf);
    }

    const nodeStream = Readable.fromWeb(upstream.body as any);
    const cleanup = () => {
      if (!nodeStream.destroyed) {
        nodeStream.destroy();
      }
    };
    res.once('close', cleanup);
    nodeStream.once('error', () => {
      if (!res.headersSent) {
        res.status(502).end();
      } else if (!res.writableEnded) {
        res.end();
      }
    });
    return nodeStream.pipe(res);
  };

  const isNonBinaryContentType = (ct: string): boolean => {
    const lower = ct.toLowerCase();
    return (
      lower.includes('text/html') ||
      lower.includes('application/xhtml') ||
      lower.includes('application/json') ||
      lower.includes('application/xml') ||
      lower.includes('text/xml')
    );
  };

  const isRangeResponseCompatible = (
    rangeHeader: string | undefined,
    upstreamStatus: number,
    method: string
  ): boolean => {
    if (method === 'HEAD') {
      return upstreamStatus === 200 || upstreamStatus === 206;
    }
    if (!rangeHeader) {
      return upstreamStatus === 200 || upstreamStatus === 206;
    }
    if (upstreamStatus === 206) return true;
    if (upstreamStatus === 200) {
      // Only allow 200 fallback if caller requested starting from byte 0
      const m = rangeHeader.match(/bytes=(\d*)-/);
      const start = m?.[1] ? parseInt(m[1], 10) : 0;
      return start === 0;
    }
    return false;
  };

  const isValidCachedPdfFile = (filePath: string, minSize = 1024): boolean => {
    try {
      if (!fs.existsSync(filePath)) return false;
      const st = fs.statSync(filePath);
      if (st.size <= minSize) return false;
      const fd = fs.openSync(filePath, 'r');
      const head = Buffer.alloc(1024);
      const bytesRead = fs.readSync(fd, head, 0, 1024, 0);
      fs.closeSync(fd);
      if (bytesRead < 5 || !head.subarray(0, bytesRead).toString('latin1').includes('%PDF-')) {
        fs.unlinkSync(filePath);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const serveCachedFileWithRange = (
    req: express.Request,
    res: express.Response,
    filePath: string,
    contentType: string,
    downloadFilename?: string
  ) => {
    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (downloadFilename) {
      res.setHeader('Content-Disposition', `attachment; filename="${downloadFilename}"`);
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start >= totalSize || start > end) {
          res.setHeader('Content-Range', `bytes */${totalSize}`);
          return res.status(416).end();
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(filePath, { start, end }).pipe(res);
      }
    }

    res.setHeader('Content-Length', String(totalSize));
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(filePath).pipe(res);
  };

  const ensureStreamedFileToDisk = (
    key: string,
    inFlightMap: Map<string, Promise<string>>,
    targetPath: string,
    remoteUrl: string,
    validatePdfMagic: boolean
  ): Promise<string> => {
    const existing = inFlightMap.get(key);
    if (existing) return existing;

    const task = (async () => {
      const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
      try {
        const upstream = await fetchWithRetry(
          remoteUrl,
          { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)' } },
          { retries: 3, timeoutMs: 120000 }
        );
        if (!upstream.ok || !upstream.body) {
          throw new Error(`Upstream error (HTTP ${upstream.status})`);
        }
        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) {
          throw new Error('Sumber mengembalikan halaman HTML bukan berkas dokumen.');
        }

        await pipeline(Readable.fromWeb(upstream.body as any), fs.createWriteStream(tmpPath));

        if (validatePdfMagic) {
          const fd = fs.openSync(tmpPath, 'r');
          const head = Buffer.alloc(1024);
          const bytesRead = fs.readSync(fd, head, 0, 1024, 0);
          fs.closeSync(fd);
          if (bytesRead < 5 || !head.subarray(0, bytesRead).toString('latin1').includes('%PDF-')) {
            throw new Error('Berkas sumber tidak berformat PDF yang valid.');
          }
        }

        fs.renameSync(tmpPath, targetPath);
        return targetPath;
      } catch (err) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // Ignore temp cleanup failure
        }
        throw err;
      }
    })().finally(() => {
      inFlightMap.delete(key);
    });

    inFlightMap.set(key, task);
    return task;
  };

  app.get('/api/drive-library/public-file/:fileId', async (req, res) => {
    try {
      const fileId = String(req.params.fileId || '').trim();
      if (!DRIVE_ID_REGEX.test(fileId)) {
        return res.status(400).json({ error: 'Invalid Google Drive fileId' });
      }
      const mimeTypeHint = String(req.query.mimeType || '').trim();
      const isGoogleNative =
        mimeTypeHint === 'application/vnd.google-apps.document' ||
        mimeTypeHint === 'application/vnd.google-apps.presentation';

      fs.mkdirSync(DRIVE_PDF_CACHE_DIR, { recursive: true });
      const pdfCachePath = path.join(DRIVE_PDF_CACHE_DIR, `${fileId}.pdf`);
      const canCacheAsPdf = !isGoogleNative && (!mimeTypeHint || mimeTypeHint === 'application/pdf');

      if (canCacheAsPdf && isValidCachedPdfFile(pdfCachePath, 1024)) {
        return serveCachedFileWithRange(req, res, pdfCachePath, 'application/pdf');
      }

      let downloadUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(
        fileId
      )}&export=download&confirm=t`;

      if (mimeTypeHint === 'application/vnd.google-apps.document') {
        downloadUrl = `https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=pdf`;
      } else if (mimeTypeHint === 'application/vnd.google-apps.presentation') {
        downloadUrl = `https://docs.google.com/presentation/d/${encodeURIComponent(fileId)}/export/pdf`;
      }

      const rangeHeader = req.headers.range;
      if (canCacheAsPdf) {
        // Warm disk cache in background without blocking the active streaming response
        ensureStreamedFileToDisk(fileId, drivePdfInFlight, pdfCachePath, downloadUrl, true).catch(() => {});

        const upstream = await fetchWithRetry(
          downloadUrl,
          {
            method: req.method === 'HEAD' ? 'HEAD' : 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
              ...(rangeHeader ? { Range: rangeHeader } : {}),
            },
          },
          { retries: 2, timeoutMs: 30000 }
        );
        const ct = (upstream.headers.get('content-type') || '').toLowerCase();
        if (
          isRangeResponseCompatible(rangeHeader, upstream.status, req.method) &&
          !isNonBinaryContentType(ct)
        ) {
          return streamUpstreamToResponse(req, res, upstream, 'application/pdf', {
            cacheControl: 'public, max-age=1800',
            forceAcceptRanges: true,
          });
        }
        await upstream.body?.cancel().catch(() => {});
      }

      const upstream = await fetchWithRetry(
        downloadUrl,
        {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
            ...(rangeHeader ? { Range: rangeHeader } : {}),
          },
        },
        { retries: 2, timeoutMs: 45000 }
      );

      if (!upstream.ok) {
        return res.status(upstream.status).json({
          error: `Google Drive file upstream error (HTTP ${upstream.status})`,
        });
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const contentLength = upstream.headers.get('content-length');
      if (contentType.includes('text/html')) {
        const snippet = req.method === 'HEAD' ? '' : await upstream.text();
        if (snippet.includes('accounts.google.com') || snippet.includes('ServiceLogin')) {
          return res.status(403).json({
            error: 'File memerlukan login Google atau izin akses publik.',
          });
        }
        return res.status(502).json({
          error: 'Google Drive tidak mengembalikan berkas biner yang valid.',
        });
      }

      if (contentLength && Number(contentLength) > 150 * 1024 * 1024) {
        await upstream.body?.cancel().catch(() => {});
        return res.status(413).json({ error: 'Ukuran berkas melebihi batas 150 MB.' });
      }

      return streamUpstreamToResponse(
        req,
        res,
        upstream,
        isGoogleNative ? 'application/pdf' : contentType,
        { cacheControl: 'public, max-age=1800' }
      );
    } catch (error: any) {
      console.error('Public Drive File Proxy Error:', error?.message || error);
      if (!res.headersSent) {
        res.status(502).json({
          error: error?.message || 'Gagal mengunduh berkas ebook dari Google Drive',
        });
      }
    }
  });

  // --- Verified External Archival E-Books Cached Proxy & Range Streaming ---
  const EXTERNAL_PDF_CACHE_DIR = path.resolve('/tmp/ext_books');
  const RESOLVED_URL_CACHE_PATH = path.join(EXTERNAL_PDF_CACHE_DIR, '_resolved_urls.json');
  const SAFE_BOOK_ID_RE = /^[a-zA-Z0-9._-]{2,120}$/;
  const extPdfInFlight = new Map<string, Promise<string>>();
  const extOcrInFlight = new Map<string, Promise<{ totalPages: number; pages: string[] }>>();
  const extResolveInFlight = new Map<
    string,
    Promise<{ remoteUrl: string; fallbackUrls: string[]; archiveId: string | null } | null>
  >();
  const ARCHIVE_HOST_RE = /^(?:[a-z0-9-]+\.)*archive\.org$/i;

  const isSafeArchiveUrl = (rawUrl: string): boolean => {
    try {
      const u = new URL(rawUrl);
      return u.protocol === 'https:' && ARCHIVE_HOST_RE.test(u.hostname);
    } catch {
      return false;
    }
  };

  const PUBLIC_10K_AID_MAP = new Map<string, string>();
  try {
    const catalogCandidates = [
      path.join(process.cwd(), 'public', 'data', 'public-ebooks-10k.json'),
      path.join(process.cwd(), 'dist', 'data', 'public-ebooks-10k.json'),
    ];
    for (const p of catalogCandidates) {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as { id?: string; aid?: string }[];
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (typeof entry?.id === 'string' && typeof entry?.aid === 'string' && SAFE_BOOK_ID_RE.test(entry.id)) {
              PUBLIC_10K_AID_MAP.set(entry.id, entry.aid.trim());
            }
          }
          break;
        }
      }
    }
  } catch (err) {
    console.warn('Could not preload 10k ebook catalog map:', err);
  }

  const resolvedPdfUrlCache = new Map<string, { remoteUrl: string; fallbackUrls: string[] }>();
  try {
    if (fs.existsSync(RESOLVED_URL_CACHE_PATH)) {
      const saved = JSON.parse(fs.readFileSync(RESOLVED_URL_CACHE_PATH, 'utf8')) as Record<string, any>;
      for (const [k, v] of Object.entries(saved || {})) {
        if (typeof v === 'string' && isSafeArchiveUrl(v) && !/_encrypted\.pdf(?:$|\?)/i.test(v)) {
          resolvedPdfUrlCache.set(k, { remoteUrl: v, fallbackUrls: [] });
        } else if (v && typeof v === 'object' && typeof v.remoteUrl === 'string' && isSafeArchiveUrl(v.remoteUrl)) {
          const fallbacks = Array.isArray(v.fallbackUrls)
            ? v.fallbackUrls.filter((u: unknown): u is string => typeof u === 'string' && isSafeArchiveUrl(u))
            : [];
          resolvedPdfUrlCache.set(k, { remoteUrl: v.remoteUrl, fallbackUrls: fallbacks });
        }
      }
    }
  } catch {
    // Ignore stale resolved cache read errors
  }

  const persistResolvedUrlCache = () => {
    try {
      fs.mkdirSync(EXTERNAL_PDF_CACHE_DIR, { recursive: true });
      const obj: Record<string, { remoteUrl: string; fallbackUrls: string[] }> = {};
      for (const [k, v] of resolvedPdfUrlCache.entries()) obj[k] = v;
      fs.writeFileSync(RESOLVED_URL_CACHE_PATH, JSON.stringify(obj));
    } catch {
      // Ignore cache write errors
    }
  };

  const resolveArchiveTargetFromMetadata = async (
    archiveId: string,
    preferredFileName?: string
  ): Promise<{ remoteUrl: string; fallbackUrls: string[]; archiveId: string } | null> => {
    const metaRes = await fetchWithRetry(
      `https://archive.org/metadata/${encodeURIComponent(archiveId)}`,
      { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)' } },
      { retries: 2, timeoutMs: 15000 }
    );
    if (!metaRes.ok) {
      throw new Error(`Archive metadata HTTP ${metaRes.status}`);
    }
    const metaJson = (await metaRes.json()) as {
      d1?: string;
      d2?: string;
      server?: string;
      dir?: string;
      files?: { name?: string; format?: string; size?: string }[];
    };
    const files = Array.isArray(metaJson?.files) ? metaJson.files : [];
    const allValidPdfs = files.filter(
      (f) =>
        typeof f?.name === 'string' &&
        /\.pdf$/i.test(f.name) &&
        !/_encrypted\.pdf$/i.test(f.name) &&
        (!f.size || Number(f.size) > 4096)
    );
    const textPdfs = allValidPdfs.filter(
      (f) => f.format === 'Text PDF' || f.format === 'Additional Text PDF'
    );
    const chosen =
      (preferredFileName && allValidPdfs.find((f) => f.name === preferredFileName)) ||
      textPdfs.find((f) => Number(f.size || 0) > 40000 && Number(f.size || 0) < 55 * 1024 * 1024) ||
      textPdfs[0] ||
      allValidPdfs.find((f) => Number(f.size || 0) > 40000 && Number(f.size || 0) < 55 * 1024 * 1024) ||
      allValidPdfs[0];
    if (!chosen?.name) return null;

    const encodedFile = chosen.name.split('/').map(encodeURIComponent).join('/');
    const downloadUrl = `https://archive.org/download/${encodeURIComponent(archiveId)}/${encodedFile}`;

    const candidates: string[] = [];
    const rawDir = typeof metaJson?.dir === 'string' ? metaJson.dir : '';
    const safeDir =
      rawDir.startsWith('/') && !rawDir.includes('..') && !rawDir.includes('\\')
        ? rawDir
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/')
        : '';

    if (safeDir) {
      for (const host of [metaJson?.d1, metaJson?.d2, metaJson?.server]) {
        if (typeof host === 'string' && ARCHIVE_HOST_RE.test(host.trim())) {
          const mirrorUrl = `https://${host.trim()}${safeDir}/${encodedFile}`;
          if (isSafeArchiveUrl(mirrorUrl) && !candidates.includes(mirrorUrl)) {
            candidates.push(mirrorUrl);
          }
        }
      }
    }
    if (isSafeArchiveUrl(downloadUrl) && !candidates.includes(downloadUrl)) {
      candidates.push(downloadUrl);
    }
    if (candidates.length === 0) return null;

    return {
      remoteUrl: candidates[0],
      fallbackUrls: candidates.slice(1),
      archiveId,
    };
  };

  const resolveExternalBookTarget = async (
    bookId: string,
    forceRefresh = false
  ): Promise<{ remoteUrl: string; fallbackUrls: string[]; archiveId: string | null } | null> => {
    if (!SAFE_BOOK_ID_RE.test(bookId)) return null;

    const directUrl = EXTERNAL_PDF_URL_MAP.get(bookId);
    if (directUrl) {
      const idMatch = directUrl.match(/archive\.org\/download\/([^/]+)\/(.+)$/i);
      const archiveId = idMatch ? decodeURIComponent(idMatch[1]) : null;
      const preferredFile = idMatch ? decodeURIComponent(idMatch[2].split('?')[0]) : undefined;
      if (forceRefresh && archiveId) {
        try {
          const mirrored = await resolveArchiveTargetFromMetadata(archiveId, preferredFile);
          if (mirrored) {
            return {
              remoteUrl: mirrored.remoteUrl,
              fallbackUrls: Array.from(new Set([...mirrored.fallbackUrls, directUrl])).filter(
                (u) => u !== mirrored.remoteUrl
              ),
              archiveId,
            };
          }
        } catch {
          // Fall back to manifest URL below
        }
      }
      return {
        remoteUrl: directUrl,
        fallbackUrls: [],
        archiveId,
      };
    }

    const archiveId = PUBLIC_10K_AID_MAP.get(bookId);
    if (!archiveId) return null;

    if (forceRefresh) {
      resolvedPdfUrlCache.delete(archiveId);
    } else {
      const cached = resolvedPdfUrlCache.get(archiveId);
      if (cached && !/_encrypted\.pdf(?:$|\?)/i.test(cached.remoteUrl)) {
        return { remoteUrl: cached.remoteUrl, fallbackUrls: cached.fallbackUrls, archiveId };
      }
    }

    let pending = extResolveInFlight.get(archiveId);
    if (!pending) {
      pending = (async () => {
        const resolved = await resolveArchiveTargetFromMetadata(archiveId);
        if (!resolved) return null;
        resolvedPdfUrlCache.set(archiveId, {
          remoteUrl: resolved.remoteUrl,
          fallbackUrls: resolved.fallbackUrls,
        });
        persistResolvedUrlCache();
        return resolved;
      })().finally(() => {
        extResolveInFlight.delete(archiveId);
      });
      extResolveInFlight.set(archiveId, pending);
    }

    return pending;
  };

  app.get('/api/external-books/pdf/:id', async (req, res) => {
    try {
      const bookId = String(req.params.id || '').trim();
      let target = await resolveExternalBookTarget(bookId);
      if (!target) {
        return res.status(404).json({ error: 'Ebook tidak ditemukan dalam katalog resmi.' });
      }

      fs.mkdirSync(EXTERNAL_PDF_CACHE_DIR, { recursive: true });
      const cachedPath = path.resolve(EXTERNAL_PDF_CACHE_DIR, `${bookId}.pdf`);
      if (!cachedPath.startsWith(EXTERNAL_PDF_CACHE_DIR + path.sep)) {
        return res.status(400).json({ error: 'Identifier ebook tidak valid.' });
      }
      const downloadName = req.query.download === '1' ? `${bookId}.pdf` : undefined;

      if (isValidCachedPdfFile(cachedPath, 4096)) {
        return serveCachedFileWithRange(req, res, cachedPath, 'application/pdf', downloadName);
      }

      const rangeHeader = req.headers.range;
      let candidateUrls = [target.remoteUrl, ...target.fallbackUrls];
      const upstreamMethod = req.method === 'HEAD' ? 'HEAD' : 'GET';

      const tryStreamCandidates = async (urls: string[]) => {
        for (const url of urls) {
          try {
            const upstream = await fetchWithRetry(
              url,
              {
                method: upstreamMethod,
                headers: {
                  'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)',
                  ...(rangeHeader ? { Range: rangeHeader } : {}),
                },
              },
              { retries: 1, timeoutMs: 20000 }
            );
            const ct = (upstream.headers.get('content-type') || '').toLowerCase();
            if (
              isRangeResponseCompatible(rangeHeader, upstream.status, upstreamMethod) &&
              !isNonBinaryContentType(ct) &&
              (upstreamMethod === 'HEAD' || upstream.body)
            ) {
              return { url, upstream };
            }
            await upstream.body?.cancel().catch(() => {});
          } catch {
            // Try next mirror URL
          }
        }
        return null;
      };

      let matched = await tryStreamCandidates(candidateUrls);
      if (!matched && target.archiveId) {
        const refreshed = await resolveExternalBookTarget(bookId, true);
        if (refreshed) {
          target = refreshed;
          const unseenUrls = [refreshed.remoteUrl, ...refreshed.fallbackUrls].filter(
            (u) => !candidateUrls.includes(u)
          );
          candidateUrls = [refreshed.remoteUrl, ...refreshed.fallbackUrls];
          if (unseenUrls.length > 0) {
            matched = await tryStreamCandidates(unseenUrls);
          }
        }
      }

      if (matched) {
        if (req.method !== 'HEAD' && req.query.download !== '1') {
          ensureStreamedFileToDisk(bookId, extPdfInFlight, cachedPath, matched.url, true).catch(() => {});
        }
        return streamUpstreamToResponse(req, res, matched.upstream, 'application/pdf', {
          cacheControl: 'public, max-age=86400',
          downloadFilename: downloadName,
          forceAcceptRanges: true,
        });
      }

      throw new Error('Gagal memuat berkas PDF e-book dari semua mirror.');
    } catch (error: any) {
      console.error('External E-Book Proxy Error:', error?.message || error);
      if (!res.headersSent) {
        res.status(502).json({
          error: error?.message || 'Gagal memuat berkas PDF e-book.',
        });
      }
    }
  });

  app.get('/api/external-books/ocr/:id', async (req, res) => {
    try {
      const bookId = String(req.params.id || '').trim();
      const target = await resolveExternalBookTarget(bookId);
      if (!target) {
        return res.status(404).json({ available: false, error: 'Ebook tidak ditemukan.' });
      }
      if (!target.archiveId) {
        return res.json({ available: false, pages: [], totalPages: 0 });
      }
      const remoteUrl = target.remoteUrl;
      const archiveId = target.archiveId;

      fs.mkdirSync(EXTERNAL_PDF_CACHE_DIR, { recursive: true });
      const ocrCachePath = path.resolve(EXTERNAL_PDF_CACHE_DIR, `${bookId}.ocr.json`);
      if (!ocrCachePath.startsWith(EXTERNAL_PDF_CACHE_DIR + path.sep)) {
        return res.status(400).json({ available: false, error: 'Identifier ebook tidak valid.' });
      }

      let ocrData: { totalPages: number; pages: string[] } | null = null;
      if (fs.existsSync(ocrCachePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(ocrCachePath, 'utf8'));
          const firstChunk = Array.isArray(parsed?.pages) ? String(parsed.pages[0] || '') : '';
          if (!/^\s*<(?:!doctype|html|head|body)/i.test(firstChunk)) {
            ocrData = parsed;
          }
        } catch {
          ocrData = null;
        }
      }

      if (!ocrData) {
        let pending = extOcrInFlight.get(bookId);
        if (!pending) {
          pending = (async () => {
            const metaRes = await fetchWithRetry(
              `https://archive.org/metadata/${encodeURIComponent(archiveId)}`,
              { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)' } },
              { retries: 3, timeoutMs: 20000 }
            );
            if (!metaRes.ok) {
              throw new Error(`Archive metadata HTTP ${metaRes.status}`);
            }
            const meta = (await metaRes.json()) as {
              files?: { name?: string; format?: string; size?: string }[];
            };
            const files = Array.isArray(meta.files) ? meta.files : [];
            const rawPdfName = decodeURIComponent((remoteUrl.split('/').pop() || '').split('?')[0]);
            const pdfBaseName = rawPdfName.replace(/\.pdf$/i, '');
            const djvuFile =
              files.find((f) => typeof f.name === 'string' && f.name === `${pdfBaseName}_djvu.txt`) ||
              files.find((f) => typeof f.name === 'string' && f.name.endsWith('_djvu.txt')) ||
              files.find((f) => typeof f.name === 'string' && f.format === 'DjVuTXT') ||
              files.find((f) => typeof f.name === 'string' && /\.txt$/i.test(f.name) && !f.name.includes('_files.xml'));

            if (!djvuFile?.name) {
              const empty = { totalPages: 0, pages: [] as string[] };
              fs.writeFileSync(ocrCachePath, JSON.stringify(empty));
              return empty;
            }

            const txtUrl = `https://archive.org/download/${encodeURIComponent(archiveId)}/${djvuFile.name
              .split('/')
              .map(encodeURIComponent)
              .join('/')}`;
            const txtRes = await fetchWithRetry(
              txtUrl,
              { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CarubanCoreLibrary/1.0)' } },
              { retries: 3, timeoutMs: 30000 }
            );
            if (!txtRes.ok) {
              throw new Error(`OCR download HTTP ${txtRes.status}`);
            }
            const txtCt = (txtRes.headers.get('content-type') || '').toLowerCase();
            const rawText = await txtRes.text();
            if (txtCt.includes('text/html') || /^\s*<(?:!doctype|html|head|body)/i.test(rawText)) {
              throw new Error('Archive OCR returned HTML error page');
            }
            const splitPages = rawText
              .replace(/\r\n/g, '\n')
              .split('\f')
              .map((p) => p.trim());
            const result = { totalPages: splitPages.length, pages: splitPages };
            const tmpPath = `${ocrCachePath}.tmp`;
            fs.writeFileSync(tmpPath, JSON.stringify(result));
            fs.renameSync(tmpPath, ocrCachePath);
            return result;
          })().finally(() => {
            extOcrInFlight.delete(bookId);
          });
          extOcrInFlight.set(bookId, pending);
        }
        ocrData = await pending;
      }

      const pageParam = req.query.page ? parseInt(String(req.query.page), 10) : null;
      const pdfPagesParam = req.query.pdfPages ? parseInt(String(req.query.pdfPages), 10) : 0;

      if (pageParam && Number.isFinite(pageParam) && pageParam >= 1) {
        let text = '';
        let effectiveTotalPages = ocrData.totalPages;

        if (ocrData.pages.length >= 4) {
          if (
            pdfPagesParam >= 4 &&
            Math.abs(ocrData.pages.length - pdfPagesParam) >= 2 &&
            pageParam <= pdfPagesParam
          ) {
            const mappedIdx = Math.min(
              ocrData.pages.length - 1,
              Math.max(0, Math.round(((pageParam - 1) / (pdfPagesParam - 1)) * (ocrData.pages.length - 1)))
            );
            text = ocrData.pages[mappedIdx] || '';
          } else {
            text = ocrData.pages[pageParam - 1] || '';
          }
        } else {
          const fullText = ocrData.pages.join('\n\n').trim();
          if (fullText.length > 0) {
            effectiveTotalPages =
              pdfPagesParam > 1
                ? pdfPagesParam
                : Math.max(1, Math.ceil(fullText.length / 1800));
            if (pageParam <= effectiveTotalPages) {
              const rawStart = Math.floor(((pageParam - 1) / effectiveTotalPages) * fullText.length);
              const rawEnd = Math.floor((pageParam / effectiveTotalPages) * fullText.length);

              let start = rawStart;
              if (start > 0) {
                const nextBreak = fullText.indexOf('\n', start);
                if (nextBreak !== -1 && nextBreak - start < 220) {
                  start = nextBreak + 1;
                }
              }

              let end = rawEnd;
              if (end < fullText.length) {
                const nextBreak = fullText.indexOf('\n', end);
                if (nextBreak !== -1 && nextBreak - end < 220) {
                  end = nextBreak;
                }
              } else {
                end = fullText.length;
              }

              text = fullText.slice(start, Math.max(start, end)).trim();
            }
          }
        }

        return res.json({
          available: effectiveTotalPages > 0 && (ocrData.pages.length > 0),
          page: pageParam,
          totalPages: effectiveTotalPages,
          text,
          hasText: text.replace(/\s+/g, '').length >= 20,
        });
      }

      return res.json({
        available: ocrData.totalPages > 0,
        totalPages: ocrData.totalPages,
      });
    } catch (error: any) {
      console.error('External E-Book OCR Error:', error?.message || error);
      return res.status(200).json({ available: false, totalPages: 0, text: '', hasText: false });
    }
  });
}
