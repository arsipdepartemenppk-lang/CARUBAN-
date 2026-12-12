import type { FavoriteDocumentType } from '../hooks/useFavorites';

export const FAVORITE_ROUTE_MAX_LENGTH = 120;

export function buildFavoriteRoute(basePath: string, itemId?: string | null): string {
  const cleanBase = (basePath || '/').trim() || '/';
  const id = String(itemId || '').trim();
  if (!id) return cleanBase.slice(0, FAVORITE_ROUTE_MAX_LENGTH);

  const separator = cleanBase.includes('?') ? '&' : '?';
  const candidate = `${cleanBase}${separator}open=${encodeURIComponent(id)}`;
  if (candidate.length <= FAVORITE_ROUTE_MAX_LENGTH) {
    return candidate;
  }
  return cleanBase.slice(0, FAVORITE_ROUTE_MAX_LENGTH);
}

export function resolveFavoriteOpenRoute(fav: {
  route?: string | null;
  itemId?: string | null;
  type?: FavoriteDocumentType | string | null;
}): string {
  const defaultBase =
    fav.type === 'surat_masuk'
      ? '/surat-masuk'
      : fav.type === 'surat_keluar'
      ? '/surat-keluar'
      : fav.type === 'template_surat'
      ? '/templates'
      : fav.type === 'dokumen_perpustakaan'
      ? '/perpustakaan'
      : '/';

  const rawRoute = String(fav.route || defaultBase).trim() || defaultBase;
  if (/[?&]open=/.test(rawRoute)) {
    return rawRoute;
  }
  const itemId = String(fav.itemId || '').trim();
  if (!itemId) return rawRoute;
  const separator = rawRoute.includes('?') ? '&' : '?';
  return `${rawRoute}${separator}open=${encodeURIComponent(itemId)}`;
}

export interface NormalizedPreviewTarget {
  embedUrl: string;
  externalUrl: string;
  isEmbeddableIframe: boolean;
  isGoogleDriveLink: boolean;
}

export function normalizePreviewUrl(rawUrl?: string | null): NormalizedPreviewTarget {
  const url = String(rawUrl || '').trim();
  if (!url) {
    return {
      embedUrl: '',
      externalUrl: '',
      isEmbeddableIframe: false,
      isGoogleDriveLink: false,
    };
  }

  // Google Drive Folder links cannot be embedded in a standard document iframe
  if (/drive\.google\.com\/drive\/(u\/\d+\/)?folders\//i.test(url)) {
    return {
      embedUrl: url,
      externalUrl: url,
      isEmbeddableIframe: false,
      isGoogleDriveLink: true,
    };
  }

  // Google Drive /file/d/<ID>/view -> /file/d/<ID>/preview
  const driveFileMatch = url.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch) {
    const id = driveFileMatch[1];
    return {
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      externalUrl: url,
      isEmbeddableIframe: true,
      isGoogleDriveLink: true,
    };
  }

  // Google Drive open?id=<ID> or uc?id=<ID>
  const driveQueryIdMatch = url.match(/drive\.google\.com\/(?:open|uc)\?[^#]*[?&]?id=([a-zA-Z0-9_-]+)/i);
  if (driveQueryIdMatch) {
    const id = driveQueryIdMatch[1];
    return {
      embedUrl: `https://drive.google.com/file/d/${id}/preview`,
      externalUrl: `https://drive.google.com/file/d/${id}/view`,
      isEmbeddableIframe: true,
      isGoogleDriveLink: true,
    };
  }

  // Google Docs / Sheets / Slides /edit -> /preview
  const googleDocsMatch = url.match(
    /docs\.google\.com\/(document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]+)/i
  );
  if (googleDocsMatch) {
    const [, kind, id] = googleDocsMatch;
    return {
      embedUrl: `https://docs.google.com/${kind}/d/${id}/preview`,
      externalUrl: url,
      isEmbeddableIframe: true,
      isGoogleDriveLink: true,
    };
  }

  return {
    embedUrl: url,
    externalUrl: url,
    isEmbeddableIframe: true,
    isGoogleDriveLink: /drive\.google\.com|docs\.google\.com/i.test(url),
  };
}
