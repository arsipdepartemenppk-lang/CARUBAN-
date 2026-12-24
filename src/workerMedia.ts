import {
  isDisallowedUploadMimeOrExtension,
  shouldForceAttachmentDisposition,
} from './server/securityPolicy';
import type { D1DatabaseLike, RequireAuthFn } from './workerBiometric';
import type { SecurityIntegrationsEnv } from './workerSecurity';

export interface WorkerMediaEnv extends SecurityIntegrationsEnv {
  DB?: D1DatabaseLike;
}

const MAX_WORKER_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB
const D1_CHUNK_BYTE_SIZE = 384 * 1024; // 384KB binary -> ~512KB base64 chunk (safely under D1 1MB bind limit)

const ALLOWED_MEDIA_MIMES = new Set<string>([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/x-png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/heic',
  'image/heif',
  'image/bmp',
  'image/x-ms-bmp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'video/3gpp',
  'audio/mpeg',
  'audio/wav',
  'audio/ogg',
  'audio/mp3',
  'application/pdf',
  'application/x-pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'application/octet-stream',
]);

const ALLOWED_MEDIA_EXT_RE =
  /\.(jpe?g|png|gif|webp|avif|heic|heif|bmp|mp4|webm|mov|m4v|3gp|mp3|wav|ogg|pdf|docx?|xlsx?|txt)$/i;

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
};

const ensuredMediaDbs = new WeakSet<D1DatabaseLike>();

function jsonMediaResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getFileExtLower(filename: string): string {
  const clean = String(filename || '').split('?')[0].split('#')[0].trim();
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === clean.length - 1) return '';
  return clean.slice(dotIdx).toLowerCase();
}

function sanitizeOriginalFilename(rawName: string | undefined): string {
  const base = String(rawName || 'dokumen')
    .replace(/[\r\n"]/g, '_')
    .replace(/^.*[/\\]/, '')
    .trim();
  if (!base) return 'dokumen';
  return base.slice(0, 180);
}

function resolveCanonicalMime(rawMime: string | undefined, ext: string): string {
  let mimeLower = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (!mimeLower || mimeLower === 'application/octet-stream') {
    return MIME_BY_EXT[ext] || 'application/octet-stream';
  }
  if (mimeLower === 'image/jpg' || mimeLower === 'image/pjpeg') return 'image/jpeg';
  if (mimeLower === 'image/x-png') return 'image/png';
  if (mimeLower === 'application/x-pdf') return 'application/pdf';
  return mimeLower;
}

function bytesToBase64(bytes: Uint8Array): string {
  const SLICE_SIZE = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += SLICE_SIZE) {
    const end = Math.min(bytes.length, i + SLICE_SIZE);
    let chunk = '';
    for (let j = i; j < end; j += 1) {
      chunk += String.fromCharCode(bytes[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha1Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-1', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function ensureWorkerMediaTables(db: D1DatabaseLike): Promise<void> {
  if (ensuredMediaDbs.has(db)) return;
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS worker_media (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        uploaded_by TEXT,
        created_at TEXT NOT NULL
      )`
    )
    .run();
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS worker_media_chunks (
        media_id TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        data_b64 TEXT NOT NULL,
        PRIMARY KEY (media_id, chunk_index)
      )`
    )
    .run();
  ensuredMediaDbs.add(db);
}

async function uploadToCloudinaryIfConfigured(
  env: WorkerMediaEnv,
  bytes: Uint8Array,
  mediaId: string,
  originalName: string,
  ext: string,
  resolvedMime: string
): Promise<{ url: string } | null> {
  const cloudName = String(env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }

  const isImage = resolvedMime.startsWith('image/');
  const isVideo = resolvedMime.startsWith('video/');
  const isAudio = resolvedMime.startsWith('audio/');
  const isPdf = resolvedMime === 'application/pdf' || ext === '.pdf';
  const useRaw = !isImage && !isVideo && !isAudio && !isPdf;

  const folder = useRaw ? 'caruban_core_docs' : 'caruban_core';
  const resourceType = useRaw ? 'raw' : 'auto';
  const timestamp = String(Math.floor(Date.now() / 1000));

  const signParams: Record<string, string> = {
    folder,
    timestamp,
  };
  if (useRaw) {
    const stem = originalName
      .slice(0, ext ? originalName.length - ext.length : originalName.length)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 60) || 'dokumen';
    signParams.public_id = `${mediaId}_${stem}${ext}`;
  }

  const paramString = Object.keys(signParams)
    .sort()
    .map((k) => `${k}=${signParams[k]}`)
    .join('&');
  const signature = await sha1Hex(`${paramString}${apiSecret}`);

  const form = new FormData();
  const blobCopy = new Uint8Array(bytes.byteLength);
  blobCopy.set(bytes);
  form.append('file', new Blob([blobCopy], { type: resolvedMime }), originalName);
  form.append('api_key', apiKey);
  form.append('timestamp', timestamp);
  form.append('signature', signature);
  form.append('folder', folder);
  if (signParams.public_id) {
    form.append('public_id', signParams.public_id);
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    body: form,
  });

  if (!resp.ok) {
    return null;
  }

  const payload = (await resp.json().catch(() => null)) as Record<string, any> | null;
  const secureUrl = String(payload?.secure_url || '').trim();
  if (!secureUrl) return null;
  return { url: secureUrl };
}

export async function handleWorkerMediaRoute(
  request: Request,
  url: URL,
  env: WorkerMediaEnv,
  requireAuthFn: RequireAuthFn
): Promise<Response | null> {
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  if (pathname === '/api/media/upload') {
    if (method !== 'POST') {
      return jsonMediaResponse({ error: 'Method tidak diizinkan.' }, 405);
    }

    const auth = await requireAuthFn(request);
    if ('response' in auth) return auth.response;

    const contentType = String(request.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      return jsonMediaResponse(
        { error: 'Permintaan harus menggunakan format multipart/form-data.' },
        400
      );
    }

    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return jsonMediaResponse({ error: 'Gagal membaca data berkas yang diunggah.' }, 400);
    }

    const fileEntry = formData.get('file');
    if (!fileEntry || typeof fileEntry === 'string') {
      return jsonMediaResponse({ error: 'Tidak ada file yang diunggah.' }, 400);
    }

    const uploadedFile = fileEntry as File;
    const originalName = sanitizeOriginalFilename(uploadedFile.name || 'dokumen');
    const mimeLower = String(uploadedFile.type || '').split(';')[0].trim().toLowerCase();
    const ext = getFileExtLower(originalName);

    if (isDisallowedUploadMimeOrExtension(originalName, mimeLower)) {
      return jsonMediaResponse(
        { error: 'Format SVG/HTML/XML/script tidak diizinkan demi keamanan. Gunakan PDF, JPG, PNG, atau WebP.' },
        400
      );
    }

    const hasAllowedExt = ALLOWED_MEDIA_EXT_RE.test(originalName);
    const hasAllowedMime =
      Boolean(mimeLower) &&
      (ALLOWED_MEDIA_MIMES.has(mimeLower) || mimeLower.startsWith('image/'));

    if (!hasAllowedExt && (!mimeLower || mimeLower === 'application/octet-stream' || !hasAllowedMime)) {
      return jsonMediaResponse(
        { error: 'Tipe file tidak didukung! Gunakan JPG/PNG/WEBP/HEIC, MP4, PDF, atau DOC/DOCX.' },
        400
      );
    }
    if (!hasAllowedMime && !hasAllowedExt) {
      return jsonMediaResponse(
        { error: 'Tipe file tidak didukung! Gunakan JPG/PNG/WEBP/HEIC, MP4, PDF, atau DOC/DOCX.' },
        400
      );
    }

    const buffer = await uploadedFile.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength === 0) {
      return jsonMediaResponse({ error: 'Berkas kosong tidak dapat diunggah.' }, 400);
    }
    if (bytes.byteLength > MAX_WORKER_UPLOAD_BYTES) {
      return jsonMediaResponse(
        { error: 'Ukuran file melebihi batas maksimal 15MB pada layanan Worker.' },
        413
      );
    }

    const resolvedMime = resolveCanonicalMime(mimeLower, ext);
    const mediaId = crypto.randomUUID();

    try {
      const cloudinaryRes = await uploadToCloudinaryIfConfigured(
        env,
        bytes,
        mediaId,
        originalName,
        ext,
        resolvedMime
      );
      if (cloudinaryRes) {
        return jsonMediaResponse({
          id: mediaId,
          url: cloudinaryRes.url,
          filename: originalName,
          mimeType: resolvedMime,
          size: bytes.byteLength,
          isCloudinary: true,
          persistent: true,
          storageMode: 'cloudinary',
        });
      }
    } catch {
      // Fall back cleanly to D1 chunked storage
    }

    if (!env.DB) {
      return jsonMediaResponse(
        { error: 'Penyimpanan media Worker belum terkonfigurasi.' },
        503
      );
    }

    try {
      await ensureWorkerMediaTables(env.DB);
      const nowIso = new Date().toISOString();

      let chunkIndex = 0;
      for (let offset = 0; offset < bytes.byteLength; offset += D1_CHUNK_BYTE_SIZE) {
        const end = Math.min(bytes.byteLength, offset + D1_CHUNK_BYTE_SIZE);
        const slice = bytes.subarray(offset, end);
        const b64 = bytesToBase64(slice);
        await env.DB
          .prepare(
            `INSERT INTO worker_media_chunks (media_id, chunk_index, data_b64)
             VALUES (?, ?, ?)`
          )
          .bind(mediaId, chunkIndex, b64)
          .run();
        chunkIndex += 1;
      }

      await env.DB
        .prepare(
          `INSERT INTO worker_media (id, filename, mime_type, size_bytes, uploaded_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(mediaId, originalName, resolvedMime, bytes.byteLength, auth.user.uid, nowIso)
        .run();

      return jsonMediaResponse({
        id: mediaId,
        url: `/api/media/${mediaId}`,
        filename: originalName,
        mimeType: resolvedMime,
        size: bytes.byteLength,
        persistent: true,
        storageMode: 'persistent_disk',
      });
    } catch {
      try {
        await env.DB
          .prepare(`DELETE FROM worker_media_chunks WHERE media_id = ?`)
          .bind(mediaId)
          .run();
      } catch {
        // Ignore cleanup failure
      }
      return jsonMediaResponse({ error: 'Gagal menyimpan media ke penyimpanan server.' }, 500);
    }
  }

  if (pathname.startsWith('/api/media/')) {
    if (method !== 'GET' && method !== 'HEAD') {
      return jsonMediaResponse({ error: 'Method tidak diizinkan.' }, 405);
    }

    const mediaId = pathname.slice('/api/media/'.length).trim();
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(mediaId)) {
      return new Response('ID media tidak valid', { status: 400 });
    }

    if (!env.DB) {
      return new Response('Penyimpanan media tidak tersedia', { status: 503 });
    }

    try {
      await ensureWorkerMediaTables(env.DB);
      const row = await env.DB
        .prepare(
          `SELECT id, filename, mime_type, size_bytes
           FROM worker_media
           WHERE id = ?`
        )
        .bind(mediaId)
        .first<{ id: string; filename: string; mime_type: string; size_bytes: number }>();

      if (!row) {
        return new Response('Media tidak ditemukan', { status: 404 });
      }

      const isDownload =
        url.searchParams.get('download') === '1' || url.searchParams.get('download') === 'true';
      const safeName = sanitizeOriginalFilename(row.filename || 'dokumen');
      const mimeType = String(row.mime_type || 'application/octet-stream');
      const forceAttachment =
        isDownload || shouldForceAttachmentDisposition(mimeType, row.filename);
      const isInlinePdf = !forceAttachment && mimeType.toLowerCase().includes('pdf');

      const headers = new Headers({
        'Content-Type': mimeType,
        'Content-Disposition': `${forceAttachment ? 'attachment' : 'inline'}; filename="${safeName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': isInlinePdf
          ? "frame-ancestors 'self'"
          : "default-src 'none'; sandbox",
        'Cache-Control': 'public, max-age=31536000',
        'Content-Length': String(Number(row.size_bytes) || 0),
      });

      if (method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }

      const chunksResult = await env.DB
        .prepare(
          `SELECT chunk_index, data_b64
           FROM worker_media_chunks
           WHERE media_id = ?
           ORDER BY chunk_index ASC`
        )
        .bind(mediaId)
        .all<{ chunk_index: number; data_b64: string }>();

      const chunks = chunksResult.results || [];
      if (chunks.length === 0) {
        return new Response('Media tidak ditemukan di penyimpanan', { status: 404 });
      }

      const decodedParts = chunks.map((chunk) => base64ToBytes(chunk.data_b64));
      const totalBytes = decodedParts.reduce((sum, part) => sum + part.byteLength, 0);
      const assembled = new Uint8Array(totalBytes);
      let cursor = 0;
      for (const part of decodedParts) {
        assembled.set(part, cursor);
        cursor += part.byteLength;
      }

      headers.set('Content-Length', String(totalBytes));
      return new Response(assembled, { status: 200, headers });
    } catch {
      return new Response('Gagal membaca media dari penyimpanan', { status: 500 });
    }
  }

  return null;
}
