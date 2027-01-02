/**
 * Cache in-memory ringan untuk menyimpan bytes berkas SP yang berhasil dibuka di Pratinjau SP
 * atau dari HTTP cache browser, sehingga tombol "Sinkronkan dari SP" dapat langsung memakainya
 * walaupun penyimpanan sementara server (/tmp) sempat tereset.
 */
interface CachedSpEntry {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  savedAt: number;
}

const MAX_CACHE_ENTRIES = 6;
const MAX_ENTRY_BYTES = 15 * 1024 * 1024;
const cache = new Map<string, CachedSpEntry>();

function normalizeKey(url: string): string {
  const raw = String(url || '').trim();
  if (!raw) return '';
  if (typeof window !== 'undefined' && raw.startsWith('/')) {
    return `${window.location.origin}${raw}`;
  }
  return raw;
}

export function rememberSpBytes(
  url: string,
  bytes: Uint8Array,
  mimeType = 'application/pdf',
  fileName = 'surat_pengesahan.pdf'
): void {
  const key = normalizeKey(url);
  if (!key || !bytes || bytes.byteLength < 100 || bytes.byteLength > MAX_ENTRY_BYTES) return;
  if (cache.has(key)) cache.delete(key);
  while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
    else break;
  }
  cache.set(key, {
    bytes: bytes.slice(),
    mimeType: mimeType || 'application/pdf',
    fileName: fileName || 'surat_pengesahan.pdf',
    savedAt: Date.now(),
  });
}

export function getCachedSpBytes(url: string): CachedSpEntry | null {
  const key = normalizeKey(url);
  if (!key) return null;
  return cache.get(key) || null;
}

export async function resolveSpBlobFromBrowserCache(
  url: string,
  fallbackFileName = 'surat_pengesahan.pdf'
): Promise<{ blob: Blob; fileName: string; mimeType: string } | null> {
  const raw = String(url || '').trim();
  if (!raw || /drive\.google\.com|docs\.google\.com/i.test(raw)) return null;

  const mem = getCachedSpBytes(raw);
  if (mem) {
    const blob = new Blob([mem.bytes.slice()], { type: mem.mimeType || 'application/pdf' });
    return {
      blob,
      fileName: mem.fileName || fallbackFileName,
      mimeType: mem.mimeType || 'application/pdf',
    };
  }

  try {
    const isSameOrLocal =
      raw.startsWith('/') ||
      raw.startsWith('data:') ||
      raw.startsWith('blob:') ||
      (typeof window !== 'undefined' && raw.startsWith(window.location.origin));

    const fetchModes: RequestCache[] = ['force-cache', 'default'];
    for (const mode of fetchModes) {
      try {
        const res = await fetch(raw, {
          credentials: isSameOrLocal ? 'include' : 'omit',
          cache: raw.startsWith('data:') || raw.startsWith('blob:') ? 'default' : mode,
        });
        if (!res.ok) continue;
        const ct = String(res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) continue;
        const buf = await res.arrayBuffer();
        if (buf.byteLength < 100 || buf.byteLength > MAX_ENTRY_BYTES) continue;
        const bytes = new Uint8Array(buf);
        const mimeType = ct.split(';')[0].trim() || 'application/pdf';
        rememberSpBytes(raw, bytes, mimeType, fallbackFileName);
        return {
          blob: new Blob([bytes], { type: mimeType }),
          fileName: fallbackFileName,
          mimeType,
        };
      } catch {
        // try next cache mode
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function extractMediaIdFromUrl(url: string): string {
  const m = String(url || '').match(/(?:^|\/)api\/media\/([a-zA-Z0-9_-]{4,120})(?:[?#]|$)/);
  return m?.[1] || '';
}
