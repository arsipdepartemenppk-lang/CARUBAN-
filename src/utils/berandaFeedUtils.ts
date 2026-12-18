export type PostCategory =
  | 'Cerpen'
  | 'Puisi'
  | 'Pantun'
  | 'Artikel'
  | 'Esai'
  | 'Resensi'
  | 'Tanggapan'
  | 'Kegiatan'
  | 'Informasi';

export const POST_CATEGORIES: PostCategory[] = [
  'Cerpen',
  'Puisi',
  'Pantun',
  'Artikel',
  'Esai',
  'Resensi',
  'Tanggapan',
  'Kegiatan',
  'Informasi',
];

export const CERPEN_TYPES = [
  'Pesantren & Santri',
  'Persahabatan Pelajar',
  'Sejarah & Perjuangan',
  'Inspiratif & Dakwah',
  'Fiksi Mini',
] as const;

export const PUISI_TYPES = [
  'Puisi Religi & Sufistik',
  'Puisi Perjuangan & Kebangsaan',
  'Puisi Bebas / Kontemporer',
  'Puisi Akrostik',
  'Soneta Pelajar',
  'Haiku Pelajar',
] as const;

export type CerpenType = (typeof CERPEN_TYPES)[number];
export type PuisiType = (typeof PUISI_TYPES)[number];

export function getSubGenresForCategory(category?: string): readonly string[] {
  if (category === 'Cerpen') return CERPEN_TYPES;
  if (category === 'Puisi') return PUISI_TYPES;
  return [];
}

export const CATEGORY_PLACEHOLDERS: Record<PostCategory, string> = {
  Cerpen: 'Tuliskan kisah atau cerita pendek pelajar Anda di sini... (pisahkan paragraf dengan Enter)',
  Puisi: 'Tulis bait puisi pelajar Anda di sini... (gunakan Enter untuk pemisah bait)',
  Pantun: 'Tulis sampiran dan isi pantun empat baris Anda di sini...',
  Artikel: 'Tulis gagasan, opini, atau artikel populer untuk dibaca kader se-Cirebon...',
  Esai: 'Tuangkan analisis, kajian ilmiah, atau esai kritis pelajar IPNU–IPPNU...',
  Resensi: 'Bagikan ulasan buku, kitab, film, atau karya pelajar yang sedang Anda kaji...',
  Tanggapan: 'Tulis tanggapan bernas atau refleksi atas isu pendidikan dan organisasi...',
  Kegiatan: 'Bagikan laporan kegiatan, diskusi komisariat, atau agenda kaderisasi...',
  Informasi: 'Sampaikan pengumuman resmi, informasi beasiswa, atau edaran kader...',
};

export type PostSortMode = 'terbaru' | 'paling_dikutip' | 'populer';

export interface PostCommentItem {
  userUid: string;
  userName: string;
  userPhoto?: string;
  text: string;
  createdAt: string;
}

export interface QuotedPostSnapshot {
  id: string;
  title?: string;
  authorUid?: string;
  authorName: string;
  authorInstitution?: string;
  category?: string;
  subGenre?: string;
  excerpt: string;
}

export interface InternalPostItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorPhoto?: string;
  authorRole?: string;
  authorInstitution?: string;
  authorZona?: string;
  isVerified?: boolean;
  isAnthology?: boolean;
  title?: string;
  content: string;
  threadParts?: string[];
  tags?: string[];
  quotedPost?: QuotedPostSnapshot | null;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  category?: PostCategory | string;
  subGenre?: string;
  likes?: string[];
  favorites?: string[];
  comments?: PostCommentItem[];
  citationCount?: number;
  readCount?: number;
  status?: 'published' | 'scheduled';
  scheduledAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AuthorScholarSummary {
  uid: string;
  authorName: string;
  authorPhoto?: string;
  authorInstitution?: string;
  isVerified?: boolean;
  worksCount: number;
  citationsCount: number;
  readsCount: number;
  likesCount: number;
  topWorks: InternalPostItem[];
}

function parseIsoMs(raw: any): number {
  if (!raw) return NaN;
  if (typeof raw?.toDate === 'function') {
    return raw.toDate().getTime();
  }
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : NaN;
}

export function isLiteraryCategory(category?: string): boolean {
  return category === 'Cerpen' || category === 'Puisi' || category === 'Pantun';
}

export function extractHashtags(
  text: string,
  extraTagsInput = '',
  maxTags = 8
): string[] {
  const seen = new Map<string, string>();

  const pushTag = (raw: string) => {
    const cleaned = raw.replace(/^#+/, '').replace(/[^\p{L}\p{N}_-]/gu, '').trim();
    if (!cleaned || cleaned.length < 2) return;
    const formatted = `#${cleaned.slice(0, 32)}`;
    const key = formatted.toLowerCase();
    if (!seen.has(key) && seen.size < maxTags) {
      seen.set(key, formatted);
    }
  };

  const inlineMatches = String(text || '').match(/#[\p{L}\p{N}_-]+/gu) || [];
  inlineMatches.forEach(pushTag);

  if (extraTagsInput.trim()) {
    extraTagsInput
      .split(/[\s,;]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .forEach(pushTag);
  }

  return Array.from(seen.values());
}

export function buildExcerpt(
  post: Pick<InternalPostItem, 'title' | 'content' | 'threadParts'>,
  maxLen = 160
): string {
  const rawBase =
    (post.content || '').trim() ||
    (Array.isArray(post.threadParts) ? post.threadParts.find((p) => p.trim()) || '' : '') ||
    (post.title || '').trim();
  const singleLine = rawBase.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function normalizeAuthorInstitution(userData: any, role?: string | null): string {
  const candidates = [
    userData?.asalPimpinan,
    userData?.namaPK,
    userData?.namaSekolah,
    userData?.tingkatanPimpinan,
    userData?.banom,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim()) {
      return val.trim().slice(0, 120);
    }
  }
  if (role && role !== 'user') {
    return `Pimpinan ${role}`;
  }
  return 'Kader Pelajar';
}

export function isPostPublishedNow(
  post: InternalPostItem,
  nowMs = Date.now()
): boolean {
  if (post.status !== 'scheduled') return true;
  const schedMs = parseIsoMs(post.scheduledAt);
  if (!Number.isFinite(schedMs)) return true;
  return schedMs <= nowMs;
}

export function computeAuthorScholarStats(
  posts: InternalPostItem[],
  uid?: string | null,
  nowMs = Date.now()
): AuthorScholarSummary {
  if (!uid) {
    return {
      uid: '',
      authorName: 'Kader Pelajar',
      worksCount: 0,
      citationsCount: 0,
      readsCount: 0,
      likesCount: 0,
      topWorks: [],
    };
  }

  const ownPublished = posts.filter(
    (p) => p.authorUid === uid && isPostPublishedNow(p, nowMs)
  );
  const first = ownPublished[0];

  const citationsCount = ownPublished.reduce(
    (acc, p) => acc + Math.max(0, Number(p.citationCount || 0)),
    0
  );
  const readsCount = ownPublished.reduce(
    (acc, p) => acc + Math.max(0, Number(p.readCount || 0)),
    0
  );
  const likesCount = ownPublished.reduce(
    (acc, p) => acc + (Array.isArray(p.likes) ? p.likes.length : 0),
    0
  );

  const topWorks = [...ownPublished]
    .sort((a, b) => {
      const citDiff = Number(b.citationCount || 0) - Number(a.citationCount || 0);
      if (citDiff !== 0) return citDiff;
      const likeDiff = (b.likes?.length || 0) - (a.likes?.length || 0);
      if (likeDiff !== 0) return likeDiff;
      return (parseIsoMs(b.createdAt) || 0) - (parseIsoMs(a.createdAt) || 0);
    })
    .slice(0, 3);

  return {
    uid,
    authorName: first?.authorName || 'Kader Pelajar',
    authorPhoto: first?.authorPhoto,
    authorInstitution: first?.authorInstitution,
    isVerified: first?.isVerified,
    worksCount: ownPublished.length,
    citationsCount,
    readsCount,
    likesCount,
    topWorks,
  };
}

export function computeTopAuthors(
  posts: InternalPostItem[],
  limitCount = 5,
  nowMs = Date.now()
): AuthorScholarSummary[] {
  const byUid = new Map<string, InternalPostItem[]>();
  posts.forEach((p) => {
    if (!p.authorUid || p.isAnthology || !isPostPublishedNow(p, nowMs)) return;
    const list = byUid.get(p.authorUid) || [];
    list.push(p);
    byUid.set(p.authorUid, list);
  });

  const summaries: AuthorScholarSummary[] = [];
  byUid.forEach((authorPosts, uid) => {
    summaries.push(computeAuthorScholarStats(authorPosts, uid, nowMs));
  });

  return summaries
    .sort((a, b) => {
      if (b.citationsCount !== a.citationsCount) {
        return b.citationsCount - a.citationsCount;
      }
      if (b.worksCount !== a.worksCount) {
        return b.worksCount - a.worksCount;
      }
      if (b.likesCount !== a.likesCount) {
        return b.likesCount - a.likesCount;
      }
      return b.readsCount - a.readsCount;
    })
    .slice(0, limitCount);
}

export function filterAndSortScholarPosts(
  posts: InternalPostItem[],
  options: {
    category?: string;
    subGenre?: string;
    search?: string;
    sort?: PostSortMode;
    authorUidFilter?: string | null;
    currentUid?: string | null;
    isAdmin?: boolean;
    nowMs?: number;
  } = {}
): InternalPostItem[] {
  const {
    category = 'Semua',
    subGenre = 'Semua',
    search = '',
    sort = 'terbaru',
    authorUidFilter = null,
    currentUid,
    isAdmin = false,
    nowMs = Date.now(),
  } = options;

  const q = search.trim().toLowerCase();

  return [...posts]
    .filter((post) => {
      const published = isPostPublishedNow(post, nowMs);
      const canSeeScheduled =
        isAdmin || (Boolean(currentUid) && post.authorUid === currentUid);

      if (!published && !canSeeScheduled) return false;

      if (authorUidFilter && post.authorUid !== authorUidFilter) {
        return false;
      }

      if (category === 'Terjadwal') {
        if (published) return false;
      } else if (category === 'Tersimpan') {
        if (!currentUid || !post.favorites?.includes(currentUid)) return false;
      } else if (category !== 'Semua') {
        if ((post.category || 'Informasi') !== category) return false;
      }

      if (subGenre !== 'Semua' && (category === 'Cerpen' || category === 'Puisi')) {
        if ((post.subGenre || '') !== subGenre) return false;
      }

      if (q) {
        const searchable = [
          post.title || '',
          post.content || '',
          ...(Array.isArray(post.threadParts) ? post.threadParts : []),
          ...(Array.isArray(post.tags) ? post.tags : []),
          post.authorName || '',
          post.authorInstitution || '',
          post.category || '',
          post.subGenre || '',
          post.quotedPost?.authorName || '',
          post.quotedPost?.title || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!searchable.includes(q)) return false;
      }

      return true;
    })
    .sort((a, b) => {
      if (sort === 'paling_dikutip') {
        const citDiff = Number(b.citationCount || 0) - Number(a.citationCount || 0);
        if (citDiff !== 0) return citDiff;
        const readDiff = Number(b.readCount || 0) - Number(a.readCount || 0);
        if (readDiff !== 0) return readDiff;
      } else if (sort === 'populer') {
        const scoreA =
          (a.likes?.length || 0) * 2 +
          (a.comments?.length || 0) * 3 +
          Number(a.citationCount || 0) * 4 +
          Number(a.readCount || 0) * 0.25;
        const scoreB =
          (b.likes?.length || 0) * 2 +
          (b.comments?.length || 0) * 3 +
          Number(b.citationCount || 0) * 4 +
          Number(b.readCount || 0) * 0.25;
        if (scoreB !== scoreA) return scoreB - scoreA;
      }

      const aMs = parseIsoMs(a.createdAt) || 0;
      const bMs = parseIsoMs(b.createdAt) || 0;
      return bMs - aMs;
    });
}

export function filterVisiblePosts(
  posts: InternalPostItem[],
  options: {
    category?: string;
    currentUid?: string | null;
    isAdmin?: boolean;
    nowMs?: number;
  } = {}
): InternalPostItem[] {
  return filterAndSortScholarPosts(posts, options);
}

export function toggleUidInArray(list: string[] | undefined, uid?: string | null): string[] {
  const current = Array.isArray(list) ? list : [];
  if (!uid) return current;
  return current.includes(uid)
    ? current.filter((item) => item !== uid)
    : [...current, uid];
}

export function getTodayDateString(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getUpcomingAgendas<T extends { date?: string; status?: string }>(
  agendas: T[],
  nowMs = Date.now()
): T[] {
  const today = getTodayDateString(nowMs);
  return [...agendas]
    .filter((a) => {
      if (a.status === 'Selesai') return false;
      if (a.status === 'Berlangsung' || a.status === 'Akan Datang') {
        return !a.date || a.date >= today || a.status === 'Berlangsung';
      }
      return Boolean(a.date && a.date >= today);
    })
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
}
