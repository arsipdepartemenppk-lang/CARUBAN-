import { triggerBlobDownload } from './safeDownload';

const ARCHIVE_ID_RE = /(?:^|\/\/)(?:[a-z0-9-]+\.)*archive\.org\/(?:details|download|embed|services\/img)\/([^/?#]+)/i;
const ARCHIVE_DOWNLOAD_PATH_RE = /(?:^|\/\/)(?:[a-z0-9-]+\.)*archive\.org\/download\/([^/?#]+)\/(.+)$/i;
const ARCHIVE_MIRROR_PATH_RE = /\/\/(?:[a-z0-9-]+\.)+archive\.org\/\d+\/items\/([^/?#]+)\/(.+)$/i;

const archiveMetaCache = new Map<string, Promise<any>>();
const archiveOcrPagesCache = new Map<string, Promise<{ totalPages: number; pages: string[] }>>();

export function extractArchiveId(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const match = url.match(ARCHIVE_ID_RE);
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1]).trim() || null;
    } catch {
      return match[1].trim() || null;
    }
  }
  const mirrorMatch = url.match(ARCHIVE_MIRROR_PATH_RE);
  if (mirrorMatch?.[1]) {
    try {
      return decodeURIComponent(mirrorMatch[1]).trim() || null;
    } catch {
      return mirrorMatch[1].trim() || null;
    }
  }
  return null;
}

export function toArchiveCorsUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.startsWith('https://cors.archive.org/cors/')) {
    return rawUrl;
  }
  const dlMatch = rawUrl.match(ARCHIVE_DOWNLOAD_PATH_RE);
  if (dlMatch?.[1] && dlMatch?.[2]) {
    const aid = dlMatch[1].trim();
    const rest = dlMatch[2].split('?')[0];
    return `https://cors.archive.org/cors/${aid}/${rest}`;
  }
  const mirrorMatch = rawUrl.match(ARCHIVE_MIRROR_PATH_RE);
  if (mirrorMatch?.[1] && mirrorMatch?.[2]) {
    const aid = mirrorMatch[1].trim();
    const rest = mirrorMatch[2].split('?')[0];
    return `https://cors.archive.org/cors/${aid}/${rest}`;
  }
  return null;
}

export function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  if (!bytes || bytes.byteLength < 5) return false;
  const maxScan = Math.min(bytes.byteLength, 1024);
  // Search ASCII '%PDF-' inside first 1024 bytes (handles optional leading BOM/whitespace)
  for (let i = 0; i <= maxScan - 5; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

export function isUnexpectedTextPayload(contentType: string | null, headBytes?: Uint8Array): boolean {
  const ct = (contentType || '').toLowerCase();
  if (
    ct.includes('text/html') ||
    ct.includes('application/xhtml') ||
    ct.includes('application/json') ||
    ct.includes('application/xml') ||
    ct.includes('text/xml')
  ) {
    return true;
  }
  if (headBytes && headBytes.byteLength > 0) {
    const snippet = new TextDecoder('latin1')
      .decode(headBytes.subarray(0, Math.min(256, headBytes.byteLength)))
      .trimStart()
      .toLowerCase();
    if (
      snippet.startsWith('<!doctype html') ||
      snippet.startsWith('<html') ||
      snippet.startsWith('<?xml') ||
      snippet.startsWith('{') ||
      snippet.includes('<title>cookie check</title>')
    ) {
      return true;
    }
  }
  return false;
}

async function fetchArchiveMetadata(archiveId: string): Promise<any | null> {
  const key = archiveId.trim();
  if (!key) return null;
  let pending = archiveMetaCache.get(key);
  if (!pending) {
    pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(key)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    })();
    archiveMetaCache.set(key, pending);
    pending.then((v) => {
      if (!v) archiveMetaCache.delete(key);
    });
  }
  return pending;
}

export async function resolveArchiveCorsPdfUrls(book: {
  archiveId?: string;
  sourceUrl?: string;
  remotePdfUrl?: string;
}): Promise<string[]> {
  const candidates: string[] = [];
  const directCors = toArchiveCorsUrl(book.remotePdfUrl);
  if (directCors) {
    candidates.push(directCors);
  }

  const aid =
    book.archiveId ||
    extractArchiveId(book.sourceUrl) ||
    extractArchiveId(book.remotePdfUrl);

  if (aid) {
    const meta = await fetchArchiveMetadata(aid);
    const files: { name?: string; format?: string; size?: string }[] = Array.isArray(meta?.files)
      ? meta.files
      : [];

    const validPdfs = files.filter(
      (f) =>
        typeof f?.name === 'string' &&
        /\.pdf$/i.test(f.name) &&
        !/_encrypted\.pdf$/i.test(f.name) &&
        (!f.size || Number(f.size) > 4096)
    );
    const textPdfs = validPdfs.filter(
      (f) => f.format === 'Text PDF' || f.format === 'Additional Text PDF'
    );

    const ordered = [
      ...textPdfs.filter((f) => Number(f.size || 0) > 40000 && Number(f.size || 0) < 55 * 1024 * 1024),
      ...textPdfs,
      ...validPdfs.filter((f) => Number(f.size || 0) > 40000 && Number(f.size || 0) < 55 * 1024 * 1024),
      ...validPdfs,
    ];

    for (const f of ordered) {
      if (!f.name) continue;
      const encodedName = f.name
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const corsUrl = `https://cors.archive.org/cors/${encodeURIComponent(aid)}/${encodedName}`;
      if (!candidates.includes(corsUrl)) {
        candidates.push(corsUrl);
      }
    }
  }

  return candidates;
}

export async function probeSameOriginPdfEndpoint(
  url: string,
  signal?: AbortSignal
): Promise<{ ok: true; supportsRange: boolean } | { ok: false }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const onOuterAbort = () => controller.abort();
  signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const res = await fetch(url, {
      headers: { Range: 'bytes=0-1023' },
      credentials: 'include',
      signal: controller.signal,
    });

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { ok: false };
    }

    const ct = res.headers.get('content-type');
    if (isUnexpectedTextPayload(ct)) {
      await res.body?.cancel().catch(() => {});
      return { ok: false };
    }

    if (res.body) {
      const reader = res.body.getReader();
      let headBuf = new Uint8Array(0);
      try {
        while (headBuf.byteLength < 1024) {
          const { done, value } = await reader.read();
          if (done || !value) break;
          const merged = new Uint8Array(headBuf.byteLength + value.byteLength);
          merged.set(headBuf);
          merged.set(value, headBuf.byteLength);
          headBuf = merged;
          if (hasPdfMagicHeader(headBuf) || isUnexpectedTextPayload(ct, headBuf)) {
            break;
          }
        }
      } finally {
        await reader.cancel().catch(() => {});
      }

      if (isUnexpectedTextPayload(ct, headBuf) || !hasPdfMagicHeader(headBuf)) {
        return { ok: false };
      }

      return { ok: true, supportsRange: res.status === 206 };
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    if (isUnexpectedTextPayload(ct, buf) || !hasPdfMagicHeader(buf)) {
      return { ok: false };
    }
    return { ok: true, supportsRange: res.status === 206 };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onOuterAbort);
  }
}

export async function fetchPdfBytesValidated(
  url: string,
  options: {
    credentials?: RequestCredentials;
    signal?: AbortSignal;
    timeoutMs?: number;
    onProgress?: (percent: number | null) => void;
  } = {}
): Promise<Uint8Array> {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? 90000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onOuterAbort, { once: true });

  try {
    const res = await fetch(url, {
      credentials: options.credentials,
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const ct = res.headers.get('content-type');
    if (isUnexpectedTextPayload(ct)) {
      throw new Error('Sumber mengembalikan halaman HTML bukan berkas PDF.');
    }

    const contentLength = Number(res.headers.get('content-length') || '0');
    if (!res.body) {
      const buf = new Uint8Array(await res.arrayBuffer());
      if (isUnexpectedTextPayload(ct, buf) || !hasPdfMagicHeader(buf)) {
        throw new Error('Berkas sumber tidak berformat PDF yang valid.');
      }
      options.onProgress?.(100);
      return buf;
    }

    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    let verifiedHeader = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      chunks.push(value);
      received += value.byteLength;

      if (!verifiedHeader && (received >= 1024 || chunks.length >= 1)) {
        // Check first bytes immediately so HTML/JSON responses abort instantly
        const probeSize = Math.min(received, 1024);
        const probe = new Uint8Array(probeSize);
        let offset = 0;
        for (const c of chunks) {
          const sliceLen = Math.min(c.byteLength, probeSize - offset);
          if (sliceLen <= 0) break;
          probe.set(c.subarray(0, sliceLen), offset);
          offset += sliceLen;
        }
        if (isUnexpectedTextPayload(ct, probe)) {
          await reader.cancel().catch(() => {});
          throw new Error('Sumber mengembalikan halaman HTML/non-PDF.');
        }
        if (hasPdfMagicHeader(probe)) {
          verifiedHeader = true;
        } else if (received >= 1024) {
          await reader.cancel().catch(() => {});
          throw new Error('Struktur awal berkas bukan PDF yang valid.');
        }
      }

      if (contentLength > 0) {
        options.onProgress?.(Math.min(99, Math.round((received / contentLength) * 100)));
      } else {
        options.onProgress?.(null);
      }
    }

    const out = new Uint8Array(received);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }

    if (!hasPdfMagicHeader(out)) {
      throw new Error('Berkas yang diterima tidak berformat PDF yang valid.');
    }

    options.onProgress?.(100);
    return out;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
}

export async function fetchArchiveOcrPage(
  archiveId: string,
  page: number,
  pdfPages = 0
): Promise<{ available: boolean; page: number; totalPages: number; text: string; hasText: boolean }> {
  let pending = archiveOcrPagesCache.get(archiveId);
  if (!pending) {
    pending = (async () => {
      try {
        const meta = await fetchArchiveMetadata(archiveId);
        const files: { name?: string; format?: string }[] = Array.isArray(meta?.files) ? meta.files : [];
        const djvuFile =
          files.find((f) => typeof f.name === 'string' && f.name.endsWith('_djvu.txt')) ||
          files.find((f) => typeof f.name === 'string' && f.format === 'DjVuTXT') ||
          files.find(
            (f) => typeof f.name === 'string' && /\.txt$/i.test(f.name) && !f.name.includes('_files.xml')
          );

        if (!djvuFile?.name) {
          return { totalPages: 0, pages: [] as string[] };
        }

        const encodedTxt = djvuFile.name
          .split('/')
          .map((seg) => encodeURIComponent(seg))
          .join('/');
        const res = await fetch(`https://cors.archive.org/cors/${encodeURIComponent(archiveId)}/${encodedTxt}`);
        if (!res.ok) return { totalPages: 0, pages: [] as string[] };
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const rawText = await res.text();
        if (ct.includes('text/html') || /^\s*<(?:!doctype|html|head|body)/i.test(rawText)) {
          return { totalPages: 0, pages: [] as string[] };
        }
        const splitPages = rawText
          .replace(/\r\n/g, '\n')
          .split('\f')
          .map((p) => p.trim());
        return { totalPages: splitPages.length, pages: splitPages };
      } catch {
        return { totalPages: 0, pages: [] as string[] };
      }
    })();
    archiveOcrPagesCache.set(archiveId, pending);
  }

  const ocrData = await pending;
  if (!ocrData || ocrData.pages.length === 0) {
    return { available: false, page, totalPages: 0, text: '', hasText: false };
  }

  let text = '';
  let effectiveTotalPages = ocrData.totalPages;
  if (ocrData.pages.length >= 4) {
    if (pdfPages >= 4 && Math.abs(ocrData.pages.length - pdfPages) >= 2 && page <= pdfPages) {
      const mappedIdx = Math.min(
        ocrData.pages.length - 1,
        Math.max(0, Math.round(((page - 1) / (pdfPages - 1)) * (ocrData.pages.length - 1)))
      );
      text = ocrData.pages[mappedIdx] || '';
    } else {
      text = ocrData.pages[page - 1] || '';
    }
  } else {
    const fullText = ocrData.pages.join('\n\n').trim();
    if (fullText.length > 0) {
      effectiveTotalPages = pdfPages > 1 ? pdfPages : Math.max(1, Math.ceil(fullText.length / 1800));
      if (page <= effectiveTotalPages) {
        const rawStart = Math.floor(((page - 1) / effectiveTotalPages) * fullText.length);
        const rawEnd = Math.floor((page / effectiveTotalPages) * fullText.length);
        let start = rawStart;
        if (start > 0) {
          const nextBreak = fullText.indexOf('\n', start);
          if (nextBreak !== -1 && nextBreak - start < 220) start = nextBreak + 1;
        }
        let end = rawEnd;
        if (end < fullText.length) {
          const nextBreak = fullText.indexOf('\n', end);
          if (nextBreak !== -1 && nextBreak - end < 220) end = nextBreak;
        } else {
          end = fullText.length;
        }
        text = fullText.slice(start, Math.max(start, end)).trim();
      }
    }
  }

  return {
    available: effectiveTotalPages > 0 && ocrData.pages.length > 0,
    page,
    totalPages: effectiveTotalPages,
    text,
    hasText: text.replace(/\s+/g, '').length >= 20,
  };
}

export async function downloadBookPdfWithFallback(book: {
  id: string;
  pdfUrl: string;
  archiveId?: string;
  sourceUrl?: string;
  remotePdfUrl?: string;
}): Promise<void> {
  const filename = `${book.id}.pdf`;
  const primaryUrl = book.pdfUrl.startsWith('/api/external-books/pdf/')
    ? `${book.pdfUrl}?download=1`
    : book.pdfUrl;

  try {
    const bytes = await fetchPdfBytesValidated(primaryUrl, {
      credentials: primaryUrl.startsWith('/') ? 'include' : undefined,
      timeoutMs: 90000,
    });
    triggerBlobDownload(bytes, filename, 'application/pdf');
    return;
  } catch {
    // Fall through to Archive.org CORS download if same-origin /api proxy is unavailable
  }

  const corsCandidates = await resolveArchiveCorsPdfUrls(book);
  for (const corsUrl of corsCandidates) {
    try {
      const bytes = await fetchPdfBytesValidated(corsUrl, { timeoutMs: 120000 });
      triggerBlobDownload(bytes, filename, 'application/pdf');
      return;
    } catch {
      // Try next candidate
    }
  }

  throw new Error('Gagal mengunduh berkas PDF ebook dari semua sumber yang tersedia.');
}
