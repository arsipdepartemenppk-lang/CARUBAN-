import imageCompression from 'browser-image-compression';
import { auth } from '../firebase';
import { getFirebaseIdToken } from './authFetch';

export interface UploadedFileResult {
  url: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  persistent?: boolean;
  storageMode?: string;
}

const MAX_TRANSIENT_RETRIES = 2;
const RETRY_DELAYS_MS = [900, 1800];

export function isHtmlLikeResponse(responseText: string, contentType?: string | null): boolean {
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('text/html')) return true;
  const trimmed = String(responseText || '').trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.startsWith('<body') ||
    trimmed.includes('<title>cookie check</title>') ||
    trimmed.includes('warmup')
  );
}

export function isTransientUploadStatus(status: number): boolean {
  return status === 0 || status === 502 || status === 503 || status === 504;
}

export function parseUploadJsonResponse(
  status: number,
  responseText: string,
  contentType?: string | null
): {
  ok: true;
  data: {
    url: string;
    filename?: string;
    mimeType?: string;
    size?: number;
    persistent?: boolean;
    storageMode?: string;
  };
} | {
  ok: false;
  retryable: boolean;
  error: string;
} {
  if (status >= 200 && status < 300) {
    if (isHtmlLikeResponse(responseText, contentType) || !String(responseText || '').trim()) {
      return {
        ok: false,
        retryable: true,
        error: 'Server sedang memulai ulang atau sesi pratinjau perlu dimuat ulang. Silakan coba beberapa saat lagi.',
      };
    }
    try {
      const parsed = JSON.parse(responseText);
      if (!parsed || typeof parsed.url !== 'string' || !parsed.url.trim()) {
        return {
          ok: false,
          retryable: false,
          error: 'Respon server tidak menyertakan tautan berkas yang valid.',
        };
      }
      return { ok: true, data: parsed };
    } catch {
      return {
        ok: false,
        retryable: true,
        error: 'Respon server tidak valid saat mengunggah berkas.',
      };
    }
  }

  if (isTransientUploadStatus(status) || isHtmlLikeResponse(responseText, contentType)) {
    return {
      ok: false,
      retryable: true,
      error: `Server sedang sibuk atau memulai ulang (HTTP ${status || 'jaringan'}).`,
    };
  }

  let errorMessage = responseText || `HTTP ${status}`;
  try {
    const parsed = JSON.parse(responseText);
    if (parsed?.error) errorMessage = String(parsed.error);
    else if (parsed?.message) errorMessage = String(parsed.message);
  } catch {
    // Keep plain text status fallback
  }

  return {
    ok: false,
    retryable: false,
    error: `Gagal mengunggah berkas: ${errorMessage}`,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendUploadRequest(
  fileToUpload: File | Blob,
  originalName: string,
  idToken: string | null,
  onProgress?: (progress: number) => void
): Promise<{ status: number; responseText: string; contentType: string | null }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', fileToUpload, originalName);

    const xhr = new XMLHttpRequest();
    xhr.timeout = 90_000;

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && onProgress) {
        const progress = Math.min(99, Math.round((event.loaded / event.total) * 100));
        onProgress(progress);
      }
    });

    xhr.addEventListener('load', () => {
      resolve({
        status: xhr.status,
        responseText: xhr.responseText || '',
        contentType: xhr.getResponseHeader('content-type'),
      });
    });

    xhr.addEventListener('error', () => {
      reject(new Error('Koneksi terputus saat mengunggah berkas'));
    });

    xhr.addEventListener('timeout', () => {
      reject(new Error('Waktu unggah berkas habis. Periksa koneksi internet Anda.'));
    });

    xhr.open('POST', '/api/media/upload');
    xhr.setRequestHeader('Accept', 'application/json');
    if (idToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);
    }
    xhr.send(formData);
  });
}

/**
 * Uploads any letter/document/media file and returns rich metadata
 * so files can be previewed inline and downloaded with original filenames.
 */
export async function uploadDocumentFile(
  file: File | Blob,
  _path: string,
  _userId: string,
  onProgress?: (progress: number) => void
): Promise<UploadedFileResult> {
  let fileToUpload: File | Blob = file;
  const rawType = String(file.type || '').toLowerCase();
  const inferExtFromMime = (mime: string) => {
    if (mime.includes('pdf')) return 'pdf';
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    if (mime.includes('heic')) return 'heic';
    if (mime.includes('heif')) return 'heif';
    return 'jpg';
  };
  let originalName =
    file instanceof File && file.name && file.name !== 'blob'
      ? file.name
      : `foto_${Date.now()}.${inferExtFromMime(rawType)}`;
  const originalType = rawType || 'application/octet-stream';

  const isCompressibleImage =
    rawType.startsWith('image/') &&
    rawType !== 'image/gif' &&
    rawType !== 'image/svg+xml' &&
    rawType !== 'image/heic' &&
    rawType !== 'image/heif';

  const shouldSkipRecompress =
    file.size <= 350 * 1024 &&
    (rawType === 'image/jpeg' || rawType === 'image/jpg' || rawType === 'image/png' || rawType === 'image/webp');

  if (isCompressibleImage && !shouldSkipRecompress) {
    try {
      const options = {
        maxSizeMB: 1.0,
        maxWidthOrHeight: 1600,
        initialQuality: 0.82,
        useWebWorker: false,
      };
      if (file instanceof File) {
        fileToUpload = await imageCompression(file, options);
      }
    } catch (error) {
      console.warn('Image compression failed, uploading original:', error);
    }
  }

  // Ensure uploaded filename keeps an extension matching the resulting blob MIME
  if (!/\.[a-z0-9]{2,5}$/i.test(originalName)) {
    originalName = `${originalName}.${inferExtFromMime(String(fileToUpload.type || rawType).toLowerCase())}`;
  }

  let idToken = await getFirebaseIdToken();
  let refreshedAuthOnce = false;
  let lastErrorMessage = 'Respon server tidak valid saat mengunggah berkas';

  for (let attempt = 0; attempt <= MAX_TRANSIENT_RETRIES; attempt++) {
    try {
      const result = await sendUploadRequest(fileToUpload, originalName, idToken, onProgress);

      if (result.status === 401 && !refreshedAuthOnce && auth.currentUser) {
        refreshedAuthOnce = true;
        try {
          const freshToken = await auth.currentUser.getIdToken(true);
          if (freshToken) {
            idToken = freshToken;
            continue;
          }
        } catch {
          // Fall through to normal 401 error reporting
        }
      }

      const parsed = parseUploadJsonResponse(result.status, result.responseText, result.contentType);
      if (parsed.ok && 'data' in parsed) {
        if (onProgress) onProgress(100);
        return {
          url: parsed.data.url,
          fileName: parsed.data.filename || originalName,
          fileType: parsed.data.mimeType || originalType,
          fileSize: parsed.data.size || fileToUpload.size,
          persistent: parsed.data.persistent,
          storageMode: parsed.data.storageMode,
        };
      }

      if ('error' in parsed) {
        lastErrorMessage = parsed.error;
        if (!parsed.retryable || attempt >= MAX_TRANSIENT_RETRIES) {
          throw new Error(parsed.error);
        }
      }
    } catch (err: any) {
      const message = err?.message || lastErrorMessage;
      const isNetworkOrTransient =
        err?.message === 'Koneksi terputus saat mengunggah berkas' ||
        err?.message === 'Waktu unggah berkas habis. Periksa koneksi internet Anda.' ||
        message === lastErrorMessage;

      if (!isNetworkOrTransient || attempt >= MAX_TRANSIENT_RETRIES) {
        throw new Error(message);
      }
      lastErrorMessage = message;
    }

    await sleep(RETRY_DELAYS_MS[attempt] ?? 1500);
  }

  throw new Error(lastErrorMessage);
}

/**
 * Uploads a media file via the server API (Cloudinary with SQLite fallback).
 */
export async function uploadMedia(
  file: File | Blob,
  path: string,
  userId: string,
  onProgress?: (progress: number) => void
): Promise<string> {
  const result = await uploadDocumentFile(file, path, userId, onProgress);
  return result.url;
}
