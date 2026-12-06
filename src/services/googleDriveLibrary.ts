import {
  GoogleAuthProvider,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { auth, db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import type { DigitalBook } from '../data/perpustakaanData';
import type { Role } from '../types';
import { FULL_ADMIN_PERMISSIONS, isPermanentAdminDeveloperEmail } from '../utils/rbac';

export const DRIVE_LIBRARY_FOLDER_ID = '1ecYS0SDCFJolEj0Ibpi6fvK6lpfX1U1l';
export const DRIVE_LIBRARY_FOLDER_URL =
  'https://drive.google.com/drive/folders/1ecYS0SDCFJolEj0Ibpi6fvK6lpfX1U1l?usp=drive_link';

export const DRIVE_READONLY_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

// In-memory cache ONLY (never persisted to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;
let isSigningIn = false;

const driveProvider = new GoogleAuthProvider();
driveProvider.addScope(DRIVE_READONLY_SCOPE);
driveProvider.setCustomParameters({
  prompt: 'select_account consent',
});

export interface DriveFileRaw {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  description?: string;
  fileExtension?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

export interface DriveLibraryResult {
  folderName: string;
  shelves: { key: string; heading: string; books: DigitalBook[] }[];
  books: DigitalBook[];
}

const COVER_GRADIENTS = [
  'from-emerald-900 via-emerald-950 to-zinc-950',
  'from-teal-900 via-zinc-900 to-zinc-950',
  'from-stone-900 via-slate-900 to-zinc-950',
  'from-zinc-800 via-zinc-900 to-zinc-950',
  'from-amber-950 via-zinc-900 to-zinc-950',
];

export type EbookSourceFormat = 'pdf' | 'epub' | 'docx' | 'pptx' | 'txt';

const PDF_READABLE_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.google-apps.document',
  'application/vnd.google-apps.presentation',
]);

export const getDriveReaderFormat = (
  mimeType?: string,
  fileName?: string
): EbookSourceFormat | null => {
  const lower = (fileName || '').toLowerCase();
  if (mimeType && PDF_READABLE_MIME_TYPES.has(mimeType)) {
    return 'pdf';
  }
  if (mimeType === 'application/epub+zip' || lower.endsWith('.epub')) {
    return 'epub';
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.endsWith('.docx')
  ) {
    return 'docx';
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    lower.endsWith('.pptx')
  ) {
    return 'pptx';
  }
  if (
    mimeType === 'text/plain' ||
    mimeType === 'text/markdown' ||
    lower.endsWith('.txt') ||
    lower.endsWith('.md')
  ) {
    return 'txt';
  }
  if (lower.endsWith('.pdf')) {
    return 'pdf';
  }
  return null;
};

export const isDriveBookPdfReadable = (mimeType?: string, fileName?: string): boolean => {
  return getDriveReaderFormat(mimeType, fileName) !== null;
};

export const formatDriveFileSize = (sizeBytes?: string): string => {
  if (!sizeBytes) return '';
  const bytes = Number(sizeBytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export const getDriveFormatLabel = (mimeType: string, fileName: string): string => {
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Docs';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheets';
  if (mimeType === 'application/epub+zip' || fileName.toLowerCase().endsWith('.epub')) return 'EPUB';
  const extMatch = fileName.match(/\.([a-zA-Z0-9]{2,6})$/);
  return extMatch ? extMatch[1].toUpperCase() : 'Ebook';
};

const cleanBookTitle = (name: string): string => {
  return name.replace(/\.(pdf|epub|docx?|pptx?|txt|md|djvu|mobi)$/i, '').trim() || name;
};

const isSupportedEbookFile = (file: DriveFileRaw): boolean => {
  if (file.mimeType === 'application/vnd.google-apps.folder') return false;
  if (file.mimeType.startsWith('image/') || file.mimeType.startsWith('video/') || file.mimeType.startsWith('audio/')) {
    return false;
  }
  const lower = file.name.toLowerCase();
  if (/\.(zip|rar|7z|tar|gz|exe|apk)$/i.test(lower)) return false;
  return (
    file.mimeType === 'application/pdf' ||
    file.mimeType === 'application/epub+zip' ||
    file.mimeType === 'application/vnd.google-apps.document' ||
    file.mimeType === 'application/vnd.google-apps.presentation' ||
    file.mimeType === 'application/msword' ||
    file.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    file.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    file.mimeType === 'application/vnd.ms-powerpoint' ||
    file.mimeType === 'text/plain' ||
    file.mimeType === 'text/markdown' ||
    /\.(pdf|epub|mobi|djvu|docx?|pptx?|txt|md)$/i.test(lower)
  );
};

export const initDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const getDriveAccessToken = (): string | null => {
  return cachedAccessToken;
};

export const clearDriveAccessToken = () => {
  cachedAccessToken = null;
};

export const connectGoogleDrive = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const currentUser = auth.currentUser;
    const hasGoogleProvider = Boolean(
      currentUser?.providerData.some((p) => p.providerId === 'google.com')
    );

    let signedUser: User;
    let accessToken: string | undefined;

    if (!currentUser) {
      const result = await signInWithPopup(auth, driveProvider);
      signedUser = result.user;
      accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    } else if (hasGoogleProvider) {
      const result = await reauthenticateWithPopup(currentUser, driveProvider);
      signedUser = result.user;
      accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    } else {
      try {
        const result = await linkWithPopup(currentUser, driveProvider);
        signedUser = result.user;
        accessToken = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
      } catch (linkErr: unknown) {
        const code = (linkErr as { code?: string })?.code;
        if (code === 'auth/credential-already-in-use' || code === 'auth/provider-already-linked') {
          const fallbackCred = GoogleAuthProvider.credentialFromError(linkErr as any);
          if (fallbackCred?.accessToken) {
            signedUser = currentUser;
            accessToken = fallbackCred.accessToken;
          } else {
            throw new Error(
              'Akun Google tersebut sudah tertaut ke akun lain. Gunakan akun Google lain atau baca koleksi folder publik yang sudah tersedia.'
            );
          }
        } else {
          throw linkErr;
        }
      }
    }

    if (!accessToken) {
      throw new Error('Token akses Google Drive tidak diterima. Silakan coba lagi.');
    }

    cachedAccessToken = accessToken;

    // Ensure the user record exists in Firestore so FirebaseProvider assigns a valid role
    try {
      const userRef = doc(db, 'users', signedUser.uid);
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        const isOfficialAdmin = isPermanentAdminDeveloperEmail(signedUser.email);
        const assignedRole: Role = isOfficialAdmin ? 'admin' : 'user';
        await setDoc(
          userRef,
          {
            uid: signedUser.uid,
            email: signedUser.email,
            displayName: signedUser.displayName || 'Pengguna Caruban',
            photoURL: signedUser.photoURL,
            role: assignedRole,
            ...(isOfficialAdmin
              ? {
                  isPermanentAdminDeveloper: true,
                  isAdminSpecial: true,
                  permissions: FULL_ADMIN_PERMISSIONS,
                }
              : {}),
            poinSkill: isOfficialAdmin ? 100 : 0,
            createdAt: new Date().toISOString(),
          },
          { merge: true }
        );
      }
    } catch {
      // Non-blocking if offline
    }

    return { user: signedUser, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

async function listFolderChildren(
  folderId: string,
  accessToken: string
): Promise<DriveFileRaw[]> {
  const allFiles: DriveFileRaw[] = [];
  let pageToken: string | undefined;

  do {
    const query = `'${folderId}' in parents and trashed = false`;
    const params = new URLSearchParams({
      q: query,
      pageSize: '200',
      orderBy: 'folder,name',
      includeItemsFromAllDrives: 'true',
      supportsAllDrives: 'true',
      fields:
        'nextPageToken,files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,webContentLink,description,fileExtension,shortcutDetails(targetId,targetMimeType))',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (res.status === 401) {
      cachedAccessToken = null;
      throw new Error('DRIVE_UNAUTHORIZED');
    }
    if (res.status === 403 || res.status === 404) {
      const errBody = await res.json().catch(() => ({}));
      const msg = errBody?.error?.message || `Status ${res.status}`;
      throw new Error(`DRIVE_ACCESS_ERROR:${msg}`);
    }
    if (!res.ok) {
      throw new Error(`Gagal memuat isi folder Google Drive (HTTP ${res.status}).`);
    }

    const data = await res.json();
    if (Array.isArray(data.files)) {
      allFiles.push(...data.files);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return allFiles;
}

function mapDriveFileToBook(
  file: DriveFileRaw,
  shelfName: string,
  index: number
): DigitalBook {
  const resolvedId =
    file.mimeType === 'application/vnd.google-apps.shortcut' && file.shortcutDetails?.targetId
      ? file.shortcutDetails.targetId
      : file.id;
  const resolvedMime =
    file.mimeType === 'application/vnd.google-apps.shortcut' && file.shortcutDetails?.targetMimeType
      ? file.shortcutDetails.targetMimeType
      : file.mimeType;

  const formatLabel = getDriveFormatLabel(resolvedMime, file.name);
  const readerFormat = getDriveReaderFormat(resolvedMime, file.name);
  const sizeLabel = formatDriveFileSize(file.size);
  const title = cleanBookTitle(file.name);
  const coverImage = `/api/drive-library/public-thumb/${encodeURIComponent(resolvedId)}`;
  const streamPdfUrl =
    readerFormat === 'pdf'
      ? `/api/drive-library/public-file/${encodeURIComponent(resolvedId)}?mimeType=${encodeURIComponent(resolvedMime)}`
      : '';

  return {
    id: `gdrive-${resolvedId}`,
    title,
    subtitle: [formatLabel, sizeLabel].filter(Boolean).join(' · ') || 'Koleksi Ebook Google Drive',
    category: 'Koleksi Google Drive',
    shelf: shelfName,
    coverImage,
    author: 'Pustaka Google Drive',
    publisher: shelfName,
    sourceUrl: file.webViewLink || DRIVE_LIBRARY_FOLDER_URL,
    pdfUrl: streamPdfUrl,
    coverGradient: COVER_GRADIENTS[index % COVER_GRADIENTS.length],
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
    description:
      file.description?.trim() ||
      `Ebook ${formatLabel}${sizeLabel ? ` (${sizeLabel})` : ''} dari koleksi Perpustakaan Digital Google Drive.`,
    chapters: [],
    samplePrompt: `Berikan ringkasan atau penjelasan tentang topik buku "${title}" dalam konteks kajian organisasi dan literasi pelajar NU.`,
    sourceType: 'gdrive',
    driveFileId: resolvedId,
    driveFileName: file.name,
    driveMimeType: resolvedMime,
    driveFileSize: sizeLabel || undefined,
    driveModifiedTime: file.modifiedTime,
    driveWebViewLink: file.webViewLink || DRIVE_LIBRARY_FOLDER_URL,
  };
}

export async function fetchDriveLibraryBooks(
  accessToken: string
): Promise<DriveLibraryResult> {
  // Fetch root folder metadata to get its real name
  const folderMetaRes = await fetch(
    `https://www.googleapis.com/drive/v3/files/${DRIVE_LIBRARY_FOLDER_ID}?fields=id,name&supportsAllDrives=true`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (folderMetaRes.status === 401) {
    cachedAccessToken = null;
    throw new Error('DRIVE_UNAUTHORIZED');
  }
  if (folderMetaRes.status === 403 || folderMetaRes.status === 404) {
    const errBody = await folderMetaRes.json().catch(() => ({}));
    const msg = errBody?.error?.message || `Status ${folderMetaRes.status}`;
    throw new Error(`DRIVE_ACCESS_ERROR:${msg}`);
  }

  const folderMeta = folderMetaRes.ok
    ? await folderMetaRes.json()
    : { name: 'Koleksi Ebook Google Drive' };
  const rootFolderName = folderMeta.name || 'Koleksi Ebook Google Drive';

  const rootItems = await listFolderChildren(DRIVE_LIBRARY_FOLDER_ID, accessToken);
  const subfolders = rootItems.filter(
    (item) => item.mimeType === 'application/vnd.google-apps.folder'
  );

  const rootEbooks = rootItems
    .filter((item) => {
      if (item.mimeType === 'application/vnd.google-apps.shortcut') {
        const targetMime = item.shortcutDetails?.targetMimeType || '';
        return (
          targetMime === 'application/pdf' ||
          targetMime === 'application/vnd.google-apps.document' ||
          targetMime === 'application/vnd.google-apps.presentation' ||
          /\.(pdf|epub|docx?|pptx?)$/i.test(item.name)
        );
      }
      return isSupportedEbookFile(item);
    })
    .map((file, idx) => mapDriveFileToBook(file, rootFolderName, idx));

  const shelves: { key: string; heading: string; books: DigitalBook[] }[] = [];
  if (rootEbooks.length > 0) {
    shelves.push({
      key: `gdrive-root`,
      heading: rootFolderName,
      books: rootEbooks,
    });
  }

  // Fetch files inside up to 12 subfolders in parallel
  const subfolderResults = await Promise.all(
    subfolders.slice(0, 12).map(async (sub, subIdx) => {
      try {
        const subItems = await listFolderChildren(sub.id, accessToken);
        const books = subItems
          .filter((item) => isSupportedEbookFile(item))
          .map((file, idx) => mapDriveFileToBook(file, sub.name, idx + subIdx));
        return {
          key: `gdrive-sub-${sub.id}`,
          heading: sub.name,
          books,
        };
      } catch {
        return {
          key: `gdrive-sub-${sub.id}`,
          heading: sub.name,
          books: [] as DigitalBook[],
        };
      }
    })
  );

  for (const shelf of subfolderResults) {
    if (shelf.books.length > 0) {
      shelves.push(shelf);
    }
  }

  const allBooks = shelves.flatMap((s) => s.books);

  return {
    folderName: rootFolderName,
    shelves,
    books: allBooks,
  };
}

export async function fetchPublicDriveLibraryBooks(
  forceRefresh = false
): Promise<DriveLibraryResult> {
  const qs = new URLSearchParams({
    folderId: DRIVE_LIBRARY_FOLDER_ID,
  });
  if (forceRefresh) {
    qs.set('refresh', '1');
  }
  const res = await fetch(`/api/drive-library/public?${qs.toString()}`);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !ct.includes('application/json')) {
    const errBody = ct.includes('application/json') ? await res.json().catch(() => ({})) : {};
    if (res.status === 404 || ct.includes('text/html')) {
      throw new Error(
        'Daftar Drive publik membutuhkan server proxy atau koneksi akun Google. Silakan klik Hubungkan Google untuk mengakses folder Drive secara langsung.'
      );
    }
    throw new Error(errBody?.error || `Gagal memuat koleksi Google Drive (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    folderName?: string;
    shelves?: {
      key: string;
      heading: string;
      files: {
        id: string;
        name: string;
        mimeType: string;
        thumbnailLink?: string;
        webViewLink?: string;
        modifiedLabel?: string;
        shelf?: string;
      }[];
    }[];
  };

  const folderName = data.folderName || 'Koleksi Sumber Google Drive';
  const rawShelves = Array.isArray(data.shelves) ? data.shelves : [];

  const shelves = rawShelves.map((shelf, sIdx) => ({
    key: shelf.key,
    heading: shelf.heading,
    books: (shelf.files || []).map((file, idx) =>
      mapDriveFileToBook(
        {
          id: file.id,
          name: file.name,
          mimeType: file.mimeType,
          thumbnailLink: file.thumbnailLink,
          webViewLink: file.webViewLink,
        },
        shelf.heading,
        idx + sIdx
      )
    ),
  }));

  const books = shelves.flatMap((s) => s.books);
  return {
    folderName,
    shelves,
    books,
  };
}

export async function fetchDriveFilePdfBytes(
  fileId: string,
  mimeType: string,
  accessToken: string | null
): Promise<Uint8Array> {
  const isGoogleNative =
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType === 'application/vnd.google-apps.presentation' ||
    mimeType === 'application/vnd.google-apps.spreadsheet';

  if (accessToken) {
    const endpoint = isGoogleNative
      ? `https://www.googleapis.com/drive/v3/files/${fileId}/export?mimeType=application/pdf`
      : `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;

    const res = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (res.ok) {
      const buffer = await res.arrayBuffer();
      return new Uint8Array(buffer);
    }

    if (res.status === 401) {
      cachedAccessToken = null;
      // Fall through to public proxy attempt before failing
    } else if (res.status !== 403 && res.status !== 404) {
      throw new Error(`Gagal mengunduh file ebook dari Google Drive (HTTP ${res.status}).`);
    }
  }

  // Public folder proxy fallback (no OAuth token required for shared Drive library files)
  const proxyUrl = `/api/drive-library/public-file/${encodeURIComponent(
    fileId
  )}?mimeType=${encodeURIComponent(mimeType)}`;
  const proxyRes = await fetch(proxyUrl, { credentials: 'include' });
  if (!proxyRes.ok) {
    const errBody = await proxyRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error || `Gagal memuat berkas sumber dari Google Drive (HTTP ${proxyRes.status}).`
    );
  }
  const ct = (proxyRes.headers.get('content-type') || '').toLowerCase();
  const buffer = await proxyRes.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (ct.includes('text/html') && mimeType !== 'text/html') {
    throw new Error(
      'Sesi browser perlu otentikasi cookie sebelum mengunduh berkas. Silakan muat ulang halaman atau izinkan cookie.'
    );
  }
  const headStr = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, 256))
    .trimStart()
    .toLowerCase();
  if (
    headStr.startsWith('<!doctype html') ||
    headStr.startsWith('<html') ||
    headStr.includes('<title>cookie check</title>')
  ) {
    throw new Error(
      'Server mengembalikan halaman pemeriksaan cookie alih-alih berkas dokumen. Muat ulang halaman lalu coba kembali.'
    );
  }
  return bytes;
}

export async function fetchDriveBookPayload(
  fileId: string,
  mimeType: string,
  fileName: string,
  accessToken: string | null
): Promise<{ bytes: Uint8Array; format: EbookSourceFormat }> {
  const format = getDriveReaderFormat(mimeType, fileName) || 'pdf';
  const bytes = await fetchDriveFilePdfBytes(fileId, mimeType, accessToken);
  return { bytes, format };
}

export async function downloadDriveBookFile(
  fileId: string,
  fileName: string,
  mimeType: string,
  accessToken: string | null
): Promise<void> {
  const isGoogleNative =
    mimeType === 'application/vnd.google-apps.document' ||
    mimeType === 'application/vnd.google-apps.presentation' ||
    mimeType === 'application/vnd.google-apps.spreadsheet';

  const bytes = await fetchDriveFilePdfBytes(fileId, mimeType, accessToken);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: isGoogleNative ? 'application/pdf' : mimeType || 'application/octet-stream',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = isGoogleNative ? `${cleanBookTitle(fileName)}.pdf` : fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}
