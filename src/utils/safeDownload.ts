/**
 * Triggers a browser file download from an in-memory Uint8Array or Blob without
 * passing protected app URLs to external OS download managers.
 */
export function triggerBlobDownload(
  data: Uint8Array | Blob,
  filename: string,
  mimeType = 'application/octet-stream'
): void {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer], {
          type: mimeType,
        });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 15000);
}

/**
 * Checks whether an HTTP response or payload unexpectedly returned an HTML auth/cookie-check page
 * instead of the requested binary document (e.g., PDF/DOCX/image).
 */
export async function assertNonHtmlDownloadPayload(
  blob: Blob,
  contentType: string | null,
  filename: string
): Promise<void> {
  if (/\.html?$/i.test(filename)) return;
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) {
    throw new Error(
      'Sesi browser perlu otentikasi cookie sebelum mengunduh berkas. Silakan muat ulang halaman atau izinkan cookie lalu coba lagi.'
    );
  }
  const headText = await blob.slice(0, 256).text().catch(() => '');
  const trimmed = headText.trimStart().toLowerCase();
  if (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    trimmed.includes('<title>cookie check</title>')
  ) {
    throw new Error(
      'Server mengembalikan halaman pemeriksaan cookie alih-alih berkas dokumen. Muat ulang halaman lalu coba unduh kembali.'
    );
  }
}

/**
 * Fetches a file inside the authenticated browser context (carrying session cookies)
 * and saves it via an in-memory Blob URL so Android/iOS DownloadManager never triggers
 * the Cloud Run "Cookie check" HTML interstitial page.
 */
export async function downloadAuthenticatedFile(
  url: string,
  filename: string,
  expectedMimeType?: string
): Promise<void> {
  if (!url) {
    throw new Error('Tautan berkas tidak tersedia.');
  }

  if (url.startsWith('blob:') || url.startsWith('data:')) {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  let isSameOrigin = url.startsWith('/');
  if (!isSameOrigin && typeof window !== 'undefined') {
    try {
      const parsed = new URL(url, window.location.origin);
      isSameOrigin = parsed.origin === window.location.origin;
    } catch {
      isSameOrigin = false;
    }
  }

  try {
    const res = await fetch(url, isSameOrigin ? { credentials: 'include' } : undefined);
    if (!res.ok) {
      let detail = '';
      try {
        const errJson = await res.json();
        detail = errJson?.error || '';
      } catch {
        // Ignore non-JSON error body
      }
      throw new Error(detail || `Gagal mengunduh berkas (HTTP ${res.status}).`);
    }

    const contentType = res.headers.get('content-type');
    const rawBlob = await res.blob();
    await assertNonHtmlDownloadPayload(rawBlob, contentType, filename);

    const finalMime =
      expectedMimeType ||
      (rawBlob.type && !rawBlob.type.includes('text/html') ? rawBlob.type : '') ||
      (/\.pdf$/i.test(filename) ? 'application/pdf' : 'application/octet-stream');

    const normalizedBlob =
      rawBlob.type === finalMime ? rawBlob : new Blob([rawBlob], { type: finalMime });

    triggerBlobDownload(normalizedBlob, filename, finalMime);
  } catch (err) {
    // Only fall back to direct anchor for third-party cross-origin URLs blocked by CORS
    if (!isSameOrigin && err instanceof TypeError) {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    throw err;
  }
}
