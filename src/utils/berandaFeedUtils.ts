export type PostCategory = 'Informasi' | 'Kegiatan' | 'Diskusi' | 'Lainnya';

export const POST_CATEGORIES: PostCategory[] = [
  'Informasi',
  'Kegiatan',
  'Diskusi',
  'Lainnya',
];

export interface StoryMusicMeta {
  title: string;
  artist: string;
  previewUrl: string;
}

export interface StoryItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorPhoto?: string;
  authorRole?: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  music?: StoryMusicMeta;
  status?: 'published' | 'scheduled';
  scheduledAt?: string;
  createdAt: string;
  expiresAt?: string;
}

export interface PostCommentItem {
  userUid: string;
  userName: string;
  userPhoto?: string;
  text: string;
  createdAt: string;
}

export interface InternalPostItem {
  id: string;
  authorUid: string;
  authorName: string;
  authorPhoto?: string;
  isVerified?: boolean;
  content: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'audio';
  category?: PostCategory | string;
  likes?: string[];
  favorites?: string[];
  comments?: PostCommentItem[];
  status?: 'published' | 'scheduled';
  scheduledAt?: string;
  createdAt: string;
  updatedAt?: string;
}

function parseIsoMs(raw: any): number {
  if (!raw) return NaN;
  if (typeof raw?.toDate === 'function') {
    return raw.toDate().getTime();
  }
  const ms = Date.parse(String(raw));
  return Number.isFinite(ms) ? ms : NaN;
}

export function isStoryActive(
  story: StoryItem,
  currentUid?: string | null,
  isAdmin = false,
  nowMs = Date.now()
): boolean {
  if (!story || !story.mediaUrl) return false;
  const createdMs = parseIsoMs(story.createdAt);
  const expiresMs = parseIsoMs(story.expiresAt);
  const fallbackExpiresMs = Number.isFinite(createdMs)
    ? createdMs + 24 * 60 * 60 * 1000
    : nowMs + 1;
  const effectiveExpires = Number.isFinite(expiresMs) ? expiresMs : fallbackExpiresMs;

  if (effectiveExpires <= nowMs) return false;

  if (story.status === 'scheduled' && story.scheduledAt) {
    const schedMs = parseIsoMs(story.scheduledAt);
    if (Number.isFinite(schedMs) && schedMs > nowMs) {
      return isAdmin || (Boolean(currentUid) && story.authorUid === currentUid);
    }
  }

  return true;
}

export function filterActiveStories(
  stories: StoryItem[],
  currentUid?: string | null,
  isAdmin = false,
  nowMs = Date.now()
): StoryItem[] {
  return [...stories]
    .filter((s) => isStoryActive(s, currentUid, isAdmin, nowMs))
    .sort((a, b) => {
      const aOwn = currentUid && a.authorUid === currentUid ? 1 : 0;
      const bOwn = currentUid && b.authorUid === currentUid ? 1 : 0;
      if (aOwn !== bOwn) return bOwn - aOwn;
      return (parseIsoMs(b.createdAt) || 0) - (parseIsoMs(a.createdAt) || 0);
    });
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

export function filterVisiblePosts(
  posts: InternalPostItem[],
  options: {
    category?: string;
    currentUid?: string | null;
    isAdmin?: boolean;
    nowMs?: number;
  } = {}
): InternalPostItem[] {
  const { category = 'Semua', currentUid, isAdmin = false, nowMs = Date.now() } = options;

  return [...posts]
    .filter((post) => {
      const published = isPostPublishedNow(post, nowMs);
      const canSeeScheduled =
        isAdmin || (Boolean(currentUid) && post.authorUid === currentUid);

      if (!published && !canSeeScheduled) return false;

      if (category === 'Terjadwal') {
        return !published;
      }
      if (category !== 'Semua') {
        return (post.category || 'Informasi') === category;
      }
      return true;
    })
    .sort((a, b) => {
      const aMs = parseIsoMs(a.createdAt) || 0;
      const bMs = parseIsoMs(b.createdAt) || 0;
      return bMs - aMs;
    });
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
